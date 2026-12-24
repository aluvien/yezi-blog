#!/usr/bin/env python3
"""Fresh-install orchestrator. Root/Linux only; standard Python 3.9+ library.

The receipt is a recovery journal, not permission to adopt an existing website.
No user content is deleted and an interrupted installation can be resumed.
"""
import argparse
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

REPOSITORY = 'https://github.com/aluvien/yezi-blog.git'
NODE_VERSION = 'v22.23.3'
PM2_VERSION = '7.0.4'
PANEL = Path('/www/server/panel')
LINUX_NGINX_CONFIG = Path('/etc/nginx/conf.d/yezi-blog.conf')
ACME_ROOT = Path('/var/lib/yezi-acme')
RECEIPT = '.yezi-install.json'
ECOSYSTEM = 'ecosystem.install.config.cjs'
APP_NAME = 'yezi-blog'
GITHUB_RELEASES = 'https://github.com/aluvien/yezi-blog/releases/download'
LATEST_RELEASE = 'https://api.github.com/repos/aluvien/yezi-blog/releases/latest'
SETUP_MARKER = '.yezi-setup-pending'
HTTPS_MARKER = '.yezi-https-pending'
HTTPS_WAIT_REASONS = Path(__file__).with_name('panel-plugin') / 'https-wait.json'


class InstallError(Exception):
    pass


class HttpsWait(InstallError):
    def __init__(self, exit_code):
        self.exit_code = exit_code
        super().__init__(json.loads(HTTPS_WAIT_REASONS.read_text(encoding='utf-8'))[str(exit_code)]['reason'])


def run(args, *, cwd=None, env=None, capture=False, input=None, timeout=1800):
    result = subprocess.run([str(x) for x in args], cwd=cwd, env=env, input=input,
                            text=True, capture_output=capture, timeout=timeout)
    if result.returncode:
        raise InstallError('步骤失败：' + str(args[0]) + '，请检查上方输出；修复后可重复执行安装命令')
    return result.stdout.strip() if capture else ''


def atomic_write(path, text, mode=0o600):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_symlink():
        raise InstallError('拒绝写入软链接：' + str(path))
    fd, temporary = tempfile.mkstemp(prefix='.yezi-', dir=path.parent)
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def domain_name(value):
    value = value.strip().lower()
    if len(value) > 253 or '.' not in value or not all(
        re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in value.split('.')
    ):
        raise InstallError('请输入纯域名，例如 blog.example.com，不含协议、端口或路径')
    return value


def safe_directory(value):
    path = Path(value)
    if not path.is_absolute() or not re.fullmatch(r'/[A-Za-z0-9_./-]+', str(path)):
        raise InstallError('安装目录须为绝对路径，只能包含字母、数字、点、横线和下划线')
    if '..' in path.parts or len(path.parts) < 4 or path.resolve() != path:
        raise InstallError('安装目录不能是系统根目录或包含软链接、..')
    return path


def parent_existing(path):
    while not path.exists():
        path = path.parent
    return path


def read_receipt(root, domain, port, https):
    file = root / RECEIPT
    if file.is_symlink():
        raise InstallError('安装记录不能是软链接')
    if file.exists():
        state = json.loads(file.read_text())
        expected = {'root': str(root), 'domain': domain, 'port': port, 'https': https}
        if state.get('format') not in (1, 2, 3) or any(state.get(key) != value for key, value in expected.items()):
            raise InstallError('已有安装记录与本次参数不同，请使用原安装参数重试')
        if state['format'] == 1 and not state.get('complete'):
            raise InstallError('请用原博客目录中的 scripts/install/install.py 完成旧版安装，再从后台更新')
        return state
    if root.exists() and (not root.is_dir() or any(root.iterdir())):
        raise InstallError('目录已有文件，已停止以保护数据：' + str(root))
    return None


def command_environment(node_dir):
    # Do not import unrelated website credentials or a different user's PM2_HOME.
    return {'HOME': '/root', 'USER': 'root', 'LOGNAME': 'root', 'LANG': 'C.UTF-8',
            'PATH': str(node_dir / 'bin') + ':/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
            'PM2_HOME': '/root/.pm2', 'DEBIAN_FRONTEND': 'noninteractive',
            'NEXT_TELEMETRY_DISABLED': '1'}


