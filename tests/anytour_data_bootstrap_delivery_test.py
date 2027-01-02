"""Offline dependency-delivery regression; no SSH, schema or supplier execution.

The real workflow copy step runs against local transport doubles. Only the
delivered TOP500 reader runs in PHP, with a synthetic in-memory SQLite database.
BOOTSTRAP_WORKFLOW can select the pre-fix workflow for defect reproduction;
PHP_TEST_COMMAND can supply a PHP executable and its extension options.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
REGISTRY = Path('app/integrations/anex-search-mapping-registry.php')
HELPER = Path('v2/data/top500-anex-priority-v1.php')
MONITOR_FILES = tuple(Path('v2/data') / name for name in (
    'price-observer-v1.php', 'top500-monthly-plan-v1.php',
    'top500-daily-collector-v1.php', 'hotel-monitor-prices-v1.php'))
STEP = 'Copy data tooling and verify installed files'
LEGACY_STEP = 'Copy data tooling and initialize schema'
SCHEMA_STEP = 'Initialize changed schema and inspect database'
SCOPE_PATH = ROOT / 'scripts/deploy/anytour_data_bootstrap_scope.py'
spec = importlib.util.spec_from_file_location('bootstrap_scope', SCOPE_PATH)
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


def copy_step(path: Path, name=None) -> str:
    """Read this literal YAML block, without executing or expanding other steps."""
    lines = path.read_text().splitlines()
    names = (name,) if name else (STEP, LEGACY_STEP)
    matches = [i for i, line in enumerate(lines) if line.strip() in ('- name: ' + item for item in names)]
    if len(matches) != 1:
        raise ValueError('expected one bootstrap copy step')
    start = matches[0]
    step_indent = len(lines[start]) - len(lines[start].lstrip())
    for i in range(start + 1, len(lines)):
        line = lines[i]
        if line.strip() and len(line) - len(line.lstrip()) <= step_indent:
            break
        if line.strip() == 'run: |':
            indent = len(line) - len(line.lstrip()) + 2
            block = []
            for body in lines[i + 1:]:
                if body.strip() and len(body) - len(body.lstrip()) < indent:
                    break
                block.append(body[indent:] if body.strip() else '')
            return '\n'.join(block) + '\n'
    raise ValueError('bootstrap shell block missing')


def fake_transport(tool: str, args: list[str]) -> int:
    """Local copies only; remote shell commands are parsed or recorded, never run."""
    repo = Path(os.environ['ANYTOUR_BOOTSTRAP_TEST_REPO']).resolve()
    remote = Path(os.environ['ANYTOUR_BOOTSTRAP_TEST_REMOTE']).resolve()
    log = Path(os.environ['ANYTOUR_BOOTSTRAP_TEST_LOG'])

    def record(kind, **fields):
        with log.open('a') as output:
            output.write(json.dumps(dict(kind=kind, **fields)) + '\n')

    def remote_path(value):
        for prefix in ('$HOME/www/anytoour.ru', '~/www/anytoour.ru'):
            if value == prefix or value.startswith(prefix + '/'):
                suffix = value[len(prefix):].lstrip('/')
                if '..' in Path(suffix).parts or '\\' in suffix:
                    raise ValueError('unsafe fake remote path')
                target = (remote / suffix).resolve()
                if not target.is_relative_to(remote):
                    raise ValueError('fake remote escape')
                return target
        raise ValueError('unexpected fake remote path')

    recursive = False
    while args and args[0].startswith('-'):
        option = args.pop(0)
        if option in ('-i', '-o') and args:
            args.pop(0)
        elif option == '-r':
            recursive = True
        else:
            raise ValueError('unexpected transport option')
    if tool == 'ssh':
        if len(args) != 2 or args[0] != 'fixture@offline.invalid':
            raise ValueError('unexpected SSH destination')
        command = args[1]
        if '\n' in command:
            if 'bootstrap-schema-v1.php' in command or 'db-doctor-v1.php' in command:
                # Preserve the old schema/doctor block as data; never execute it.
                record('schema_block_intercepted', command=command)
                return 0
            if 'sha256sum --check --strict -' not in command:
                raise ValueError('unexpected remote verification block')
            lines = sys.stdin.read().splitlines()
            expected = {}
            for line in lines:
                match = re.fullmatch(r'([0-9a-f]{64})  (.+)', line)
                if not match or match[2] in expected:
                    raise ValueError('invalid file readback manifest')
                expected[match[2]] = match[1]
            wanted = {str(REGISTRY), 'data/' + HELPER.name} | {'data/' + p.name for p in MONITOR_FILES}
            if set(expected) != wanted or len(lines) != len(wanted):
                raise ValueError('unexpected readback file set')
            for path, checksum in expected.items():
                file = remote / path
                if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest() != checksum:
                    record('file_readback_failed', path=path)
                    return 45
            record('file_readback_verified', hashes=expected)
            print('ANYTOUR_TOP500_FILE_READBACK_OK')
            print('ANYTOUR_MONITOR_FILES_READBACK_OK')
            return 0
        tokens = shlex.split(command)
        while tokens:
            split = tokens.index('&&') if '&&' in tokens else len(tokens)
            part, tokens = tokens[:split], tokens[split + 1:]
            if part[:2] == ['mkdir', '-p'] and len(part) == 3:
                remote_path(part[2]).mkdir(parents=True, exist_ok=True)
            elif part[:2] == ['test', '-s'] and len(part) == 3:
                if not remote_path(part[2]).is_file() or remote_path(part[2]).stat().st_size == 0:
                    return 1
            else:
                raise ValueError('remote command not allowed by offline double')
        return 0
    if tool == 'scp' and recursive and args[-1] == 'fixture@offline.invalid:~/www/anytoour.ru/data/':
        files = [repo / path for path in args[:-1]]
        expected = set((repo/'v2/data').iterdir()) - {repo/scope.READER}
        if len(files) != len(expected) or set(files) != expected:
            raise ValueError('unexpected bootstrap data files')
        target = remote / REGISTRY
        record('data_copy', dependency_ready=target.is_file() and target.read_bytes() == (repo / REGISTRY).read_bytes())
        for file in files:
            shutil.copy2(file, remote / 'data' / file.name)
        return 0
    if tool != 'scp' or len(args) != 2 or not args[1].startswith('fixture@offline.invalid:'):
        raise ValueError('unexpected SCP command')
    source = (repo / args[0]).resolve()
    if not source.is_relative_to(repo):
        raise ValueError('fake source escape')
    destination = remote_path(args[1].split(':', 1)[1])
    if not destination.is_dir():
        raise ValueError('destination directory was not created')
    if source == repo / REGISTRY and os.environ.get('ANYTOUR_BOOTSTRAP_TEST_COPY_FAILURE') == '1':
        record('dependency_copy_failed')
        return 42
    if not source.exists():
        record('source_missing', source=str(source.relative_to(repo)))
        return 43
    if source.is_dir():
        if not recursive or source != repo / 'v2/data':
            raise ValueError('unexpected recursive copy')
        target_registry = remote / REGISTRY
        record('data_copy', dependency_ready=target_registry.is_file()
               and target_registry.read_bytes() == (repo / REGISTRY).read_bytes())
        shutil.copytree(source, destination, dirs_exist_ok=True)
    else:
        if source != repo / REGISTRY:
            raise ValueError('unexpected dependency file')
        shutil.copy2(source, destination / source.name)
        if os.environ.get('ANYTOUR_BOOTSTRAP_TEST_CORRUPTION') == '1':
            with (destination / source.name).open('ab') as file:
                file.write(b'\ncorrupted fixture\n')
        record('dependency_copied')
    return 0


PHP_READER = r'''
$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec("CREATE TABLE catalog_hotels(id INTEGER PRIMARY KEY);
CREATE TABLE anex_hotel_search_mappings(anex_hotel_id INTEGER, catalog_hotel_id INTEGER,
 match_class TEXT, approval_policy TEXT, enabled INTEGER, scope TEXT);
CREATE TABLE anex_hotel_decisions(anex_hotel_id INTEGER, decision_status TEXT, catalog_hotel_id INTEGER);
CREATE TABLE anex_review_pair_exclusions(anex_hotel_id INTEGER, catalog_hotel_id INTEGER);
INSERT INTO catalog_hotels VALUES (8401),(900076);
INSERT INTO anex_hotel_search_mappings VALUES
 (8401,900076,'exact','owner_exact_and_strong_20260908',1,'preview');");
require $argv[1] . '/data/top500-anex-priority-v1.php';
$registry = v2_top500_registry($pdo);
$resolved = v2_top500_resolution($registry);
echo json_encode(['loaded' => $registry !== null, 'state' => $resolved['state'],
 'ids' => $resolved['tourvisor_ids']], JSON_THROW_ON_ERROR);
'''


class BootstrapDeliveryTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='anytour-bootstrap-offline-')
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.repo = self.directory / 'source'
        self.remote = self.directory / 'fake-host'
        self.log = self.directory / 'transport.jsonl'
        for path in (HELPER, REGISTRY, *MONITOR_FILES):
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / path, self.repo / path)
        (self.remote / 'data').mkdir(parents=True)
        self.reader = self.remote / 'data' / Path(scope.READER).name
        shutil.copy2(ROOT / scope.READER, self.reader)
        (self.remote / 'config.php').write_text('offline fixture, not a configuration\n')
        binaries = self.directory / 'bin'
        binaries.mkdir()
        for tool in ('ssh', 'scp'):
            shim = binaries / tool
            shim.write_text('#!/bin/bash\nexec ' + shlex.quote(sys.executable) + ' '
                            + shlex.quote(str(Path(__file__).resolve()))
                            + ' --fake-' + tool + ' "$@"\n')
            shim.chmod(0o700)
        for tool in ('sha256sum', 'sed'):
            binary = shutil.which(tool)
            self.assertIsNotNone(binary, tool + ' is required by the real copy step')
            (binaries / tool).symlink_to(binary)
        self.env = dict(os.environ, PATH=str(binaries), HOST_VALUE='offline.invalid', USER_VALUE='fixture',
                        RUNNER_TEMP=str(self.directory), GITHUB_SHA='1' * 40,
                        BOOTSTRAP_MODE='files-only', ANYTOUR_BOOTSTRAP_TEST_REPO=str(self.repo),
                        ANYTOUR_BOOTSTRAP_TEST_REMOTE=str(self.remote), ANYTOUR_BOOTSTRAP_TEST_LOG=str(self.log))
        self.env.pop('ANYTOUR_BOOTSTRAP_TEST_COPY_FAILURE', None)
        self.env.pop('ANYTOUR_BOOTSTRAP_TEST_CORRUPTION', None)

    def workflow(self):
        return Path(os.environ.get('BOOTSTRAP_WORKFLOW', str(ROOT / '.github/workflows/bootstrap-anytour-data.yml')))

    def deliver(self, *, fail_copy=False, corrupt=False, mode='files-only'):
        env = dict(self.env)
        if fail_copy:
            env['ANYTOUR_BOOTSTRAP_TEST_COPY_FAILURE'] = '1'
        if corrupt:
            env['ANYTOUR_BOOTSTRAP_TEST_CORRUPTION'] = '1'
        if mode is None:
            env.pop('BOOTSTRAP_MODE', None)
        else:
            env['BOOTSTRAP_MODE'] = mode
        return subprocess.run(['/bin/bash', '-c', copy_step(self.workflow())], cwd=self.repo,
                              env=env, text=True, capture_output=True, timeout=15)

    def events(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def read_delivered_identity(self):
        command = shlex.split(os.environ.get('PHP_TEST_COMMAND', 'php'))
        result = subprocess.run(command + ['-r', PHP_READER, str(self.remote)],
                                text=True, capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return json.loads(result.stdout)

    def test_dependency_first_delivery_loads_registry(self):
        result = self.deliver()
        self.assertEqual(result.returncode, 0, result.stderr)
        events = self.events()
        copied = next(event for event in events if event['kind'] == 'data_copy')
        self.assertTrue(copied['dependency_ready'], 'TOP500 consumers arrived without the MATCH dependency')
        self.assertEqual((self.remote / REGISTRY).read_bytes(), (ROOT / REGISTRY).read_bytes())
        self.assertEqual((self.remote / 'data' / HELPER.name).read_bytes(), (ROOT / HELPER).read_bytes())
        self.assertEqual(self.read_delivered_identity(),
                         {'loaded': True, 'state': 'partially_resolved', 'ids': [900076]})
        self.assertEqual(sum(event['kind'] == 'file_readback_verified' for event in events), 1)
        self.assertFalse(any(event['kind'] == 'schema_block_intercepted' for event in events))

    def test_missing_dependency_stays_unresolved(self):
        shutil.copy2(self.repo / HELPER, self.remote / 'data' / HELPER.name)
        self.assertEqual(self.read_delivered_identity(),
                         {'loaded': False, 'state': 'registry_unavailable', 'ids': []})
        self.assertEqual(self.events(), [])

    def test_dependency_failure_stops_data_and_schema(self):
        for failure in ('copy_failed', 'missing_source'):
            with self.subTest(failure=failure):
                self.log.unlink(missing_ok=True)
                if failure == 'missing_source':
                    (self.repo / REGISTRY).unlink()
                result = self.deliver(fail_copy=failure == 'copy_failed')
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((self.remote / 'data' / HELPER.name).exists())
                self.assertFalse(any(event['kind'] in ('data_copy', 'schema_block_intercepted')
                                     for event in self.events()))

    def test_files_only_never_runs_schema(self):
        result = self.deliver()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(any(event['kind'] == 'schema_block_intercepted' for event in self.events()),
                         'files-only delivery attempted schema bootstrap or database diagnostics')
        self.assertIn('ANYTOUR_DATA_SCHEMA_SKIPPED', result.stdout)
        self.assertTrue(any(event['kind'] == 'file_readback_verified' for event in self.events()))

    def test_bootstrap_never_replaces_price_reader(self):
        installed = self.reader.stat()
        for mode in ('schema', 'files-only'):
            self.assertEqual(self.deliver(mode=mode).returncode, 0)
            self.assertEqual(self.reader.stat().st_ctime_ns, installed.st_ctime_ns)
        self.reader.write_bytes(b'foreign')
        self.assertNotEqual(self.deliver().returncode, 0)
        self.assertEqual(self.reader.read_bytes(), b'foreign')
        self.reader.unlink()
        self.assertNotEqual(self.deliver().returncode, 0)
        self.assertFalse(self.reader.exists())

    def test_price_reader_validation_has_no_transport(self):
        for files in ([scope.READER], [scope.READER, scope.READER_TEST], list(scope.READER_CONTROL)):
            self.assertEqual(scope.choose_scope('push', files)['mode'], 'validate-only')
        for other in ['v2/data/db-v1.php', 'v2/data/schema-v1.sql', 'other']:
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', [scope.READER,other])
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', [scope.READER], [scope.READER])
        for step in ('Prepare SSH key', STEP):
            self.assertIn('- name: '+step+"\n        if: steps.scope.outputs.mode != 'validate-only'", self.workflow().read_text())
        self.assertNotEqual(self.deliver(mode='validate-only').returncode, 0)
        self.assertEqual(self.events(), [])

    def test_invalid_scope_stops_before_transport(self):
        for mode in (None, '', 'unknown'):
            with self.subTest(mode=mode):
                self.assertNotEqual(self.deliver(mode=mode).returncode, 0)
                self.assertEqual(self.events(), [])

    def test_corrupt_delivery_fails_readback(self):
        result = self.deliver(corrupt=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(any(event['kind'] == 'file_readback_failed' for event in self.events()))
        self.assertFalse(any(event['kind'] == 'schema_block_intercepted' for event in self.events()))

    def test_schema_mode_keeps_explicit_initializer(self):
        workflow = self.workflow().read_text()
        header = workflow.split('- name: ' + SCHEMA_STEP, 1)[1].split('run: |', 1)[0]
        self.assertIn("if: steps.scope.outputs.mode == 'schema'", header)
        self.assertLess(workflow.index('- name: Select data delivery scope'),
                        workflow.index('- name: Prepare SSH key'))
        delivered = self.deliver(mode='schema')
        self.assertEqual(delivered.returncode, 0, delivered.stderr)
        self.assertNotIn('ANYTOUR_DATA_SCHEMA_SKIPPED', delivered.stdout)
        result = subprocess.run(['/bin/bash', '-c', copy_step(self.workflow(), SCHEMA_STEP)],
                                cwd=self.repo, env=self.env, text=True, capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        schema = [event for event in self.events() if event['kind'] == 'schema_block_intercepted']
        self.assertEqual(len(schema), 1)
        self.assertIn('php "$root/data/bootstrap-schema-v1.php"', schema[0]['command'])
        self.assertIn('php "$root/data/db-doctor-v1.php"', schema[0]['command'])


class BootstrapScopeTest(unittest.TestCase):
    def test_scheduled_hotel_media_delivery_never_runs_schema_on_push(self):
        paths = {
            '.github/workflows/collect-anytour-tours.yml',
            '.github/workflows/collect-hotel-details.yml',
            'scripts/deploy/anytour_data_bootstrap_scope.py',
            'scripts/deploy/switch_hotel_coverage.php',
            'tests/anytour_data_bootstrap_delivery_test.py',
            'tests/hotel_coverage_release_test.py',
            'tests/local_tv_capture_workflow_test.py',
            'tests/monitor_price_hook_workflow_test.py',
            'v2/data/migrate-hotel-media-v1.php',
        }
        self.assertEqual(scope.choose_scope('push', sorted(paths)), {
            'mode': 'validate-only', 'reason': 'scheduled_hotel_media_delivery',
            'changed_paths': 9, 'deleted_paths': 0,
        })
        for path in paths:
            with self.subTest(missing=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', sorted(paths - {path}))
            with self.subTest(deleted=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', sorted(paths), [path])
        for mixed in (['v2/data/migrate-hotel-media-v1.php'],
                      sorted(paths | {'v2/data/schema-v1.sql'}),
                      sorted(paths | {'v2/data/db-v1.php'})):
            with self.assertRaisesRegex(scope.ScopeError, 'mixed_hotel_media_delivery'):
                scope.choose_scope('push', mixed)

    def test_price_delivery_checks_receipt_and_sends_only_the_pair(self):
        block = copy_step(ROOT / '.github/workflows/bootstrap-anytour-data.yml')
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            ssh = folder / 'ssh'
            ssh.write_text('#!/bin/sh\ncat > "$RUNNER_TEMP/payload"\nprintf "%s\\n" "$REPLY_TEXT"\n')
            ssh.chmod(0o700)
            files = ['top500-daily-collector-v1.php', 'hotel-price-timer-v1.php']
            hashes = [hashlib.sha256((ROOT/'v2/data'/f).read_bytes()).hexdigest() for f in files]
            receipt = 'PRICE_COLLECTOR_INSTALLED ' + ' '.join(hashes)
            adaptive = (ROOT/'v2/data/top500-price-runtime-v1.php').exists()
            for reply in ('', receipt + ' extra', receipt):
                env = dict(os.environ, PATH=work+':'+os.environ['PATH'], HOST_VALUE='offline',
                           USER_VALUE='test', BOOTSTRAP_MODE='price-collector',
                           RUNNER_TEMP=work, REPLY_TEXT=reply)
                result = subprocess.run(['bash','-c',block],cwd=ROOT,env=env,capture_output=True)
                self.assertEqual(result.returncode == 0, not adaptive and reply == receipt, result.stderr)
                if adaptive:
                    self.assertIn(b'unregistered_price_file', result.stderr)
                    self.assertFalse((folder/'payload').exists(), 'new six-file release cannot use the old pair sender')
            if adaptive:
                return
            payload = folder/'payload'
            subprocess.run(['php','-l',str(payload)],check=True,capture_output=True)
            data = json.loads(payload.read_text().split("price_install(json_decode('")[1].split("'")[0])
            self.assertEqual(list(data), files)
            self.assertEqual([item[0] for item in data.values()], hashes)

    def test_stable_publisher_pin_is_validate_only(self):
        paths=sorted(scope.STABLE_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'stable_publisher_requires_exact_atomic_install')
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',paths+['v2/data/db-v1.php'])
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',paths,['.github/workflows/price-ready-independent.yml'])

    def test_retire_automatic_writers_is_validate_only(self):
        paths=sorted(scope.RETIRE_AUTOMATIC_WRITERS_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'retire_automatic_price_writers_only')
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',paths+['v2/data/db-v1.php'])
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',paths,['.github/workflows/price-ready-independent.yml'])

    def test_frontier_boundary_requires_exact_builder_install(self):
        paths = sorted(scope.PRICE_FRONTIER_BOUNDARY_RELEASE)
        result = scope.choose_scope('push', paths)
        self.assertEqual(result['mode'], 'validate-only')
        self.assertEqual(result['reason'], 'frontier_boundary_requires_reviewed_builder_install')
        for mixed in (paths + ['v2/data/db-v1.php'], paths + ['v2/data/schema-v1.sql'],
                      paths + ['v2/data/hotel-offers-ready-v2.php'], paths[1:]):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', paths, ['v2/data/hotel-price-expiry-builder.php'])

    def test_expiry_frontier_requires_exact_reader_first_install(self):
        paths = sorted(scope.PRICE_EXPIRY_FRONTIER_RELEASE)
        result = scope.choose_scope('push', paths)
        self.assertEqual(result['mode'], 'validate-only')
        self.assertEqual(result['reason'], 'expiry_frontier_requires_reviewed_reader_first_install')
        for mixed in (paths + ['v2/data/db-v1.php'], paths + ['v2/data/schema-v1.sql'],
                      sorted(scope.PRICE_EXPIRY_FRONTIER_NEW_FILES), paths[1:]):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', paths, ['v2/data/hotel-price-expiry-projector.php'])

    def test_single_ready_roster_requires_exact_reviewed_install(self):
        changed = sorted(scope.READY_SINGLE_ROSTER_RELEASE)
        result = scope.choose_scope('push', changed)
        self.assertEqual(result['mode'], 'validate-only')
        self.assertEqual(result['reason'], 'single_ready_roster_requires_exact_reviewed_install')
        for mixed in (changed + ['v2/data/db-v1.php'], changed + ['v2/data/schema-v1.sql'],
                      changed + ['v2/data/hotel-offers-ready-single-read-v1.php'],
                      changed + ['v2/data/hotel-offers-ready-v2.php'],
                      [p for p in changed if p != 'tests/hotel_offers_ready_single_test.php']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', changed, ['v2/data/hotel-offers-ready-single-v1.php'])

    def test_single_ready_reader_requires_exact_reviewed_install(self):
        changed = sorted(scope.READY_SINGLE_READER_RELEASE)
        result = scope.choose_scope('push', changed)
        self.assertEqual(result['mode'], 'validate-only')
        self.assertEqual(result['reason'], 'single_ready_reader_requires_reviewed_install')
        for mixed in (changed + ['v2/data/db-v1.php'], changed + ['v2/data/schema-v1.sql'],
                      sorted(scope.READY_SINGLE_READER_FILES), changed[1:]):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', changed, ['v2/data/hotel-offers-ready-single-read-v1.php'])

    def test_stable_ready_reader_requires_exact_reviewed_install(self):
        changed = sorted(scope.READY_READER_SPLIT_RELEASE)
        result = scope.choose_scope('push', changed)
        self.assertEqual(result['mode'], 'validate-only')
        self.assertEqual(result['reason'], 'stable_ready_reader_requires_reviewed_install')
        for mixed in (changed + ['v2/data/db-v1.php'], ['v2/data/hotel-price-minima-reader-v2.php']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', changed, ['v2/data/hotel-price-minima-reader-v2.php'])

    def test_price_vitrine_push_never_invokes_generic_schema(self):
        for changed in (sorted(scope.VITRINE_RELEASE),sorted(scope.VITRINE_FILES),['v2/data/hotel-price-minima-store-v2.php']):
            result=scope.choose_scope('push',changed)
            self.assertEqual(result['mode'],'validate-only')
            self.assertEqual(result['reason'],'vitrine_requires_reviewed_shadow_install')
        for mixed in (['v2/data/schema-v1.sql'],['v2/data/hotel-price-timer-v1.php'],[scope.READER]):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',sorted(scope.VITRINE_FILES)+mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',sorted(scope.VITRINE_FILES),['v2/data/hotel-price-minima-store-v2.php'])

    def test_vitrine_manual_dispatch_requires_exact_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo=Path(tmp)
            subprocess.run(['git','init','-q'],cwd=repo,check=True)
            (repo/'a').write_text('x')
            subprocess.run(['git','add','a'],cwd=repo,check=True)
            subprocess.run(['git','-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture'],cwd=repo,check=True)
            head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=repo,text=True).strip()
            inputs={'operation':'price-vitrine-shadow-install','reviewed_sha':head,'core_sha256':'a'*64}
            self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':inputs},head,repo)['mode'],'price-vitrine-shadow-install')
            self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':dict(inputs,operation='price-vitrine-shadow-update')},head,repo)['mode'],'price-vitrine-shadow-update')
            self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':dict(inputs,operation='price-vitrine-shadow-schedule')},head,repo)['mode'],'price-vitrine-shadow-schedule')
            self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':dict(inputs,operation='price-vitrine-shadow-expand')},head,repo)['mode'],'price-vitrine-shadow-expand')
            for invalid in [dict(inputs,reviewed_sha='f'*40),dict(inputs,core_sha256='bad'),dict(inputs,core_sha256='')]:
                with self.assertRaises(scope.ScopeError):
                    scope.inspect_scope('workflow_dispatch',{'inputs':invalid},head,repo)

    def test_separate_price_timer_and_ready_feed_require_explicit_install(self):
        for paths in (scope.INDEPENDENT_TIMER_RELEASE, scope.READY_FEED_FILES):
            result=scope.choose_scope('push',sorted(paths))
            self.assertEqual(result['mode'],'validate-only')
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',sorted(paths | {'v2/data/db-v1.php'}))
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',sorted(paths),[sorted(paths)[0]])
        result=scope.choose_scope('push',sorted(scope.READY_FEED_FILES | scope.READY_FEED_CONTROL))
        self.assertEqual(result['mode'],'validate-only')
        result=scope.choose_scope('push',sorted(scope.READY_FEED_CONTROL | {'scripts/deploy/install_hotel_monitor.php','tests/hotel_monitor_release_test.py','scripts/deploy/switch_hotel_coverage.php','scripts/deploy/switch_price_adaptive.php'}))
        self.assertEqual(result['mode'],'validate-only')

    def test_scoped_publisher_pin_requires_exact_validation_only_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_owner_exclusion_publisher_pin_is_validation_only(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['reason'],'scoped_publisher_requires_exact_atomic_install')

    def test_renderer_admission_recovery_requires_atomic_install(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_readonly_verifier_batching_requires_atomic_install(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_telegram_counters_cannot_auto_install_the_paired_publisher(self):
        paths = sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        self.assertEqual(len(paths), 12)
        self.assertEqual(scope.choose_scope('push', paths)['mode'], 'validate-only')
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', [p for p in paths if p != 'scripts/deploy/native_ready_writer.py'])

    def test_ready_publisher_pin_rotation_never_installs_a_mixed_reader(self):
        release = scope.SCOPED_PUBLISHER_PIN_RELEASE
        self.assertEqual(scope.choose_scope('push', sorted(release))['mode'], 'validate-only')
        for path in ('scripts/deploy/price_ready_relay.py', '.github/workflows/price-native-observer-2115.yml'):
            with self.subTest(path=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', sorted(release - {path}))

    def test_telegram_projection_pins_must_keep_the_complete_publisher_scope(self):
        release = scope.SCOPED_PUBLISHER_PIN_RELEASE
        for path in ('scripts/deploy/native_ready_writer.py', 'scripts/deploy/price_publication.sh'):
            with self.subTest(path=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', sorted(release - {path}))

    def test_caption_lifecycle_paired_pin_requires_exact_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_three_old_pending_paired_pin_requires_exact_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_preexpiry_single_fallback_exact_scope(self):
        changed=sorted(scope.PREEXPIRY_SINGLE_FALLBACK_RELEASE)
        result=scope.choose_scope('push',changed)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'preexpiry_single_fallback_requires_exact_reviewed_install')
        observer=(ROOT/'.github/workflows/price-native-observer-2115.yml').read_bytes()
        normalized=re.sub(rb'(?m)^name: .*$',b'name: <observer>',observer)
        normalized=re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$',rb'\1<slot>\2',normalized)
        normalized=re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'",rb"\1'<parent>'",normalized)
        digest=hashlib.sha256(normalized).hexdigest()
        self.assertEqual(digest,'511b6ee5707be4423890e41c63a161da5a923fa7a490bda9e92cd493d4b26377')
        receptor=(ROOT/'.github/workflows/collect-anytour-tours.yml').read_text()
        self.assertIn("'"+digest+"'",receptor)
        self.assertIn("'1930301b4428cc039a5e45a19ad1b903880e0e6e39493ce43c79b1e0aa1f8d90'",receptor)
        self.assertIn("'30309b31a69ca29581f94aef1d3591459c6c954964346d8936e4625a2400f84e'",receptor)
        self.assertIn("'6a26a6efdcd226a495ddd2adee3760b1012c394f52d10c91feac69becb017e0e'",receptor)
        self.assertIn("'7b426da28fe782a2029fea9ec98dafbaf94130371537ea762db28afc8cd8ecbe'",receptor)
        self.assertIn("'6ccf40dfb3bbf9751c48cf89c1667c1bec791e7932dddbd6bd15dce4da44d60b'",receptor)
        self.assertIn("'d732505a3993e9cb86b557c98438e3f564fcc4ddbe6db087179071aaefc8c042'",receptor)
        self.assertIn("'f7567b5371673576667b6f8d570e80088e5fa2e2c9df3189a3fabffd032622a7'",receptor)
        self.assertIn("'ce379c37880c9b7552509354c8c1090a8b419d5d90ca5bd4cc0b190eac8fda73'",receptor)
        self.assertIn("'23b75e84dc370c4af9376bda35818dc15c1cce30593f1ca2febd83febeca2fa6'",receptor)
        self.assertIn("'7c07a8d9fa35b8906a8049d272cc752dd94ee839cb39798ebb460d60f2a0802c'",receptor)
        self.assertIn("'7b83ed9e9db678e9ad5bb79e12837f6a4083521a90a4ea52e55f88e196c22a08'",receptor)
        self.assertIn("'499fc36dd5cd73775b78f63c3939501aa6df36601e00d764dc46ba0fb18c2cb2'",receptor)
        self.assertIn("'bc0b3fefe34687febdb84ffa4a90c44f39b941009bab6f5781ea37492e3aa057'",receptor)
        self.assertIn("'0cfdd0a0908ac1d0b99dbdd8294679c5d4916cb3ab269008f8fe862486e18203'",receptor)
        self.assertIn("'22121cc4334794974de9b5fc59f62be19f2318e657039923f8e53af17bd07946'",receptor)
        self.assertIn("'ec47524b93374482dee78a0a1b22e04e0c5b43a83e239df4aaa147792b107c0f'",receptor)
        self.assertIn('"$reader" = 3c37a4a7697146d6968daeddae4e37722c48dc33765a26f6d20c3a158d6686fc',receptor)
        self.assertIn("'58d7a60b507d204bd84091ea59a3ee8e790a575635103d8c024d3364d01d4ef5'",receptor)
        self.assertIn("'a6dac8416c05c7433890ab5c6d2330dcdab13c5aa7311e0b9bf4eed8451012e1'",receptor)
        self.assertIn("'60ae7e62becf0d73957fc25778259549a24add2fa736f487f125654b2952cb25'",receptor)
        self.assertIn("'185b3a2df48091294003b780ae373273a363761b77f1863d5bcf4ac81391a9fe'",receptor)
        self.assertIn("'ca283a54fd3406d7d3acda2b6c53999d06141e0681925ea9b23a049a73fa3951'",receptor)
        reader_digest=hashlib.sha256(observer).hexdigest()
        self.assertEqual(reader_digest,'edb1107d69c90df2adc0d583d368e772691583ec04511199e30b99f2e819ef7c')
        self.assertIn('"$reader" = '+reader_digest,receptor)
        self.assertIn('"$reader" = 35f9b5b7687b418f6052cadca80db11e3f3cdea87295dd77aa95d66a2541c8fb',receptor)
        self.assertIn('"$reader" = 218c8236e2f377af38a80686adef43e95794516a8051f7e914e82c41bb1dd774',receptor)
        self.assertIn('"$reader" = bc6ac126c2ac16cbc5ef1da37a070423452df36d9d6b7de94c7bbe4b60e8bced',receptor)
        self.assertIn('"$reader" = 94db2aae1dbf24a6cc6f803addacd98bd0a67e828ffe2480548aa4026e107b24',receptor)
        self.assertIn('"$reader" = 03098f370a6d826cadcb5272e78e0ee1303d58ed4d8e6cb5d67a7cbaffd5dd86',receptor)
        self.assertIn('"$reader" = 4875c521201a39359a7ecf8b3a7fe856e9b44abef3b4de025e42c244516257f2',receptor)
        self.assertIn('"$reader" = aa2456ad70f4ce25c8f7502133a662ebe4f637f71d544eb6940cba5f4820ce6a',receptor)
        self.assertIn('"$reader" = 008fe457bba5f9f18c6d1ae1aecdf3f5c9f619530c295b9325e6632ab9da6dc2',receptor)
        self.assertIn('"$reader" = d45a0ad3b59d92202e861fb1160da8bb01011205d8c855de32d528faa970f1be',receptor)
        self.assertIn('"$reader" = 2da900a9b63e5812df292207b5fa2d51d4fb656e66007cb4767a1ec4d3dd7641',receptor)
        self.assertIn('"$reader" = 82b0cba618a49cd84e10f0def5d6d3edcc04fd5ffee7fcf758c38418a384b16b',receptor)
        self.assertIn('"$reader" = 7a6de3b0d82ed7282557916df72e233d63acd332ab9487681534362f38a62052',receptor)
        self.assertIn('"$reader" = b9ab1d3067df472f4ea98b40ed310b2692e482be01e9d3ed853f4a0613a5d4b8',receptor)
        self.assertIn('"$reader" = 766d09dc687c65a73e3681732a25b086fc08fe58a06272815b748dbf02b9ab67',receptor)
        self.assertIn('"$reader" = b3ce01e76e6ac2cd08d1a5b409f31b578cca638122148ed2b96522c6b4790517',receptor)
        self.assertIn('"$reader" = 339589d05abcde786c866726a0243611253daab66986cfd9b2e3ba3aeddd81ef',receptor)
        self.assertIn('"$reader" = b0aed40e6d02b8754f4b0aaff39efe864e2ad1ae175a5d6c35b41f3420cd8d6b',receptor)
        self.assertIn('"$reader" = d40ced3debee1d0c59beb24b197411a3eef00c60d8672aa48522b9037a0a686b',receptor)
        self.assertIn('"$reader" = b0f74fd829c1b3358e53f401574f8ba03ef979bc3bae88f8b82fc2b9c26f5842',receptor)
        self.assertIn('"$reader" = 145559d384a427a2143b729703582a65805661c978e48e791b57a731995b4fb6',receptor)


        for mixed in (changed+['v2/data/db-v1.php'],changed+['v2/data/schema-v1.sql'],changed+['.github/workflows/build-anytour-hot.yml'],changed[1:]):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',changed,['v2/data/top500-daily-collector-v1.php'])

    def test_persistence_lock_scope(self):
        paths=sorted(scope.PERSISTENCE_LOCK_RELEASE)
        self.assertEqual(len(paths),11)
        self.assertEqual(scope.choose_scope('push',paths)['reason'],'persistence_lock_requires_exact_reviewed_install')
        for path in paths:
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',sorted(set(paths)-{path}))
        for extra in ('v2/data/db-v1.php','v2/data/schema-v1.sql','scripts/deploy/switch_price_preexpiry_lead90.php'):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths+[extra])
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,['v2/data/top500-daily-collector-v1.php'])

    def test_preexpiry_lead90_scope(self):
        paths=sorted(scope.PREEXPIRY_LEAD90_RELEASE)
        self.assertEqual(len(paths),10)
        self.assertEqual(scope.choose_scope('push',paths)['reason'],'preexpiry_lead90_requires_exact_reviewed_install')
        receptor=(ROOT/'.github/workflows/collect-anytour-tours.yml').read_text()
        self.assertIn('"$reader" = d40ced3debee1d0c59beb24b197411a3eef00c60d8672aa48522b9037a0a686b',receptor)
        self.assertIn("'60ae7e62becf0d73957fc25778259549a24add2fa736f487f125654b2952cb25'",receptor)
        # Every incomplete source/installer-bearing package is refused or remains validate-only, never auto-installs.
        for mask in range(1,(1<<len(paths))-1):
            selection=[p for index,p in enumerate(paths) if mask & (1<<index)]
            if not ('v2/data/top500-daily-collector-v1.php' in selection or 'scripts/deploy/switch_price_preexpiry_lead90.php' in selection):
                continue
            try:
                outcome=scope.choose_scope('push',selection)
            except scope.ScopeError:
                continue
            self.assertEqual(outcome['mode'],'validate-only',selection)
        for extra in ('v2/data/schema-v1.sql','v2/data/db-v1.php','scripts/deploy/switch_price_preexpiry_single_fallback.php'):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths+[extra])
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,['v2/data/top500-daily-collector-v1.php'])

    def test_owner_exclusion5_exact_scope(self):
        paths=sorted(scope.OWNER_EXCLUSION5_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'owner_exclusion5_requires_exact_reviewed_install')
        self.assertEqual(result['changed_paths'],12)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths[:-1])

    def test_owner_exclusion47_exact_scope(self):
        paths=sorted(scope.OWNER_EXCLUSION47_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'owner_exclusion_requires_exact_reviewed_install')
        self.assertEqual(result['changed_paths'],10)

    def test_owner47_publisher_pin_requires_exact_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_general_decision_order_publisher_pin_requires_exact_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_primary_reselection_publisher_pin_requires_exact_scope(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_publisher_pin_subsets_cannot_fall_through_to_schema(self):
        # An absent ready-independent pin used to select the generic schema path.
        paths = sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        runtime = {'scripts/deploy/price_publisher_relay.py',
                   'scripts/deploy/price_publication.sh',
                   'scripts/deploy/price_ready_relay.py',
                   'scripts/deploy/native_ready_writer.py'}
        for mask in range(1, 1 << len(paths)):
            changed = {path for index, path in enumerate(paths) if mask & (1 << index)}
            if not changed & runtime:
                continue
            if changed in (scope.SCOPED_PUBLISHER_PIN_RELEASE, scope.STABLE_PUBLISHER_PIN_RELEASE):
                self.assertEqual(scope.choose_scope('push', sorted(changed))['mode'], 'validate-only')
            else:
                with self.subTest(changed=sorted(changed)), self.assertRaises(scope.ScopeError):
                    scope.choose_scope('push', sorted(changed))
        for path in paths:
            with self.subTest(deleted=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', paths, [path])

    def test_expiry_frontier_publisher_pin_is_exact_and_validate_only(self):
        release = scope.SCOPED_PUBLISHER_PIN_RELEASE
        self.assertEqual(scope.choose_scope('push', sorted(release))['mode'], 'validate-only')
        for path in ('scripts/deploy/price_ready_relay.py', 'scripts/deploy/native_ready_writer.py'):
            with self.subTest(path=path), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', sorted(release - {path}))

    def test_publisher_route_transition_rejects_mixed_or_deleted_files(self):
        paths = sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        for extra in ('v2/data/top500-daily-collector-v1.php', 'v2/data/schema-v1.sql'):
            with self.subTest(path=extra), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', paths + [extra])
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', paths, ['scripts/deploy/price_publication.sh'])
        for deleted in paths:
            with self.subTest(deleted=deleted), self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', paths, [deleted])

    def test_compact_activation_requires_atomic_install(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_mixed_reader_first_requires_atomic_install(self):
        paths=sorted(scope.SCOPED_PUBLISHER_PIN_RELEASE)
        result=scope.choose_scope('push',paths)
        self.assertEqual(result['mode'],'validate-only')
        self.assertEqual(result['reason'],'scoped_publisher_requires_exact_atomic_install')
        self.assertEqual(result['changed_paths'],12)

    def test_owner_exclusion_requires_exact_validation_only_scope(self):
        paths=sorted(scope.OWNER_EXCLUSION_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_preexpiry_requires_exact_validation_only_scope(self):
        paths=sorted(scope.PREEXPIRY_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_focus_adjacent_requires_exact_validation_only_scope(self):
        paths=sorted(scope.FOCUS_ADJACENT_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_gap_hint_requires_exact_validation_only_scope(self):
        paths=sorted(scope.GAP_HINT_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_focus_shadow_requires_exact_validation_only_scope(self):
        paths=sorted(scope.FOCUS_SHADOW_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_focus_sweep_requires_exact_validation_only_scope(self):
        paths=sorted(scope.FOCUS_SWEEP_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_reference_sweep_requires_exact_validation_only_scope(self):
        paths=sorted(scope.REFERENCE_SWEEP_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_scout_pilot_requires_exact_validation_only_scope(self):
        paths=sorted(scope.SCOUT_PILOT_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_single_yield_requires_exact_validation_only_scope(self):
        paths=sorted(scope.SINGLE_YIELD_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_single_recovery_requires_exact_validation_only_scope(self):
        paths=sorted(scope.SINGLE_RECOVERY_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[1:], paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_rank_successor_requires_exact_validation_only_scope(self):
        paths=sorted(scope.RANK_SUCCESSOR_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[:-1],paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,paths[:1])

    def test_price_release_requires_exact_scope(self):
        paths = sorted(scope.PRICE_RELEASE)
        self.assertEqual(scope.choose_scope('push', paths)['mode'], 'price-collector')
        for other in (paths+['v2/data/schema-v1.sql'], ['v2/data/hotel-price-timer-v1.php']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push', other)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push', paths, paths[:1])

    def test_closed_scope_and_malformed_diff(self):
        self.assertEqual(scope.choose_scope('workflow_dispatch')['mode'], 'schema')
        self.assertEqual(scope.choose_scope('push', list(scope.FILES_ONLY_PATHS))['mode'], 'files-only')
        for path in ('v2/data/schema-v1.sql', 'v2/data/bootstrap-schema-v1.php', 'v2/data/db-v1.php',
                     'v2/data/db-doctor-v1.php', 'unknown file.php', 'scripts/deploy/new-helper.py'):
            with self.subTest(path=path):
                self.assertEqual(scope.choose_scope('push', [str(HELPER), path])['mode'], 'schema')
        self.assertEqual(scope.choose_scope('push', [str(HELPER)], [str(HELPER)])['mode'], 'schema')
        self.assertEqual(scope.parse_paths(b'unknown file.php\0'), ['unknown file.php'])
        for raw in (b'', b'path', b'path\0\0', b'path\0path\0', b'../path\0', b'\xff\0'):
            with self.subTest(raw=raw), self.assertRaises(scope.ScopeError):
                scope.parse_paths(raw)
        for event in ('pull_request', 'workflow_run'):
            with self.subTest(event=event), self.assertRaises(scope.ScopeError):
                scope.choose_scope(event, [str(HELPER)])

    def test_immutable_git_pins_and_mode_output(self):
        with tempfile.TemporaryDirectory(prefix='anytour-bootstrap-git-') as temporary:
            repo = Path(temporary)

            def git(*args):
                result = subprocess.run(['git', '-c', 'user.name=Offline fixture',
                                         '-c', 'user.email=offline@example.invalid', *args],
                                        cwd=repo, text=True, capture_output=True, timeout=15)
                self.assertEqual(result.returncode, 0, result.stderr)
                return result.stdout.strip()

            def commit():
                git('add', '-A')
                git('commit', '-qm', 'offline fixture')
                return git('rev-parse', 'HEAD')

            git('init', '-q')
            (repo / HELPER).parent.mkdir(parents=True)
            (repo / HELPER).write_text('initial helper\n')
            wrapper = repo / 'v2/data/top-hotels-v1.php'
            wrapper.write_text('initial wrapper\n')
            before = commit()
            (repo / HELPER).write_text('changed helper\n')
            after = commit()
            event = {'before': before, 'after': after}
            self.assertEqual(scope.inspect_scope('push', event, after, repo)['mode'], 'files-only')

            event_path, output_path = repo / 'event.json', repo / 'scope-output'
            event_path.write_text(json.dumps(event))
            env = dict(os.environ, GITHUB_EVENT_NAME='push', GITHUB_EVENT_PATH=str(event_path),
                       GITHUB_SHA=after, GITHUB_OUTPUT=str(output_path))
            result = subprocess.run([sys.executable, str(SCOPE_PATH)], cwd=repo,
                                    env=env, text=True, capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(output_path.read_text(), 'mode=files-only\n')

            tree = git('rev-parse', 'HEAD^{tree}')
            unrelated = git('commit-tree', tree, '-m', 'unrelated root')
            failures = [({'before': '0' * 40, 'after': after}, after),
                        ({'before': 'f' * 40, 'after': after}, after),
                        ({'before': unrelated, 'after': after}, after),
                        ({'before': after, 'after': after}, after),
                        ({'before': before, 'after': before}, after),
                        (event, before), (event, 'A' * 40)]
            for candidate, source in failures:
                with self.subTest(candidate=candidate, source=source), self.assertRaises(scope.ScopeError):
                    scope.inspect_scope('push', candidate, source, repo)
            event_path.write_text(json.dumps({'before': 'f' * 40, 'after': after}))
            output_path.unlink()
            result = subprocess.run([sys.executable, str(SCOPE_PATH)], cwd=repo,
                                    env=env, text=True, capture_output=True, timeout=15)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(output_path.exists(), 'invalid evidence must never publish a scope')
            self.assertEqual(scope.inspect_scope('workflow_dispatch', {}, after, repo)['mode'], 'schema')

            # Renaming between two allowed source paths still includes a deletion.
            event_path.unlink()
            (repo / REGISTRY).parent.mkdir(parents=True)
            git('mv', str(HELPER), str(REGISTRY))
            renamed = commit()
            result = scope.inspect_scope('push', {'before': after, 'after': renamed}, renamed, repo)
            self.assertEqual((result['mode'], result['changed_paths'], result['deleted_paths']), ('schema', 2, 1))
            wrapper.unlink()
            deleted = commit()
            result = scope.inspect_scope('push', {'before': renamed, 'after': deleted}, deleted, repo)
            self.assertEqual((result['mode'], result['deleted_paths']), ('schema', 1))


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] in ('--fake-ssh', '--fake-scp'):
        try:
            sys.exit(fake_transport(sys.argv[1][7:], sys.argv[2:]))
        except (ValueError, OSError) as error:
            print('OFFLINE_TRANSPORT_REFUSED: ' + str(error), file=sys.stderr)
            sys.exit(44)
    unittest.main()


