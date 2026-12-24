"""Run with python3 -m unittest discover -s tests -p install_test.py."""
import hashlib
import importlib.util
import json
import os
import sys
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from contextlib import ExitStack, redirect_stdout, redirect_stderr
from io import BytesIO, StringIO
from unittest.mock import patch
from types import SimpleNamespace

SPEC = importlib.util.spec_from_file_location('yezi_install', Path(__file__).resolve().parents[1] / 'scripts/install/install.py')
install = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(install)
PANEL_SPEC = importlib.util.spec_from_file_location('yezi_panel', Path(__file__).resolve().parents[1] / 'scripts/install/panel.py')
panel = importlib.util.module_from_spec(PANEL_SPEC)
PANEL_SPEC.loader.exec_module(panel)
PLUGIN_SPEC = importlib.util.spec_from_file_location(
    'yezi_native_main', Path(__file__).resolve().parents[1] / 'scripts/install/panel-plugin/yezi_native_main.py')
plugin = importlib.util.module_from_spec(PLUGIN_SPEC)
PLUGIN_SPEC.loader.exec_module(plugin)



class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name).resolve()
        self.root = self.base / 'blog'
        self.music = self.base / 'music'

    def receipt(self):
        self.root.mkdir()
        state = {'format': 2, 'root': str(self.root), 'domain': 'test.example',
                 'port': 3030, 'https': False, 'steps': []}
        install.atomic_write(self.root / install.RECEIPT, json.dumps(state))
        return state

    def read(self):
        return install.read_receipt(self.root, 'test.example', 3030, False)

    def test_domain_and_path_cannot_inject_panel_shell_or_nginx(self):
        for value in ('example.com;id', 'example.com\nroot /;', 'https://example.com', '../x', 'a.*.com', 'a_1.com', 'a..com'):
            with self.subTest(value=value), self.assertRaises(install.InstallError):
                install.domain_name(value)
        self.assertEqual(install.domain_name('Blog.Example.com'), 'blog.example.com')
        for value in ('/www/a b/c', '/www/../etc', '/etc', '/tmp/x/$(id)'):
            with self.subTest(value=value), self.assertRaises(install.InstallError):
                install.safe_directory(value)
        target = self.base / 'link'
        target.symlink_to(self.base, target_is_directory=True)
        with self.assertRaises(install.InstallError):
            install.safe_directory(str(target / 'site'))

    def test_refuses_any_existing_content_without_receipt(self):
        self.root.mkdir()
        (self.root / '.env.local').write_text('do-not-overwrite')
        with self.assertRaises(install.InstallError):
            self.read()
        self.assertEqual((self.root / '.env.local').read_text(), 'do-not-overwrite')

    def test_resume_requires_matching_parameters(self):
        self.receipt()
        self.assertIsNotNone(self.read())
        with self.assertRaises(install.InstallError):
            install.read_receipt(self.root, 'other.example', 3030, False)
        self.music.mkdir()
        (self.music / 'existing.js').touch()
        self.assertIsNotNone(self.read())

    def test_legacy_receipt_uses_original_installer_for_incomplete_install(self):
        state = self.receipt()
        state['format'] = 1
        (self.root / install.RECEIPT).write_text(json.dumps(state))
        with self.assertRaises(install.InstallError):
            self.read()
        state['complete'] = True
        (self.root / install.RECEIPT).write_text(json.dumps(state))
        self.assertEqual(self.read(), state)

    def test_native_package_checks_checksum_arch_and_commit_before_promotion(self):
        self.root.mkdir()
        source = self.base / 'source'
        (source / '.next').mkdir(parents=True)
        (source / 'node_modules').mkdir()
        manifest = source / '.next/native-install.json'
        archive = self.base / 'yezi-blog-linux-x64.tar.gz'
        sums = self.base / 'SHA256SUMS'
        commit = 'a' * 40
        probe = []

        def pack(checksum, arch):
            manifest.write_text(json.dumps({'commit': commit, 'arch': arch, 'abi': '127'}))
            with tarfile.open(archive, 'w:gz') as bundle:
                for directory in ('.next', 'node_modules'):
                    bundle.add(source / directory, arcname=directory)
            digest = hashlib.sha256(archive.read_bytes()).hexdigest()
            sums.write_text((digest if checksum else '0' * 64) + f'  {archive.name}\n')

        def run(args, **options):
            if args[0] == 'curl':
                self.assertIn(f'/native-{commit}/', args[-3])
                shutil.copyfile(self.base / Path(args[-3]).name, args[-1])
            elif args[0] == 'tar':
                subprocess.run(args, check=True)
            elif args[1] == '-p':
                return '127'
            elif args[1] == '-e':
                probe.append(options['cwd'])
            else:
                self.fail(args)
            return ''

        with patch.object(install, 'artifact_name', return_value=(archive.name, 'x64')), patch.object(install, 'run', side_effect=run):
            for checksum, arch, error in ((False, 'x64', 'SHA-256'), (True, 'arm64', 'ABI 不匹配')):
                pack(checksum, arch)
                with self.assertRaisesRegex(install.InstallError, error):
                    install.install_native_artifact(self.root, 'native-' + commit, Path('/usr'), {})
                self.assertFalse((self.root / '.next').exists())
                self.assertFalse(probe)
            pack(True, 'x64')
            install.install_native_artifact(self.root, 'native-' + commit, Path('/usr'), {})
            self.assertEqual(len(probe), 1)
            self.assertTrue((self.root / '.next/native-install.json').is_file())
            self.assertTrue((self.root / 'node_modules').is_dir())

    def test_panel_requires_login_and_per_session_nonce(self):
        payload = SimpleNamespace(domain='blog.example.com', port='3030', https='1', nonce='nonce')
        panel_api = plugin.yezi_native_main()
        session = {}
        with patch.dict(sys.modules, {'BTPanel': SimpleNamespace(session=session)}):
            self.assertFalse(panel_api.get_install_status(payload)['status'])
            self.assertFalse(panel_api.start_install(payload)['status'])
            session['login'] = True
            self.assertFalse(panel_api.start_install(payload)['status'])
            self.assertFalse(panel_api.reveal_initial_password(payload)['status'])
            session[plugin.SESSION_KEY] = 'nonce'
            self.assertIs(plugin.authorized(payload), session)
            self.assertEqual(plugin.install_spec(payload.domain, payload.port, payload.https),
                             {'domain': 'blog.example.com', 'port': 3030, 'https': True})
            for domain, port, https in (('https://x.example', '3030', '1'),
                                        ('x.example', '../3030', '1'), ('x.example', '3030', 'true')):
                with self.assertRaises(ValueError):
                    plugin.install_spec(domain, port, https)

    def test_private_write_and_symlink_refusal(self):
        target = self.base / '.env.local'
        install.atomic_write(target, 'secret')
        self.assertEqual(target.stat().st_mode & 0o777, 0o600)
        link = self.base / 'link'
        link.symlink_to(target)
        with self.assertRaises(install.InstallError):
            install.atomic_write(link, 'replacement')
        self.assertEqual(target.read_text(), 'secret')

    def test_unique_secrets_and_current_machine_paths(self):
        node = Path('/www/server/nodejs/v22.23.3')
        first = dict(line.split('=', 1) for line in install.environment_file(self.root, 'test.example', 3031, node, True).splitlines())
        second = dict(line.split('=', 1) for line in install.environment_file(self.root, 'test.example', 3031, node, True).splitlines())
        for key in ('ADMIN_PASSWORD', 'DATA_BACKUP_KEY', 'QQ_MUSIC_SIGNING_KEY', 'NEXT_SERVER_ACTIONS_ENCRYPTION_KEY'):
            self.assertNotEqual(first[key], second[key])
        self.assertEqual(first['BLOG_DB_PATH'], str(self.root / 'data/blog.db'))
        self.assertEqual(first['PM2_HOME'], '/root/.pm2')
        self.assertEqual(first['DEPLOY_DIRECT_HTTP'], 'false')
        self.assertEqual(first['SESSION_COOKIE_SECURE'], 'true')
        self.assertNotIn('QQ_MUSIC_API_URL', first)

    def test_ecosystem_keeps_secrets_out_of_pm2_and_binds_loopback(self):
        text = install.ecosystem('yezi-blog', self.root, Path('/opt/node'), 3030)
        self.assertIn('"HOSTNAME": "127.0.0.1"', text)
        self.assertIn('name: "yezi-blog",', text)
        self.assertNotIn('ADMIN_PASSWORD', text)
        self.assertNotIn('APNS_', text)
        self.assertIn('start-standalone.mjs', text)
        self.assertIn('node_args: ["--max-semi-space-size=4", "--heap-growing-percent=20"]', text)

    def test_proxy_never_serves_repo_and_overwrites_forwarded_headers(self):
        text = install.nginx_config('test.example', 3030, '/var/lib/yezi-acme')
        self.assertNotIn('/www/wwwroot', text)
        self.assertIn('proxy_set_header X-Forwarded-For $remote_addr;', text)
        self.assertIn('client_max_body_size 1024m', text)
        tls = install.nginx_config('test.example', 3030, '/var/lib/yezi-acme', True)
        self.assertIn('listen 443 ssl;', tls)
        self.assertIn('location ^~ /.well-known/acme-challenge/', tls)
        self.assertIn('return 301 https://test.example$request_uri;', tls)

    def test_waiting_http_vhost_only_serves_the_acme_challenge(self):
        text = install.nginx_config('test.example', 3030, '/var/lib/yezi-acme', wait_https=True)
        self.assertIn('location ^~ /.well-known/acme-challenge/', text)
        self.assertIn('location / { return 503; }', text)
        self.assertNotIn('proxy_pass', text)

    def test_dns_failure_can_be_rechecked_before_installation(self):
        with patch.object(install.socket, 'getaddrinfo', side_effect=[install.socket.gaierror(), [object()]]) as resolve:
            with self.assertRaises(install.HttpsWait) as result:
                install.check_domain_dns('test.example')
            self.assertEqual(result.exception.exit_code, 20)
            install.check_domain_dns('test.example')
        self.assertEqual(resolve.call_count, 2)

    def test_certbot_reports_actionable_errors_and_uses_existing_valid_certificate(self):
        samples = {
            'DNS problem: NXDOMAIN looking up A for test.example': 21,
            'Type: connection\nDetail: Timeout during connect (likely firewall problem)': 22,
            'Type: unauthorized\nDetail: Invalid response from the challenge URL: 404': 23,
            'too many failed authorizations recently; retry after 09:21:29 UTC': 24,
            'CAA record for test.example prevents issuance': 25,
            'Unknown error from the certificate client': 27,
            'ReadTimeout contacting the ACME directory': 28,
            "HTTPSConnectionPool(host='acme-v02.api.letsencrypt.org', port=443): Connection refused": 28,
        }
        for output, code in samples.items():
            with self.subTest(code=code), patch.object(install.subprocess, 'run', return_value=SimpleNamespace(
                returncode=1, stdout=output,
            )) as command, redirect_stdout(StringIO()) as log:
                with self.assertRaises(install.HttpsWait) as result:
                    install.request_certificate('test.example', self.base, {})
                self.assertEqual(result.exception.exit_code, code)
                self.assertIn('--keep-until-expiring', command.call_args.args[0])
                self.assertIn(output, log.getvalue())
        with patch.object(install.subprocess, 'run', side_effect=subprocess.TimeoutExpired('certbot', 180)):
            with self.assertRaises(install.HttpsWait) as result:
                install.request_certificate('test.example', self.base, {})
            self.assertEqual(result.exception.exit_code, 28)

    def test_tls_check_failure_restores_the_waiting_vhost(self):
        conf = self.base / 'site.conf'
        conf.write_text('ACME only')

        def verify():
            self.assertEqual(conf.read_text(), 'TLS')
            raise install.InstallError('TLS verification failed')

        with patch.object(install, 'run') as run:
            with self.assertRaisesRegex(install.InstallError, 'TLS verification failed'):
                install.apply_nginx_config('/usr/sbin/nginx', conf, 'TLS', verify=verify)
        self.assertEqual(conf.read_text(), 'ACME only')
        self.assertEqual([item.args[0][1:] for item in run.call_args_list], [['-t'], ['-s', 'reload'], ['-s', 'reload']])

    def test_https_check_waits_for_nginx_reload_and_verifies_certificate_and_commit(self):
        commit = 'c' * 40
        responses = [
            SimpleNamespace(returncode=60, stdout=''),
            SimpleNamespace(returncode=0, stdout=json.dumps({'status': 'ok', 'commit': 'previous'})),
            SimpleNamespace(returncode=0, stdout=json.dumps({'status': 'ok', 'commit': commit})),
        ]
        with patch.object(install, 'run', return_value=commit), patch.object(install.time, 'sleep') as sleep, patch.object(
            install.subprocess, 'run', side_effect=responses,
        ) as curl:
            install.verify_site_proxy(self.root, 'test.example', True)
        self.assertEqual(sleep.call_count, 2)
        args = curl.call_args.args[0]
        self.assertIn('test.example:443:127.0.0.1', args)
        self.assertEqual(args[1], '-q')
        self.assertNotIn('--insecure', args)

    def test_certificate_retry_reuses_runtime_and_releases_setup_only_after_success(self):
        state = self.receipt()
        state.update(format=3, https=True, node='/opt/node', native_release='native-' + 'a' * 40,
                     steps=['系统组件', 'Node', 'PM2', '网站配置'])
        install.atomic_write(self.root / install.RECEIPT, json.dumps(state))
        install.atomic_write(self.root / install.SETUP_MARKER, 'pending\n')
        env_file = self.root / '.env.local'
        env_file.write_text('ADMIN_PASSWORD=original-password\n')
        conf = self.base / 'site.conf'
        marker = self.root / install.HTTPS_MARKER
        args = install.parser().parse_args([
            '--domain', 'test.example', '--dir', str(self.root), '--https', '--accept-acme-terms', '--yes',
        ])
        attempts = []

        def certificate(*_):
            self.assertTrue(marker.is_file())
            self.assertIn('return 503', conf.read_text())
            steps = json.loads((self.root / install.RECEIPT).read_text())['steps']
            self.assertIn('开机启动', steps)
            attempts.append(True)
            if len(attempts) == 1:
                raise install.HttpsWait(22)

        with ExitStack() as stack:
            for name in ('preflight_os', 'check_services', 'check_ports', 'check_nginx_domain', 'health', 'show_login_password'):
                stack.enter_context(patch.object(install, name))
            stack.enter_context(patch.object(install, 'PANEL', self.base / 'no-panel'))
            stack.enter_context(patch.object(install, 'LINUX_NGINX_CONFIG', conf))
            stack.enter_context(patch.object(install, 'ACME_ROOT', self.base / 'acme'))
            stack.enter_context(patch.object(install, 'pm2_apps', return_value=[]))
            stack.enter_context(patch.object(install, 'run', return_value='a' * 40))
            stack.enter_context(patch.object(install.subprocess, 'run', return_value=SimpleNamespace(returncode=1)))
            stack.enter_context(patch.object(install, 'enable_https', side_effect=certificate))
            stack.enter_context(redirect_stdout(StringIO()))
            resources = stack.enter_context(patch.object(install, 'check_install_resources'))
            bundle = stack.enter_context(patch.object(install, 'install_native_artifact'))
            with self.assertRaises(install.HttpsWait):
                install.install(args)
            self.assertTrue(marker.is_file())
            self.assertFalse(json.loads((self.root / install.RECEIPT).read_text()).get('complete'))
            install.install(args)
        resources.assert_called_once()
        bundle.assert_called_once()
        self.assertFalse(marker.exists())
        self.assertTrue((self.root / install.SETUP_MARKER).exists())
        self.assertTrue(json.loads((self.root / install.RECEIPT).read_text())['complete'])
        self.assertEqual(env_file.read_text(), 'ADMIN_PASSWORD=original-password\n')

    def test_panel_maps_installer_status_without_parsing_its_private_log(self):
        spec = {'domain': 'test.example', 'port': 3030, 'https': True}
        for code, status, button in ((20, 'waiting_dns', '重新检查 DNS'),
                                     (23, 'waiting_https', '重试证书'),
                                     (0, 'complete', None), (1, 'failed', None)):
            with self.subTest(code=code), patch.object(plugin.subprocess, 'run', return_value=SimpleNamespace(
                returncode=code,
            )), patch.object(plugin, 'write_state') as write:
                fd = os.open(self.base / 'lock', os.O_CREAT | os.O_RDWR, 0o600)
                plugin.run_installer(fd, spec)
                outcome = write.call_args.args[0]
                self.assertEqual(outcome['spec'], spec)
                self.assertEqual(outcome['status'], status)
                self.assertEqual(outcome.get('retry'), button)
                self.assertEqual(bool(outcome.get('reason')), button is not None)

    def test_existing_nginx_domain_is_rejected_before_install(self):
        result = SimpleNamespace(returncode=0, stdout='server_name other.example test.example; # site')
        with patch.object(install.Path, 'exists', return_value=True), patch.object(install.subprocess, 'run', return_value=result):
            with self.assertRaises(install.InstallError):
                install.check_nginx_domain('/usr/sbin/nginx', 'test.example')
            install.check_nginx_domain('/usr/sbin/nginx', 'new.example')

    def test_resume_allows_only_its_own_nginx_file(self):
        config = self.base / 'owned.conf'
        result = SimpleNamespace(returncode=0, stdout=f'# configuration file {config}:\nserver_name test.example;\n')
        with patch.object(install.Path, 'exists', return_value=True), patch.object(install.subprocess, 'run', return_value=result):
            install.check_nginx_domain('/usr/sbin/nginx', 'test.example', config)
            result.stdout += '# configuration file /etc/nginx/other.conf:\nserver_name test.example;\n'
            with self.assertRaises(install.InstallError):
                install.check_nginx_domain('/usr/sbin/nginx', 'test.example', config)

    def test_health_rejects_successful_http_with_unhealthy_body(self):
        response = BytesIO(b'{"status":"error"}')
        response.status = 200
        with patch.object(install.urllib.request.OpenerDirector, 'open', return_value=response), patch.object(install.time, 'sleep'):
            with self.assertRaises(install.InstallError):
                install.health(3030, '/api/health/deploy', attempts=1)

    def test_process_environment_does_not_inherit_shell_credentials(self):
        with patch.dict(os.environ, {'APNS_PRIVATE_KEY': 'secret', 'BLOG_DB_PATH': '/old/blog.db', 'PM2_HOME': '/home/www/.pm2'}):
            env = install.command_environment(Path('/opt/node'))
        self.assertNotIn('APNS_PRIVATE_KEY', env)
        self.assertNotIn('BLOG_DB_PATH', env)
        self.assertEqual(env['PM2_HOME'], '/root/.pm2')

    def test_collision_never_adopts_same_named_process(self):
        apps = [{'name': 'yezi-blog', 'pid': 42, 'pm2_env': {'pm_cwd': str(self.root)}}]
        with self.assertRaises(install.InstallError):
            install.check_services(apps, self.root, False)
        install.check_services(apps, self.root, True)
        apps[0]['pm2_env']['pm_cwd'] = '/other/site'
        with self.assertRaises(install.InstallError):
            install.check_services(apps, self.root, True)

    def test_port_collision_requires_owned_pid(self):
        output = 'State Recv-Q Send-Q Local Peer Process\nLISTEN 0 511 127.0.0.1:3030 0.0.0.0:* users:(("node",pid=99,fd=1))'
        with patch.object(install.shutil, 'which', return_value='/usr/bin/ss'), patch.object(install, 'run', return_value=output):
            with self.assertRaises(install.InstallError):
                install.check_ports([3030], [])
            install.check_ports([3030], [{'name': 'yezi-blog', 'pid': 99}])

    def test_shell_help_does_not_install(self):
        result = install.run(['bash', str(Path(__file__).resolve().parents[1] / 'scripts/install.sh'), '--help'], capture=True)
        self.assertIn('宝塔/aaPanel', result)

    def test_panel_error_does_not_echo_environment_or_continue(self):
        with self.assertRaises(RuntimeError) as result:
            panel.Messages().send(json.dumps({'status': False, 'code': 2, 'msg': 'secret=not-for-logs'}))
        self.assertNotIn('not-for-logs', str(result.exception))

    def test_panel_refuses_existing_foreign_project(self):
        model = SimpleNamespace(get_project_find=lambda name: {'path': '/other/site', 'project_config': {'pm2_name': name}})
        with patch.object(panel, 'load_panel', return_value=(None, None, lambda: model, None)):
            with self.assertRaises(RuntimeError):
                panel.execute('register', {'name': 'yezi-blog', 'root': str(self.root)})

    def test_panel_retries_do_not_duplicate_owned_project(self):
        model = SimpleNamespace(get_project_find=lambda name: {'path': str(self.root), 'project_config': {'pm2_name': name}})
        with patch.object(panel, 'load_panel', return_value=(None, None, lambda: model, None)):
            self.assertEqual(panel.execute('register', {'name': 'yezi-blog', 'root': str(self.root)}), {'ok': True})


if __name__ == '__main__':
    unittest.main()