def environment_file(root, domain, port, node_dir, https, native=False):
    values = {
        'ADMIN_PASSWORD': secrets.token_urlsafe(24),
        'NEXT_PUBLIC_SITE_URL': ('https' if https else 'http') + '://' + domain,
        'BLOG_ROOT': str(root), 'BLOG_DB_PATH': str(root / 'data/blog.db'),
        'BLOG_ENV_FILE': str(root / '.env.local'), 'HOSTNAME': '127.0.0.1', 'PORT': str(port),
        'TRUST_PROXY': 'true', 'SESSION_COOKIE_SECURE': str(https).lower(),
        'DEPLOY_DIRECT_HTTP': str(not https).lower(), 'DEPLOY_PROJECT_DIR': str(root),
        'DEPLOY_PM2_NAME': 'yezi-blog', 'DEPLOY_PM2_BIN': str(node_dir / 'bin/pm2'),
        'PM2_HOME': '/root/.pm2', 'DEPLOY_HEALTH_URL': f'http://127.0.0.1:{port}/api/health/deploy',
        'QQ_MUSIC_SIGNING_KEY': secrets.token_hex(32),
        'DATA_BACKUP_KEY': base64.b64encode(secrets.token_bytes(32)).decode(),
        'NEXT_SERVER_ACTIONS_ENCRYPTION_KEY': base64.b64encode(secrets.token_bytes(32)).decode(),
    }
    if native:
        values['DEPLOY_NATIVE_ARTIFACT'] = 'true'
    return ''.join(f'{key}={value}\n' for key, value in values.items())


def ecosystem(name, root, node_dir, port):
    # Unquoted field names are required by both panels' ecosystem parser.
    env = {'NODE_ENV': 'production', 'PM2_HOME': '/root/.pm2',
           'PATH': str(node_dir / 'bin') + ':/usr/local/bin:/usr/bin:/bin'}
    env.update({'BLOG_ROOT': str(root), 'BLOG_ENV_FILE': str(root / '.env.local'),
                'HOSTNAME': '127.0.0.1', 'PORT': str(port)})
    fields = {'name': name, 'cwd': str(root), 'script': str(root / 'scripts/start-standalone.mjs'),
              'interpreter': str(node_dir / 'bin/node'), 'exec_mode': 'fork', 'instances': 1,
              'node_args': ['--max-semi-space-size=4', '--heap-growing-percent=20'],
              'watch': False, 'autorestart': True, 'restart_delay': 3000, 'kill_timeout': 15000,
              'env': env}
    return 'module.exports = { apps: [{\n' + ''.join(f'  {k}: {json.dumps(v)},\n' for k, v in fields.items()) + '}] };\n'


def nginx_config(domain, port, acme, certificate=False, *, wait_https=False):
    proxy = f'''    client_max_body_size 1024m;
    location / {{
        proxy_pass http://127.0.0.1:{port};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 300s;
    }}
    location ~ /\\. {{ deny all; }}
'''
    http = f'''# Managed by Yezi installer. Source files are never a public document root.
server {{
    listen 80;
    server_name {domain};
    location ^~ /.well-known/acme-challenge/ {{ root {acme}; }}
'''
    if not certificate:
        return http + ('    location / { return 503; }\n' if wait_https else proxy) + '}\n'
    return http + f'''    location / {{ return 301 https://{domain}$request_uri; }}
}}
server {{
    listen 443 ssl;
    server_name {domain};
    ssl_certificate /etc/letsencrypt/live/{domain}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{domain}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
''' + proxy + '}\n'


def apply_nginx_config(nginx, conf, content, *, start=False, verify=None):
    previous = conf.read_text() if conf.exists() else None
    atomic_write(conf, content, 0o644)
    reloading = False
    try:
        run([nginx, '-t'])
        if start:
            run(['systemctl', 'enable', '--now', 'nginx'])
        reloading = True
        run([nginx, '-s', 'reload'])
        if verify is not None:
            verify()
    except (InstallError, OSError, subprocess.TimeoutExpired):
        if previous is None:
            conf.unlink()
        else:
            atomic_write(conf, previous, 0o644)
        if reloading:
            try:
                run([nginx, '-s', 'reload'])
            except (InstallError, OSError, subprocess.TimeoutExpired) as rollback_error:
                print('恢复 Nginx 配置后重载失败：' + str(rollback_error), file=sys.stderr, flush=True)
        raise


def check_domain_dns(domain):
    try:
        socket.getaddrinfo(domain, 80, type=socket.SOCK_STREAM)
    except socket.gaierror as error:
        raise HttpsWait(20) from error


def certbot_wait_code(output):
    output = output.lower()
    # ACME problem types take precedence over surrounding Certbot diagnostics.
    if re.search(r'ratelimited|rate limit|too many (?:certificates|requests|failed authorizations)|retry after', output):
        return 24
    if re.search(r'type:\s*caa\b|error:.*:caa\b|caa record|looking up caa', output):
        return 25
    if re.search(r'type:\s*dns\b|error:.*:dns\b|nxdomain|no valid (?:a|aaaa|ip addresses)|looking up (?:a|aaaa)\b', output):
        return 21
    if re.search(r'type:\s*connection\b|error:.*:connection\b|timeout during connect', output):
        return 22
    if re.search(r'type:\s*unauthorized\b|error:.*:unauthorized\b|invalid response from|incorrect validation certificate', output):
        return 23
    if re.search(r'httpsconnectionpool|connectionerror|readtimeout|temporary failure in name resolution', output):
        return 28
    if 'connection refused' in output:
        return 22
    return 27


