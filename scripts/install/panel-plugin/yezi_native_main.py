"""BaoTa/aaPanel plugin for the native installer. Runs on the host as root."""
import fcntl
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
from tempfile import NamedTemporaryFile

PLUGIN = Path(__file__).resolve().parent
STATE = Path('/var/lib/yezi-panel-installer')
SESSION_KEY = 'yezi_native_installer_nonce'
PHASES = {
    'DNS 检查', '系统组件', 'Node', 'PM2', '面板默认 Node', '网站配置', '下载并校验博客发布包',
    '启动服务', '域名反向代理', 'HTTPS 证书', '开机启动',
}


def install_spec(domain, port, https):
    if not isinstance(domain, str) or not isinstance(port, str) or not isinstance(https, str):
        raise ValueError('请填写域名、端口和 HTTPS 选项')
    domain = domain.strip().lower()
    if len(domain) > 253 or '.' not in domain or not all(
        re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in domain.split('.')
    ):
        raise ValueError('请输入纯域名，例如 blog.example.com')
    if not re.fullmatch(r'[0-9]{4,5}', port) or not 1024 <= int(port) <= 65535:
        raise ValueError('博客端口须在 1024–65535 之间')
    if https not in ('0', '1'):
        raise ValueError('请选择 HTTPS 配置')
    return {'domain': domain, 'port': int(port), 'https': https == '1'}


def open_lock():
    STATE.mkdir(mode=0o700, exist_ok=True)
    info = STATE.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o077:
        raise OSError('Panel installer state must be a root-only directory')
    lock = os.open(STATE / 'install.lock', os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(lock)
        raise
    return os.fdopen(lock, 'r+b')


def read_state():
    try:
        return json.loads((STATE / 'state.json').read_text())
    except FileNotFoundError:
        return {'status': 'idle'}


def write_state(state):
    with NamedTemporaryFile(mode='w', dir=STATE, delete=False) as stream:
        json.dump(state, stream)
        temporary = Path(stream.name)
    try:
        temporary.replace(STATE / 'state.json')
    finally:
        if temporary.exists():
            temporary.unlink()


def root_for(spec):
    return Path('/www/wwwroot') / spec['domain']


def initial_password(spec):
    root = root_for(spec)
    if root.resolve() != root:
        raise OSError('Unexpected install path')
    receipt = root / '.yezi-install.json'
    config = root / '.env.local'
    for entry in (receipt, config):
        info = entry.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o077:
            raise OSError('Unexpected install file permissions')
    record = json.loads(receipt.read_text())
    if not record.get('complete') or record.get('root') != str(root) or any(
        record.get(key) != value for key, value in spec.items()
    ):
        raise ValueError('安装记录与当前任务不符')
    if (root / '.yezi-https-pending').exists():
        raise ValueError('HTTPS 检查通过后可查看初始密码')
    if not (root / '.yezi-setup-pending').is_file():
        raise ValueError('站点已完成初始化，请使用已保存的后台密码')
    for line in config.read_text().splitlines():
        if line.startswith('ADMIN_PASSWORD='):
            password = line.split('=', 1)[1]
            if re.fullmatch(r'[A-Za-z0-9_-]{32}', password):
                return password
    raise ValueError('初始密码不可用，请在服务器上核对环境文件')


def public_progress():
    try:
        with (STATE / 'install.log').open('rb') as stream:
            stream.seek(max(0, stream.seek(0, os.SEEK_END) - 65536))
            output = stream.read().decode('utf-8', errors='replace')
    except FileNotFoundError:
        return ''
    matches = [line[5:] for line in output.splitlines() if line.startswith('[安装] ') and line[5:] in PHASES]
    return matches[-1] if matches else ''


def authorized(get=None):
    from BTPanel import session
    if session.get('login') is not True:
        return None
    if get is not None:
        provided = getattr(get, 'nonce', '')
        expected = session.get(SESSION_KEY, '')
        if not expected or not isinstance(provided, str) or not hmac.compare_digest(expected, provided):
            return None
    return session


def result(ok, message):
    return {'status': ok, 'msg': message}


class yezi_native_main:
    def get_install_status(self, get):
        session = authorized()
        if session is None:
            return result(False, '请重新登录面板')
        if SESSION_KEY not in session:
            session[SESSION_KEY] = secrets.token_hex(32)
        try:
            with open_lock():
                state = read_state()
                if state['status'] == 'running':
                    state['status'] = 'interrupted'
                    write_state(state)
        except BlockingIOError:
            state = read_state()
        except (OSError, ValueError):
            return result(False, '无法读取安装器状态，请检查面板权限')
        return {'status': True, 'state': state, 'nonce': session[SESSION_KEY], 'phase': public_progress()}

    def start_install(self, get):
        if authorized(get) is None:
            return result(False, '请重新打开插件并登录面板')
        try:
            spec = install_spec(getattr(get, 'domain', ''), getattr(get, 'port', ''), getattr(get, 'https', ''))
            with open_lock() as lock:
                existing = read_state()
                if existing['status'] == 'complete':
                    return result(False, '此服务器上的叶子博客已安装')
                if 'spec' in existing and existing['spec'] != spec and root_for(existing['spec']).exists():
                    return result(False, '请使用原域名、端口和 HTTPS 选项继续之前的安装')
                state = {'status': 'running', 'spec': spec}
                write_state(state)
                fd = lock.fileno()
                with (STATE / 'install.log').open('wb') as log:
                    worker = subprocess.Popen(
                        ['/usr/bin/python3', str(PLUGIN / 'yezi_native_main.py'), str(fd), json.dumps(spec)],
                        stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, cwd='/',
                        start_new_session=True, pass_fds=(fd,),
                    )
                    # Reap the worker even if the panel stays open for weeks.
                    from threading import Thread
                    Thread(target=worker.wait, daemon=True).start()
            return result(True, '安装已开始')
        except BlockingIOError:
            return result(False, '安装正在运行')
        except ValueError as error:
            return result(False, str(error))
        except OSError:
            return result(False, '无法启动安装，请检查面板和服务器权限')

    def reveal_initial_password(self, get):
        if authorized(get) is None:
            return result(False, '请重新打开插件并登录面板')
        try:
            state = read_state()
            if state['status'] != 'complete':
                return result(False, '安装完成后可查看初始密码')
            return {'status': True, 'password': initial_password(state['spec'])}
        except ValueError as error:
            return result(False, str(error))
        except OSError:
            return result(False, '无法读取初始密码，请在服务器上核对环境文件')


def run_installer(lock_fd, spec):
    # Keep the inherited flock until the log and state have been finalized.
    with os.fdopen(lock_fd, 'r+b'):
        args = ['/bin/bash', str(PLUGIN / 'bootstrap.sh'), '--domain', spec['domain'],
                '--port', str(spec['port']), '--yes']
        if spec['https']:
            args += ['--https', '--accept-acme-terms']
        env = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
               'HOME': '/root', 'LANG': 'C.UTF-8'}
        try:
            code = subprocess.run(args, env=env, stdin=subprocess.DEVNULL).returncode
        except OSError:
            code = 1
        reasons = json.loads((PLUGIN / 'https-wait.json').read_text(encoding='utf-8'))
        outcome = reasons.get(str(code), {'status': 'complete' if code == 0 else 'failed'})
        write_state({**outcome, 'spec': spec})


if __name__ == '__main__':
    run_installer(int(sys.argv[1]), json.loads(sys.argv[2]))