def request_certificate(domain, acme, env):
    try:
        result = subprocess.run(
            ['certbot', 'certonly', '--webroot', '-w', str(acme), '-d', domain, '--cert-name', domain,
             '--non-interactive', '--agree-tos', '--register-unsafely-without-email', '--keep-until-expiring'],
            env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', timeout=180,
        )
    except subprocess.TimeoutExpired as error:
        raise HttpsWait(28) from error
    except OSError as error:
        print('无法运行 Certbot：' + str(error), file=sys.stderr, flush=True)
        raise HttpsWait(27) from error
    # Keep original Certbot details in the terminal/private panel log. The
    # panel only receives an allowlisted explanation identified by the exit code.
    if result.stdout:
        print(result.stdout, end='', flush=True)
    if result.returncode:
        raise HttpsWait(certbot_wait_code(result.stdout))


def verify_site_proxy(root, domain, https):
    scheme = 'https' if https else 'http'
    commit = run(['git', '-C', root, 'rev-parse', 'HEAD'], capture=True)
    # Reload is asynchronous. Old Nginx workers may briefly still serve the
    # waiting vhost before the new listener and certificate are active.
    for attempt in range(5):
        if attempt:
            time.sleep(1)
        response = subprocess.run(
            ['curl', '-q', '--fail', '--silent', '--show-error', '--noproxy', '*', '--max-time', '4', '--resolve',
             f'{domain}:{443 if https else 80}:127.0.0.1', f'{scheme}://{domain}/api/health/deploy'],
            text=True, stdout=subprocess.PIPE, timeout=6,
        )
        if response.returncode:
            continue
        try:
            report = json.loads(response.stdout)
        except ValueError:
            continue
        if isinstance(report, dict) and report.get('status') == 'ok' and report.get('commit') == commit:
            return
    raise InstallError('网站反向代理、证书或运行版本校验失败，请检查 Nginx 配置')


def enable_https(root, domain, port, acme, nginx, conf, env):
    try:
        check_domain_dns(domain)
    except HttpsWait as error:
        raise HttpsWait(21) from error
    request_certificate(domain, acme, env)
    try:
        hook = Path('/etc/letsencrypt/renewal-hooks/deploy/yezi-nginx.sh')
        atomic_write(hook, f'#!/bin/sh\n{nginx} -t && {nginx} -s reload\n', 0o700)
        run(['systemctl', 'enable', '--now', 'certbot.timer'])
        apply_nginx_config(nginx, conf, nginx_config(domain, port, acme, True),
                           verify=lambda: verify_site_proxy(root, domain, True))
    except (InstallError, OSError, subprocess.TimeoutExpired) as error:
        print('HTTPS 校验失败：' + str(error), file=sys.stderr, flush=True)
        raise HttpsWait(26) from error


def check_nginx_domain(binary, domain, allowed_file=None):
    if not Path(binary).exists():
        return
    result = subprocess.run([binary, '-T'], capture_output=True, text=True, timeout=30)
    if result.returncode:
        raise InstallError('已有 Nginx 配置校验失败，请先修复，安装器不会重载异常配置')
    parts = re.split(r'^# configuration file ([^\n]+):\s*$', result.stdout, flags=re.M)
    sections = [(None, parts[0])] + list(zip(parts[1::2], parts[2::2]))
    for filename, content in sections:
        if allowed_file and filename and Path(filename).resolve() == allowed_file.resolve():
            continue
        configuration = re.sub(r'#[^\n]*', '', content)
        for names in re.findall(r'\bserver_name\s+([^;]+);', configuration):
            if domain in [name.strip('\"\'').lower() for name in names.split()]:
                raise InstallError('Nginx 已配置此域名，安装器不会覆盖已有网站')


def select_node(panel):
    base = Path('/www/server/nodejs' if panel else '/opt/yezi/nodejs')
    candidates = []
    for child in base.glob('v22.*.*'):
        match = re.fullmatch(r'v(22)\.(\d+)\.(\d+)', child.name)
        if match and (child / 'bin/node').is_file() and (child / 'bin/npm').exists():
            version = tuple(map(int, match.groups()))
            if version >= (22, 23, 3):
                candidates.append((version, child))
    return max(candidates)[1] if candidates else base / NODE_VERSION


def install_node(directory, env):
    if (directory / 'bin/node').exists():
        actual = run([directory / 'bin/node', '--version'], capture=True, env=env)
        if actual != directory.name:
            raise InstallError('Node 目录与实际版本不一致')
        return
    if directory.exists():
        raise InstallError('Node 安装目录不完整，请核对后移走再重试：' + str(directory))
    arch = {'x86_64': 'x64', 'aarch64': 'arm64'}[platform.machine()]
    archive = f'node-{NODE_VERSION}-linux-{arch}.tar.xz'
    with tempfile.TemporaryDirectory(prefix='yezi-node-') as temp:
        temp = Path(temp)
        base = f'https://nodejs.org/dist/{NODE_VERSION}/'
        for name in (archive, 'SHASUMS256.txt'):
            run(['curl', '--fail', '--location', '--retry', '3', '--connect-timeout', '20', '--max-time', '900', base + name, '-o', temp / name])
        checksums = dict(line.split()[::-1] for line in (temp / 'SHASUMS256.txt').read_text().splitlines() if line.strip())
        if hashlib.sha256((temp / archive).read_bytes()).hexdigest() != checksums.get(archive):
            raise InstallError('Node 下载校验失败')
        run(['tar', '-xJf', temp / archive, '-C', temp])
        directory.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(temp / archive[:-7]), directory)


def native_release_tag(value):
    if not isinstance(value, str) or not re.fullmatch(r'native-[0-9a-f]{40}', value):
        raise InstallError('暂无已通过检查的原生发布包；请稍后重试或显式使用 --build-from-source')
    return value


def latest_native_release(env):
    if not shutil.which('curl', path=env['PATH']):
        raise InstallError('缺少 curl，请用 scripts/install.sh 启动安装')
    try:
        body = run(['curl', '--fail', '--silent', '--show-error', '--connect-timeout', '15',
                    '--max-time', '45', '--max-filesize', '1048576', LATEST_RELEASE],
                   env=env, capture=True, timeout=50)
    except InstallError as error:
        raise InstallError('无法获取 GitHub 原生发布包；请检查网络，等待构建完成后重试，或显式使用 --build-from-source') from error
    try:
        tag = json.loads(body).get('tag_name')
    except (ValueError, AttributeError) as error:
        raise InstallError('GitHub 发布信息格式不正确，请稍后重试') from error
    return native_release_tag(tag)


def artifact_name():
    arch = {'x86_64': 'x64', 'aarch64': 'arm64'}.get(platform.machine())
    if platform.system() != 'Linux' or not arch:
        raise InstallError('原生发布包仅支持 Linux x86_64 / arm64')
    return f'yezi-blog-linux-{arch}.tar.gz', arch


def install_native_artifact(root, tag, node_dir, env):
    name, arch = artifact_name()
    tag = native_release_tag(tag)
    commit = tag.removeprefix('native-')
    with tempfile.TemporaryDirectory(prefix='.yezi-package-', dir=root.parent) as temporary:
        staging = Path(temporary)
        archive = staging / name
        checksums = staging / 'SHA256SUMS'
        for file, limit in ((checksums, 16384), (archive, 1024**3)):
            run(['curl', '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
                 '--proto-redir', '=https', '--retry', '3', '--connect-timeout', '20',
                 '--max-time', '600', '--max-filesize', str(limit),
                 f'{GITHUB_RELEASES}/{tag}/{file.name}', '--output', file], env=env)
        expected = re.findall(r'^([0-9a-f]{64})  ' + re.escape(name) + r'$', checksums.read_text(), re.M)
        digest = hashlib.sha256()
        with archive.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        if expected != [digest.hexdigest()]:
            raise InstallError('原生发布包 SHA-256 校验失败')
        run(['tar', '--no-same-owner', '--no-same-permissions', '-xzf', archive, '-C', staging], env=env)
        manifest = json.loads((staging / '.next/native-install.json').read_text())
        abi = run([node_dir / 'bin/node', '-p', 'process.versions.modules'], capture=True, env=env)
        if manifest != {'commit': commit, 'arch': arch, 'abi': abi}:
            raise InstallError('原生发布包与目标提交、处理器或 Node ABI 不匹配')
        run([node_dir / 'bin/node', '-e',
             'const db = require("better-sqlite3")(":memory:"); db.exec("CREATE VIRTUAL TABLE probe USING fts5(body)"); db.close(); require("sharp");'],
            cwd=staging, env=env)
        for directory in ('.next', 'node_modules'):
            target = root / directory
            if target.exists():
                # Only called for an installer-owned, unfinished installation.
                shutil.rmtree(target)
            (staging / directory).rename(target)


def panel_call(action, spec):
    python = PANEL / 'pyenv/bin/python3'
    panel_env = command_environment(PANEL.parent / 'nodejs' / spec.get('version', NODE_VERSION))
    result = subprocess.run([str(python), str(Path(__file__).with_name('panel.py')), action],
                            input=json.dumps(spec), capture_output=True, text=True, timeout=180,
                            env=panel_env)
    for line in reversed(result.stdout.splitlines()):
        if line.startswith('YEZI_ERROR='):
            raise InstallError(line.split('=', 1)[1])
        if line.startswith('YEZI_RESULT=') and result.returncode == 0:
            return json.loads(line.split('=', 1)[1])
    raise InstallError('宝塔/aaPanel 接口不兼容，请更新面板 Node 项目组件后重试')


def pm2_apps(node_dir, env):
    if not Path('/root/.pm2/pm2.pid').exists():
        return []
    pm2 = node_dir / 'bin/pm2'
    if not pm2.exists():
        raise InstallError('已有 root PM2，但所选 Node 下未安装 PM2。请先在面板统一运行环境')
    raw = run([pm2, 'jlist'], env=env, capture=True, timeout=30)
    try:
        return json.loads(raw)
    except ValueError:
        raise InstallError('PM2 客户端与守护进程可能版本不同，请先在面板统一版本')


def check_services(apps, root, resume):
    for app in apps:
        if app.get('name') != APP_NAME:
            continue
        if not resume or app.get('pm2_env', {}).get('pm_cwd') != str(root):
            raise InstallError('同名 PM2 项目已存在，安装器不会停止或覆盖：' + app['name'])


def check_ports(ports, apps):
    # Ownership is checked by cwd and PID, not by a claimed environment variable.
    allowed = {str(app['pid']) for app in apps if app.get('name') == APP_NAME and app.get('pid')}
    if not shutil.which('ss'):
        for port in ports:
            with socket.socket() as listener:
                try:
                    listener.bind(('0.0.0.0', port))
                except OSError:
                    raise InstallError(f'端口 {port} 已占用；需要 iproute2 来验证进程归属')
        return
    listeners = run(['ss', '-lntp'], capture=True)
    for port in ports:
        for line in listeners.splitlines()[1:]:
            fields = line.split()
            if len(fields) > 3 and fields[3].rsplit(':', 1)[-1] == str(port):
                pids = set(re.findall(r'pid=(\d+)', line))
                if not pids or not pids.issubset(allowed):
                    raise InstallError(f'端口 {port} 已被其他服务占用，请指定其他端口')


def health(port, suffix='/', attempts=40):
    local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(attempts):
        try:
            with local_http.open(f'http://127.0.0.1:{port}{suffix}', timeout=4) as response:
                if response.status == 200:
                    if suffix == '/api/health/deploy' and json.load(response).get('status') != 'ok':
                        continue
                    return
        except (OSError, ValueError, urllib.error.URLError):
            pass
        time.sleep(2)
    raise InstallError(f'端口 {port} 健康检查未通过；请检查对应 PM2 日志后重试')


def preflight_os():
    if os.geteuid() != 0 or sys.platform != 'linux':
        raise InstallError('请在 Linux 服务器以 root 或 sudo 执行')
    values = dict(line.split('=', 1) for line in Path('/etc/os-release').read_text().splitlines() if '=' in line)
    distro, version = values.get('ID', '').strip('"'), values.get('VERSION_ID', '').strip('"')
    if not ((distro == 'debian' and int(version.split('.')[0]) >= 11) or (distro == 'ubuntu' and float(version) >= 22.04)):
        raise InstallError('目前支持 Debian 11+ / Ubuntu 22.04+；不会自动升级操作系统')
    if platform.machine() not in ('x86_64', 'aarch64'):
        raise InstallError('目前支持 x86_64 / arm64')
    if not Path('/run/systemd/system').exists():
        raise InstallError('需要 systemd 以配置开机启动')


def check_install_resources(root, from_source):
    if shutil.disk_usage(parent_existing(root)).free < 6 * 1024**3:
        raise InstallError('可用硬盘不足 6 GiB，请先释放空间')
    memory = dict(re.findall(r'^(MemTotal|SwapTotal):\s+(\d+)', Path('/proc/meminfo').read_text(), re.M))
    required_mib = 2048 if from_source else 1024
    if sum(map(int, memory.values())) < required_mib * 1024:
        raise InstallError(f'内存与 swap 合计需要至少 {required_mib} MiB')


def prompt(question, default=''):
    try:
        with open('/dev/tty', 'r+') as tty:
            tty.write(question + (f' [{default}]' if default else '') + ': ')
            tty.flush()
            return tty.readline().strip() or default
    except OSError:
        raise InstallError('非交互执行需要 --domain 和 --yes')


def show_login_password(root):
    # Show the generated password only on the administrator's terminal, not in
    # redirected build logs. The private env file remains the recovery source.
    password = next((line.partition('=')[2] for line in (root / '.env.local').read_text().splitlines()
                     if line.startswith('ADMIN_PASSWORD=')), '')
    try:
        with open('/dev/tty', 'w') as tty:
            tty.write('\n初始后台密码：' + password + '\n请保存此密码。\n')
    except OSError:
        pass


def parser():
    result = argparse.ArgumentParser(description='全新安装叶子博客 + QQ 音乐，自动识别宝塔/aaPanel')
    result.add_argument('--domain', help='例如 yezi.me；提前将 DNS 解析到本机')
    result.add_argument('--dir', help='博客目录，默认 /www/wwwroot/<域名>')
    result.add_argument('--music-dir', help=argparse.SUPPRESS)
    result.add_argument('--port', type=int, default=3030)
    result.add_argument('--music-port', type=int, help=argparse.SUPPRESS)
    result.add_argument('--https', action='store_true', help='自动使用 Let’s Encrypt 签发证书；要求公网 DNS 和 80/443 可达')
    result.add_argument('--accept-acme-terms', action='store_true', help='同意 https://letsencrypt.org/repository/ 服务条款')
    result.add_argument('--build-from-source', action='store_true', help='显式使用兼容的本机编译路径')
    result.add_argument('--yes', action='store_true', help='接受安装计划，自动生成后台密码')
    result.add_argument('--check', action='store_true', help='只检查安装条件，不修改系统')
    result.add_argument('--source', type=Path, default=Path(__file__).resolve().parents[2], help=argparse.SUPPRESS)
    return result


def install(args):
    preflight_os()
    domain = domain_name(args.domain or prompt('网站域名（例如 yezi.me）'))
    root = safe_directory(args.dir or '/www/wwwroot/' + domain)
    if not 1024 <= args.port <= 65535:
        raise InstallError('博客端口必须在 1024–65535 之间')
    state = read_receipt(root, domain, args.port, args.https)
    panel = PANEL.is_dir()
    if state and state.get('panel', panel) != panel:
        raise InstallError('面板环境与上次安装不一致，请先核对服务器环境')
    node_dir = Path(state['node']) if state else select_node(panel)
    env = command_environment(node_dir)
    from_source = args.build_from_source if not state else not state.get('native_release')
    if state and state['format'] == 3 and from_source != args.build_from_source:
        raise InstallError('请使用原来的安装模式重试')
    apps = pm2_apps(node_dir, env)
    check_services(apps, root, state is not None)
    check_ports((args.port,), apps)
    if panel:
        info = panel_call('probe', {'domain': domain})
        for project in info['projects']:
            if not state or project['path'] != str(root):
                raise InstallError('面板中已存在同名项目，安装已停止')
        if info['domain_used']:
            owner = info.get('domain_owner') or {}
            if not state or owner.get('name') != APP_NAME or owner.get('path') != str(root):
                raise InstallError('面板中已绑定此域名，请使用未绑定的域名安装，避免覆盖已有网站')
        if not Path('/www/server/nginx/sbin/nginx').is_file():
            raise InstallError('请先在宝塔/aaPanel 软件商店安装 Nginx，再执行同一命令')
    nginx = '/www/server/nginx/sbin/nginx' if panel else '/usr/sbin/nginx'
    conf = PANEL / 'vhost/nginx/node_yezi-blog.conf' if panel else LINUX_NGINX_CONFIG
    if conf.exists() and not state:
        raise InstallError('已有网站配置文件，安装器不会覆盖：' + str(conf))
    check_nginx_domain(nginx, domain, conf if state else None)
    if not state:
        existing_unit = subprocess.run(['systemctl', 'cat', 'pm2-root'], capture_output=True, text=True)
        if existing_unit.returncode == 0 and (str(node_dir) not in existing_unit.stdout or 'PM2_HOME=/root/.pm2' not in existing_unit.stdout):
            raise InstallError('已有 PM2 开机服务使用其他 Node/PM2_HOME，请先统一运行环境')
        if apps and panel and Path('/usr/bin/node').resolve() != node_dir / 'bin/node':
            raise InstallError('已有 PM2 应用与所选面板默认 Node 不一致，请先统一运行环境')
    runtime_prepared = state and (state.get('complete') or any(
        name in state['steps'] for name in ('构建博客', '下载并校验博客发布包')
    ))
    if not runtime_prepared:
        check_install_resources(root, from_source)
    https_marker = root / HTTPS_MARKER
    if state and state.get('complete'):
        health(args.port, '/api/health/deploy', attempts=3)
        if args.https and https_marker.is_file():
            # A process may have stopped after committing the receipt and
            # before opening the administrator endpoints.
            try:
                verify_site_proxy(root, domain, True)
            except (InstallError, OSError, subprocess.TimeoutExpired) as error:
                print('HTTPS 校验失败：' + str(error), file=sys.stderr, flush=True)
                raise HttpsWait(26) from error
            https_marker.unlink(missing_ok=True)
        scheme = 'https' if args.https else 'http'
        print(f'已安装且博客服务正常：{scheme}://{domain}/admin。版本更新请使用后台「同步 GitHub」。')
        if (root / SETUP_MARKER).is_file():
            print(f'首次初始化：{scheme}://{domain}/admin/setup')
            show_login_password(root)
        return
    if args.https and (not state or args.check):
        print('\n[安装] DNS 检查', flush=True)
        check_domain_dns(domain)
    method = '本机安装依赖并构建博客' if from_source else '下载并验证 GitHub 原生预构建包'
    print(f'安装计划：{"宝塔/aaPanel" if panel else "普通 Linux"}，Node {node_dir.name}，PM2 /root/.pm2\n'
          f'博客：{root} → 127.0.0.1:{args.port}，HTTPS：{args.https}\n'
          f'{method}，配置 Nginx 与开机启动。')
    if args.check:
        print('预检查通过；没有修改系统。')
        return
    if not args.yes and prompt('开始安装？输入 yes', 'no') != 'yes':
        raise InstallError('已取消')
    if args.https and not args.accept_acme_terms:
        if args.yes or prompt('同意 Let’s Encrypt 服务条款 https://letsencrypt.org/repository/ ？输入 yes', 'no') != 'yes':
            raise InstallError('HTTPS 安装需要同意 ACME 服务条款；可用 --accept-acme-terms')
    if not state:
        release = None if from_source else latest_native_release(env)
        state = {'format': 3, 'root': str(root), 'domain': domain, 'port': args.port,
                 'https': args.https, 'node': str(node_dir), 'panel': panel, 'steps': [],
                 'native_release': release}
        # Clone to a sibling first; an interrupted clone never becomes an owned website.
        root.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.yezi-clone-', dir=root.parent) as temp:
            checkout = Path(temp) / 'source'
            if release:
                run(['git', 'clone', '--depth', '1', '--branch', release, REPOSITORY, checkout])
                actual = run(['git', '-C', checkout, 'rev-parse', 'HEAD'], capture=True)
                if actual != release.removeprefix('native-'):
                    raise InstallError('发布标签与源码提交不一致')
            else:
                run(['git', 'clone', '--no-local', args.source, checkout])
            run(['git', '-C', checkout, 'checkout', '-B', 'main'])
            run(['git', '-C', checkout, 'remote', 'set-url', 'origin', REPOSITORY])
            run(['git', '-C', checkout, 'config', 'remote.origin.fetch',
                 '+refs/heads/main:refs/remotes/origin/main'])
            run(['git', '-C', checkout, 'update-ref', 'refs/remotes/origin/main', 'HEAD'])
            run(['git', '-C', checkout, 'branch', '--set-upstream-to=origin/main', 'main'])
            atomic_write(checkout / RECEIPT, json.dumps(state))
            atomic_write(checkout / SETUP_MARKER, 'pending\n')
            if root.exists():
                root.rmdir()  # Only an empty directory passed preflight.
            checkout.rename(root)
        atomic_write(root / '.git/info/exclude', (root / '.git/info/exclude').read_text() + '\n' + RECEIPT + '\n' + ECOSYSTEM + '\n')
    if args.https:
        # Panel registration can briefly generate its own HTTP vhost. The
        # application also keeps admin endpoints closed until TLS is verified.
        atomic_write(https_marker, 'pending\n')
    def step(name, task, always=False):
        if always or name not in state['steps']:
            print(f'\n[安装] {name}', flush=True)
            task()
            if name not in state['steps']:
                state['steps'].append(name)
            atomic_write(root / RECEIPT, json.dumps(state))
    packages = ['curl', 'git', 'ca-certificates', 'xz-utils', 'python3', 'iproute2', 'libstdc++6']
    if from_source:
        packages += ['build-essential', 'pkg-config']
    if not panel:
        packages.append('nginx')
    if args.https:
        packages.append('certbot')
    step('系统组件', lambda: (run(['apt-get', 'update'], env=env), run(['apt-get', 'install', '-y', '--no-install-recommends'] + packages, env=env)))
    step('Node', lambda: install_node(node_dir, env))
    def prepare_pm2():
        if not (node_dir / 'bin/pm2').exists():
            run([node_dir / 'bin/npm', 'install', '--global', f'pm2@{PM2_VERSION}'], env=env)
        # Detect mismatch before issuing mutating PM2 commands.
        pm2_apps(node_dir, env)
    step('PM2', prepare_pm2)
    if panel:
        step('面板默认 Node', lambda: panel_call('default', {'version': node_dir.name, 'node': str(node_dir / 'bin/node')}))
    def configure():
        if not (root / '.env.local').exists():
            atomic_write(root / '.env.local', environment_file(root, domain, args.port, node_dir, args.https, native=not from_source))
        (root / 'data').mkdir(mode=0o700, exist_ok=True)
        atomic_write(root / ECOSYSTEM, ecosystem(APP_NAME, root, node_dir, args.port))
    step('网站配置', configure)
    if from_source:
        step('博客依赖', lambda: run([node_dir / 'bin/npm', 'ci', '--no-audit', '--no-fund'], cwd=root, env=env))
        step('构建博客', lambda: run([node_dir / 'bin/npm', 'run', 'build'], cwd=root, env=env))
    else:
        step('下载并校验博客发布包', lambda: install_native_artifact(root, state['native_release'], node_dir, env))
    def start():
        running = {app['name'] for app in pm2_apps(node_dir, env)
                   if app.get('pid') and app.get('pm2_env', {}).get('status') == 'online'}
        if panel:
            panel_call('register', {'name': APP_NAME, 'root': str(root), 'port': args.port, 'version': node_dir.name,
                                    'config': str(root / ECOSYSTEM), 'domains': [domain]})
        if APP_NAME not in running:
            run([node_dir / 'bin/pm2', 'start', root / ECOSYSTEM], env=env)
        health(args.port, '/api/health/deploy')
        commit = run(['git', '-C', root, 'rev-parse', 'HEAD'], capture=True)
        atomic_write(root / 'data/deploy-commit', commit + '\n')
    step('启动服务', start, always=True)
    def proxy():
        ACME_ROOT.mkdir(mode=0o755, parents=True, exist_ok=True)
        pending_config = nginx_config(domain, args.port, ACME_ROOT, wait_https=args.https)
        if '域名反向代理' in state['steps'] and conf.is_file() and conf.read_text() == pending_config:
            return
        apply_nginx_config(nginx, conf, pending_config, start=True)
    # Refresh an old/incomplete install's HTTP vhost before any ACME attempt.
    step('域名反向代理', proxy, always=args.https)
    def startup():
        run([node_dir / 'bin/pm2', 'save'], env=env)
        # PM2's root unit may manage other projects too. Never replace an existing unit.
        existing = subprocess.run(['systemctl', 'cat', 'pm2-root'], capture_output=True, text=True)
        if existing.returncode:
            run([node_dir / 'bin/pm2', 'startup', 'systemd', '-u', 'root', '--hp', '/root'], env=env)
        elif str(node_dir) not in existing.stdout or 'PM2_HOME=/root/.pm2' not in existing.stdout:
            raise InstallError('已有 PM2 开机服务使用其他 Node/PM2_HOME，请统一后重复安装命令')
        run(['systemctl', 'enable', 'pm2-root'])
    step('开机启动', startup)
    health(args.port, '/api/health/deploy')
    if panel and not all(panel_call('status', {}).values()):
        raise InstallError('服务已运行，但面板状态校验未通过，请检查面板 PM2 版本')
    if args.https:
        step('HTTPS 证书', lambda: enable_https(root, domain, args.port, ACME_ROOT, nginx, conf, env), always=True)
    else:
        verify_site_proxy(root, domain, False)
    scheme = 'https' if args.https else 'http'
    state['complete'] = True
    atomic_write(root / RECEIPT, json.dumps(state))
    if args.https:
        https_marker.unlink(missing_ok=True)
    print(f'\n安装完成：{scheme}://{domain}/admin/setup\n登录后选择创建站点或恢复备份。\n初始管理员密码在 {root}/.env.local 的 ADMIN_PASSWORD。\n面板项目：yezi-blog（含 QQ 音乐）。')
    show_login_password(root)
    if not args.https:
        print('当前使用 HTTP；正式使用前请在面板配置 HTTPS，并更新网站地址、SESSION_COOKIE_SECURE=true、DEPLOY_DIRECT_HTTP=false 后重启博客。')


def main():
    args = parser().parse_args()
    # Host-wide lock prevents two installs from passing the same empty-directory check.
    preflight_os()
    with open('/run/lock/yezi-install.lock', 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise InstallError('另一个安装器正在运行')
        install(args)


if __name__ == '__main__':
    try:
        main()
    except HttpsWait as error:
        print('\n安装暂停：' + str(error), file=sys.stderr, flush=True)
        sys.exit(error.exit_code)
    except (InstallError, subprocess.TimeoutExpired) as error:
        print('\n安装未完成：' + str(error), file=sys.stderr)
        sys.exit(1)
