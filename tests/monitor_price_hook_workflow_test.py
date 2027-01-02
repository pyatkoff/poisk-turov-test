#!/usr/bin/env python3
"""Execute the collector's real shell with inert SSH/PHP; never query a supplier."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import textwrap
import threading
import unittest
from unittest.mock import patch
from urllib.error import URLError

ROOT = Path(__file__).resolve().parents[1]
LOCAL_SOURCE = Path(os.environ.get('LOCAL_TV_CAPTURE_SOURCE_ROOT', str(ROOT / 'local-tv-source')))
RELAY = ROOT / 'scripts/deploy/price_publisher_relay.py'
TOUR_STAGE = 'scripts/deploy/tour_maintenance.sh'
PRICE_STAGE = 'scripts/deploy/price_rollup.sh'
SHARED_HELPERS = 'scripts/deploy/collect_anytour_shared_helpers.sh'
# Original stdout from run 43642921435, job 132594373152, 2026-11-14 21:42:20 UTC.
ACTUAL_PARTIAL_RECEIPT = (
    'TOP500_MONTHLY_DONE {"processed":64,"logical_processed":76,"page_gap_processed":0,'
    '"failed":1,"partial":1,"observations_written":24440,"fresh_targets":436,'
    '"pending_targets":2699,"complete":false,"months":{'
    '"2026-11":{"total":165,"fresh":8,"pending":157},'
    '"2026-12":{"total":275,"fresh":39,"pending":236},'
    '"2027-01":{"total":275,"fresh":40,"pending":235},'
    '"2027-02":{"total":220,"fresh":39,"pending":181},'
    '"2027-03":{"total":275,"fresh":40,"pending":235},'
    '"2027-04":{"total":275,"fresh":40,"pending":235},'
    '"2027-05":{"total":275,"fresh":38,"pending":237},'
    '"2027-06":{"total":275,"fresh":38,"pending":237},'
    '"2027-07":{"total":275,"fresh":39,"pending":236},'
    '"2027-08":{"total":275,"fresh":39,"pending":236},'
    '"2027-09":{"total":275,"fresh":38,"pending":237},'
    '"2027-10":{"total":275,"fresh":38,"pending":237}}}\n'
)

CALC = ROOT / 'scripts/deploy/price_calculation.sh'
PUBLISH = ROOT / 'scripts/deploy/price_publication.sh'

def with_worker(text, path):
    # Inspect the sourced body in context, only at the actual pinned load site.
    pin = hashlib.sha256(path.read_bytes()).hexdigest()
    marker = f'== {pin} ]] || exit 65\n          source "$worker"'
    if text.count(marker) != 1:
        raise AssertionError(f'missing exact pin for {path.name}')
    return text.replace(marker, marker + '\n' + textwrap.indent(path.read_text(), ' '*10))

def workflow_step(name):
    source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
    step = source.split(f'      - name: {name}\n', 1)[1]
    return re.split(r'(?m)^      - ', step, maxsplit=1)[0]

def step_shell(name):
    source = workflow_step(name).split('        run: |\n', 1)[1]
    lines = []
    for line in source.splitlines(keepends=True):
        if line.strip() and not line.startswith('          '):
            break
        lines.append(line)
    return textwrap.dedent(''.join(lines))

def collector_shell():
    body = workflow_step('Collect due TOP500 months and refresh production aggregates')
    return textwrap.dedent(with_worker(body, CALC).split('        run: |\n', 1)[1].split('\n  tour-maintenance:',1)[0])

def actual_shell(event, attempt):
    return step_shell('Collect due TOP500 months and refresh production aggregates').replace('${{ github.event_name }}', event).replace('${{ github.run_attempt }}', str(attempt)).replace('${{ github.run_id }}', '43205530035')

class CollectorHostPin(unittest.TestCase):
    def test_collection_refuses_an_untrusted_host_before_authentication(self):
        workflow = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        prepare, collect = workflow.split('      - name: Prepare SSH key\n', 1)[1].split('      - name: Collect due TOP500', 1)
        source = textwrap.dedent(prepare).split("python3 -I -B - <<'PY'\n", 1)[1]
        source = textwrap.dedent(source).split('\nPY\n', 1)[0]
        self.assertIn('SHA256:/5mPWmGBQ6UPnNQDEHLOCy7dCpxdz+FxQ4zVOjqE0F0', source)
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, DEPLOY_HOST='example.invalid', DEPLOY_USER='collector', RUNNER_TEMP=work):
            reply = subprocess.CompletedProcess([], 0, stdout='example.invalid ssh-ed25519 YWJj\n')
            with patch('subprocess.run', return_value=reply), self.assertRaisesRegex(SystemExit, 'HOST_CONTINUITY_PIN_MISMATCH_STOP'):
                exec(compile(source, '<host-pin>', 'exec'), {})
            self.assertFalse((Path(work) / 'anytoour_known_hosts').exists())
        self.assertIn('StrictHostKeyChecking=yes', collect)
        self.assertIn('UserKnownHostsFile=$RUNNER_TEMP/anytoour_known_hosts', collect)
        self.assertNotIn('StrictHostKeyChecking=' + 'no', workflow)


class ExistingCollectorHook(unittest.TestCase):
    def test_independent_telegram_reader(self):
        script = step_shell('Verify existing Telegram receipts without an editor')
        digest = '2' * 64
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name, body in {
                'gh': 'echo current',
                'sleep': 'echo "$1" >> delays',
                'ssh': 'echo "$*" >> calls; echo "MONITOR_POST_FEED_RESULT=$RESPONSE"',
            }.items():
                (work / name).write_text('#!/bin/bash\n' + body + '\n')
                (work / name).chmod(0o700)
            env = dict(os.environ, PATH=tmp + ':' + os.environ['PATH'], DEPLOY_HOST='host',
                       DEPLOY_USER='user', RUNNER_TEMP=tmp, GITHUB_SHA='current', RECEIPT=digest,
                       VERIFY_BUNDLE=NativeWindowRouting.bundle)
            result = dict(ok=True, mode='telegram_verification', new_posts=0, supplier_calls=0,
                          site_writes=0, receipt_sha256=digest, telegram_verification=dict(pending=0))
            def run(**changes):
                return subprocess.run(['bash', '-c', script], cwd=tmp, timeout=5,
                                      env=dict(env, RESPONSE=json.dumps(dict(result, **changes))),
                                      capture_output=True).returncode
            env['GITHUB_SHA'] = 'obsolete'
            self.assertNotEqual(run(), 0)
            env.update(GITHUB_SHA='current', RECEIPT='bad')
            self.assertNotEqual(run(), 0)
            env.update(RECEIPT=digest, VERIFY_BUNDLE='e' * 64)
            self.assertNotEqual(run(), 0)
            self.assertFalse((work / 'calls').exists())
            env['VERIFY_BUNDLE'] = NativeWindowRouting.bundle
            self.assertNotEqual(run(receipt_sha256='3' * 64), 0)
            self.assertNotEqual(run(new_posts=1), 0)
            self.assertEqual(run(), 0)
            self.assertEqual(run(telegram_verification=dict(pending=1)), 0)
            calls = (work / 'calls').read_text().splitlines()
            self.assertEqual(len(calls), 5)
            self.assertEqual((work / 'delays').read_text().splitlines()[-2:], ['0', '330'])
            env['VERIFY_BUNDLE'] = 'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407'
            self.assertEqual(run(), 0)
            self.assertIn(env['VERIFY_BUNDLE'], (work / 'calls').read_text().splitlines()[-1])
            env['VERIFY_BUNDLE'] = NativeWindowRouting.bundle
            self.assertIn(env['VERIFY_BUNDLE'], calls[0])
            for ads in [None, {}, dict(pending='0'), dict(pending=False)]:
                self.assertNotEqual(run(telegram_ads=ads), 0)
            for original, ads, delays in [(0, 0, ['0']), (0, 2, ['0', '330']), (2, 0, ['0', '330'])]:
                response = dict(result, telegram_verification=dict(pending=original),
                                telegram_ads=dict(pending=ads, confirmed=[123]))
                (work / 'delays').write_text('')
                verified = subprocess.run(['bash', '-c', script], cwd=tmp, timeout=5,
                                          env=dict(env, RESPONSE=json.dumps(response)),
                                          capture_output=True, check=True, text=True)
                self.assertEqual((work / 'delays').read_text().splitlines(), delays)
                lines = verified.stdout.splitlines()
                self.assertEqual(len(lines), len(delays))
                for line in lines:
                    self.assertTrue(line.startswith('PRICE_TELEGRAM_VERIFIED '))
                    payload = json.loads(line.split(' ', 1)[1])
                    self.assertEqual(payload['telegram_ads'], response['telegram_ads'])
                    self.assertEqual(payload['telegram_verification'], response['telegram_verification'])
            calls = (work / 'calls').read_text().splitlines()
            for call in calls:
                self.assertIn('StrictHostKeyChecking=yes', call)
                self.assertIn('sha256sum ', call)
                self.assertTrue(call.endswith("--verify-telegram '" + digest + "'"))
                self.assertNotIn('--native-receipt', call)

    def test_second_check_preserves_the_original_receipt_across_one_merge(self):
        script = step_shell('Verify existing Telegram receipts without an editor')
        workflow = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        old, tip, other = 'a' * 40, 'b' * 40, 'c' * 40
        check = workflow.replace('\n  validate:\n', '\n  validate:\n    # only validation changed\n')
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name, body in {
                'sleep': 'echo "$1" >> delays',
                'ssh': 'echo "$*" >> calls; echo "MONITOR_POST_FEED_RESULT=$RESPONSE"',
                'gh': """
set -eu
case "$*" in
  "api repos/pyatkoff/poisk-turov-test/git/ref/heads/main --jq .object.sha")
    head -1 heads; sed -i 1d heads ;;
  "api repos/pyatkoff/poisk-turov-test/git/commits/$TIP") cat commit ;;
  *"collect-anytour-tours.yml?ref=$GITHUB_SHA") cat old ;;
  *"collect-anytour-tours.yml?ref=$TIP") cat new ;;
  *) exit 99 ;;
esac
""",
            }.items():
                (work / name).write_text('#!/bin/bash\n' + body + '\n')
                (work / name).chmod(0o700)
            result = dict(ok=True, mode='telegram_verification', new_posts=0, supplier_calls=0,
                          site_writes=0, receipt_sha256='2'*64, telegram_verification=dict(pending=1))
            env = dict(os.environ, PATH=tmp + ':' + os.environ['PATH'], DEPLOY_HOST='host',
                       DEPLOY_USER='user', RUNNER_TEMP=tmp, GITHUB_SHA=old, RECEIPT='2'*64,
                       VERIFY_BUNDLE=NativeWindowRouting.bundle, TIP=tip)
            def run(ok, calls=1, parents=(old, other), sha=tip, heads=(old, tip, tip),
                    before=workflow, after=check, **changes):
                (work/'heads').write_text(''.join(i+'\n' for i in heads))
                (work/'commit').write_text(json.dumps(dict(sha=sha,parents=[dict(sha=i) for i in parents])))
                for k,v in [('calls',''),('delays',''),('old',before),('new',after)]:
                    (work/k).write_text(v)
                r = subprocess.run(['bash','-c',script],cwd=tmp,timeout=8,capture_output=True,
                                   env=dict(env,RESPONSE=json.dumps(dict(result,**changes))))
                self.assertEqual(r.returncode == 0,ok,r.stderr[-300:])
                sent=(work/'calls').read_text().splitlines()
                self.assertEqual(len(sent),calls)
                if sent:
                    self.assertEqual(len(set(sent)),1)
                    self.assertTrue(sent[0].endswith("--verify-telegram '"+'2'*64+"'"))
            run(True,2)
            run(True,2,parents=(old,),after=workflow)
            run(True,2,telegram_verification=dict(pending=0),telegram_ads=dict(pending=2))
            run(True,telegram_verification=dict(pending=0))
            run(False,0,heads=(tip,tip))
            run(False,heads=(old,tip,other))
            run(False,heads=(old,tip,''))
            run(False,parents=(other,old))
            run(False,parents=())
            run(False,sha=other)
            run(False,before='',after='')
            run(False,after=workflow.replace('  telegram-verification:', '  disabled:'))
            run(False,after=workflow.replace('  collect-production:', '  another:'))
            run(False,after=workflow.replace('  validate:', '  validate:\n  another:'))
            run(False,after=workflow.replace('  validate:', '  validate:\n  validate:'))
            run(False,after=workflow.replace('contents: read','contents: none'))
            run(False,after=workflow.replace(NativeWindowRouting.bundle, '3'*64))
            run(False,after=workflow.replace('  telegram-verification:', '  telegram-verification:\n    # updated'))
            run(False,after=workflow.replace('  collect-production:', '  collect-production:\n    # updated'))
            run(False,receipt_sha256='1'*64)
            run(False,telegram_verification=dict(pending=-1))
            run(False,telegram_ads=dict(pending=0.5))
            run(False,new_posts=1)

    def test_route_before_any_production_checkout(self):
        name = 'Verify PRICE publication route'
        production = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text().split('  collect-production:', 1)[1]
        self.assertTrue(production.split('    steps: &price_stages', 1)[1].lstrip().startswith('- name: ' + name))
        self.assertEqual(production.count("steps.price_route.outputs.route == 'backfill'"), 4)
        self.assertEqual(production.count("steps.price_route.outputs.route == 'price'"), 1)
        self.assertEqual(production.count("steps.price_route.outputs.route == 'scheduled'"), 5)
        for event, receipt, route in [
            ('workflow_run', '', 'price'), ('workflow_dispatch', 'a'*64, 'price'),
            ('workflow_dispatch', '', None), ('schedule', '', 'scheduled'),
            ('schedule', 'a'*64, None), ('workflow_run', 'a'*64, None),
            ('schedule', ' ', None), ('workflow_run', ' ', None),
            ('workflow_dispatch', ' ', None), ('workflow_dispatch', 'a'*63, None),
            ('workflow_dispatch', 'a'*64+'\n', None), ('push', '', None), ('pull_request', '', None),
        ]:
            for attempt in ('1', '2'):
                with self.subTest(event=event, receipt=receipt, attempt=attempt), tempfile.TemporaryDirectory() as tmp:
                    out = Path(tmp) / 'out'
                    out.touch()
                    result = subprocess.run(['bash', '-c', step_shell(name)], cwd=tmp,
                        env=dict(GITHUB_OUTPUT=str(out), GITHUB_RUN_ATTEMPT=attempt,
                                 GITHUB_EVENT_NAME=event, REQUESTED_RECEIPT=receipt))
                    expected = route if attempt == '1' else None
                    self.assertEqual(result.returncode == 0, bool(expected))
                    self.assertEqual(out.read_text(), f'route={expected}\n' if expected else '')

    def test_collector_run_expression_fits_runner_limit(self):
        script = collector_shell()
        if '${{' in script:
            self.assertLessEqual(len(script.encode('utf-8')), 21000,
                                 'GitHub Actions evaluates this entire run block as one expression')

    def test_shared_delivery_source_is_watched_and_loaded_before_use(self):
        workflow = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        for event in ('pull_request', 'push'):
            with self.subTest(event=event):
                trigger = workflow.split(f'\n  {event}:\n', 1)[1]
                trigger = re.split(r'(?m)^  \w+:', trigger, maxsplit=1)[0]
                self.assertIn(f"      - '{SHARED_HELPERS}'", trigger.split('    paths:\n', 1)[1].splitlines())
        script = collector_shell()
        self.assertEqual(script.splitlines().count('source ' + SHARED_HELPERS), 1)
        self.assertLess(script.index('source ' + SHARED_HELPERS), script.index('deliver_shared_helpers \\'))
        self.assertNotIn('deliver_shared_helpers() {', script)

    def test_validation_and_production_pin_the_same_publisher_commit(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        blocks = re.split(r'(?m)^      - ', source)[1:]
        publishers = [block for block in blocks
                      if re.search(r'(?m)^          repository: pyatkoff/max-search-bot$', block)]
        self.assertEqual(len(publishers), 2, 'validation and production must each check out the publisher')
        refs = []
        for block in publishers:
            values = re.findall(r'(?m)^          ref:\s*(\S+)\s*$', block)
            self.assertEqual(len(values), 1, 'each publisher checkout needs one explicit ref')
            self.assertRegex(values[0], r'\A[0-9a-f]{40}\Z', 'publisher ref must be an immutable commit')
            refs.append(values[0])
        self.assertEqual(refs[0], refs[1], 'production must use the publisher checked by validation')

    def test_sparse_publisher_matches_full_bundle(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        validation, production = with_worker(source, CALC).split('\n  collect-production:\n', 1)
        self.assertNotIn('sparse-checkout:', validation)
        checkout = production.split('      - name: Exact existing post and feed publisher callback\n', 1)[1]
        checkout = checkout.split('\n      - ', 1)[0]
        self.assertIn('          sparse-checkout-cone-mode: false', checkout.splitlines())
        paths = re.findall(r'^            (/[^\n]+)$', checkout.split('sparse-checkout: |\n')[1], re.M)
        self.assertEqual(len(paths), 40)
        self.assertIn("/tools/direct_demand/operations/monitor-price-journal-delta-codec.php", paths)
        self.assertIn("/tools/direct_demand/operations/monitor-price-journal-delta-tail.php", paths)
        self.assertIn('/tools/direct_demand/operations/monitor-price-ready-pass.php', paths)
        self.assertIn("/tools/direct_demand/operations/monitor-price-minima.php", paths)
        self.assertIn("/tools/direct_demand/operations/monitor-price-vitrine-adapter-v2.php", paths)
        for unit in ('expiry', 'expiry-plan', 'expiry-transaction'):
            self.assertIn(f"/tools/direct_demand/operations/monitor-price-{unit}.php", paths)
            self.assertIn(f"php hotel-price-publisher/tools/direct_demand/operations/test-monitor-price-{unit}.php", validation)
        for unit in ('queue', 'queue-integration', 'telegram-preflight', 'live-xml'):
            self.assertIn(f"php hotel-price-publisher/tools/direct_demand/operations/test-monitor-price-{unit}.php", validation)
        self.assertEqual(len(set(paths)), 40)
        for name in ('monitor-price-vitrine-adapter-v2', 'monitor-price-minima', 'telegram-delivery-faults', 'telegram-delivery-max-only', 'monitor-price-fifo',
                     'monitor-price-verify-batch', 'telegram-delivery-routes',
                     'telegram-delivery-journal', 'telegram-delivery-race', 'telegram-delivery-adapter',
                     'telegram-delivery-transport', 'telegram-delivery-resume', 'telegram-recovery14'):
            self.assertIn(f"php hotel-price-publisher/tools/direct_demand/operations/test-{name}.php", validation)
        xml_inputs = {
            'monitor-price-hotel-xml-evidence.json': '93502a6b6e95d318737e5b06e5defc1bcfab173ae2fef34c621a8d3fcf77f305',
            'monitor-price-transferred-204-bindings.json': '945b36e562ece39385012f9fa2b1abc86d1c6ccf491ace73f03bdf2f1854adf2',
            'telegram-538.json': 'd0b2e770fa646e8f4e96e042e3bd360c50c4ee7fd7a098b138527ffd9351f1fd',
            'telegram-218.json': '7e71df459a0f768e40d765afa2307a51883b6120b84b8600b452c6267f8ccc1d',
            'telegram-1589-routes.json': '0a65b3f998c90c2edfab188575af65ecf02f667979211cec356382d0b22c8eb5',
        }
        for name in xml_inputs:
            self.assertIn('/tools/direct_demand/operations/' + name, paths)
        for part in ("plan", "recovery", "native"):
            self.assertIn(f"/tools/direct_demand/operations/monitor-price-original-{part}.php", paths)
        for path in paths:
            self.assertRegex(path, r'^/tools/direct_demand/operations/[a-z0-9-]+\.(php|py|json|json\.gz)$')

        # Use the same immutable source as the full validation checkout, without network I/O.
        full = Path(os.environ.get('PRICE_PUBLISHER_SOURCE', ROOT / 'hotel-price-publisher'))
        if not full.is_dir() and not os.environ.get('GITHUB_ACTIONS'):
            self.skipTest('set PRICE_PUBLISHER_SOURCE to the pinned publisher checkout')
        revision = re.search(r'(?m)^          ref: ([a-f0-9]{40})$', checkout)[1]
        self.assertEqual(subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=full, text=True).strip(), revision)
        with tempfile.TemporaryDirectory() as tmp:
            sparse = Path(tmp) / 'publisher'
            sparse.mkdir()
            def git(*args, data=None):
                subprocess.run(['git', *args], cwd=sparse, check=True, input=data, text=True, timeout=30)
            git('init', '-q')
            git('-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always',
                'fetch', '-q', '--depth=1', str(full.resolve()), revision)
            git('sparse-checkout', 'set', '--no-cone', '--stdin', data='\n'.join(paths) + '\n')
            git('checkout', '-q', '--detach', revision)
            actual = {'/' + p.relative_to(sparse).as_posix() for p in sparse.rglob('*')
                      if '.git' not in p.relative_to(sparse).parts and p.is_file()}
            self.assertEqual(actual, set(paths))
            for name, digest in xml_inputs.items():
                evidence = sparse / 'tools/direct_demand/operations' / name
                self.assertEqual(hashlib.sha256(evidence.read_bytes()).hexdigest(), digest)
            def build(root, name):
                out = Path(tmp) / name
                subprocess.run(['python3', '-I', '-B', 'tools/direct_demand/operations/build-monitor-price-hook.py',
                                str(out)], cwd=root, check=True, timeout=30)
                return out.read_bytes()
            expected = build(full, 'full.php')
            self.assertEqual(build(sparse, 'small.php'), expected)
            # PRICE must build without an APP checkout, Manager3 or Git history.
            isolated = Path(tmp) / 'price-only'
            shutil.copytree(sparse, isolated, ignore=shutil.ignore_patterns('.git'))
            package = build(isolated, 'isolated.php')
            self.assertEqual(package, expected)
            digest = hashlib.sha256(package).hexdigest()
            for stage in (validation, production):
                self.assertIn("""monitor-price-hook.php" | cut -d' ' -f1)" = """ + digest, stage)

    def test_price27316_compatible_bundle_is_checked_before_production_copy(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        expected = '7e253d62874c3a289bef8f6f227ba765b818f08d97058cee42f4317c8c39e15d'
        self.assertEqual(source.count('ref: bccb3665f3efebcc84ab8f87ddf7cb64e0e09e66'), 2)
        guard = 'test "$(sha256sum "$RUNNER_TEMP/monitor-price-hook.php" | cut -d' + "' '" + ' -f1)" = ' + expected
        self.assertEqual(source.count(guard), 2)
        self.assertIn('php hotel-price-publisher/tools/direct_demand/operations/test-monitor-price-27316-cycle.php', source)
        production = source.split('\n  collect-production:\n', 1)[1]
        self.assertLess(production.index(guard), production.index('      - name: Prepare SSH key'))
        self.assertNotIn('"$RUNNER_TEMP/monitor-price-hook.php"', collector_shell())

    def test_validation_covers_both_priced_xml_modes(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        validation, production = source.split('\n  collect-production:\n', 1)
        for flag in ('--priced-off', '--priced-on', '--owner5-off', '--owner5-on'):
            command = ('php -d allow_url_fopen=0 -d error_reporting=-1 '
                       'hotel-price-publisher/tools/direct_demand/operations/test-monitor-price-live-xml.php ' + flag)
            self.assertEqual(validation.count(command), 1)
            self.assertNotIn(command, production)

    def test_native_observer_supports_the_admitted_publisher_transition(self):
        registered = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        files = registered.split("'monitor-price-hook.php' => [\n", 1)[1].split('],', 1)[0]
        self.assertEqual(re.findall(r"'([0-9a-f]{64})'", files), [
            '45e6ef6fdad1f53f8ae1fb5b2779cabe17f24e842e80eda88e972e950085b41a',
            '3e4f565d83660372236485ec628f8bdacd64517381eec6e9e5e5c26726df72e5',
            'effa88e89d10dc032d5590ec36665e8eafd11dfc009f490812c16b30bfff400c',
            '5f36af7994f125a0484827d54a9f79e3315de5aae5879887805f16227758cff5',
            '928ac44999ae000de17df4f23c6ebd8307ad3e9898097247c70bc4ea08f6ac12',
            '7ef9ab94482470655f3ef1a0d1ac3c99bc83ae3b862ba1646af91bda16ed32d5',
            'add77da5702a16c16227a50f5c49e28a40b382d0a0d579192675bb1eaf516adf',
            '39d76213927ea7f8dab0dd92106c19bdc2af7d53f4b0f79558fa3b823afb9200',
            '9d30a93c276578942748ff4975e0986f3f56f67de6e9670a956bd11648607f3e',
            '5da1fb87b4794641ef829ccce956bdac3d6250bbac0359456a66c4b6ce9a2111',
            'e5c2024eee2dc5045526d7370e588b5087dd21acae00c6c774741ce3572656c9',
            'dd4b2c4d152016490284530d95a7e23762cd5b4af92650a370e128ae81e58a39',
            'a53a482d3f1b50f64e92eae337814ac0c23a2f41f4f7a8c2a261605b507923a8',
            'be7ea6fe9ea8f797372df0b75e4fc9924c08cc2ba5447d0ac15c7580d908ea21',
            '162dfe820e30293378f73bdefe85cdaf54db9587a7179a57cdf4a66ef8f389f2',
            '7cf430de4f90b2ae67a98b2cd953956fab711da3609b2bd9976373ccb37f9ceb',
            'e44da931d3c37d6f3bac2c78c96bf7d1418129e635f908b30241b3d5e8869319',
            'e335c1079055dee6760583797b98f5049fec4ae121fcf3e74766fde9de420ac2',
            'b98edd14b56400415dc2e621c8cdfc90614ce35a87f0dd7a16597fd6cae8a75a',
            '714404ad63931be0453a2de47bda157c4b1f3a766e7bc3274e8b62f0e81e377e',
            'f4b7cb63bd791da549d2d37469f7c8aec34c57311f726dd2f09ca66ef1979845',
            '3ac289ebbfc7a37b5e8ed46ea8d9463b04f607c8d6e7e4ca14571a22f3e69554',
            '7e33199388c6b4ce0ea15c841238f98e66da7cdff7707f371543f6790613f6f9',
            'bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935',
            'b473763c75b64f5b3da94162888055f979d1a32765f884b1d67300d8605cd3e7',
            'dcd2f232a81bee5d05c9ee4a32dcb939a9f7ae039c3ac5acc24daf1622c174a0',
            'b2f99d000bb98cd6baa26885bfac7acea46c96020accb0be0a5bf2b76c6ce09c',
            '80e273d701768dc9014621114787ac2ac6b659fa289cc5bbd8a4c89f59c8f48a',
            'b0e82f75df43ec0d8a024dcb9f5b3216d6d16bcb80b7ddc2d53ae88ca14fdc84',
            'fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a',
            'd5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564',
            '6ad9892c40ce82d6d30248c5225018a538dc91641c5484279ca88580b5580ac2',
            'a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e',
            '382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9',
            '97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444',
            '7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e',
            '4ddc6b868551a992dfefcb9a14e04ab8d0d254e4f0862de2338a482b2ea4a6ea',
            '8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80',
            '5945663087e91e56938a0638a1aededcc6095f221b977ae9f112ac3593d22858',
            '004ed6f55dd84ed69bc424cd83fd7db8d9cd9d0f9bfa3e4fbaddcc2ea316ef76',
            'e10aa6fc46863ab0c1065cfa2f253488fde0c7f26a68b05246f7400fc05c8189',
            '262ff7bb335dfda6c11d97798c071e87cd64e5667252094bd99c48348c01142e',
            '9215fd2f79643e425e81c5101917c811ba6ee1f5518ede4b970c6dd95cbad8ff',
            'f8e7dd7b2adc4032e35f5247bddb93fb64642076bab89520567d7d58c6c806eb',
            'c24c91cab638634f7c352407bc8ed68d4f618c8591fb3e2f9da9ec1c3b6e776a',
            '88fa1453c13f787a9aef6a5ddb98bb7d6cc4747de0ef619b1a02f55f538d55a6',
            '9aa376c25ac14076269d1bc759f72f33835cff3dae458f75694631ece484305d',
            'c42e4b83f416320e997134d6d73d23810e64666a6e56784231f948a11bcb6717',
            '4317501de9d6ec7f99397beec1482671e832cf75530cef34a079ad07b67dee4a',
            '925829465c37d2d2dbb11e93b9b3073b4cfaf8389cb9913896f66bfcc587b403',
            '92b4f142e4d06f82928cd5c9e2357c2df74a32132fa70453fb5b6eb3d873cbac',
            '7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2',
            'd445e9431b2e898caa479b92c839e6487063f8925d1427bbaf8cad30658b69fc',
            '995a2f682c54027627f981499f5471b6d7614246c02c3ce0fb19b4838820fb3c',
            'a00b679ec1ce4870bcaf80a1a72181b2d8493ed9d40f436869227e6356c3ac57',
            '9f657b58bff7381068003a830997b404d7bc543d63cc3eb1bfcdea44ef51492b',
            '96b271c3d932f2ab2fe3cfad2cfb76aa3df5cb7672c553fbab98347635e15ddf',
            '5d390cc2b839dcffd1d7e32b19e2439a8ffbe8cf6e561678acbb0127cc418a7e',
            'f44dafaa011c824da6e7e913c4e44234d5f4c223154bed9662ef47e35f802395',
            '209146cf0bc69bdaaa9efa1799e33712a0b5a29097b30f04ea71e89b30f9799e',
            'b95fbd11fa3ff12ebc6d148a0695bf02e29ff9c9904606c0cceeed3d6f4d7064',
            'ff52cd2f9e111674f2597c8c570df7a47788af252320304f996951032ad37ccc',
            'ebac0ef69f6ae3b97cb340548751280d6476b6d3f100eef52a4be97d2032bc8e',
            '5fb0e2006aace883125f23b53592cab6a0375a60acf9fff33db325c1e852c778',
            'c602a92508bf1ffc21b85be1a7720edeb2aa555f64d236d3a1859b6e627cedba',
            'b9433412a6e8f73e068837cdce9993fad9e1831181be4356ea2767e20ebda837',
            'f7d511dc9a049c78e162dd02454a123a991265c37b80a12a45e9f9e16ab6e2ff',
            'ecec61ce2ebdb6dec34e2e77de0f1cd6dd2556ff8b66f56df23b9e103d3e383c',
            'e09bf4e58602ef823c3766a24c23396ff7ffbb043032a71152a54d5d51e44c92',
            'c43d0a0e842fc69f63393cbcc6fa8943e08477abf4a8999e6c7f81b6d280c2b0',
            '1595166c9ed5816bedf7f9add0fdaeb8ad2053fa37105ec2fa8abf7d8125b28a',
            'db66993c6831ec589aa122b86cc1c126ef5f53ca75399ef431045c7f974072d3',
            '8c25f111f2e3177bfbed88c1c024fdc140cd7a6a7b910226c9eab8d01c48302f',
            '4b25e632686613092d537538d0821c7aab97bdaf2119f0cb8c79ba210f15184e',
            'c9e591ecc44c5c4bc8240e674c55692766eb20c9fdf463d61d0c587e95d54d10',
            '37368747aa1a79e20d25038a71d89493ba605bcce9a33833ac7c54af26f7d9d0',
            '53a2130629b1d58b3ecf7d942e326ae23980dfb95951f6f31d47d93d4d2c3447',
            '1d41f74aa78eb5a0b7864013c56f0f9a4e0d2021b55c14278906c0bfa679cade',
            '1de48697914d5856bccba2ff965d294127c16994c5f13079d7f4791d4b2b0dfb',
            '22d2a8488456003e2912b912e7bf93ac23f74c72e26bcb99e19d9019e199943b',
            '6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be',
            '3fb0bc81c98723c18eab340e686755355262517415d60b69e552c9530acfdb66',
            '7e253d62874c3a289bef8f6f227ba765b818f08d97058cee42f4317c8c39e15d',
            'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407',
            'bf8a724c29c7e73eee0d9ef26ae2a3eae618c8f2268af72dd7234762ae2eafc6',
            '20fd450f8bf0c720c5da37426c427213ad97f85f0d7ce0bb7fa278d1e80b2783',
            '14c2b7b33f0b0334cb58eea097c2bd4a71e74e9557ba88c1c33f7bd475c2e16a',
            'a84cf6c67a5cfd73cb9bb683213eb5119a8faf3e0a4f2688ea4f95c2dce01130',
            '9562bbd7302cdf467265fbd63ff6d83c34fa93287f9b7027e6f20c4a448fd53e',
            'e9d3a619ea7e79894cc42489fce6fd95b3fe0c9926bf56dd67dcbe476dc3428a',
            'e5a28baa8276ecad9da44bd8c0e1c2b6f41748cacb9889c91cf8721c6265db2f',
            '7107fee84c004178dad2d716c614a59fae5011fe1bb3100bc5f622fd94994b4d',
            'ebbfc60f64c04e69cfa87e51ef2054acd795ca38df8733945cbf7cd2d574a522',
            'ef442b1b5d2394652f47bfd96a6ad644afab4ad7505db9e0cd70ec2de3d0e82f',
            'fe60ce3dcb7370bd6aae8396ebf0e2e0dc8a1488694b4519df63948d95b55b4a',
            'd60ea6c0a675be91a60d596bde5dcf3b83a3374d9ec5e07bcfb56ef8bf57cbc5',
            '8bbc181322a61cf4760794b2c7b0ff9f25293f83552951d128a46bf8bca29226',
            '5d0ad7446867ec65d0a6dd3d631221f4e61b8c7bd8c3be822d3d6f16b58a39dd',
            '7d2cfb9817073e29fd6fe6df2db1d30eab8704338659c9fbef88d3b837cd56e5',
            '6524f98cc24e10124dd59abc45e49cd6aa8bd543dfc5846f0010b39d82e376cd',
            '1110931e399e137a6dca721d6812811ad19245492a730599199cb58151edd80d',
            '0e6e88cb74051888fa82e64939e7ab7c921c5664c637e6d2e31e2618700fcfbe',
            '11c828a299511ae5c7eed277485f5ccb7dbf5e701a574869c11c91c90471fd29',
            'dc55e0ab63a097756d30822209691e0a5801f8bc38ecd631dacad907265f9c8d',
            'f09f90c34084762c7bbfcca96ed07792b77b9a9ed9dac1d47d521073d46840d8',
            'bd7afeb00aeadf74695f2a58f6a8d747e5cfc35aa0388ebe4af798e4f4229cec',
            '4ea956d1f470d12db18a8e38b36cdd8f5d8096949544b44dc9716b8e9f4e7dbe',
            'bcb2223598a41277faddb814b8db7f8fb3da93ebbf0fe7879736be3ededeca70',
            '78fed153c9aa23e43d7f0c2e66b47e0619d693526b56a2c3fd6dd9f2ce8a4464',
        ])
        self.assertIn("'bundle_sha256'=>$publisher", registered)
        self.assertEqual(registered.count('verifyInstalledFiles($publisher);'), 4)
        encoded = base64.b64encode(registered.encode())
        self.assertLessEqual(len(encoded) + (len(encoded) + 59) // 60, 40000)

    def test_calculation_checkout_excludes_tour_and_publisher_workers(self):
        main = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        prefix, rest = main.split('\n  price-calculation:\n')
        calc, tour = rest.split('\n  tour-maintenance:\n')
        self.assertNotIn('PRICE_CALCULATION_FILES', prefix + tour)
        self.assertNotIn('PRICE_CALCULATION_LOCAL', prefix + tour)
        files = calc.split('      PRICE_CALCULATION_FILES: |\n')[1].split('      PRICE_CALCULATION_LOCAL:')[0]
        paths = [line.strip() for line in files.splitlines()]
        expected = ['/' + x for x in (PRICE_STAGE, SHARED_HELPERS, CALC.relative_to(ROOT).as_posix())]
        expected += ['/' + x for x in re.findall(r'(?<!/)v2/data/[a-z0-9-]+\.php', CALC.read_text())]
        self.assertCountEqual(paths, expected)
        self.assertEqual(len(set(paths)), 12)
        self.assertIn('      PRICE_CALCULATION_LOCAL: /v2/data/price-observer-v1.php\n', calc)
        self.assertEqual(calc.count('actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'), 2)
        self.assertEqual(calc.count('persist-credentials: false'), 2)
        for key in ('FILES', 'LOCAL'):
            self.assertIn('          sparse-checkout-cone-mode: false\n'
                          '          sparse-checkout: ${{ env.PRICE_CALCULATION_' + key + ' }}\n', calc)
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for path in paths + ['/' + TOUR_STAGE, '/scripts/deploy/price_publication.sh']:
                target = work / path[1:]
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / path[1:], target)
            def git(*args, data=None):
                subprocess.run(['git', *args], cwd=work, input=data, text=True, timeout=15, check=True)
            git('init', '-q')
            git('add', '.')
            git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture')
            git('sparse-checkout', 'set', '--no-cone', '--stdin', data='\n'.join(paths) + '\n')
            actual = sorted('/' + x.relative_to(work).as_posix() for x in work.rglob('*')
                            if x.is_file() and '.git' not in x.relative_to(work).parts)
            self.assertEqual(actual, sorted(paths))

    def test_publisher_queue_is_independent_of_calculation_and_tours(self):
        source = with_worker((ROOT / '.github/workflows/collect-anytour-tours.yml').read_text(), CALC)
        top, jobs = source.split('\njobs:\n', 1)
        validate, production = jobs.split('\n  collect-production:\n', 1)
        self.assertNotIn('\n    concurrency:', validate)
        self.assertEqual(top.count('\nconcurrency:'), 1)
        self.assertEqual(top.split('\nconcurrency:\n')[1].strip(), (
            "group: ${{ github.event_name == 'workflow_dispatch' && inputs.native_receipt_sha256 == '' "
            "&& 'anytour-scheduled-tour-collector' || format('anytour-price-run-{0}', github.run_id) }}\n"
            "  cancel-in-progress: false\n  queue: max"))
        self.assertEqual(source.count('\n    concurrency:'), 5)
        self.assertEqual(source.count('      queue: max'), 5)
        reader = source.split('  telegram-verification:', 1)[1].split('  price-minima:', 1)[0]
        self.assertIn('group: anytour-price-telegram-verification', reader)
        self.assertIn('needs: collect-production', reader)
        self.assertNotIn('price_publication.sh', reader)
        publisher, rest = production.split('\n  price-calculation:\n')
        calc, tours = rest.split('\n  tour-maintenance:\n')
        self.assertIn('group: anytour-price-publication\n      cancel-in-progress: false', publisher)
        self.assertNotIn('anytour-scheduled-tour-collector', publisher)
        self.assertIn('group: anytour-price-calculation\n      cancel-in-progress: false', calc)
        self.assertNotIn('anytour-scheduled-tour-collector', calc)
        self.assertIn("group: ${{ github.event_name == 'workflow_dispatch' && 'anytour-price-calculation' "
                      "|| 'anytour-scheduled-tour-collector' }}\n      cancel-in-progress: false", tours)
        self.assertNotIn('top500-daily-collector', publisher)
        self.assertNotIn('monitor-price-hook', tours)
        self.assertIn('needs: validate', calc)
        self.assertNotIn('collect-production', rest)
        self.assertIn('needs: [validate, price-calculation, validate-tours]', tours)
        self.assertIn("needs.validate-tours.result == 'success'", tours)
        checks, price = validate.split('\n  validate:\n')
        self.assertIn('  validate-tours:', checks)
        self.assertNotIn('workflow_run', checks)
        self.assertIn("inputs.native_receipt_sha256 == ''", checks)
        for marker in ('seo-offer-image-smoke', 'top500-monthly-plan', 'seasonal-page-gap-plan'):
            self.assertIn(marker, checks)
            self.assertNotIn(marker, price)
        self.assertIn('hotel-monitor-prices-smoke', price)
        for job in (publisher, calc):
            self.assertNotIn('validate-tours', job.split('\n    steps:', 1)[0])
            self.assertNotIn('needs.validate-tours', job)
        self.assertNotIn('v2/data/hotel-monitor-prices', calc.split('          scp ', 1)[1] + tours)
        self.assertIn("needs.price-calculation.result == 'success'", tours)
        self.assertIn('steps: *maintenance_steps', tours)
        self.assertIn('steps: &maintenance_steps', calc)
        self.assertNotIn('steps.maintenance', publisher)
        self.assertIn("ROUTE: ${{ github.event_name == 'schedule' && 'scheduled' || 'backfill' }}", calc)

    def test_tour_handoff_refuses_price_events_and_replays(self):
        shell = step_shell('Check maintenance handoff before checkout')
        for event in ('schedule', 'workflow_dispatch', 'workflow_run'):
            for route in ('scheduled', 'backfill', 'price', ''):
                for attempt, receipt in [('1',''), ('2',''), ('1','a'*64)]:
                    with self.subTest(event=event, route=route, attempt=attempt, receipt=receipt):
                        ok = (attempt == '1' and not receipt and (event,route) in
                              [('schedule','scheduled'),('workflow_dispatch','backfill')])
                        result = subprocess.run(['bash','-c',shell], capture_output=True, text=True,
                            env=dict(GITHUB_EVENT_NAME=event, GITHUB_RUN_ATTEMPT=attempt,
                                     ROUTE=route, REQUESTED_RECEIPT=receipt, GITHUB_OUTPUT='/dev/stdout'))
                        self.assertEqual(result.returncode == 0, ok, result.stderr)
                        self.assertEqual(result.stdout, f'route={route}\n' if ok else '')

    def test_observer_deploy_uses_single_reviewed_source(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        production = with_worker(source, CALC).split('  collect-production:', 1)[1]
        self.assertIn('ref: 1e5f19caf4364e1fa2d75e04be7a2fa8c63acf65', production)
        self.assertIn('            local-tv-source/v2/data/price-observer-v1.php \\\n', production)
        self.assertNotIn('            v2/data/price-observer-v1.php \\\n', production)
        self.assertEqual(production.count('            local-tv-source/v2/data/price-observer-v1.php \\\n'), 1)
        self.assertIn('  local-tv-source/v2/data/local-tv-catalog-v1.php \\\n', (ROOT / TOUR_STAGE).read_text())
        self.assertIn('            v2/data/db-v1.php \\\n', production)
        # MAIN still owns DB/price helpers, but blanket SCP must not rewrite
        # their metadata on every successful scheduled delivery.
        helpers = production.split('          deliver_shared_helpers \\\n', 1)[1].split('          scp ', 1)[0]
        self.assertEqual(re.findall(r'v2/data/([a-z0-9-]+\.php)', helpers),
                         ['db-v1.php', 'price-segment-v1.php', 'price-confidence-v1.php', 'price-intelligence-v1.php', 'hotel-monitor-prices-v1.php', 'hotel-monitor-prices-read-v1.php'])
        copied = production.split('          scp "${opts[@]}" \\\n', 1)[1].split('          ssh ', 1)[0]
        for name in ('db-v1.php', 'price-segment-v1.php', 'price-confidence-v1.php', 'price-intelligence-v1.php', 'hotel-monitor-prices-v1.php', 'hotel-monitor-prices-read-v1.php'):
            self.assertNotIn('v2/data/'+name, copied)
        self.assertNotIn("workflow_run", production.split("\n  price-calculation:\n", 1)[1])

    def test_production_keeps_its_event_and_successful_validation_gate(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        production = source.split('\n  collect-production:\n', 1)[1].split('\n    steps: &price_stages\n', 1)[0]
        self.assertNotIn("github.event_name == 'schedule'",production)
        self.assertIn("github.event_name == 'workflow_dispatch' && inputs.native_receipt_sha256 != ''",production)
        self.assertNotIn("github.event_name == 'workflow_run'",production)
        self.assertIn("github.run_attempt == '1'",production)
        self.assertIn('\n    needs: [validate, price-minima]\n', production)
        self.assertIn("needs.validate.result == 'success'", production)
        self.assertNotIn("github.event_name == 'workflow_run' && needs.price-minima.result == 'success'", production)
        top = source.split("\njobs:\n", 1)[0]
        self.assertNotIn("\n  workflow_run:", top)
        self.assertIn("    - cron: '7 * * * *'", top)
        self.assertIn("  workflow_dispatch:", top)
        hint=workflow_step('Check scheduled PRICE window before joining the publisher queue')
        self.assertIn("if: ${{ false }}", hint)
        self.assertIn("needs.price-minima.outputs.snapshot", production)
        calculator = source.split('\n  price-minima:\n',1)[1].split('\n  price-calculation:\n',1)[0]
        self.assertIn('group: anytour-price-minima', calculator)
        self.assertIn('steps: *price_stages', calculator)
        self.assertNotIn('collect-production', calculator)
        self.assertIn("needs.validate.outputs.native_proof != ''", calculator)
        self.assertIn('    timeout-minutes: 65', production.splitlines())

    def test_production_publisher_setup_requires_a_successful_receipt(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        validation, production = with_worker(source, CALC).split('\n  collect-production:\n', 1)
        checkout = 'Exact existing post and feed publisher callback'
        # Validation builds the pinned source even though no production receipt exists.
        self.assertIn('name: ' + checkout, validation)
        self.assertNotIn('steps.price_receipt.', validation)
        ready = "steps.price_receipt.outcome == 'success' && steps.price_receipt.outputs.sha256 != ''"
        stages = [
            (checkout, 'price_checkout'),
            ('Bundle the reviewed existing publisher callback', 'price_bundle'),
            ('Prepare unchanged server connection and host pin', 'price_connection'),
            ('Publish only from the verified native TOP500 receipt', 'price_publish'),
        ]
        for name, stage in stages:
            with self.subTest(step=name):
                block = production.split('      - name: ' + name + '\n', 1)[1]
                block = re.split(r'(?m)^      - ', block, maxsplit=1)[0]
                self.assertIn('        id: ' + stage, block.splitlines())
                self.assertEqual(re.findall(r'(?m)^        if: (.+)$', block), [ready])
                if stage in ('price_checkout', 'price_bundle'):
                    self.assertNotIn('continue-on-error:', block)
            ready += f" && steps.{stage}.outcome == 'success'"
        self.assertIn("if: always() && steps.price_receipt.outputs.sha256 != ''",
                      workflow_step('Remove native recovery connection files'))
        self.assertIn("steps.price_receipt.outcome == 'failure'",
                      workflow_step('Report a failed scheduled PRICE admission'))

    def test_native_receipt_reuses_the_production_job_without_starting_collection(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        production = with_worker(source, CALC).split('  collect-production:', 1)[1]
        select = workflow_step('Select a current PRICE receipt')
        fallback = with_worker(workflow_step('Publish only from the verified native TOP500 receipt'), PUBLISH)
        aux = workflow_step('Collect due TOP500 months and refresh production aggregates')
        self.assertIn('id: price_receipt', select)
        self.assertIn('steps.price_receipt.outputs.sha256', fallback)
        self.assertIn('steps.price_receipt.outputs.sha256', workflow_step('Prepare unchanged server connection and host pin'))
        self.assertLess(production.index('name: Select a current PRICE receipt'),
                        production.index('name: Publish only from the verified native TOP500 receipt'))
        self.assertLess(production.index('name: Publish only from the verified native TOP500 receipt'),
                        production.index('name: Collect due TOP500 months and refresh production aggregates'))
        self.assertNotIn('--nightly', production)
        self.assertNotIn('apply_promoted_hotel_prices.php', production)
        self.assertNotIn('monitor-price-hook.php', aux)
        self.assertNotIn('--native-receipt', fallback)
        self.assertIn('--native-receipt', RELAY.read_text())
        self.assertIn('FEED55_PERMIT_NONE', fallback)
        self.assertIn('PRICE_NATIVE_WINDOW ', fallback)
        after_checks = fallback.split('          done\n', 1)[1]
        after_checks += RELAY.read_text()
        before_ssh = after_checks.split('          relay=', 1)[0]
        self.assertIn('.workflow_sha == $workflow and (.bundle_sha256 == $bundle or .bundle_sha256 == $previous)', fallback)
        self.assertIn('.purpose == "native-top500-price"', fallback)
        self.assertIn("'PRICE_AUTHORITY_REQUEST '", after_checks)
        self.assertIn("['ssh', *ssh_options, target, remote]", after_checks)
        self.assertIn("child.stdin.flush()", after_checks)
        self.assertIn("'{receipt}' '{head}' '{revision}'", after_checks)
        self.assertIn('repos/$repo/git/ref/heads/main', before_ssh)
        self.assertIn('repos/$app/issues/1566', before_ssh)
        self.assertIn('          verify_feed_permit\n', before_ssh)
        self.assertIn('repos/$app/issues/comments/7336465222', before_ssh)
        self.assertIn('" -lt \'{expiry}\' && installed_bundle=', after_checks)
        self.assertIn('&& {{ {guard}; }} && env', after_checks)
        self.assertIn('GITHUB_RUN_ATTEMPT" = 1', fallback)
        self.assertNotIn('top500-daily-collector-v1.php', fallback)
        self.assertNotIn('scp ', fallback)

    def test_native_observer_remains_read_only_and_historical_parser_is_retained(self):
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        self.assertNotIn('\n  workflow_run:\n', source.split('\njobs:\n', 1)[0])
        registered = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        self.assertIn('name: Read TOP500 native receipt for PRICE\n', registered)
        self.assertIn("  push:\n    branches: ['ops/price-hook-reviewed-pass-20261117']", registered)
        self.assertNotIn('\n  schedule:', registered)
        validate = source.split('\n  validate:\n', 1)[1].split('\n  collect-production:\n', 1)[0]
        self.assertIn("github.event.workflow_run.head_sha == '274c8401069f0c8297e2d0ce7d52be0896fbb926'", validate)
        proof = workflow_step('Verify original PRICE receipt before the collector lock')
        self.assertIn('actions/jobs/$native_job/logs', proof)
        self.assertNotIn('issues/comments', proof)
        self.assertNotIn('actions/jobs/$native_job/logs', source.split('  collect-production:', 1)[1])
        self.assertIn('needs.validate.outputs.native_proof', source)
        select = proof + workflow_step('Select a current PRICE receipt')
        for value in (
            '"$expected_head" = 274c8401069f0c8297e2d0ce7d52be0896fbb926',
            'expected_blob=56e467fe8e0c650dfe02268df379dbb926c4e76d',
            'expected_workflow=440742620',
            'expected_workflow=441222060',
            '.run_attempt == 1 and .status == "completed" and .conclusion == "success"',
            'slot <= start < slot + 60',
            "and row['source_counts_usable'] is True and row['sql_busy'] is False",
            'and .workflow_sha == $workflow',
        ):
            self.assertIn(value, select)
        self.assertIn('for _ in {1..15}; do', select)
        self.assertNotIn('issues: write', source)
        no_second_collection = "if: (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.native_receipt_sha256 == '')) && (steps.price_route.outputs.route == 'scheduled' || steps.price_route.outputs.route == 'backfill')"
        production = source.split('\n  collect-production:\n', 1)[1]
        self.assertEqual(production.count(no_second_collection), 4)
        self.assertNotIn("if: github.event_name != 'workflow_dispatch' || inputs.native_receipt_sha256 == ''", production)

    def run_pass(self, event='schedule', attempt=1, collector=0, exact_rollup=0, result_override=None, handoff=None,
                 collector_stdout='', backfill_inputs=None, scp=0, scp_fail_at=1,
                 tamper='', helper_failure=0, dispatch=None, scheduled=0, matrix=0, slow_rollup=False, coverage=0, catalog=0, media=0, failed_history="", failed_lint="", seo=0, daily_rollup=0, module='valid', tour_module='valid', drop_rollup=False):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); binary = root / 'bin'; binary.mkdir(); log = root / 'calls.jsonl'
            fixture_home = root / 'home'
            installed = fixture_home / 'www/anytoour.ru'; (installed / 'data').mkdir(parents=True)
            for path, origin in [('v2/data/db-v1.php', ROOT),
                                 (SHARED_HELPERS, ROOT),
                                 (TOUR_STAGE, ROOT),
                                 (PRICE_STAGE, ROOT),
                                 ('v2/data/rollup-price-daily-v1.php', ROOT),
                                 ('v2/data/rollup-price-daily-exact-v1.php', ROOT),
                                 ('v2/data/price-segment-v1.php', ROOT),
                                 ('v2/data/price-confidence-v1.php', ROOT),
                                 ('v2/data/price-intelligence-v1.php', ROOT),
                                 ('v2/data/hotel-monitor-prices-v1.php', ROOT),
                                 ('v2/data/hotel-monitor-prices-read-v1.php', ROOT),
                                 ('local-tv-source/v2/data/price-observer-v1.php', LOCAL_SOURCE)]:
                destination = root / path; destination.parent.mkdir(parents=True, exist_ok=True)
                source = origin / path.removeprefix('local-tv-source/')
                shutil.copyfile(source, destination)
            # The independent PRICE release owns this installed helper.
            shutil.copyfile(root/'v2/data/hotel-monitor-prices-v1.php', installed/'data/hotel-monitor-prices-v1.php')
            calculation = root / CALC.relative_to(ROOT)
            shutil.copyfile(CALC, calculation)
            tour = root / TOUR_STAGE
            if tour_module == 'missing':
                tour.unlink()
            elif tour_module == 'changed':
                tour.write_text('exit 0\n')
            elif tour_module == 'symlink':
                tour.unlink()
                tour.symlink_to(ROOT / TOUR_STAGE)
            stage = root / PRICE_STAGE
            if module == 'missing':
                stage.unlink()
            elif module == 'changed':
                stage.write_text('exit 0\n')
            elif module == 'symlink':
                stage.unlink()
                stage.symlink_to(ROOT / PRICE_STAGE)
            if dispatch is not None:
                driver = fixture_home / '.anytour-price-result/dispatch-rolling-price.sh'
                driver.parent.mkdir()
                delay = 'echo DISPATCH_STARTED\nsleep 0.1\n' if slow_rollup else ''
                driver.write_text(delay + f'exit {int(dispatch)}\n')
            scripts = {
                'scp': '''#!/usr/bin/env python3
import json,os,shutil,sys
from pathlib import Path
log=Path(os.environ['SCP_TEST_LOG'])
call_number=len(log.read_text().splitlines())+1 if log.exists() else 1
with log.open('a') as f:f.write(json.dumps(sys.argv[1:])+'\\n')
status=int(os.environ['SCP_STATUS']) if call_number==int(os.environ['SCP_FAIL_AT']) else 0
if status==0:
    for arg in sys.argv[1:]:
        if arg in ('v2/data/db-v1.php','local-tv-source/v2/data/price-observer-v1.php',
                   'v2/data/rollup-price-daily-v1.php','v2/data/rollup-price-daily-exact-v1.php'):
            target=Path(os.environ['COLLECTOR_FIXTURE_ROOT'])/'data'/Path(arg).name
            shutil.copyfile(arg,target)
            if target.name==os.environ['COPY_TAMPER']:target.write_text('synthetic corrupted copy')
raise SystemExit(status)
''',
                'ssh': '''#!/usr/bin/env python3
import os,subprocess,sys
from pathlib import Path
command=sys.argv[-1]
if os.environ.get('FAIL_TOUR_LOG')=='1':
    command=''.join(line.replace('>&2','>/dev/full')
                    if '_FAILED status=' in line and 'price_status=' in line
                    else line for line in command.splitlines(keepends=True))
if command=='python3 -' and int(os.environ['HELPER_STATUS']):
    sys.stdin.buffer.read()
    raise SystemExit(int(os.environ['HELPER_STATUS']))
result=subprocess.run(['bash','-c',command],input=sys.stdin.buffer.read())
# Preserve the original readback regression at the actual post-delivery seam.
if command=='python3 -' and result.returncode==0 and os.environ['COPY_TAMPER']=='db-v1.php':
    (Path(os.environ['COLLECTOR_FIXTURE_ROOT'])/'data/db-v1.php').write_text('synthetic corrupted copy')
raise SystemExit(result.returncode)
''',
                'php': '''#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
a=sys.argv[1:]
with open(os.environ['HOOK_TEST_LOG'],'a') as f:f.write(json.dumps(a)+'\\n')
name=Path(a[0]).name
if name=='top500-daily-collector-v1.php':
    sys.stdout.write(os.environ['COLLECTOR_STDOUT'])
    raise SystemExit(int(os.environ['COLLECTOR_STATUS']))
if name=='build-seo-offer-snapshots-v1.php':raise SystemExit(int(os.environ['SEO_STATUS']))
if name=='-l' and Path(a[1]).name==os.environ['FAILED_LINT']:raise SystemExit(27)
if name==os.environ['FAILED_HISTORY']:raise SystemExit(26)
if name=='migrate-hotel-media-v1.php':raise SystemExit(int(os.environ['MEDIA_STATUS']))
if name=='sync-priority-hotels-v1.php':raise SystemExit(int(os.environ['CATALOG_STATUS']))
if name=='top500-coverage-v1.php':raise SystemExit(int(os.environ['COVERAGE_STATUS']))
if name=='scheduled-collector-v1.php':raise SystemExit(int(os.environ['SCHEDULED_STATUS']))
if name=='matrix-collector-v1.php':raise SystemExit(int(os.environ['MATRIX_STATUS']))
if name=='rollup-price-daily-v1.php':raise SystemExit(int(os.environ['DAILY_ROLLUP_STATUS']))
if name=='rollup-price-daily-exact-v1.php':raise SystemExit(int(os.environ['EXACT_ROLLUP_STATUS']))
'''}
            for name, script in scripts.items():
                f=binary/name; f.write_text(script); f.chmod(0o755)
            env=dict(os.environ, HOME=str(fixture_home), PATH=str(binary)+os.pathsep+os.environ['PATH'], RUNNER_TEMP=str(root),
                     HOST_VALUE='fixture.invalid', USER_VALUE='fixture', BUDGET_VALUE='2', MATRIX_BUDGET_VALUE='9',
                     MATRIX_MONTHS_VALUE='12', MONTHLY_BUDGET_VALUE='64', TARGET_MONTH_VALUE='', TARGET_COUNTRY_VALUE='0',
                     HOOK_TEST_LOG=str(log), COLLECTOR_STATUS=str(collector), EXACT_ROLLUP_STATUS=str(exact_rollup),
                     DAILY_ROLLUP_STATUS=str(daily_rollup), COVERAGE_STATUS=str(coverage), CATALOG_STATUS=str(catalog), MEDIA_STATUS=str(media), FAILED_HISTORY=failed_history, FAILED_LINT=failed_lint, SEO_STATUS=str(seo),
                     COLLECTOR_STDOUT=collector_stdout, SCHEDULED_STATUS=str(scheduled), MATRIX_STATUS=str(matrix),
                     SCP_TEST_LOG=str(root/'scp-calls.jsonl'), SCP_STATUS=str(scp), SCP_FAIL_AT=str(scp_fail_at),
                     COLLECTOR_FIXTURE_ROOT=str(installed), COPY_TAMPER=tamper,
                     HELPER_STATUS=str(helper_failure))
            env.update(backfill_inputs or {})
            script = actual_shell(event, attempt)
            env.update(GITHUB_RUN_ID='43205530035', GITHUB_EVENT_NAME=event, GITHUB_RUN_ATTEMPT=str(attempt))
            if result_override is not None:
                script = script.replace('source "$worker"', CALC.read_text())
                marker = '  exec 3>&-'
                self.assertEqual(script.count(marker), 1)
                script = script.replace(marker, '  price_result=' + result_override + '\n' + marker)
            output = root/'aggregate.out'
            def invoke(job, record=''):
                return subprocess.run(['bash','-c',script],env=dict(env,GITHUB_JOB=job,
                    GITHUB_OUTPUT=str(output),PRICE_CALCULATION_RECORD=record),
                    cwd=root,capture_output=True,text=True,timeout=10)
            if event == 'schedule':
                result = invoke('price-calculation')
                if result.returncode == 0:
                    record = output.read_text().strip().removeprefix('record=')
                    if drop_rollup:
                        stage.unlink()
                    follow = invoke('tour-maintenance',record if handoff is None else handoff)
                    follow.stdout = result.stdout + follow.stdout
                    follow.stderr = result.stderr + follow.stderr
                    result = follow
            else:
                result = invoke('tour-maintenance')
            calls=[json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
            scp_log=root/'scp-calls.jsonl'
            self.scp_calls=[json.loads(line) for line in scp_log.read_text().splitlines()] if scp_log.exists() else []
            names=[Path(a[0]).name for a in calls]
            return result,names,calls

    def test_no_recalculation_on_missing_or_foreign_job_output(self):
        for record in ('', 'v1:999:1:direct:bad:bad:0'):
            result,names,_ = self.run_pass(handoff=record)
            self.assertEqual(result.returncode,65)
            self.assertEqual(names.count('rollup-price-daily-v1.php'),1)
            self.assertNotIn('top500-daily-collector-v1.php',names)

    def test_scheduled_stages_do_not_load_each_others_code(self):
        for state in ('missing', 'changed', 'symlink'):
            with self.subTest(state=state):
                result,names,_ = self.run_pass(tour_module=state)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(names.count('rollup-price-daily-v1.php'),1)
                self.assertEqual(names.count('rollup-price-daily-exact-v1.php'),1)
                self.assertNotIn('top500-coverage-v1.php',names)
                result,names,_ = self.run_pass(event='workflow_dispatch',tour_module=state)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual((names,self.scp_calls),([],[]))
        result,names,_ = self.run_pass(drop_rollup=True)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(names.count('rollup-price-daily-v1.php'),1)
        self.assertEqual(names.count('top500-coverage-v1.php'),1)

    def test_tour_code_is_confined_to_maintenance(self):
        workflow = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        self.assertEqual(workflow.count(f"      - '{TOUR_STAGE}'"),2)
        script = collector_shell()
        self.assertLess(script.index('>> "$GITHUB_OUTPUT"'),script.index('source '+TOUR_STAGE))
        for name in ('matrix-collector-v1.php','scheduled-collector-v1.php','top500-daily-collector-v1.php'):
            self.assertNotIn(name,script)
            self.assertIn(name,(ROOT / TOUR_STAGE).read_text())
        result = subprocess.run(['bash',TOUR_STAGE],cwd=ROOT,env=dict(GITHUB_JOB='price-calculation'))
        self.assertEqual(result.returncode,65)

    def test_price_module_is_checked_before_backfill(self):
        for state in ('missing', 'changed', 'symlink'):
            with self.subTest(state=state):
                result, names, _ = self.run_pass(event='workflow_dispatch', module=state)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(self.scp_calls, [])
                self.assertEqual(names, [])

    def test_price_module_owns_only_calculation(self):
        stage = (ROOT / PRICE_STAGE).read_text()
        workflow = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        self.assertEqual(workflow.count(f"      - '{PRICE_STAGE}'"), 2)
        self.assertEqual(collector_shell().count("<<'PRICE_STAGE_END'"), 1)
        self.assertNotIn(' --days=31', collector_shell())
        for forbidden in ('collector-v1', 'monitor-price-hook', 'scp ', 'ssh ', 'build-seo'):
            self.assertNotIn(forbidden, stage)
        for args in ([], ['/unused','direct','43205530035','2','a'*64,'b'*64],
                     ['/unused','direct','wrong','1','a'*64,'b'*64]):
            result = subprocess.run(['bash','-s','--',*args],input=stage,
                                    text=True,capture_output=True)
            self.assertEqual((result.returncode, result.stdout), (64, ''))

    def test_changed_rollup_input_blocks_both_routes_without_recollection(self):
        for filename in ('rollup-price-daily-v1.php', 'rollup-price-daily-exact-v1.php'):
            for dispatch in (None, 0):
                with self.subTest(filename=filename, dispatch=dispatch):
                    result, names, _ = self.run_pass(event='workflow_dispatch', dispatch=dispatch,
                                                    tamper=filename, slow_rollup=True)
                    self.assertEqual(result.returncode, 65, result.stderr)
                    self.assertEqual(names.count('top500-daily-collector-v1.php'), 1)
                    self.assertFalse(any(name.startswith('rollup-') for name in names))
                    self.assertNotIn('DISPATCH_STARTED',result.stdout)
                    self.assertNotIn('PRICE_ROLLUP_START',result.stdout)
                    self.assertNotIn('build-seo-offer-snapshots-v1.php',names)

    def test_failed_price_transfer_stops_before_any_production_php(self):
        result,names,_=self.run_pass(scp=23)
        self.assertEqual(result.returncode,23,result.stderr)
        self.assertEqual(len(self.scp_calls),1)
        self.assertEqual(names,[])

    def test_schedule_refuses_missing_repeated_or_changed_handoff(self):
        original = actual_shell
        for change in ('missing','duplicate','wrong-run','wrong-status'):
            def alter(*args):
                script = original(*args).replace('source "$worker"', CALC.read_text())
                marker, = [line for line in script.splitlines() if "printf 'PRICE_FOLLOWUP " in line]
                replacement = {
                    'missing': ':',
                    'duplicate': marker + '\n' + marker,
                    'wrong-run': marker.replace('PRICE_FOLLOWUP ', 'PRICE_FOLLOWUP other:'),
                    'wrong-status': marker.replace('price_result', '{price_result%:75}:0'),
                }
                return script.replace(marker, replacement[change])
            with self.subTest(change=change), patch(__name__ + '.actual_shell', side_effect=alter):
                result,names,_=self.run_pass(dispatch=75)
                self.assertEqual(result.returncode,65,result.stderr)
                self.assertEqual(len(self.scp_calls),1)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                self.assertNotIn('top500-coverage-v1.php',names)
                self.assertNotIn('monitor-price-hook.php',names)

    def test_tour_transfer_failure_does_not_block_or_repeat_scheduled_calculation(self):
        for failed_copy in (2,3):
            for dispatch in (None,75):
                with self.subTest(failed_copy=failed_copy,dispatch=dispatch):
                    result,names,_=self.run_pass(dispatch=dispatch,scp=23,scp_fail_at=failed_copy)
                    self.assertEqual(result.returncode,dispatch or 23,result.stderr)
                    self.assertEqual(len(self.scp_calls),failed_copy)
                    self.assertEqual(result.stdout.count('PRICE_CALCULATION_RECORD '),1)
                    self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                    self.assertNotIn('top500-coverage-v1.php',names)
                    self.assertNotIn('monitor-price-hook.php',names)
                    self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
            result,names,_=self.run_pass(event='workflow_dispatch',scp=23,scp_fail_at=failed_copy)
            self.assertEqual(result.returncode,23,result.stderr)
            self.assertEqual(names,[])

    def test_failed_shared_delivery_stops_before_scp_or_any_production_php(self):
        result,names,_=self.run_pass(helper_failure=73)
        self.assertEqual(result.returncode,73,result.stderr)
        self.assertEqual(self.scp_calls,[])
        self.assertEqual(names,[])

    def test_mismatched_installed_file_stops_before_any_production_php(self):
        for filename in ('db-v1.php', 'price-observer-v1.php'):
            with self.subTest(filename=filename):
                result, names, _ = self.run_pass(tamper=filename)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('FAILED', result.stdout)
                self.assertNotIn('ANYTOUR_LOCAL_PRICE_READBACK_OK', result.stdout)
                self.assertEqual(names, [])

    def test_schedule_ignores_manual_collection_inputs(self):
        result,names,_=self.run_pass(backfill_inputs={'TARGET_MONTH_VALUE':'invalid','MATRIX_MONTHS_VALUE':'19'})
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
        self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))

    def test_invalid_manual_inputs_stop_before_transfer(self):
        for key,value in [('BUDGET_VALUE','-1'),('MATRIX_BUDGET_VALUE','0'),
                          ('MATRIX_MONTHS_VALUE','0'),('MONTHLY_BUDGET_VALUE','101'),
                          ('TARGET_COUNTRY_VALUE','-1'),('TARGET_MONTH_VALUE','2026-13')]:
            with self.subTest(key=key):
                result,names,_=self.run_pass(event='workflow_dispatch',backfill_inputs={key:value})
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(self.scp_calls,[])
                self.assertEqual(names,[])

    def test_backfill_files_only_travel_with_manual_collection(self):
        for event in ('schedule','workflow_dispatch'):
            with self.subTest(event=event):
                result,names,_=self.run_pass(event=event)
                self.assertEqual(result.returncode,0,result.stderr)
                self.assertEqual(len(self.scp_calls),3)
                files=self.scp_calls[-1]
                self.assertFalse(any('top500' in path for path in self.scp_calls[0]))
                self.assertFalse(any('rollup-' in path for path in files))
                self.assertNotIn('',files)
                for name in ('scheduled-collector-v1.php','matrix-collector-v1.php'):
                    self.assertEqual(files.count('v2/data/'+name),int(event=='workflow_dispatch'))
                    self.assertEqual(names.count(name),int(event=='workflow_dispatch'))
                self.assertIn('v2/data/top500-daily-collector-v1.php',files)
                for name in ('rollup-price-daily-v1.php',
                             'rollup-price-daily-exact-v1.php'):
                    self.assertEqual(self.scp_calls[0].count('v2/data/'+name),1)

    def test_scheduled_collection_keeps_aggregates_without_editing_posts(self):
        result, names, _ = self.run_pass()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('ANYTOUR_LOCAL_PRICE_READBACK_OK db=', result.stdout)
        self.assertNotIn('top500-daily-collector-v1.php', names)
        self.assertNotIn('scheduled-collector-v1.php', names)
        self.assertNotIn('matrix-collector-v1.php', names)
        self.assertNotIn('monitor-price-hook.php', names)
        self.assertNotIn('apply_promoted_hotel_prices.php', names)
        self.assertEqual(names[-13:], ['rollup-price-daily-v1.php', 'rollup-price-daily-exact-v1.php',
                                      '-l', '-l', '-l', '-l', '-l',
                                      'migrate-collection-attempts-v1.php', 'migrate-matrix-collection-v1.php',
                                      'migrate-hotel-media-v1.php',
                                      'sync-priority-hotels-v1.php',
                                      'top500-coverage-v1.php',
                                      'build-seo-offer-snapshots-v1.php'])

    def test_tour_report_failure_does_not_prevent_scheduled_calculation(self):
        for dispatch in (None, 0):
            with self.subTest(dispatch=dispatch):
                result, names, _ = self.run_pass(coverage=23, dispatch=dispatch)
                self.assertEqual(result.returncode, 23, result.stderr)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_END'), 1)
                self.assertEqual(names.count('top500-coverage-v1.php'), 1)
                self.assertEqual(names[-1], 'top500-coverage-v1.php')
                self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
                self.assertNotIn('monitor-price-hook.php', names)

    def test_tour_lint_failure_stops_only_before_tour_work_on_schedule(self):
        checks=['sync-priority-hotels-v1.php','top500-daily-plan-v1.php',
                'top500-monthly-plan-v1.php','seasonal-page-gap-plan-v1.php',
                'top500-daily-collector-v1.php']
        for i,failed in enumerate(checks):
            with self.subTest(failed=failed):
                result,names,calls=self.run_pass(failed_lint=failed)
                self.assertEqual(result.returncode,27,result.stderr)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_END'),1)
                self.assertEqual([Path(a[1]).name for a in calls if a[0]=='-l'],checks[:i+1])
                self.assertEqual(names[-1],'-l')
                self.assertNotIn('migrate-collection-attempts-v1.php',names)
                self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
        result,names,_=self.run_pass(dispatch=75,failed_lint=checks[0])
        self.assertEqual(result.returncode,75,result.stderr)
        self.assertIn('TOUR_HISTORY_FAILED status=27 price_status=75',result.stderr)
        result,names,_=self.run_pass(event='workflow_dispatch',failed_lint=checks[-1])
        self.assertEqual(result.returncode,27,result.stderr)
        self.assertEqual(names,['-l']*5)
        self.assertNotIn('PRICE_ROLLUP_START',result.stdout)

    def test_history_failure_is_independent_of_scheduled_price(self):
        for failed in ('migrate-collection-attempts-v1.php','migrate-matrix-collection-v1.php'):
            for dispatch in (None,0,75):
                with self.subTest(failed=failed,dispatch=dispatch):
                    result,names,_=self.run_pass(dispatch=dispatch,failed_history=failed)
                    self.assertEqual(result.returncode,dispatch or 26,result.stderr)
                    self.assertEqual(result.stdout.count('PRICE_ROLLUP_END'),1)
                    self.assertIn(f'TOUR_HISTORY_FAILED status=26 price_status={dispatch or 0}',result.stderr)
                    self.assertEqual(names[-1],failed)
                    self.assertEqual(names.count(failed),1)
                    self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
            result,names,_=self.run_pass(event='workflow_dispatch',failed_history=failed)
            self.assertEqual(result.returncode,26,result.stderr)
            self.assertEqual(names[-1],failed)
            self.assertNotIn('PRICE_ROLLUP_START',result.stdout)
            self.assertNotIn('migrate-price-daily-exact-v1.php',names)

    def test_media_failure_preserves_calculation_and_hold(self):
        for dispatch in (None, 0, 75):
            with self.subTest(dispatch=dispatch):
                result,names,_=self.run_pass(dispatch=dispatch,media=24)
                self.assertEqual(result.returncode,dispatch or 24,result.stderr)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_END'),1)
                self.assertIn(f'HOTEL_MEDIA_FAILED status=24 price_status={dispatch or 0}',result.stderr)
                self.assertEqual(names.count('migrate-hotel-media-v1.php'),1)
                self.assertEqual(names[-1],'migrate-hotel-media-v1.php')
                self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
        result,names,_=self.run_pass(event='workflow_dispatch',media=24)
        self.assertEqual(result.returncode,24,result.stderr)
        self.assertNotIn('PRICE_ROLLUP_START',result.stdout)
        self.assertNotIn('sync-priority-hotels-v1.php',names)
        self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))

    def test_catalog_is_outside_scheduled_calculation(self):
        sync = 'sync-priority-hotels-v1.php'
        for event in ('schedule','workflow_dispatch'):
            for dispatch in (None,0,75):
                with self.subTest(event=event,dispatch=dispatch):
                    result,names,calls=self.run_pass(event=event,dispatch=dispatch,catalog=28)
                    self.assertEqual(result.returncode,dispatch or 0,result.stderr)
                    self.assertEqual(names.count(sync),1)
                    self.assertEqual(calls[names.index(sync)][1:],['--limit=500'])
                    self.assertLess(names.index(sync),names.index('top500-coverage-v1.php'))
                    warning='PRIORITY_HOTEL_SYNC_WARNING status=28'
                    self.assertEqual(result.stdout.count(warning),1)
                    if event=='schedule':
                        self.assertLess(result.stdout.index('PRICE_ROLLUP_END'),result.stdout.index(warning))
                        self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
                    else:
                        self.assertLess(result.stdout.index(warning),result.stdout.index('PRICE_ROLLUP_START'))
                        self.assertLess(names.index(sync),names.index('top500-daily-collector-v1.php'))

    def test_scheduled_tour_failure_keeps_price_hold(self):
        for dispatch,expected in ((75,75),(0,23),(None,23)):
            with self.subTest(dispatch=dispatch):
                result,names,_=self.run_pass(dispatch=dispatch, coverage=23)
                self.assertEqual(result.returncode,expected,result.stderr)
                self.assertIn(f'TOP500_COVERAGE_FAILED status=23 price_status={dispatch or 0}',result.stderr)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                self.assertEqual(names.count('top500-coverage-v1.php'),1)
                self.assertNotIn('build-seo-offer-snapshots-v1.php',names)
                self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
                self.assertNotIn('monitor-price-hook.php',names)

    def test_seo_failure_cannot_mask_price_hold(self):
        for event in ('schedule','workflow_dispatch'):
            for dispatch in (None,0,75):
                with self.subTest(event=event,dispatch=dispatch):
                    result,names,_=self.run_pass(event=event,dispatch=dispatch,seo=17)
                    self.assertEqual(result.returncode,dispatch or 17,result.stderr)
                    self.assertIn(f'SEO_SNAPSHOT_FAILED status=17 price_status={dispatch or 0}',result.stderr)
                    self.assertEqual(names.count('build-seo-offer-snapshots-v1.php'),1)
                    self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                    for collector in ('top500-daily','matrix','scheduled'):
                        self.assertEqual(names.count(collector+'-collector-v1.php'),int(event=='workflow_dispatch'))
                    self.assertNotIn('monitor-price-hook.php',names)

    def test_manual_coverage_failure_still_precedes_backfill(self):
        result, names, _ = self.run_pass(event='workflow_dispatch', coverage=23)
        self.assertEqual(result.returncode, 23, result.stderr)
        self.assertNotIn('PRICE_ROLLUP_START', result.stdout)
        self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))

    def test_manual_partial_busy_and_failed_collection_keep_outputs_and_status(self):
        cases = [('TOP500_MONTHLY_BUSY\n', 0), (ACTUAL_PARTIAL_RECEIPT, 2), ('', 7)]
        for output, status in cases:
            with self.subTest(status=status):
                result, names, _ = self.run_pass(event='workflow_dispatch', collector_stdout=output, collector=status)
                self.assertEqual(result.returncode, status, result.stderr)
                self.assertIn('build-seo-offer-snapshots-v1.php', names)
                self.assertIn(output.rstrip(), result.stdout)
                self.assertNotIn('monitor-price-hook.php', names)
                self.assertNotIn('apply_promoted_hotel_prices.php', names)

    def test_manual_backfill_keeps_existing_collectors_without_editing_posts(self):
        result, names, calls = self.run_pass(event='workflow_dispatch')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(names.count('top500-daily-collector-v1.php'), 1)
        collect = calls[names.index('top500-daily-collector-v1.php')]
        self.assertIn('--budget=64', collect)
        self.assertIn('--months=12', collect)
        self.assertEqual(names.count('scheduled-collector-v1.php'), 1)
        self.assertEqual(names.count('matrix-collector-v1.php'), 1)
        self.assertNotIn('monitor-price-hook.php', names)
        self.assertNotIn('apply_promoted_hotel_prices.php', names)

    def test_backfill_failures_remain_visible_when_dispatch_stops(self):
        for status, expected in [(0, 9), (75, 75), (255, 255)]:
            with self.subTest(dispatch=status):
                result, names, _ = self.run_pass(event='workflow_dispatch', collector=2,
                                                 scheduled=7, matrix=9, dispatch=status)
                self.assertEqual(result.returncode, expected, result.stderr)
                messages = [line for line in result.stdout.splitlines() if line.startswith('BACKFILL_FAILED ')]
                self.assertEqual(messages, ['BACKFILL_FAILED stage=top500 status=2',
                                            'BACKFILL_FAILED stage=scheduled status=7',
                                            'BACKFILL_FAILED stage=matrix status=9'])
                self.assertEqual('ROLLING_PRICE_FAILED' in result.stdout, bool(status))
                self.assertEqual('build-seo-offer-snapshots-v1.php' in names, status != 255)
                self.assertNotIn('rollup-price-daily-v1.php', names)
                self.assertNotIn('rollup-price-daily-exact-v1.php', names)

    def test_manual_backfill_replay_stops_before_transfer_after_rollup_failure(self):
        collectors = ['top500-daily-collector-v1.php', 'scheduled-collector-v1.php',
                      'matrix-collector-v1.php']
        for status in (75, 255):
            with self.subTest(dispatch=status):
                first, names, _ = self.run_pass(event='workflow_dispatch', dispatch=status)
                self.assertEqual(first.returncode, status, first.stderr)
                self.assertEqual([name for name in names if name in collectors], collectors)
                self.assertIn('ROLLING_PRICE_FAILED status=' + str(status), first.stdout)
                for attempt in (2, 3):
                    retry, names, _ = self.run_pass(event='workflow_dispatch',
                                                    attempt=attempt, dispatch=status)
                    self.assertEqual(retry.returncode, 1)
                    self.assertIn('BACKFILL_REPLAY_REFUSED', retry.stderr)
                    self.assertEqual(self.scp_calls, [])
                    self.assertEqual(names, [])

    def test_scheduled_rollup_replay_stops_before_transfer_or_migrations(self):
        for attempt in (2, 3, 0, ''):
            with self.subTest(attempt=attempt):
                result, names, _ = self.run_pass(event='schedule', attempt=attempt)
                self.assertEqual(result.returncode, 1)
                self.assertIn('PRICE_ROLLUP_REPLAY_REFUSED', result.stderr)
                self.assertEqual(self.scp_calls, [])
                self.assertEqual(names, [])

    def test_calculation_requires_its_own_result(self):
        for override in ("''", r'\$price_result:\$price_result', r'v1:999:\$price_result',
                         r'\$price_result:stale'):
            with self.subTest(override=override):
                result,names,_ = self.run_pass(event='workflow_dispatch',result_override=override)
                self.assertEqual(result.returncode,65,result.stderr)
                self.assertIn('PRICE_CALCULATION_RESULT_REFUSED',result.stderr)
                self.assertNotIn('PRICE_CALCULATION_RECORD ',result.stdout)
                self.assertNotIn('build-seo-offer-snapshots-v1.php',names)
                self.assertNotIn('monitor-price-hook.php',names)
                self.assertEqual(names.count('top500-daily-collector-v1.php'),1)
                self.assertEqual(names.count('rollup-price-daily-exact-v1.php'),1)

    def test_hold_requires_matching_result_before_followup(self):
        for override in ("''", r'\$price_result:\$price_result', r'\${price_result%:75}:0',
                         r'\${price_result/dispatch/direct}', r'\${price_result/43205530035/43205530034}'):
            with self.subTest(override=override):
                result,names,_=self.run_pass(dispatch=75,result_override=override)
                self.assertEqual(result.returncode,75,result.stderr)
                self.assertIn('PRICE_CALCULATION_RESULT_REFUSED',result.stderr)
                self.assertNotIn('PRICE_CALCULATION_RECORD ',result.stdout)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_START route=dispatch'),1)
                self.assertEqual(names,['migrate-price-daily-exact-v1.php'])
                self.assertNotIn('monitor-price-hook.php',names)

    def test_calculation_record_survives_later_failure(self):
        daily,exact=[hashlib.sha256((ROOT/'v2/data'/f).read_bytes()).hexdigest()
                     for f in ('rollup-price-daily-v1.php','rollup-price-daily-exact-v1.php')]
        for dispatch,code,final in [(None,0,23),(0,0,23),(75,75,75),(7,7,7)]:
            with self.subTest(dispatch=dispatch):
                result,names,_=self.run_pass(dispatch=dispatch,coverage=23)
                self.assertEqual(result.returncode,final,result.stderr)
                route='direct' if dispatch is None else 'dispatch'
                record=f'PRICE_CALCULATION_RECORD v1:43205530035:1:{route}:{daily}:{exact}:{code}'
                lines=result.stdout.splitlines()
                self.assertEqual([x for x in lines if x.startswith('PRICE_CALCULATION_RECORD ')],[record])
                self.assertLess(lines.index(f'PRICE_ROLLUP_END route={route} status={code}'),lines.index(record))
                self.assertEqual(names.count('top500-coverage-v1.php'),int(code!=7))
                self.assertNotIn('monitor-price-hook.php',names)

    def test_tour_diagnostic_write_error_preserves_exit_status(self):
        for dispatch, stage, code in [(75, 'coverage', 23), (0, 'media', 24), (75, 'seo', 25)]:
            with self.subTest(dispatch=dispatch, stage=stage):
                result,names,_=self.run_pass(dispatch=dispatch, backfill_inputs={'FAIL_TOUR_LOG':'1'}, **{stage:code})
                self.assertIn('No space left', result.stderr)
                self.assertEqual(result.returncode,dispatch or code,result.stderr)
                self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                self.assertNotIn('monitor-price-hook.php',names)

    def test_record_write_error_stops_without_replaying(self):
        original = actual_shell
        def fail_record(*args):
            script = original(*args).replace('source "$worker"', CALC.read_text())
            marker = "printf 'PRICE_CALCULATION_RECORD "
            self.assertEqual(script.count(marker), 1)
            return script.replace(marker, '>/dev/full ' + marker)
        with patch(__name__ + '.actual_shell', side_effect=fail_record):
            for dispatch in (None, 0, 75, 7):
                with self.subTest(dispatch=dispatch):
                    result,names,_=self.run_pass(dispatch=dispatch)
                    self.assertEqual(result.returncode,dispatch or 74,result.stderr)
                    self.assertIn(f'PRICE_CALCULATION_RECORD_FAILED price_status={dispatch or 0}',result.stderr)
                    self.assertEqual(result.stdout.count('PRICE_ROLLUP_START'),1)
                    self.assertNotIn('PRICE_CALCULATION_RECORD ',result.stdout)
                    self.assertFalse(any(n.endswith('-collector-v1.php') for n in names))
                    self.assertNotIn('migrate-collection-attempts-v1.php',names)
                    self.assertNotIn('build-seo-offer-snapshots-v1.php',names)
                    self.assertNotIn('monitor-price-hook.php',names)

    def test_delayed_rollup_does_not_restart_collection(self):
        for event in ('schedule', 'workflow_dispatch'):
            with self.subTest(event=event):
                result, names, _ = self.run_pass(event=event, dispatch=75, slow_rollup=True)
                self.assertEqual(result.returncode, 75, result.stderr)
                self.assertEqual(result.stdout.count('DISPATCH_STARTED'), 1)
                for name in ('top500-daily-collector-v1.php', 'scheduled-collector-v1.php',
                             'matrix-collector-v1.php'):
                    self.assertEqual(names.count(name), int(event == 'workflow_dispatch'))

    def test_daily_rollup_failure_stops_before_exact(self):
        result, names, _ = self.run_pass(daily_rollup=75)
        self.assertEqual(result.returncode, 75, result.stderr)
        self.assertEqual(names[-1], 'rollup-price-daily-v1.php')
        self.assertNotIn('rollup-price-daily-exact-v1.php', names)
        self.assertIn('PRICE_ROLLUP_END route=direct status=75', result.stdout)

    def test_rollup_failure_cannot_reenter_collection_or_switch_executor(self):
        for event in ('schedule', 'workflow_dispatch'):
            for dispatch, exact, status in [(None, 0, 0), (None, 75, 75), (None, 7, 7), (255, 0, 255), (75, 0, 75), (0, 0, 0)]:
                with self.subTest(event=event, dispatch=dispatch, exact=exact):
                    result, names, _ = self.run_pass(event=event, dispatch=dispatch, exact_rollup=exact)
                    self.assertEqual(result.returncode, status, result.stderr)
                    route = 'direct' if dispatch is None else 'dispatch'
                    self.assertEqual([line for line in result.stdout.splitlines() if line.startswith('PRICE_ROLLUP_')],
                                     [f'PRICE_ROLLUP_START route={route}', f'PRICE_ROLLUP_END route={route} status={status}'])
                    for name in ('top500-daily-collector-v1.php', 'scheduled-collector-v1.php', 'matrix-collector-v1.php'):
                        self.assertEqual(names.count(name), int(event == 'workflow_dispatch'))
                    for name in ('rollup-price-daily-v1.php', 'rollup-price-daily-exact-v1.php'):
                        self.assertEqual(names.count(name), int(dispatch is None))
                    self.assertEqual('build-seo-offer-snapshots-v1.php' in names, status == 0 or dispatch == 75)
                    self.assertNotIn('monitor-price-hook.php', names)

    def test_timer_does_not_claim_backfill_on_dispatch_hold(self):
        result, names, _ = self.run_pass(dispatch=75)
        self.assertEqual(result.returncode, 75, result.stderr)
        self.assertIn('ROLLING_PRICE_FAILED status=75', result.stdout)
        self.assertNotIn('BACKFILL_', result.stdout)
        self.assertNotIn('top500-daily-collector-v1.php', names)

    def test_aggregates_propagate_failures(self):
        result, names, _ = self.run_pass(exact_rollup=7)
        self.assertEqual(result.returncode, 7, result.stderr)
        self.assertEqual(names[-1], 'rollup-price-daily-exact-v1.php')
        self.assertNotIn('build-seo-offer-snapshots-v1.php', names)

class NativeWindowRouting(unittest.TestCase):
    def test_native_minima_are_bound_and_cannot_recollect_or_publish(self):
        now = int(datetime.now(timezone.utc).timestamp())
        sha, grant = 'c' * 64, 'd' * 64
        earlier = 'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407'
        doc = dict(workflow_sha=self.head, policy_sha256=grant, bundle_sha256=self.bundle,
                   receipt_sha256=self.receipt, snapshot_sha256=sha, records=1043,
                   offers=312, unread=10, calculation_ms=38909)

        def invoke(stage, token='', output='', expiry=now + 90, code=0):
            self.gh_output.write_text('')
            self.ssh_log.unlink(missing_ok=True)
            env = dict(self.env, GITHUB_JOB=stage, PRICE_MINIMA_SHA=token,
                       GITHUB_EVENT_NAME='workflow_run', PRICE_STANDING_SHA256=grant,
                       RECEIPT_SHA256=self.receipt, PRICE_STANDING_CUTOFF=str(expiry),
                       EDITOR_OUTPUT=output, EDITOR_EXIT=str(code))
            result = subprocess.run(['python3', '-I', str(RELAY), str(expiry), grant, self.bundle],
                                    env=env, cwd=self.root, capture_output=True, timeout=5)
            cmd = json.loads(self.ssh_log.read_text())[-1] if self.ssh_log.exists() else ''
            return result.returncode, cmd, self.gh_output.read_text()

        ready = 'PRICE_MINIMA_READY ' + json.dumps(doc) + '\n'
        status, cmd, out = invoke('price-minima', output=ready)
        self.assertEqual((status, out), (0, f'snapshot={sha}\n'))
        self.assertIn(f"--prepare-minima '{self.receipt}' '{self.head}' '{grant}'", cmd)
        self.assertNotIn('--native-receipt', cmd)
        self.assertNotIn('--nightly', cmd)
        self.assertNotIn('--prepare-journal', cmd)
        bad = ['', ready*2, 'PRICE_MINIMA_PREVIOUS ' + sha + '\n',
               ready.replace('{', '{"records": 1000,', 1)]
        for field, value in [('receipt_sha256', ''), ('workflow_sha', 'e'*40),
                             ('policy_sha256', 'e'*64), ('bundle_sha256', '97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444'),
                             ('bundle_sha256', '8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80'),
                             ('bundle_sha256', '7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e'),
                             ('snapshot_sha256', ''), ('records', 1042), ('offers', True),
                             ('unread', 900), ('calculation_ms', 600000)]:
            bad.append('PRICE_MINIMA_READY ' + json.dumps(dict(doc, **{field:value})) + '\n')
        for line in bad:
            with self.subTest(line=line[:50]):
                status, _, out = invoke('price-minima', output=line)
                self.assertNotEqual(status, 0)
                self.assertEqual(out, '')
        self.assertNotEqual(invoke('price-minima', output=ready, code=1)[0], 0)
        self.assertEqual(invoke('price-minima', output=ready, expiry=now-1), (64, '', ''))
        self.assertEqual(invoke('price-minima', token=sha), (64, '', ''))
        for invalid in ['', sha[:-1], 'previous.' + self.bundle, 'a'*64+'\n']:
            self.assertEqual(invoke('collect-production', token=invalid), (64, '', ''))
        self.assertEqual(invoke('collect-production', token=sha, expiry=now-1), (64, '', ''))
        self.assertEqual(invoke('tour-maintenance', token=sha), (64, '', ''))
        status, cmd, out = invoke('collect-production', token=sha)
        self.assertEqual((status, out), (0, ''))
        self.assertNotIn('--prepare-minima', cmd)
        self.assertTrue(cmd.endswith(f"--native-receipt '{self.receipt}' '{self.head}' '{grant}' '{sha}'"))
        self.assertIn(self.bundle, cmd)
        self.assertNotIn(earlier, cmd)
        self.assertNotIn("|| test", cmd)
        # Snapshotless fallback is no longer valid for either supported version.
        for invalid in ('previous.' + earlier, 'prior-snapshot.' + sha[:-1], 'prior-snapshot.' + sha + '\n'):
            self.assertEqual(invoke('collect-production', token=invalid), (64, '', ''))
        self.assertNotEqual(invoke('price-minima', output='PRICE_MINIMA_PREVIOUS ' + earlier + '\n')[0], 0)
        previous = 'prior-snapshot.' + sha
        prior_ready = 'PRICE_MINIMA_READY ' + json.dumps(dict(doc, bundle_sha256=earlier)) + '\n'
        status, cmd, out = invoke('price-minima', output=prior_ready)
        self.assertEqual((status, out), (0, 'snapshot=' + previous + '\n'))
        self.assertIn(f"""test "$installed_bundle" = '{earlier}'""", cmd)
        self.assertIn(f"""test "$installed_bundle" = '{self.bundle}'""", cmd)
        self.assertNotIn('8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80', cmd)
        self.assertNotIn('7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e', cmd)
        self.assertEqual(cmd.count('--prepare-minima'), 1)
        self.assertNotIn('--native-receipt', cmd)
        status, cmd, _ = invoke('collect-production', token=previous)
        self.assertEqual(status, 0)
        self.assertIn(f"""test "$installed_bundle" = '{earlier}'""", cmd)
        self.assertNotIn(self.bundle, cmd)
        self.assertNotIn("|| test", cmd)
        self.assertTrue(cmd.endswith(f"--native-receipt '{self.receipt}' '{self.head}' '{grant}' '{sha}'"))

        # The verifier must follow the exact snapshot, including during the publisher switch.
        for token, bound, other in [(previous, earlier, self.bundle), (sha, self.bundle, earlier)]:
            cycle = dict(state='completed', separate_verification=True, verify_bundle=bound,
                         native_receipt_sha256=self.receipt)
            for change, allowed in [({}, True), (dict(state='budget_exhausted'), True),
                                    (dict(verify_bundle=other), False), (dict(state='in_progress'), False),
                                    (dict(separate_verification=False), False),
                                    (dict(native_receipt_sha256='0'*64), False)]:
                row = dict(ok=True, nightly_cycle=dict(cycle, **change),
                           native_receipt=dict(receipt_sha256=self.receipt))
                result = 'MONITOR_POST_FEED_RESULT=' + json.dumps(row) + '\n'
                status, _, out = invoke('collect-production', token=token, output=result)
                expected = f'verify_receipt={self.receipt}\nverify_bundle={bound}\n' if allowed else ''
                self.assertEqual((status, out), (0, expected))

    def test_slow_calculation_does_not_pass_expired_snapshot_to_writer(self):
        now = int(datetime.now(timezone.utc).timestamp())
        grant = 'a' * 64
        expiry = str(now + 90)
        row = dict(workflow_sha=self.head, policy_sha256=grant, bundle_sha256=self.bundle,
                   receipt_sha256=self.receipt, snapshot_sha256='b' * 64, records=1000,
                   offers=400, unread=7, calculation_ms=90001)
        env = dict(self.env, GITHUB_JOB='price-minima', PRICE_MINIMA_SHA='',
                   GITHUB_EVENT_NAME='workflow_run', PRICE_STANDING_SHA256=grant,
                   RECEIPT_SHA256=self.receipt, PRICE_STANDING_CUTOFF=expiry,
                   EDITOR_OUTPUT='PRICE_MINIMA_READY ' + json.dumps(row) + '\n')
        with patch.dict(os.environ, env), patch('sys.argv', ['fixture', expiry, grant, self.bundle]), \
                patch('time.time', side_effect=[now, now + 90]), self.assertRaises(SystemExit) as result:
            exec(compile(RELAY.read_text(), '<minima-relay>', 'exec'), {})
        self.assertEqual(result.exception.code, 'PRICE_MINIMA_UNVERIFIED')
        cmd = json.loads(self.ssh_log.read_text())[-1]
        self.assertEqual(cmd.count('--prepare-minima'), 1)
        self.assertNotIn('--native-receipt', cmd)
        self.assertNotIn('--nightly', cmd)
        self.assertEqual(self.gh_output.read_text(), '')


    receipt = 'a' * 64
    head = 'b' * 40
    bundle = '7e253d62874c3a289bef8f6f227ba765b818f08d97058cee42f4317c8c39e15d'
    content_at = '2026-12-04T00:00:00Z'
    handoff_at = '2026-12-04T00:00:05Z'

    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.root = Path(workspace.name)
        shutil.copyfile(RELAY, self.root / RELAY.name)
        shutil.copyfile(PUBLISH, self.root / PUBLISH.name)
        self.gh_output = self.root / 'gh-output'
        self.records = self.root / 'api.json'
        self.ssh_log = self.root / 'ssh-args'
        self.diagnostic_log = self.root / 'diagnostic-command'
        self.gh_output.touch()
        self.env = dict(os.environ, PATH=str(self.root) + os.pathsep + os.environ['PATH'],
                        GITHUB_REPOSITORY='pyatkoff/poisk-turov-test', GITHUB_REF='refs/heads/main',
                        GITHUB_ACTOR='pyatkoff', GITHUB_RUN_ID='999', GITHUB_RUN_ATTEMPT='1',
                        GITHUB_SHA=self.head, GITHUB_OUTPUT=str(self.gh_output),
                        GITHUB_JOB='collect-production', PRICE_MINIMA_SHA='c'*64, GITHUB_EVENT_NAME='schedule',
                        DEPLOY_HOST='fixture.invalid', DEPLOY_USER='fixture', RUNNER_TEMP=str(self.root),
                        GH_TOKEN='inert-test-value', RECORDS_PATH=str(self.records), SSH_LOG=str(self.ssh_log),
                        DIAGNOSTIC_LOG=str(self.diagnostic_log), HOME=str(self.root))
        gh = self.root / 'gh'
        gh.write_text("""#!/usr/bin/env python3
import json, os, subprocess, sys
from pathlib import Path
args = sys.argv[1:]
assert args[0] == 'api'
path = args[1]
if '/contents/' in path:
    with Path(os.environ['RECORDS_PATH']).with_suffix('.contents').open('a') as log:
        print(path, file=log)
data = json.loads(Path(os.environ['RECORDS_PATH']).read_text())
if path in data:
    value = data[path]
elif '/actions/' in path and 'runs?' in path:
    value = data['scheduled_runs'] if '/346454799/' in path else data['other_runs']
    if data.get('app_active_once') and path.startswith('repos/pyatkoff/max-search-bot/actions/runs?status=in_progress'):
        marker = Path(os.environ['RECORDS_PATH']).with_suffix('.app-observed')
        if not marker.exists():
            marker.touch()
            value = {'total_count': 1, 'workflow_runs': [{'id': 1001, 'status': 'in_progress'}]}
else:
    raise SystemExit('unexpected fixture endpoint: ' + path)
if 'app_first_page' in data and path=='repos/pyatkoff/max-search-bot/actions/runs?status=in_progress&per_page=100':
    first=Path(os.environ['RECORDS_PATH']).with_suffix('.first-page')
    if not first.exists():
        first.touch()
        value=data['app_first_page']
if '--jq' in args:
    subprocess.run(['jq', '-r', args[args.index('--jq') + 1]], input=json.dumps(value), text=True, check=True)
elif path.endswith('/logs'):
    if '\x1b' in value and '--allow-escape-sequences' not in args:
        raise SystemExit('the response contains terminal escape sequences')
    sys.stdout.write(value)
else:
    print(json.dumps(value))
""")
        gh.chmod(0o755)
        ssh = self.root / 'ssh'
        ssh.write_text("""#!/usr/bin/env python3
import json, os, subprocess, sys
from pathlib import Path
command = sys.argv[-1]
if 'price-tv1582-readback-' in command:
    Path(os.environ['DIAGNOSTIC_LOG']).write_text(command)
    # Run the actual shell under a fixture home. The diagnostic PHP alone is stubbed.
    command = command.replace('/usr/bin/php ', 'php ')
    raise SystemExit(subprocess.run(['bash', '-c', command]).returncode)
Path(os.environ['SSH_LOG']).write_text(json.dumps(sys.argv[1:]))
sys.stdout.write(os.environ.get('EDITOR_OUTPUT', ''))
raise SystemExit(int(os.environ.get('EDITOR_EXIT', '0')))
""")
        ssh.chmod(0o755)
        php = self.root / 'php'
        php.write_text("""#!/usr/bin/env python3
import os, sys
from pathlib import Path
Path(os.environ['DIAGNOSTIC_LOG'] + '.executed').write_text(sys.argv[-1])
sys.stdout.write(os.environ['DIAGNOSTIC_OUTPUT'])
raise SystemExit(int(os.environ['DIAGNOSTIC_EXIT']))
""")
        php.chmod(0o755)

    def test_app2207_no_write_overlap_and_busy_switch(self):
        # Both stages run the real admission script. SSH and GitHub are inert.
        app = 'pyatkoff/max-search-bot'
        prefix = f'repos/{app}/'
        base = 'aca89d0c3111769674166a1b0a3ed91caa80c5b4'
        tree = '7d8d9d9e71d7d7ee395fc24a099569d46ab44ee9'
        merge = dict(sha=base, tree=dict(sha=tree), verification=dict(verified=True), parents=[
            dict(sha='78ece7f7c0b74d267d08aa7c925a1ed29e53a83b'),
            dict(sha='0cdca97e71892d292fc828ac6a37f48eb833b843')])
        user, repo = dict(login='pyatkoff', id=226193297), dict(full_name=app, id=1342493152)
        observer = dict(id=101, repository=repo, head_repository=repo, head_sha=base, head_branch='main',
            status='in_progress', conclusion=None, actor=user, triggering_actor=user, run_attempt=1,
            pull_requests=[], workflow_id=448821500, event='workflow_run', path='.github/workflows/release-ci-observer.yml')
        manager = dict(observer, id=102, workflow_id=454798596, event='workflow_dispatch',
            path='.github/workflows/manager3-ui-route.yml',
            display_title='m3-ui:v2:publish:6930365076:2026-12-21T14:26:00Z')
        prepare = dict(id=201, name='prepare', run_id=102, head_sha=base, head_branch='main',
            run_attempt=1, status='completed', conclusion='success')
        step = dict(number=4, name='Recheck Manager3 admission before server access', status='in_progress', conclusion=None)
        switch = dict(number=5, name='Revalidate and switch the installed Manager3 interface', status='pending', conclusion=None)
        ready = dict(prepare, id=202, name='manager3-interface', status='in_progress', conclusion=None, steps=[step,switch])
        busy = dict(ready, steps=[dict(step,status='completed',conclusion='success'), dict(switch,status='in_progress')])
        head, changed = '1'*40, '2'*40
        qa = dict(observer, id=103, workflow_id=359853352, event='pull_request', path='.github/workflows/workspace-photo-viewer.yml',
            head_branch='ui', head_sha=head, pull_requests=[dict(number=2210, head=dict(repo=repo,ref='ui',sha=head),
                                                              base=dict(repo=repo,ref='main',sha=base))])
        child = dict(sha=head,tree=dict(sha=changed),parents=[dict(sha=base)])
        def inventory(sha, view):
            return dict(sha=sha, truncated=False, tree=[
                dict(path=name,type='tree',mode='040000',sha=digest) for name,digest in (
                    ('.github','9a3c9a9998f056a8f1f171074183b1e9e9674e1b'),
                    ('tools','634501d649c4dcd2e143fd58118a00d7c56ed48e'),
                    ('services','3'*40), ('migrations','4'*40), ('manager3',view))])
        old, new = inventory(tree,'5'*40), inventory(changed,'6'*40)
        proof = {
            'git/commits/'+base:merge, 'git/commits/'+head:child,
            'git/trees/'+tree:old, 'git/trees/'+changed:new,
            'git/trees/'+base:dict(old,sha=base), 'git/trees/'+head:dict(new,sha=head),
            f"contents/{observer['path']}?ref={base}":dict(sha='ecedfa3cbea56005ba4505cc1cd28eacc1ee7e39'),
            f"contents/{manager['path']}?ref={base}":dict(sha='58a5b774329e3f3fe692f79649dcb6b1b9a5a10a'),
        }
        for sha in (head,base):
            proof[f"contents/{qa['path']}?ref={sha}"]=dict(sha='e192cfd7621d985eec3f3aa409d4b016262198e3')
        sound = dict(qa,id=104,workflow_id=363300483,path='.github/workflows/workspace-sound.yml')
        for sha in (head,base):
            proof[f"contents/{sound['path']}?ref={sha}"]=dict(sha='f721461249e6b14968174b90cf7cb37c61f5a84b')
            proof[f"contents/.github/workflows/ci-change-scope.yml?ref={sha}"]=dict(sha='bc80641a2ebf7caac4fe7a23eb28e73971cde196')
        def check(rows, allowed, *, stage='collect-production', ui=ready, edit=None, partial=None):
            self.ssh_log.unlink(missing_ok=True)
            policy = self.standing()
            grant = hashlib.sha256(policy.encode()).hexdigest()
            self.write_records(policy)
            records = json.loads(self.records.read_text())
            records.update({prefix+k:v for k,v in {**proof, **(edit or {})}.items()})
            records[prefix+'actions/runs?status=in_progress&per_page=100']=dict(total_count=len(rows),workflow_runs=rows)
            records[prefix+'actions/runs/102/attempts/1/jobs?per_page=100']=dict(total_count=2,jobs=[prepare,ui])
            if partial is not None:
                records['app_first_page']=partial
                records.update({prefix+k:v for k,v in (edit or {}).items()})
                self.records.with_suffix('.first-page').unlink(missing_ok=True)
            self.records.write_text(json.dumps(records))
            calc = stage=='price-minima'
            output = 'PRICE_MINIMA_READY '+json.dumps(dict(receipt_sha256=self.receipt, workflow_sha=self.head,
                bundle_sha256=self.bundle, policy_sha256=grant, snapshot_sha256='c'*64,
                records=1043,offers=100,unread=3,calculation_ms=70))+'\n'
            result = self.run_step('Publish only from the verified native TOP500 receipt',
                RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run', GITHUB_JOB=stage,
                PRICE_MINIMA_SHA='' if calc else 'c'*64, EDITOR_OUTPUT=output if calc else '',
                PRICE_STANDING_SHA256=grant, PRICE_STANDING_CUTOFF=str(int(datetime.now(timezone.utc).timestamp())+45))
            if partial is not None:
                self.assertIn('PRICE_APP_INCOMPLETE status=in_progress total=2 rows=1',result.stdout)
                self.assertIn('retries=1',result.stdout)
            self.assertEqual(self.ssh_log.exists(),allowed,result.stdout+result.stderr)
            self.assertEqual(result.returncode==0,allowed,result.stdout+result.stderr)
            if allowed:
                command = json.loads(self.ssh_log.read_text())[-1]
                self.assertEqual('--prepare-minima' in command,calc)
                self.assertEqual('--native-receipt' in command,not calc)
            else:
                self.assertIn('PRICE_APP_ACTIONS_BUSY_STOP',result.stdout)
        for stage in ('price-minima','collect-production'):
            for rows in ([observer],[manager],[qa],[observer,manager,qa]):
                check(rows,True,stage=stage)
            check([observer,manager,qa],False,stage=stage,ui=busy)
            partial=dict(total_count=2,workflow_runs=[qa])
            check([qa,sound],True,stage=stage,partial=partial,edit={'git/commits/'+head:{}})
            check([qa,dict(sound,workflow_id=42)],False,stage=stage,partial=partial)
            check([qa,sound],False,stage=stage,partial=partial,
                  edit={'actions/runs?status=in_progress&per_page=100':partial})
        for bad in (dict(merge,verification=dict(verified=False)),dict(merge,tree=dict(sha=changed)),
                    dict(merge,parents=merge['parents'][::-1]),dict(merge,sha=head)):
            check([observer],False,edit={'git/commits/'+base:bad})
        check([manager],False,edit={f"contents/{manager['path']}?ref={base}":dict(sha='0'*40)})
        check([dict(observer,run_attempt=2)],False)
        check([dict(qa,event='workflow_dispatch')],False)
        for ref in (head,base):
            for i in (0,1):
                items = list(new['tree'])
                items[i] = dict(items[i],sha='01764ea347b5e1f2cec747acfdf4b4fb1e00b8b1')
                check([qa],False,edit={'git/trees/'+ref:dict(new,sha=ref,tree=items)})
            check([qa],False,edit={'git/trees/'+ref:dict(new,sha=ref,truncated=True)})
        check([qa],False,edit={'git/commits/'+base:dict(merge,verification=dict(verified=False))})

    def test_ui_contract_full_root_and_provenance(self):
        # Original signed APP #2216, only path/mode/blob from the root.
        # This is local fake gh, using the same functions as both PRICE stages.
        ref = '8437ef640aa7b32f57e1de652238479f0d11633b'
        tree = '982e88f79fa5321532b62ee4c8ba34fba191504c'
        parent = '0dbe621e55c8ae08bf8ea4e8b8f09d269590b6ef'
        branch = 'f92b89923954316ed24899ae177be4dc16fc6acf'
        inv = [
            ('.github', '040000', 'c67e6c43d761c309c61b3c3be989bae9d841cad8'),
            ('.gitignore', '100644', '349b9c058708cb30b5ac1fdc818bc02836bab9aa'),
            ('.htaccess', '100644', '06e0a2fc4a0d1e3eefaff1baa7def83baf3e21ac'),
            ('.well-known', '040000', '8a8b102bcd42a6e11623e4150266e0a03e03ee9a'),
            ('AGENTS.md', '100644', 'ceca8bb65e8af0eb8ea3c9de27f5460a98c2947b'),
            ('DepartureRouteAdvisor.php', '100644', '73d4b111e0a459afa5aca14fc2bfc2008c3f7dfe'),
            ('DepartureRouteResolver.php', '100644', 'b0a0386864793a543f8de316c27500eb4160f2ec'),
            ('README.md', '100644', '46130d5b25534b0711fcdb3782ad736b4113420d'),
            ('START_HERE.md', '100644', '83a13a5d5caf767f36a3aa5be0500a84fff3cbc2'),
            ('actions', '040000', '0509669a22c86872d7f216ecb6ae94f23957e7bc'),
            ('ai', '040000', '5c8e886928f643dd63e7c3ba583fc1cbb1bd6de6'),
            ('appleservice39_telegram_webhook.php', '100644', 'c4ae69572234e88482b6da2e7c579c763490f308'),
            ('appleservice39_webhook.php', '100644', 'aa201695aa545261c42f542a8957abe74cc85891'),
            ('assets', '040000', 'cd94e213e67a2a6184c0aa0b734547aeaa081eb9'),
            ('config.example.php', '100644', 'e645224f9e18babae793a29ddcf51a1aec98ab21'),
            ('config', '040000', 'edb18be7c7489f486dd9cd5eac6c541b75fe969f'),
            ('contracts', '040000', '871c207aea9bdbf9a06f96e35926f06f93268414'),
            ('cron_followup.php', '100644', '5a2de2d5fdf2132980547a7aad21525e84e55c9d'),
            ('cron_metrika.php', '100644', 'b06b100caaaac7f944fa71eb21a615183b1b1338'),
            ('departure_fallbacks.json', '100644', 'd18048069a0a84580053fa3796098508a94601bb'),
            ('departure_route_test.php', '100644', 'dc2489930f1242a54e7f619a575b9e5cf723228d'),
            ('docs', '040000', 'b6c61e73aa252e2ec1d02998d29cad749a6d2625'),
            ('export_debug_logs.php', '100644', 'c1438eb9150741a9391fc320f32521b9b4bab082'),
            ('extensions', '040000', 'a169e9b65213b8e7f0949968f0de1c472565e9ae'),
            ('funnel_report.php', '100644', '9fbdf0ad10c1f9201f5383f3fde9ec17f89651a9'),
            ('handlers', '040000', '0eb04a710a38d6053bc9d0d80db29f4661cdb167'),
            ('hotel-posts-main-channels.php', '100644', 'b32c1c3f64fc2154e727a51aaa545cb8862e086a'),
            ('hotel-posts-telegram-main19.php', '100644', 'e1abef13712c71bed708877da9d70fa42ef060b1'),
            ('hotel-server-input.php', '100644', '61bd990cd79dbf744b0329bd573da70fc15c480f'),
            ('integrations', '040000', '98edfcc33b4d391221c008fb8671a993971197f9'),
            ('knowledge', '040000', '7789e2a5339d9c5c033cfdef91f37dce342523bb'),
            ('lead-receiver.php', '100644', 'c54a6238f5f40a061ebf1abf9d58d5c469cff988'),
            ('manager', '040000', '9a9e46fb08f44414616763f48ac5a1e4c3a03f20'),
            ('manager2', '040000', 'f9fa1512415e8b55b35cca05011859e44193fbb5'),
            ('manager3', '040000', '9a99dad8e97aa924ba60e87aaedd409a4cf235e2'),
            ('max-attribution-lookup.php', '100644', 'dd8f2dc43ba1c6d155363746c480082d096ab2b1'),
            ('max2-hotel-media.php', '100644', '21b6f48b7489deb4782a8c26438cdb1b5d6b375e'),
            ('maxsearchbaseclass.php', '100644', '16524cc3166120e971db803b86d108defc99f50a'),
            ('maxsearchclass.php', '100644', '1abfcd38e73a4b98b1318db3e2130675defcba50'),
            ('metrika_queue.php', '100644', '1417c8d763f46eabbc411678af68dce56c9b4e25'),
            ('migrations', '040000', 'd274170a759728ada5adf460e30d5724696e9156'),
            ('modules', '040000', 'b074eedb4e0a071d170e5f81ba4076513589fcc1'),
            ('open_channel.php', '100644', 'e167733ecaec8e94e71c7509392a3d27cd3b162b'),
            ('open_tours.php', '100644', '05c5911525a6d6ba5fdb04e91f753f6f5f358a18'),
            ('poisk-turov', '040000', '9d3fc5deb46db8a1c3fcc5efa35cba7740efe3e7'),
            ('project.php', '100644', '380718abb9b86ddaceaaa769a5cc1d9f544cb45f'),
            ('project_features.php', '100644', '3179fae1b2e6e936a3dd15125f3afd57a52c223b'),
            ('project_funnel.php', '100644', '0c316c4fd8ef8afaeec91d0531be08c9e22369ec'),
            ('project_max_webhook.php', '100644', 'dd5bbaba85c05c13f68a0962d2169150b1d70d5e'),
            ('repair_max_search_subscription.php', '100644', 'd20f62d2e6166cc3cd38a5212c494ba2c3b17ac5'),
            ('resources', '040000', '68e2ee71625a97f493a69ee5d9d8c057b8a87754'),
            ('rotate_funnel_fix4.php', '100644', '148819ff878593392665775f77b44c27e18ca3e4'),
            ('search3', '040000', 'd9a170751007327abc1377ddcecfd542af073242'),
            ('selection', '040000', '22f60251398030305abee2d4d20a3d37440f7804'),
            ('services', '040000', '18e55a80b2d538fc19adb97782c6e5c3fd19b0c6'),
            ('telegram_archive_webhook.php', '100644', '40b8730ad6199e71bbad1f049f336b9626e0bbc5'),
            ('telegram_webhook.php', '100644', '44ef38b2e5c6ff489aba397486aff13f19955b0e'),
            ('telegram_webhook_admin.php', '100644', '4b4229299d9891b45ed7cedfb3c757f7178eadeb'),
            ('tests', '040000', '2fb345cc71dcda4ef0461f54ae57a09065d1dbac'),
            ('tools', '040000', '081a62250eb3f4817a9d5bd54ab92c7540275645'),
            ('web-consultant', '040000', '0f52a7b32edf3dc176530e318614b559cea71a60'),
            ('webhook.php', '100644', 'b0526673c8ee8161a74340d2a0aed891373dcbe5'),
            ('website', '040000', '5f47041df579e399a8ef261a82a0f9c5c43d70bf'),
            ('website_consultant_api.php', '100644', '335de7b61c8959f4049e3963deb41f3fe184fb4a'),
            ('website_consultant_widget.js', '100644', '251d66089c3e5b5c1d85e1f907973d64a5309c1e'),
        ]
        rows = [dict(path=n, mode=m, sha=h, type='tree' if m == '040000' else 'blob') for n,m,h in inv]
        commit = dict(sha=ref, tree=dict(sha=tree), parents=[dict(sha=parent),dict(sha=branch)],
                      verification=dict(verified=True))
        root = dict(sha=tree, tree=rows, truncated=False)
        app = 'pyatkoff/max-search-bot'
        prefix = 'repos/'+app+'/'
        data = {
            'git/commits/'+ref:commit, 'git/trees/'+tree:root,
            'git/trees/'+ref:dict(root, sha=ref), 'git/trees/'+branch:dict(root, sha=branch),
        }
        def changed(path, value):
            return [dict(row,sha=value) if row['path']==path else row for row in rows]
        with_worker((ROOT / '.github/workflows/collect-anytour-tours.yml').read_text(), PUBLISH)
        worker = PUBLISH.read_text()
        body = worker[worker.index('verify_app_blob() {'):worker.index("wait_start=''")]
        init = ('set -euo pipefail\napp='+app+'\ndeclare -A verified_blobs=() observer_trees=() '
                'manager_parts=() workspace_trees=() reviewed_2207=() verified_ui=()\n')
        def check(allowed, patch, command='verify_ui_contract '+ref):
            self.records.write_text(json.dumps({prefix+k:v for k,v in {**data,**patch}.items()}))
            out = subprocess.run(['bash','-c',init+body+'\nif '+command+'; then exit 0; else exit 17; fi'],
                                 env=self.env, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0 if allowed else 17, out.stderr)
        check(True,{})
        later = 'd'*40
        changed_tree = 'e'*40
        successor = dict(commit,sha=later,parents=[dict(sha=ref),dict(sha=branch)],tree=dict(sha=changed_tree))
        check(True,{'git/commits/'+later:successor,
                    'git/trees/'+changed_tree:dict(root,sha=changed_tree,tree=changed('manager3','a'*40))},
              'verify_app_observer_tree '+later)
        check(True,{},'verify_app_observer_tree '+ref)
        check(False,{'git/commits/'+ref:dict(commit,verification=dict(verified=False))})
        check(False,{'git/trees/'+tree:dict(root,truncated=True)})
        check(False,{'git/trees/'+tree:dict(root,tree=rows+[rows[0]])})
        for name in ('tools','.github','migrations','services','config'):
            check(False,{'git/trees/'+tree:dict(root,tree=changed(name,'b'*40))})
        command = f'verify_workspace_tree {ref} {ref} && verify_workspace_tree {branch} {ref}'
        check(True,{},command)
        for side in (ref,branch):
            for name in ('tools','.github'):
                check(False,{'git/trees/'+side:dict(root,sha=side,tree=changed(name,'b'*40))},command)


        # #2221 ships an inactive feed reader. Both QA inputs must retain
        # its complete tools tree. Activating or replacing the reader is separate.
        candidate = '7c3fec6bea9d4f4ac7a9e897cfa544daa85a3c11'
        reader_tree = 'bb763e9460f1cb6feb5d292fc122e107929b97f7'
        reader_parts = dict(ai='4f2a7f265813cba4a6676ebad39c3b50888a928a',
                            resources='9cc6cf03bbc7065ab2a76e5f6a172886959483f3',
                            services='0e96c308ed8c43a6e28db7424896bf0e872ec5c3',
                            tools='877fee183dc5af909d0215076d9f9ce477684afa')
        baseline = [dict(x,sha=reader_parts.get(x['path'],x['sha'])) for x in rows]
        baseline.append(dict(path='feed',mode='040000',type='tree',sha='bb901f364638422da0399b00d1173f0541927ff3'))
        reader = dict(commit,sha=candidate,tree=dict(sha=reader_tree),
                      parents=[dict(sha='c68cdfdb9137e8380bff2b3a7bb0b97c20888b49'),
                               dict(sha='4f4b74354ae27cbcaecd693c3f85cf242dabc79a')])
        active = {'git/commits/'+candidate:reader}
        for key in (candidate,reader_tree,branch):
            active['git/trees/'+key] = dict(root,sha=key,tree=baseline)
        pair = f'verify_workspace_tree {candidate} {candidate} && verify_workspace_tree {branch} {candidate}'
        check(True,active,pair)
        check(True,active,'verify_app_observer_tree '+candidate)
        check(False,{**active,'git/trees/'+branch:data['git/trees/'+branch]},pair)
        check(False,{**active,'git/commits/'+candidate:dict(reader,verification=dict(verified=False))},
              'verify_ui_contract '+candidate)
        for area in ('feed','tools','.github','resources','migrations','manager3'):
            variant = [dict(x,sha='3'*40) if x['path']==area else x for x in baseline]
            patch = {**active,'git/commits/'+later:successor,
                     'git/trees/'+changed_tree:dict(root,sha=changed_tree,tree=variant)}
            check(area=='manager3',patch,'verify_ui_contract '+later)

        # Installed MAX feed and Ghost migration. QA cannot mix the tools
        # of one release with the workflows or feed of another.
        installed = '6bc784237da1c6872a1ac940b259bfd7f42c207b'
        deployed = '1cb6877a3ee9cc57fab7c1416989c0265e19c9cb'
        parts = {'.github': '833c52b9059c24012c7541d72154d0fd78c3d6d4', 'feed': '4161ba2af7dc1231b1b43d9f61d49817cd48a19e', 'migrations': 'd30708bba527ef2f5531dce1421fc3b4d96ced20', 'services': 'fb453828a7af6f2ffbaaafee5acc7b3dc6346356', 'tools': 'e4a56d0eaa79a5374dfd06a7b62c81596f051d39'}
        live = [dict(x,sha=parts.get(x['path'],x['sha'])) for x in baseline]
        fixture = {'git/commits/'+installed:dict(reader,sha=installed,tree=dict(sha=deployed))}
        for key in (installed,deployed,branch):
            fixture['git/trees/'+key] = dict(root,sha=key,tree=live)
        pair = f'verify_workspace_tree {installed} {installed} && verify_workspace_tree {branch} {installed}'
        check(True,fixture,pair)
        check(True,fixture,'verify_app_observer_tree '+installed)
        for area in (*parts,'manager3'):
            variant = [dict(x,sha='3'*40) if x['path']==area else x for x in live]
            patch = {**fixture,'git/commits/'+later:successor,
                     'git/trees/'+changed_tree:dict(root,sha=changed_tree,tree=variant)}
            check(area=='manager3',patch,'verify_ui_contract '+later)
        check(False,{**fixture,'git/trees/'+branch:active['git/trees/'+branch]},pair)

        prepare = dict(id=201, name='prepare', run_id=102, head_sha=ref, head_branch='main',
                       run_attempt=1, status='completed', conclusion='success')
        step = dict(number=4, name='Recheck Manager3 admission before server access', status='in_progress', conclusion=None)
        switch = dict(number=5, name='Revalidate and switch the installed Manager3 interface', status='pending', conclusion=None)
        ready = dict(prepare,id=202,name='manager3-interface',status='in_progress',conclusion=None,steps=[step,switch])
        busy = dict(ready,steps=[dict(step,status='completed',conclusion='success'),dict(switch,status='in_progress')])
        jobs = 'actions/runs/102/attempts/1/jobs?per_page=100'
        for status,accepted in ((ready,True),(busy,False),(dict(ready,run_attempt=2),False)):
            check(accepted,{jobs:dict(total_count=2,jobs=[prepare,status])},'manager3_outside_switch 102 '+ref)

        # No change of the release SHA list is required for Manager-only PHP.
        roots = {item['path']:item['sha'] for item in rows}
        head = {'ai':'6'*40, 'services':'7'*40}
        names = {'ai':['ManagerDraftClient.php','Other.php'],
                 'services':['GhostEventsQualityReader.php','ManagerAiDraftService.php',
                             'ManagerAiDraftReferenceContext.php','ManagerGhostTriggerLatency.php','ManagerGhostReviewService.php','MonthlyReplyQualityReadService.php',
                             'ManagerPreparedReplyService.php','ManagerRequestHotelFocus.php',
                             'ManagerRequestProfile.php','TourConsultationPolicy.php','ChannelPostRegistryService.php']}
        changed_root = [dict(v,sha=head.get(v['path'],v['sha'])) for v in rows]
        scoped = {'git/commits/'+later:successor,
                  'git/trees/'+changed_tree:dict(root,sha=changed_tree,tree=changed_root)}
        for area, paths in names.items():
            for oid in (roots[area],head[area]):
                entries = [dict(path=n,mode='100644',type='blob',
                                sha=('d' if oid==head[area] and n!=paths[-1] else 'c')*40) for n in paths]
                scoped['git/trees/'+oid] = dict(sha=oid,truncated=False,tree=entries)
        command = 'verify_ui_contract '+later
        check(True,scoped,command)
        for area,oid in head.items():
            key = 'git/trees/'+oid
            doc = scoped[key]
            entries = doc['tree']
            for bad in (dict(doc,truncated=True),dict(doc,sha=tree),
                        dict(doc,tree=entries+[entries[0]]),dict(doc,tree=entries[1:]),
                        dict(doc,tree=entries[:-1]+[dict(entries[-1],sha='f'*40)]),
                        dict(doc,tree=[dict(entries[0],mode='120000')]+entries[1:]),
                        dict(doc,tree=[dict(entries[0],path='Renamed.php')]+entries[1:])):
                check(False,{**scoped,key:bad},command)
        for area in ('tools','.github','migrations'):
            altered = [dict(v,sha='8'*40) if v['path']==area else v for v in changed_root]
            check(False,{**scoped,'git/trees/'+changed_tree:dict(root,sha=changed_tree,tree=altered)},command)

        # Neither direction may mix QA images. A switch on the new base
        # must block the same way, even with compatible UI-only changes.
        check(False,active,f'verify_workspace_tree {ref} {ref} && verify_workspace_tree {branch} {ref}')
        for status,accepted in ((ready,True),(busy,False),(dict(ready,run_attempt=2),False)):
            pair_jobs = [dict(job,head_sha=candidate) for job in (prepare,status)]
            check(accepted,{**active,jobs:dict(total_count=2,jobs=pair_jobs)},
                  'manager3_outside_switch 102 '+candidate)

        reader_scoped = {**active,**scoped}
        for area in names:
            reader_scoped['git/trees/'+reader_parts[area]] = dict(scoped['git/trees/'+roots[area]],
                                                                   sha=reader_parts[area])
        evolved = [dict(v,sha=head.get(v['path'],v['sha'])) for v in baseline]
        reader_scoped['git/trees/'+changed_tree] = dict(root,sha=changed_tree,tree=evolved)
        reader_scoped['git/commits/'+later] = dict(successor,parents=[dict(sha=candidate),dict(sha=branch)])
        check(True,reader_scoped,command)
        key = 'git/trees/'+head['services']
        source = dict(path='ManagerGhostReviewSource.php',mode='100644',type='blob',
                      sha='018155467456cad416601f4004c8e75aed73a442')
        display = dict(source,path='ManagerGhostReviewDisplay.php',sha='3f861d06bfe522bcf18f02a1885a46e3273364c8')
        newer = dict(source,sha='46cd8d1285cfb92efa3423dc63869d43cbb047aa')
        original = 'git/trees/'+reader_parts['services']
        base_doc = reader_scoped[original]
        for additions,ok in (([newer,display],True),([newer],False),([source,display],False),
                             ([newer,dict(display,mode='120000')],False),([newer,dict(display,sha='a'*40)],False)):
            candidate_doc = reader_scoped[key]
            check(ok,{**reader_scoped,original:dict(base_doc,tree=base_doc['tree']+[source]),
                      key:dict(candidate_doc,tree=candidate_doc['tree']+additions)},command)
        for name in ('ManagerAiDraftReferenceContext.php','ManagerGhostTriggerLatency.php'):
            without = [v for v in reader_scoped[key]['tree'] if v['path']!=name]
            check(False,{**reader_scoped,key:dict(reader_scoped[key],tree=without)},command)
        registry = [dict(v,sha='f'*40) if v['path']=='ChannelPostRegistryService.php' else v
                    for v in reader_scoped[key]['tree']]
        check(False,{**reader_scoped,key:dict(reader_scoped[key],tree=registry)},command)

    def test_manager3_overlap_excludes_the_server_switch(self):
        # Original run 50566948453, replayed at each phase without any remote call.
        app, run = 'pyatkoff/max-search-bot', 50566948453
        head = 'd86cbe86534dd11782c0df97ead0aa0c22556159'
        path = '.github/workflows/manager3-ui-route.yml'
        owner, repo = dict(login='pyatkoff', id=226193297), dict(full_name=app, id=1342493152)
        row = dict(id=run, workflow_id=454798596, event='workflow_dispatch', path=path, head_sha=head,
                   actor=owner, triggering_actor=owner, repository=repo, head_repository=repo,
                   head_branch='main', status='in_progress', run_attempt=1, pull_requests=[],
                   display_title='m3-ui:v2:publish:6930365076:2026-12-20T01:48:55Z')
        prepare = dict(id=156029893815, name='prepare', run_id=run, run_attempt=1, head_sha=head,
                       head_branch='main', status='in_progress', conclusion=None)
        ok = dict(status='completed', conclusion='success')
        ready = dict(prepare, **ok)
        ui = dict(prepare, name='manager3-interface', id=156030139070)
        switch = dict(number=5, name='Revalidate and switch the installed Manager3 interface',
                      status='pending', conclusion=None)
        before = dict(number=4, name='Recheck Manager3 admission before server access',
                      status='in_progress', conclusion=None)
        after = dict(before, number=6, name='Preserve the Manager3 result')
        active = dict(ui, steps=[before, switch])
        complete = dict(ui, steps=[dict(before, **ok), dict(switch, **ok), after])
        def check(jobs, allowed, *, candidate=row, count=None, trees=None,
                  pin='58a5b774329e3f3fe692f79649dcb6b1b9a5a10a'):
            self.ssh_log.unlink(missing_ok=True)
            policy = self.standing()
            self.write_records(policy)
            records = json.loads(self.records.read_text())
            records[f'repos/{app}/actions/runs?status=in_progress&per_page=100'] = dict(
                total_count=1, workflow_runs=[candidate])
            for ref, tree in (trees or {}).items():
                records[f'repos/{app}/git/trees/{ref}'] = tree
            records[f"repos/{app}/contents/{candidate['path']}?ref={candidate['head_sha']}"] = {'sha':pin}
            records[f'repos/{app}/actions/runs/{run}/attempts/1/jobs?per_page=100'] = dict(
                total_count=len(jobs) if count is None else count, jobs=jobs)
            self.records.write_text(json.dumps(records))
            result = self.run_step('Publish only from the verified native TOP500 receipt',
                RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run',
                PRICE_STANDING_SHA256=hashlib.sha256(policy.encode()).hexdigest(),
                PRICE_STANDING_CUTOFF=str(int(datetime.now(timezone.utc).timestamp()) + 45))
            self.assertEqual(self.ssh_log.exists(), allowed, result.stdout + result.stderr)
            self.assertEqual(result.returncode == 0, allowed)
        check([prepare], True)
        check([ready, active], True)
        check([ready, complete], True)
        check([ready, dict(ui, steps=[dict(before, **ok), dict(switch, status='in_progress')])], False)
        check([ready, dict(ui, steps=[dict(before, **ok), dict(switch, status='completed', conclusion='failure'), after])], False)
        check([ready, dict(ui, steps=[before])], False)
        check([ready, dict(ui, steps=[before, switch, switch])], False)
        check([prepare], False, count=2)
        check([prepare], False, pin='0'*40)
        check([dict(prepare, run_attempt=2)], False)
        check([prepare], False, candidate=dict(row, actor=dict(owner,id=2)))
        check([prepare], False, candidate=dict(row, display_title='other'))
        check([prepare], False, candidate=dict(row, event='pull_request'))

        # APP #2201 is a second reviewed baseline. The switch is still exclusive.
        baseline = '78ece7f7c0b74d267d08aa7c925a1ed29e53a83b'
        installed = dict(row, head_sha=baseline)
        check([dict(prepare, head_sha=baseline)], True, candidate=installed)
        check([dict(ready, head_sha=baseline), dict(ui, head_sha=baseline,
            steps=[dict(before, **ok), dict(switch, status='in_progress')])], False, candidate=installed)

        # #2183 and #2187 also changed Manager services alongside the interface.
        current = '8c2498733aff934ac445094e6d0aa864da818607'
        candidate = dict(row, head_sha=current)
        preview = dict(prepare, head_sha=current)
        def directory(name, rev):
            return dict(path=name, mode='040000', type='tree', sha=rev*40)
        def file(name, rev):
            return dict(path=name, mode='100644', type='blob', sha=rev*40)
        def page(ref, *entries):
            return dict(sha=ref, truncated=False, tree=list(entries))
        fixed = [directory('tools','1'), directory('.github','2'), directory('migrations','3')]
        registry = file('ChannelPostRegistryService.php','4')
        ai = file('ManagerDraftClient.php','5')
        manager = file('Manager3ReadHttp.php','6')
        ghost = file('ManagerGhostQuickReply.php','7')
        # A newer Manager3 interface on #2201 may vary only in the UI roots.
        later = {head: page(head, *fixed), baseline: page(baseline, *fixed, directory('manager3','a')),
                 current: page(current, *fixed, directory('manager3','b'))}
        check([preview], True, candidate=candidate, trees=later)
        for i in range(len(fixed)):
            changed = list(later[current]['tree'])
            changed[i] = dict(changed[i], sha='0'*40)
            check([preview], False, candidate=candidate, trees={**later, current:page(current,*changed)})
        old = page(head, *fixed, directory('ai','a'), directory('services','b'))
        new = page(current, *fixed, directory('ai','c'), directory('services','d'))
        trees = {head:old, current:new, 'a'*40:page('a'*40, ai),
                 'b'*40:page('b'*40, registry, manager),
                 'c'*40:page('c'*40, dict(ai, sha='f'*40)),
                 'd'*40:page('d'*40, registry, dict(manager, sha='e'*40), ghost)}
        check([preview], True, candidate=candidate, trees=trees)
        observer = dict(candidate, workflow_id=448821500, event='workflow_run',
                        path='.github/workflows/release-ci-observer.yml', id=50622476043)
        check([], True, candidate=observer, trees=trees, pin='ecedfa3cbea56005ba4505cc1cd28eacc1ee7e39')
        check([dict(ready, head_sha=current), dict(ui, head_sha=current, steps=[
            dict(before, **ok), dict(switch, status='in_progress')])], False, candidate=candidate, trees=trees)
        services = trees['d'*40]
        for broken in (dict(services, truncated=True), dict(services, sha='0'*40),
                       page('d'*40, dict(registry, sha='0'*40), manager),
                       page('d'*40, registry, manager, dict(ghost, mode='120000')),
                       page('d'*40, registry, manager, file('ManagerUnknown.php','8')),
                       page('d'*40, registry, registry, manager),
                       page('d'*40, registry, ghost)):
            check([preview], False, candidate=candidate, trees={**trees, 'd'*40:broken})
        for i in range(len(fixed)):
            changed = list(new['tree'])
            changed[i] = dict(changed[i], sha='0'*40)
            check([preview], False, candidate=candidate, trees={**trees, current:page(current,*changed)})

    def test_native_dispatch_reuses_only_an_original_successful_main_job(self):
        self.env.update(GITHUB_EVENT_NAME='workflow_dispatch', RECEIPT_SHA256=self.receipt)
        prefix = 'repos/pyatkoff/poisk-turov-test/actions/'
        runs = prefix + 'workflows/346454799/runs?event=push&head_sha=' + self.head + '&per_page=5'
        jobs = prefix + 'runs/25/jobs?filter=latest&per_page=15'
        original = dict(id=25, event='push', head_sha=self.head, head_branch='main',
                        run_attempt=1, status='completed', conclusion='success')
        validated = dict(name='validate', head_sha=self.head, run_attempt=1,
                         status='completed', conclusion='success')
        def check(run, job, accepted):
            self.gh_output.write_text('')
            self.records.write_text(json.dumps({runs: {'total_count': 1, 'workflow_runs': [run]},
                                                jobs: {'total_count': 1, 'jobs': [job]}}))
            proc = subprocess.run(['bash', '-c', step_shell('Read the original validation of this exact main revision')],
                                  env=self.env, cwd=self.root, text=True, capture_output=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(self.gh_output.read_text(), 'accepted=true\n' if accepted else '')
        check(original, validated, True)
        for key, wrong in [('head_sha', 'c'*40), ('run_attempt', 2), ('event', 'pull_request'),
                           ('head_branch', 'unrelated'), ('conclusion', 'failure')]:
            check(dict(original, **{key: wrong}), validated, False)
        for key, wrong in [('head_sha', 'c'*40), ('run_attempt', 2), ('name', 'collect-production'),
                           ('conclusion', 'skipped'), ('status', 'in_progress')]:
            check(original, dict(validated, **{key: wrong}), False)
        source = (ROOT / '.github/workflows/collect-anytour-tours.yml').read_text()
        validation = source.split('\n  validate:\n', 1)[1].split('\n  collect-production:\n', 1)[0]
        self.assertIn("if: github.event_name == 'workflow_run' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'", validation)
        for event in ('schedule','workflow_run','workflow_dispatch'):
            self.env.update(GITHUB_EVENT_NAME=event,RECEIPT_SHA256='')
            check(original,validated,True)
            check(original,dict(validated,head_sha='c'*40),False)
            self.env.update(RECEIPT_SHA256='invalid')
            check(original,validated,False)
        self.env.update(GITHUB_EVENT_NAME='pull_request',RECEIPT_SHA256='')
        check(original,validated,False)
        self.assertEqual(validation.count("if: steps.native_main_validation.outputs.accepted != 'true'"), 5)

    def window(self, **changes):
        expiry = datetime.now(timezone.utc) + timedelta(minutes=4)
        window = dict(purpose='native-top500-price', receipt_sha256=self.receipt,
                      workflow_sha=self.head, bundle_sha256=self.bundle, app_sha='c' * 40,
                      content_issue_updated_at=self.content_at, expires_at=expiry.strftime('%Y-%m-%dT%H:%M:%SZ'))
        window.update(changes)
        return 'PRICE_NATIVE_WINDOW ' + json.dumps(window)

    def standing(self, **changes):
        expiry = datetime.now(timezone.utc) + timedelta(days=1)
        policy = dict(state='active', scope='price-1000-and-baseline-85',
                      expires_at=expiry.strftime('%Y-%m-%dT%H:%M:%SZ'))
        policy.update(changes)
        return 'PRICE_NATIVE_POLICY ' + json.dumps(policy)

    def write_records(self, body, *, feed='FEED55_PERMIT_NONE', actor='pyatkoff', scheduled_ids=()):
        rows = [{'id': run, 'status': 'in_progress', 'event': 'schedule'} for run in scheduled_ids]
        records = {
            'repos/pyatkoff/poisk-turov-test/git/ref/heads/main': {'object': {'sha': self.head}},
            'repos/pyatkoff/max-search-bot/issues/1566': {'updated_at': self.content_at},
            'repos/pyatkoff/max-search-bot/issues/comments/7336465222': {
                'updated_at': self.handoff_at, 'user': {'login': actor, 'id': 226193297}, 'body': body,
            },
            'repos/pyatkoff/max-search-bot/issues/comments/7029866773': {
                'body': json.dumps({'state': feed}), 'user': {'login': 'pyatkoff'}
            },
            'other_runs': {'total_count': 0, 'workflow_runs': []},
            'scheduled_runs': {'total_count': len(rows), 'workflow_runs': rows},
        }
        self.records.write_text(json.dumps(records))

    def run_step(self, name, **extra):
        return subprocess.run(['bash', '-c', step_shell(name)], env=dict(self.env, **extra),
                              cwd=self.root, text=True, capture_output=True, timeout=30)

    def test_isolated_relay_rejects_bad_inputs_before_ssh(self):
        now = int(datetime.now(timezone.utc).timestamp())
        args = [str(now + 60), self.handoff_at, self.bundle]
        for extra, values in [
            ({'RECEIPT_SHA256': ''}, args), ({'GITHUB_RUN_ATTEMPT': '2'}, args),
            ({'GITHUB_SHA': 'bad'}, args), ({}, [str(now), *args[1:]]),
            ({}, [str(now + 900), *args[1:]]), ({}, [*args[:2], 'f' * 64]),
            ({}, [args[0], 'other', self.bundle]), ({}, [*args, 'unexpected']),
            (dict(PRICE_STANDING_SHA256='a'*64, GITHUB_EVENT_NAME='workflow_run',
                  PRICE_STANDING_CUTOFF=str(now+10)), [args[0], 'a'*64, self.bundle]),
        ]:
            with self.subTest(extra=extra, values=values):
                env = dict(self.env, RECEIPT_SHA256=self.receipt)
                env.update(extra)
                result = subprocess.run(['python3', '-I', str(RELAY), *values], env=env,
                                        cwd=self.root, capture_output=True, timeout=5)
                self.assertEqual(result.returncode, 64, result.stderr)
                self.assertFalse(self.ssh_log.exists())

    def test_module_fetch_is_pinned_before_publisher_setup(self):
        shell = step_shell('Bundle the reviewed existing publisher callback')
        fetch = shell.split('          python3 hotel-price-publisher'.lstrip(), 1)[0]
        gh = self.root / 'gh'
        gh.write_text("#!/bin/bash\n" +
                      'if [[ "${!#}" == "repos/pyatkoff/poisk-turov-test/contents/scripts/deploy/price_publication.sh?ref=$GITHUB_SHA" ]]; then cat "$WORKER_FIXTURE"; exit; fi\n' +
                      '[[ "${!#}" == "repos/pyatkoff/poisk-turov-test/contents/scripts/deploy/price_publisher_relay.py?ref=$GITHUB_SHA" ]] || exit 2\n' +
                      'cat "$FIXTURE"\n')
        gh.chmod(0o755)
        fixture = self.root / 'module'
        for data in (b'', b'changed', RELAY.read_bytes()):
            fixture.write_bytes(data)
            result = subprocess.run(['bash','-c',fetch], cwd=self.root, capture_output=True,
                                    env=dict(self.env, FIXTURE=str(fixture), WORKER_FIXTURE=str(PUBLISH)))
            self.assertEqual(result.returncode == 0, data == RELAY.read_bytes(), result.stderr)
            self.assertFalse(self.ssh_log.exists())

    def test_publisher_module_requires_exact_bytes_before_ssh(self):
        pin = hashlib.sha256(RELAY.read_bytes()).hexdigest()
        publish = 'Publish only from the verified native TOP500 receipt'
        bundle = step_shell('Bundle the reviewed existing publisher callback')
        self.assertIn('price_publisher_relay.py?ref=$GITHUB_SHA', bundle)
        self.assertIn(pin, bundle)
        self.assertIn(hashlib.sha256(PUBLISH.read_bytes()).hexdigest(), step_shell(publish))
        self.assertIn(pin, PUBLISH.read_text())
        self.assertIn('python3 -I "$relay"', PUBLISH.read_text())
        self.write_records(self.window())
        module = self.root / RELAY.name
        for state in ('absent', 'symlink', 'modified'):
            with self.subTest(state=state):
                module.unlink(missing_ok=True)
                if state == 'symlink':
                    module.symlink_to(RELAY)
                if state == 'modified':
                    module.write_text(RELAY.read_text() + '# drift')
                result = self.run_step(publish, RECEIPT_SHA256=self.receipt)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.ssh_log.exists())

    def test_schedule_without_authority_does_not_queue_and_hint_is_not_a_grant(self):
        hint = 'Check scheduled PRICE window before joining the publisher queue'
        for body in ('',self.window(observer_run_id=25),self.window(workflow_sha='a'*40)):
            self.write_records(body)
            self.assertEqual(self.run_step(hint).returncode,0)
            self.assertEqual(self.gh_output.read_text(),'')
        self.write_records(self.window())
        self.assertEqual(self.run_step(hint).returncode,0)
        self.assertEqual(self.gh_output.read_text(),'current=true\n')
        self.gh_output.write_text('')
        self.write_records('')
        self.assertEqual(self.run_step('Select a current PRICE receipt').returncode,0)
        self.assertEqual(self.gh_output.read_text(),'')
        self.assertFalse(self.ssh_log.exists())

    def test_schedule_selects_only_latest_authorized_receipt(self):
        invalid = [
            ('missing', 'empty', 'pyatkoff'),
            ('expired', self.window(expires_at='2020-01-01T00:00:00Z'), 'pyatkoff'),
            ('replaced', self.window() + '\n' + self.window(workflow_sha='0' * 40), 'pyatkoff'),
            ('wrong purpose', self.window(purpose='other'), 'pyatkoff'),
            ('wrong owner', self.window(), 'other'),
            ('reserved for one observer', self.window(observer_run_id=25), 'pyatkoff'),
        ]
        for label, body, actor in invalid:
            with self.subTest(case=label):
                self.write_records(body, actor=actor)
                result = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT='d' * 64)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.gh_output.read_text(), '')
        self.write_records(self.window())
        accepted = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT='d' * 64)
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        self.assertEqual(self.gh_output.read_text(), f'sha256={self.receipt}\n')

    def test_receipt_limits_stop_at_last_possible_window(self):
        # Exercise only the pure receipt checks, without the owner grant or a checkout.
        shell = step_shell('Verify original PRICE receipt before the collector lock')
        code = shell.split("terminal=\"$(python3 - \"$log\" \"$slot\" <<'PY'\n", 1)[1]
        scope = {}
        exec(code.split("with open(sys.argv[1]", 1)[0], scope)
        slot = 1800000000
        utc = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()
        for duration in (800, 1400):
            finish = slot + duration
            row = dict(started_at=utc(slot), finished_at=utc(finish),
                       state='collected', exit=0, duration_seconds=duration,
                       original_sha256=self.receipt, strict_admission_cutoff=utc(slot + 1500),
                       cycle_deadline=utc(slot + 1800), seconds_to_cutoff_when_finished=1500 - duration,
                       counts=dict(processed=10, logical_processed=10, observations_written=10, failed=0, partial=0),
                       source_counts_usable=True, sql_busy=False)
            row['collector_run_id'] = 'native-top500:' + hashlib.sha256(row['started_at'].encode()).hexdigest()
            last = max(slot + 1500, finish + 600)
            self.assertEqual(scope['receipt_limits'](row, slot, last - 1),
                             (self.receipt, slot + 1500, finish + 600))
            with self.assertRaisesRegex(SystemExit, 'native_terminal_not_admissible'):
                scope['receipt_limits'](row, slot, last)

    def test_hot_schedule_is_only_a_clock_for_the_registered_reader(self):
        reader = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        self.assertIn("workflows: ['Build AnyTour hot inventory']", reader)
        self.assertNotIn('Collect AnyTour tour observations', reader)
        self.assertNotIn('  schedule:', reader)
        self.assertNotIn(': write', reader)
        scheduled = reader.split('      - name: Wait\n',1)[1]
        scheduled = textwrap.dedent(scheduled.split('        run: |\n',1)[1].split('      - name: ',1)[0])
        repo = self.env['GITHUB_REPOSITORY']
        path = '.github/workflows/build-anytour-hot.yml'
        hot = (ROOT / path).read_bytes()
        pin = hashlib.sha1(f'blob {len(hot)}\0'.encode() + hot).hexdigest()
        self.assertIn(b"cron: '13 * * * *'", hot)
        clock = dict(id=14, workflow_id=346423759, name='Build AnyTour hot inventory', path=path,
                     head_sha=self.head, head_branch='main', event='schedule',run_attempt=1,
                     status='completed',conclusion='success',actor=dict(login='pyatkoff'),
                     triggering_actor=dict(login='pyatkoff'),repository=dict(full_name=repo),
                     head_repository=dict(full_name=repo),updated_at='2027-01-01T00:14:59Z')
        event = self.root / 'hot.json'
        env = dict(self.env,GITHUB_EVENT_NAME='workflow_run',GITHUB_EVENT_PATH=str(event),GITHUB_TRIGGERING_ACTOR='pyatkoff')
        def check(ok, expected=pin, current=self.head, **change):
            self.gh_output.write_text('')
            event.write_text(json.dumps(dict(action='completed', workflow_run=dict(clock,**change))))
            self.records.write_text(json.dumps({f'repos/{repo}/contents/{path}?ref={self.head}':dict(sha=expected),
                f'repos/{repo}/git/ref/heads/main':dict(object=dict(sha=current))}))
            result = subprocess.run(['bash','-c','date() { echo 1798762500; }\n'+scheduled],
                                    text=True,capture_output=True,timeout=5,cwd=self.root,env=env)
            self.assertEqual(result.returncode == 0,ok,result.stderr)
            if ok:
                self.assertEqual(self.gh_output.read_text(),'slot=1798762500\n')
                self.assertEqual(result.stdout,'NATIVE_SCHEDULE 14 1798762500\n')
        check(True)
        check(False, expected='a'*40)
        check(False, current='c'*40)
        for change in (dict(event='workflow_dispatch'),dict(event='workflow_run'),dict(event='push'),
                       dict(workflow_id=346454799),dict(run_attempt=2),dict(triggering_actor=dict(login='other')),
                       dict(updated_at='2026-12-31T23:59:59Z'),dict(head_branch='other'),dict(head_sha='f'*40)):
            check(False,**change)

    @unittest.skipUnless(shutil.which('php'), 'requires PHP CLI')
    def test_collector_timer_does_not_wait_for_publisher_journal(self):
        subprocess.run(['php', str(ROOT / 'tests/price_timer_independence.php'),
                        str(ROOT / 'v2/data/hotel-price-timer-v1.php')], check=True)

    @unittest.skipUnless(shutil.which('php'), 'requires PHP CLI')
    def test_missing_check_does_not_consume_the_next_hourly_collection(self):
        reader = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        self.assertIn('911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33', reader)
        begin = 'if (AUTOMATIC && time()>=SLOT+60 && time()<SLOT+900'
        end = 'if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart'
        self.assertEqual(reader.count(begin), 1)
        self.assertEqual(reader.count(end), 1)
        block = (begin + reader.split(begin,1)[1]).split(end,1)[0].replace('time()', '$now')
        script = """
        const SLOT = 1798762500;
        function utcStamp($stamp) { return $stamp; }
        function checkCollection($row) { echo 'checked '; }
        function verifyInstalledFiles($publisher) { echo 'pinned '; }
        function sqlBusy($db) { return false; }
        function emit($kind, $row) { echo $kind, ' ', $row['reason']; }
        [$start,$finish,$checkStart,$state,$now,$auto] = json_decode($argv[1],true);
        define('AUTOMATIC', $auto);
        $check = ['finished_at'=>$start===$checkStart?$finish:$checkStart,'state'=>$state,'exit'=>0];
        $collection = ['finished_at'=>$finish];
        $checkHash = $state;
        $collectionHash = 'same';
        $db = $publisher = null;
        """ + block
        slot = 1798762500
        # The 17:45 and 23:00 observers must still be free to see a fresh :15 start.
        cases = [
            (-1799,-550,-1799,'same',60,1,True), (-2699,-1420,-2699,'same',899,1,True),
            (-2699,-1420,-899,'recent',66,1,True), (-899,-1,-899,'same',65,1,True),
            (-3599,-2350,-3599,'same',61,1,False), (-2699,-1420,-899,'busy',62,1,False),
            (-2699,-1420,-899,'failed',62,1,False), (-2699,-1420,-2699,'other',62,1,False),
            (-2699,-1420,-2699,'same',62,0,False), (-2699,-1420,-2699,'same',59,1,False),
            (-2699,-1420,-2699,'same',900,1,False), (-2699,-1420,-1799,'recent',62,1,False),
            (-2699,-1420,0,'recent',62,1,False), (-2699,-2700,-2699,'same',62,1,False),
            (-2640,-1420,-2640,'same',62,1,False), (-899,1,-899,'same',62,1,False)]
        for start,end,check,state,now,auto,covered in cases:
            args = json.dumps([slot+start,slot+end,slot+check,state,slot+now,auto])
            result = subprocess.run([shutil.which('php'),'-n','-r',script,args],capture_output=True,text=True,timeout=5)
            self.assertEqual(result.returncode,3 if covered else 0,(args,result.stderr))
            self.assertEqual(result.stdout,'checked pinned NATIVE_SLOT_COVERED hourly_spacing' if covered else '')

    @unittest.skipUnless(shutil.which('php'), 'requires PHP CLI')
    def test_only_matching_receipts_spanning_the_tick_can_cover_it(self):
        reader = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        begin = 'if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart'
        self.assertEqual(reader.count(begin), 1)
        block = begin + reader.split(begin,1)[1]
        block = block.split('if ($checkStart>=SLOT+60',1)[0].replace('time()', '$now')
        script = """
        const SLOT = 1798762500;
        function utcStamp($stamp) { return $stamp; }
        function checkCollection($row) {}
        function verifyInstalledFiles($publisher) {}
        function sqlBusy($db) { return false; }
        function emit($kind, $row) { echo $kind, ' ', $row['slot']; }
        [$start,$finish,$now,$checkHash] = json_decode($argv[1],true);
        $checkStart = $start;
        $collection = ['finished_at'=>$finish];
        $collectionHash = 'same';
        $db = $publisher = null;
        """ + block
        slot = 1798762500
        for start,end,now,digest,covered in ((-900,0,1,'same',True),(-841,12,12,'same',True),
                (-840,12,12,'same',False),(-1800,12,12,'same',False),(-900,-1,12,'same',False),
                (-900,13,12,'same',False),(-900,1,900,'same',False),(-900,1,12,'other',False)):
            args = json.dumps([slot+start,slot+end,slot+now,digest])
            result = subprocess.run([shutil.which('php'),'-n','-r',script,args],capture_output=True,text=True,timeout=5)
            self.assertEqual(result.returncode,3 if covered else 0,result.stderr)
            self.assertEqual(result.stdout,'NATIVE_SLOT_COVERED 1798762500' if covered else '')

    @unittest.skipUnless(shutil.which('php'), 'requires PHP CLI')
    def test_wait_is_only_evidence_of_a_fresh_busy_automatic_check(self):
        reader = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        block = reader.split("if ($checkStart>=SLOT && $checkStart<SLOT+60 && !isset($check['result'])) {",1)[1]
        block = block.split("emit('NATIVE_SLOT_CHECK_ONLY'",1)[0].replace('time()', '$now')
        script = """
        const SLOT = 1798762500;
        [$auto,$state,$rc,$busySQL,$change,$age] = json_decode($argv[1],true);
        define('AUTOMATIC',$auto);
        $checkStart=SLOT+1; $start=SLOT-1799; $now=SLOT+$age; $db=$publisher=null;
        $check=['state'=>$state,'exit'=>$rc,'finished_at'=>SLOT+1];
        $checkHash='last-check'; $collectionHash='last-collection';
        function utcStamp($stamp){return $stamp;}
        function readReceipt($name){return [[], $GLOBALS['change']===$name?'other':$name];}
        function sqlBusy($db){return $GLOBALS['busySQL'];}
        function verifyInstalledFiles($publisher){}
        function emit($kind,$row){echo $kind,' ',json_encode($row);}
        try {
        """ + block + """
            echo 'ordinary';
        } catch (RuntimeException $e) { exit(1); }
        """
        for auto,state,rc,busy,change,age,code in [
            (1,'recent',0,True,'',2,4), (0,'recent',0,True,'',2,0), (1,'recent',0,False,'',2,0),
            (1,'recent',0,True,'last-check',2,1), (1,'recent',0,True,'last-collection',2,1),
            (1,'recent',1,True,'',2,1), (1,'busy',0,True,'',2,1), (1,'unknown',0,True,'',2,1),
            (1,'recent',0,True,'',60,1), (1,'recent',0,True,'',0,1)]:
            args=json.dumps([auto,state,rc,busy,change,age])
            run=subprocess.run([shutil.which('php'),'-n','-r',script,args],capture_output=True,text=True,timeout=3)
            self.assertEqual(run.returncode,code,(args,run.stderr))
            if code==4:
                kind,record=run.stdout.split(' ',1)
                self.assertEqual(kind,'NATIVE_SLOT_WAIT')
                self.assertEqual(json.loads(record),dict(slot=1798762500,start=1798762501,finish=1798762501,
                                                      state='recent',exit=0,sql_busy=True))
            else:
                self.assertEqual(run.stdout,'ordinary' if code==0 else '')

    def test_busy_slots_never_authorize_delivery_or_extend_the_schedule(self):
        reader=(ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        step=reader.split('      - name: Slot\n',1)[1]
        run=textwrap.dedent(step.split('        run: |\n',1)[1].split('      - name: ',1)[0])
        shell=r"""
date() { cat "$HOME/clock"; }
sleep() { echo "$(( $(cat "$HOME/clock") + $1 ))" > "$HOME/clock"; }
ssh() {
  raw=$(cat)
  grep -qx 'const AUTOMATIC = 1;' <<< "$raw" || return 7
  tick=$(sed -nE 's/^const SLOT = ([0-9]{10});$/\1/p' <<< "$raw")
  [[ "$tick" = "$(cat "$HOME/clock")" ]] || return 7
  echo "$tick" >> "$HOME/ticks"
  if [[ "$tick" = 1798762500 ]]; then
    echo 'NATIVE_SLOT_COVERED {"slot":1798762500,"sql_busy":false}'
    return 3
  fi
  if [[ "$tick" = 1798765200 && "$STATE" != "all-busy" ]]; then
    busy=false; [[ "$STATE" != busy-terminal ]] || busy=true
    [[ "$STATE" != wrong-terminal ]] || tick=$((tick-900))
    stamp=$(command date -u -d "@$tick" +%FT%T+00:00)
    printf 'NATIVE_SLOT_TERMINAL {"started_at":"%s","state":"collected","exit":0,"source_counts_usable":true,"sql_busy":%s}\n' "$stamp" "$busy"
    return 0
  fi
  state=recent; start=$tick; finish=$tick; code=4
  case "$STATE" in
    stale) start=$((tick-900)) ;;
    future) finish=$((tick+1)) ;;
    unknown) state=unknown ;;
    bad-code) code=0 ;;
    mixed) echo 'NATIVE_SLOT_TERMINAL {}' ;;
    wrong-slot) tick=$((tick+900)) ;;
  esac
  printf 'NATIVE_SLOT_WAIT {"slot":%s,"start":%s,"finish":%s,"state":"%s","exit":0,"sql_busy":true}\n' "$tick" "$start" "$finish" "$state"
  return "$code"
}
"""
        for state,count in [('ok',4),('all-busy',4),('busy-terminal',4),('wrong-terminal',4),
                            ('unknown',2),('stale',2),('future',2),('mixed',2),('wrong-slot',2),('bad-code',2)]:
            (self.root/'clock').write_text('1798762500')
            (self.root/'ticks').write_text('')
            env=dict(self.env,GITHUB_EVENT_NAME='workflow_run',FIRST_SLOT='1798762500',STATE=state)
            result=subprocess.run(['bash','-c',shell+run],cwd=self.root,env=env,capture_output=True,text=True,timeout=6)
            self.assertEqual(result.returncode==0,state=='ok',(state,result.stderr))
            self.assertEqual((self.root/'ticks').read_text().splitlines(),[str(1798762500+900*n) for n in range(count)])
            if state=='ok':
                self.assertEqual([x.split()[0] for x in result.stdout.splitlines()],
                                 ['NATIVE_SLOT_COVERED','NATIVE_SLOT_WAIT','NATIVE_SLOT_WAIT','NATIVE_SLOT_TERMINAL'])

    def test_registered_reader_skips_only_recent_or_covered_ticks(self):
        reader = (ROOT / '.github/workflows/price-native-observer-2115.yml').read_text()
        run = reader.split('      - name: Slot\n',1)[1]
        run = textwrap.dedent(run.split('        run: |\n',1)[1].split('      - name: ',1)[0])
        shell = r"""
date() { cat "$HOME/clock"; }
sleep() { echo "$(( $(cat "$HOME/clock") + $1 ))" > "$HOME/clock"; }
ssh() {
  raw=$(cat)
  grep -qx 'const AUTOMATIC = 1;' <<< "$raw" || return 7
  tick=$(sed -nE 's/^const SLOT = ([0-9]{10});$/\1/p' <<< "$raw")
  [[ "$tick" = "$(cat "$HOME/clock")" ]] || return 7
  echo "$tick" >> "$HOME/ticks"
  if [[ "$tick" = 1798765200 && "$STATE" != "never" ]]; then
    stamp=$(command date -u -d "@$tick" +%FT%T+00:00)
    printf 'NATIVE_SLOT_TERMINAL {"started_at":"%s","state":"collected","exit":0,"source_counts_usable":true,"sql_busy":false}\n' "$stamp"
    return 0
  fi
  if [[ "$STATE" = error ]]; then echo 'NATIVE_SLOT_STOP {"reason":"native_read_failed"}'; return 7; fi
  if [[ "$STATE" = covered* && "$tick" = 1798762500 ]]; then
    case "$STATE" in
      covered-wrong) tick=1798761600 ;;
      covered-mixed) echo 'NATIVE_SLOT_TERMINAL {}' ;;
      covered-empty) return 3 ;;
    esac
    printf 'NATIVE_SLOT_COVERED {"slot":%s,"sql_busy":%s}\n' "$tick" "$BUSY"
    return 3
  fi
  if [[ "$STATE" = never || "$STATE" = covered* ]]; then STATE=recent; fi
  printf 'NATIVE_SLOT_CHECK_ONLY {"state":"%s","exit":0,"sql_busy":%s}\n' "$STATE" "$BUSY"
}
"""
        for state,busy,code,count in (('recent','false',0,4),('never','false',1,4),('recent','true',1,1),
                                      ('busy','false',1,1),('failed','false',1,1),('error','false',7,1),
                                      ('covered','false',0,4),('covered','true',1,1),('covered-wrong','false',1,1),
                                      ('covered-empty','false',1,1),('covered-mixed','false',1,1)):
            (self.root/'clock').write_text('1798762500')
            (self.root/'ticks').write_text('')
            env = dict(self.env,GITHUB_EVENT_NAME='workflow_run',FIRST_SLOT='1798762500',STATE=state,BUSY=busy)
            result = subprocess.run(['bash','-c',shell+run],cwd=self.root,env=env,capture_output=True,text=True,timeout=6)
            self.assertEqual(result.returncode,code,result.stderr)
            self.assertEqual((self.root/'ticks').read_text().splitlines(),[str(1798762500+900*n) for n in range(count)])
            if state == 'error':
                self.assertIn('NATIVE_SLOT_STOP {"reason":"native_read_failed"}', result.stdout)

    def test_completed_observer_requires_matching_slot_recipe_and_bound_run(self):
        repository = 'pyatkoff/poisk-turov-test'
        repo = f'repos/{repository}'
        workflow = '.github/workflows/price-native-observer-2115.yml'
        name = 'Read TOP500 native receipt for PRICE'
        origin, job_id, head, parent = 25, 27, 'd' * 40, 'e' * 40
        now = int(datetime.now(timezone.utc).timestamp())
        slot = (now - 3) // 900 * 900
        utc = lambda value: datetime.fromtimestamp(value, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        registered = (ROOT / workflow).read_text()
        source = registered.replace('1796499900', str(slot)).replace(
            'fd9cd6153fe1002def170801588fbadd02df32cc', parent)
        shell = step_shell('Select a current PRICE receipt').replace('sleep 5', ':')
        event = self.root / 'workflow-event.json'
        event.write_text(json.dumps({'workflow_run': {'id': origin}}))
        observer = dict(id=origin, workflow_id=441222060, name=name, path=workflow, event='push',
                        head_branch='ops/price-hook-reviewed-pass-20261117', head_sha=head,
                        run_attempt=1, status='completed', conclusion='success', created_at=utc(slot - 60),
                        actor={'login': 'pyatkoff'}, triggering_actor={'login': 'pyatkoff'},
                        repository={'full_name': repository}, head_repository={'full_name': repository})
        native = dict(id=job_id, name='native', head_sha=head, status='completed', conclusion='success')
        finish = now - 1
        receipt = dict(started_at=utc(slot + 1), finished_at=utc(finish), state='collected', exit=0,
                       duration_seconds=finish - slot - 1, original_sha256=self.receipt, strict_admission_cutoff=utc(slot + 1501),
                       cycle_deadline=utc(slot + 1801), seconds_to_cutoff_when_finished=slot + 1501 - finish,
                       counts=dict(processed=100, logical_processed=125, observations_written=20000, failed=0, partial=0),
                       source_counts_usable=True, sql_busy=False)

        receipt['collector_run_id'] = 'native-top500:' + hashlib.sha256(receipt['started_at'].encode()).hexdigest()

        def verify(accepted, *, upstream=observer, recipe=source, terminal=receipt, owner=origin, duplicate=False,
                   policy=None, standing=False, raw=None, change=None, scheduled=False, offset=0, trigger=None, publisher_head=None):
            logs = f"{utc(now)} \x1b[36;1mPHP emit('NATIVE_SLOT_TERMINAL ', ...)\x1b[0m\n"
            row = f'{utc(now)} NATIVE_SLOT_TERMINAL {json.dumps(terminal)}\n'
            if raw is not None:
                row = f'{utc(now)} NATIVE_SLOT_TERMINAL {raw}\n' if raw else ''
            logs += row * (2 if duplicate else 1)
            # Each independent fixture gets 60 seconds. Keep the receipt cutoff and elapsed-time checks intact.
            expiry = utc(int(datetime.now(timezone.utc).timestamp()) + 60)
            self.write_records(self.window(observer_run_id=owner, expires_at=expiry) if policy is None else policy)
            records = json.loads(self.records.read_text())
            records.update({
                f'{repo}/actions/runs/{origin}': upstream,
                f'{repo}/commits/{head}': dict(sha=head, author={'login': 'pyatkoff'},
                    committer={'login': 'pyatkoff'}, files=[{'filename': workflow}], parents=[{'sha': parent}]),
                f'{repo}/contents/{workflow}?ref={head}': dict(type='file', sha='0' * 40,
                    content=base64.b64encode(recipe.encode()).decode()),
                f'{repo}/actions/runs/{origin}/jobs?filter=latest&per_page=10': dict(total_count=1, jobs=[native]),
                f'{repo}/actions/jobs/{job_id}/logs': logs,
            })
            env = dict(self.env, GITHUB_EVENT_NAME='workflow_run', GITHUB_EVENT_PATH=str(event))
            if scheduled:
                first = slot - offset
                upstream = dict(upstream, event='workflow_run', head_branch='main', created_at=utc(first - 60))
                env.update(GITHUB_SHA=publisher_head or head, GITHUB_TRIGGERING_ACTOR='pyatkoff')
                hot = dict(upstream, id=14, workflow_id=346423759, event='schedule',
                           name='Build AnyTour hot inventory', path='.github/workflows/build-anytour-hot.yml',
                           updated_at=utc(first - 70))
                hot.update(trigger or {})
                marker = f'{utc(first-60)} NATIVE_SCHEDULE 14 {first}\n'
                after = utc(slot - 7500)
                url = f'{repo}/actions/workflows/441222060/runs?created=%3E%3D{after}&per_page=100'
                records.update({
                    f'{repo}/git/ref/heads/main': {'object': {'sha': publisher_head or head}},
                    f'{repo}/actions/runs/14': hot, f'{repo}/actions/runs/{origin}': upstream,
                    f'{repo}/contents/.github/workflows/build-anytour-hot.yml?ref={head}':
                        dict(sha='c5efaf7e334bfcd54d1ece0d02fd1de2ec32b1ca' if change!='hot' else '0'*40),
                    f'{repo}/actions/jobs/{job_id}/logs': marker*(2 if change=='ambiguous' else 1)+logs,
                    url: dict(total_count=1, workflow_runs=[upstream]),
                })
                records[f'{repo}/contents/{workflow}?ref={head}']['encoding']='base64'
                if publisher_head and publisher_head!=head:
                    old_reader=records[f'{repo}/contents/{workflow}?ref={head}']
                    old_reader['sha']='b'*40
                    records[f'{repo}/contents/{workflow}?ref={publisher_head}']=dict(old_reader)
                    records[f'{repo}/contents/.github/workflows/build-anytour-hot.yml?ref={publisher_head}']=dict(
                        records[f'{repo}/contents/.github/workflows/build-anytour-hot.yml?ref={head}'])
                    records[f'{repo}/compare/{head}...{publisher_head}']=dict(base_commit={'sha':head},
                        merge_base_commit={'sha':head},status='ahead',behind_by=0,ahead_by=1,total_commits=1)
                    if change=='reader_changed':
                        records[f'{repo}/contents/{workflow}?ref={publisher_head}']['sha']='c'*40
                    if change=='clock_changed':
                        records[f'{repo}/contents/.github/workflows/build-anytour-hot.yml?ref={publisher_head}']['sha']='d'*40
                    if change=='unrelated':
                        records[f'{repo}/compare/{head}...{publisher_head}']['merge_base_commit']['sha']='e'*40

                if change=='overlap':
                    records[url] = dict(total_count=2, workflow_runs=[upstream,dict(upstream,id=33,status='in_progress')])
            self.records.write_text(json.dumps(records))
            self.gh_output.write_text('')
            result = subprocess.run(['bash', '-c', step_shell('Verify original PRICE receipt before the collector lock')],
                                    cwd=self.root, text=True, capture_output=True, timeout=15, env=env)
            if result.returncode == 0:
                proof = self.gh_output.read_text().strip().removeprefix('proof=')
                self.gh_output.write_text('')
                if change == 'parent-retry':
                    records[f'{repo}/actions/runs/14']['run_attempt'] = 2
                if change == 'retry':
                    records[f'{repo}/actions/runs/{origin}'] = dict(upstream, run_attempt=2)
                if change == 'job':
                    records[f'{repo}/actions/runs/{origin}/jobs?filter=latest&per_page=10']['jobs'] = [dict(native, id=job_id + 1)]
                if change == 'expired':
                    fields = proof.split()
                    fields[2:4] = [str(now-2), str(now-1)]
                    proof = ' '.join(fields)
                if change == 'receipt':
                    proof = proof.replace(self.receipt, 'b' * 64)
                if change == 'missing':
                    proof = ''
                self.records.write_text(json.dumps(records))
                result = subprocess.run(['bash', '-c', shell], cwd=self.root, text=True, capture_output=True,
                                        timeout=15, env=dict(env, NATIVE_PROOF=proof))
            if accepted:
                self.assertEqual(result.returncode, 0, result.stderr)
                extra = ''
                if standing:
                    digest = hashlib.sha256(policy.encode()).hexdigest()
                    extra = f'standing_sha256={digest}\nstanding_cutoff={finish + 600}\n'
                self.assertEqual(self.gh_output.read_text(), extra + f'sha256={self.receipt}\n')
            else:
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertEqual(self.gh_output.read_text(), '')

        verify(True)
        for change in ('retry', 'job', 'expired', 'missing', 'receipt'):
            verify(False, change=change, policy=self.standing())
        verify(False, recipe=source.replace(self.bundle, '0' * 64))
        scheduled = dict(scheduled=True, policy=self.standing(), standing=True, recipe=registered)
        for offset in (0, 900, 1800, 2700):
            verify(True, offset=offset, **scheduled)
        # A reviewed unrelated release changes main, not the already-running source reader.
        successor='e'*40
        verify(True, publisher_head=successor, **scheduled)
        for change in ('reader_changed','clock_changed','unrelated','parent-retry','retry','job','missing'):
            verify(False,publisher_head=successor,change=change,**scheduled)

        for change in ('hot','ambiguous','overlap','parent-retry','retry','job','missing'):
            verify(False, change=change, **scheduled)
        for override in (dict(event='workflow_dispatch'),dict(event='push'),dict(event='workflow_run'),
                         dict(workflow_id=346454799),dict(run_attempt=2),dict(head_sha='f'*40),
                         dict(actor=dict(login='other')),dict(conclusion='failure')):
            verify(False, trigger=override, **scheduled)
        verify(False, scheduled=True, recipe=registered)  # No one-shot windows via the timer.
        verify(False, offset=3600, **scheduled)
        verify(False, **dict(scheduled,recipe=source))
        verify(False, **dict(scheduled,policy=self.standing(state='revoked')))
        verify(False, **dict(scheduled,terminal=dict(receipt,sql_busy=True)))
        verify(False, **dict(scheduled,terminal=dict(receipt,source_counts_usable=False)))

        adaptive_pin = hashlib.sha256((ROOT / 'v2/data/top500-daily-collector-v1.php').read_bytes()).hexdigest()
        self.assertIn(adaptive_pin, source)
        verify(False, recipe=source.replace(adaptive_pin, '0' * 64))
        verify(False, recipe=source.replace('offset < 2700', 'offset < 3600'))
        # Check the prior release after restoring operator whitespace.
        self.assertEqual(source.count("'7e253d62874c3a289bef8f6f227ba765b818f08d97058cee42f4317c8c39e15d',"), 1)
        source = source.replace("'7e253d62874c3a289bef8f6f227ba765b818f08d97058cee42f4317c8c39e15d',", '')
        lines = source.splitlines(keepends=True)
        for index in [172, 175, 180, 185, 192, 197, 202, 205]:
            left, right = lines[index].split(';', 1)
            lines[index:index+1] = [left + ';\n', '          ' + right]
        source = ''.join(lines)
        verify(True, recipe=source)
        # Check the prior release after restoring operator whitespace.
        self.assertEqual(source.count("'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407',"), 1)
        source = source.replace("'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407',", '')
        lines = source.splitlines(keepends=True)
        for index in [134, 169, 173, 180, 186, 192, 196, 206]:
            left, right = lines[index].split(';', 1)
            lines[index:index+1] = [left + ';\n', '          ' + right]
        source = ''.join(lines)
        verify(True, recipe=source)
        # Check the prior release after restoring operator whitespace.
        self.assertEqual(source.count("'bf8a724c29c7e73eee0d9ef26ae2a3eae618c8f2268af72dd7234762ae2eafc6',"), 1)
        source = source.replace("'bf8a724c29c7e73eee0d9ef26ae2a3eae618c8f2268af72dd7234762ae2eafc6',", '')
        lines = source.splitlines(keepends=True)
        for indices, compact, original in (
            ([146, 149, 150, 154, 158, 164, 167, 175, 177, 179, 185, 191, 200, 203, 205, 210, 224, 226, 230], 'if(', 'if ('),
            ([147, 149, 163, 198, 219, 224, 226], '){', ') {'),
            ([147, 163, 198], 'foreach(', 'foreach ('),
            ([201, 220, 221, 227], '=', ' = '),
            ([136, 146, 149, 153, 158], '&&', ' && '),
            ([154], '||', ' || '),
            ([146, 150, 158, 164, 175, 177, 179, 185, 191, 200, 205, 210, 216], ')throw', ') throw'),
        ):
            for index in indices:
                lines[index] = lines[index].replace(compact, original)
        source = ''.join(lines)
        verify(True, recipe=source)
        # Check the prior release after restoring operator whitespace.
        self.assertEqual(source.count("'20fd450f8bf0c720c5da37426c427213ad97f85f0d7ce0bb7fa278d1e80b2783',"), 1)
        source = source.replace("'20fd450f8bf0c720c5da37426c427213ad97f85f0d7ce0bb7fa278d1e80b2783',", '')
        lines = source.splitlines(keepends=True)
        for index in [164, 167, 175, 177, 179, 185, 200, 203, 205, 210, 224, 230, 244, 249]:
            lines[index] = lines[index].replace('||', ' || ').replace('&&', ' && ')
        source = ''.join(lines)
        verify(True, recipe=source)
        # The previous observer still accepts the previous publisher.
        self.assertEqual(source.count("'14c2b7b33f0b0334cb58eea097c2bd4a71e74e9557ba88c1c33f7bd475c2e16a',"), 1)
        source = source.replace("'14c2b7b33f0b0334cb58eea097c2bd4a71e74e9557ba88c1c33f7bd475c2e16a',", '')
        lines = source.splitlines(keepends=True)
        for index in [120, 126, 134, 136, 145, 162, 164, 166, 173, 176, 178, 184, 190, 196, 197, 199, 211, 213, 214, 215, 222, 223, 225, 228, 232, 234, 238, 248, 253, 272, 273, 274, 275, 287, 300]:
            lines[index] = lines[index].replace('=', ' = ', 1)
        source = ''.join(lines)
        verify(True, recipe=source)
        # Recover the exact prior observer, including the jq indentation.
        self.assertEqual(source.count("'a84cf6c67a5cfd73cb9bb683213eb5119a8faf3e0a4f2688ea4f95c2dce01130',"), 1)
        source = source.replace("'a84cf6c67a5cfd73cb9bb683213eb5119a8faf3e0a4f2688ea4f95c2dce01130',", '')
        lines = source.splitlines(keepends=True)
        for index in range(38, 46):
            self.assertEqual(len(lines[index]) - len(lines[index].lstrip()), 10)
            lines[index] = ' ' * (18 if 40 <= index <= 44 else 14) + lines[index].lstrip()
        source = ''.join(lines)
        verify(True, recipe=source)
        # The previous observer must still validate without the new publisher.
        self.assertEqual(source.count("'9562bbd7302cdf467265fbd63ff6d83c34fa93287f9b7027e6f20c4a448fd53e',"), 1)
        source = source.replace("'9562bbd7302cdf467265fbd63ff6d83c34fa93287f9b7027e6f20c4a448fd53e',", '')
        verify(True, recipe=source)
        # Telegram batch scheduling adds one digest, retaining the previous observer.
        self.assertEqual(source.count("'e9d3a619ea7e79894cc42489fce6fd95b3fe0c9926bf56dd67dcbe476dc3428a',"), 1)
        source = source.replace("'e9d3a619ea7e79894cc42489fce6fd95b3fe0c9926bf56dd67dcbe476dc3428a',", '')
        lines = source.splitlines(keepends=True)
        for index, indent in {328: 14, 329: 14, 330: 14, 336: 14, 340: 14, 341: 14, 349: 14, 350: 14, 352: 14, 358: 14, 331: 16, 342: 16, 351: 16, 332: 18, 343: 18, 333: 20, 334: 20, 335: 20, 344: 20, 345: 20}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()), 10)
            lines[index] = ' '*indent + lines[index].lstrip()
        source = ''.join(lines)
        verify(True, recipe=source)
        # READY status adds one digest, retaining the previous observer.
        self.assertEqual(source.count("'e5a28baa8276ecad9da44bd8c0e1c2b6f41748cacb9889c91cf8721c6265db2f',"), 1)
        source = source.replace("'e5a28baa8276ecad9da44bd8c0e1c2b6f41748cacb9889c91cf8721c6265db2f',", '')
        lines = source.splitlines(keepends=True)
        for index, indent in {215: 14, 216: 14, 217: 14, 219: 14, 306: 14, 307: 14, 308: 14, 310: 14, 311: 14, 312: 14, 313: 14, 235: 22, 237: 22, 252: 22, 264: 22}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()), 10)
            lines[index] = ' '*indent + lines[index].lstrip()
        source = ''.join(lines)
        verify(True, recipe=source)
        # Timestamp-only reselection adds one digest, retaining the previous observer.
        self.assertEqual(source.count("'7107fee84c004178dad2d716c614a59fae5011fe1bb3100bc5f622fd94994b4d',"), 1)
        source = source.replace("'7107fee84c004178dad2d716c614a59fae5011fe1bb3100bc5f622fd94994b4d',", '')
        lines = source.splitlines(keepends=True)
        for index, indent in {218: 18, 224: 18, 229: 22, 283: 22, 284: 18, 287: 22}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()), 10)
            lines[index] = ' '*indent + lines[index].lstrip()
        source = ''.join(lines)
        verify(True, recipe=source)
        # The independent Telegram verifier adds one digest, retaining the previous observer.
        self.assertEqual(source.count("'ebbfc60f64c04e69cfa87e51ef2054acd795ca38df8733945cbf7cd2d574a522',"), 1)
        source = source.replace("'ebbfc60f64c04e69cfa87e51ef2054acd795ca38df8733945cbf7cd2d574a522',", '')
        verify(True, recipe=source)
        # The verification change extends the digest list and compacts indentation.
        self.assertEqual(source.count("'ef442b1b5d2394652f47bfd96a6ad644afab4ad7505db9e0cd70ec2de3d0e82f',"), 1)
        source = source.replace("'ef442b1b5d2394652f47bfd96a6ad644afab4ad7505db9e0cd70ec2de3d0e82f',", '')
        lines = source.splitlines(keepends=True)
        for index, indent in {240: 14, 241: 14, 242: 14, 243: 14, 244: 14, 246: 18, 254: 22, 263: 22, 266: 26, 267: 22, 268: 18, 269: 18, 270: 22, 271: 22, 272: 22, 275: 22, 277: 22}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()), 10)
            lines[index] = ' '*indent + lines[index].lstrip()
        source = ''.join(lines)
        verify(True, recipe=source)
        # The archived-five publisher adds a pin and omits the optional trailing comma to fit GitHub's 40,000 character limit.
        self.assertEqual(source.count("'fe60ce3dcb7370bd6aae8396ebf0e2e0dc8a1488694b4519df63948d95b55b4a',"), 1)
        source = source.replace("'fe60ce3dcb7370bd6aae8396ebf0e2e0dc8a1488694b4519df63948d95b55b4a',", '')
        self.assertEqual(source.count("'],];"), 1)
        source = source.replace("'],];", "',],];")
        prior_source = source.replace(str(slot), '1796499900').replace(parent, 'fd9cd6153fe1002def170801588fbadd02df32cc')
        self.assertEqual(hashlib.sha256(prior_source.encode()).hexdigest(), 'b9ab1d3067df472f4ea98b40ed310b2692e482be01e9d3ed853f4a0613a5d4b8')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('3fb0bc81c98723c18eab340e686755355262517415d60b69e552c9530acfdb66', '0' * 64))
        # The extra owner exclusions add only the exact collector digest and whitespace compaction.
        self.assertEqual(source.count(",'"+adaptive_pin+"'"),1)
        source=source.replace(",'"+adaptive_pin+"'",'',1)
        lines=source.splitlines(keepends=True)
        for index,indent in {293: 22, 294: 18, 295: 18, 297: 26, 298: 22, 299: 18, 301: 18, 302: 22, 304: 18}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()),10)
            lines[index]=' '*indent+lines[index].lstrip()
        source=''.join(lines)
        prior=re.sub(rb'(?m)^name: .*$',b'name: <observer>',source.encode())
        prior=re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$',rb'\1<slot>\2',prior)
        prior=re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'",rb"\1'<parent>'",prior)
        self.assertEqual(hashlib.sha256(prior).hexdigest(),'0cfdd0a0908ac1d0b99dbdd8294679c5d4916cb3ab269008f8fe862486e18203')
        verify(True,recipe=source)
        adaptive_pin='d4e06f442d4b3af2720f37eb3367aa81744e8b36855d3a449199e3ce492c45fb'
        # The priced XML publisher adds one exact pin to the previous read-only recipe.
        self.assertEqual(source.count("'3fb0bc81c98723c18eab340e686755355262517415d60b69e552c9530acfdb66',"), 1)
        source = source.replace("'3fb0bc81c98723c18eab340e686755355262517415d60b69e552c9530acfdb66',", '')
        prior_source = source.replace(str(slot), '1796499900').replace(parent, 'fd9cd6153fe1002def170801588fbadd02df32cc')
        self.assertEqual(hashlib.sha256(prior_source.encode()).hexdigest(), 'b3ce01e76e6ac2cd08d1a5b409f31b578cca638122148ed2b96522c6b4790517')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be', '0' * 64))
        # The new collector pin and indentation compaction are the only recipe changes.
        self.assertEqual(source.count(",'"+adaptive_pin+"'"),1)
        source=source.replace(",'"+adaptive_pin+"'",'',1)
        lines=source.splitlines(keepends=True)
        for index,indent in {255: 26, 256: 30, 257: 30, 258: 30, 259: 30, 260: 26, 261: 30, 262: 26}.items():
            self.assertEqual(len(lines[index])-len(lines[index].lstrip()),10)
            lines[index]=' '*indent+lines[index].lstrip()
        source=''.join(lines)
        prior=re.sub(rb'(?m)^name: .*$',b'name: <observer>',source.encode())
        prior=re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$',rb'\1<slot>\2',prior)
        prior=re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'",rb"\1'<parent>'",prior)
        self.assertEqual(hashlib.sha256(prior).hexdigest(),'ec47524b93374482dee78a0a1b22e04e0c5b43a83e239df4aaa147792b107c0f')
        verify(True,recipe=source)
        adaptive_pin='83ce7ff22a804cc37513e2beb2a191771c07474e2eaf4ff408f42526c5d2395c'
        verify(False, recipe=source.replace('6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be', '0' * 64))
        # Recheck the exact prior observer before walking older collector versions.
        self.assertEqual(source.count("'6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be',"), 1)
        source = source.replace("'6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be',", '')
        price_lines = source.splitlines(keepends=True)
        for index in (276, 278, 279, 280, 282):
            self.assertEqual(len(price_lines[index]) - len(price_lines[index].lstrip()), 10)
            price_lines[index] = ' ' * 16 + price_lines[index]
        source = ''.join(price_lines)
        prior_source = source.replace(str(slot), '1796499900').replace(parent, 'fd9cd6153fe1002def170801588fbadd02df32cc')
        self.assertEqual(hashlib.sha256(prior_source.encode()).hexdigest(), '339589d05abcde786c866726a0243611253daab66986cfd9b2e3ba3aeddd81ef')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('22d2a8488456003e2912b912e7bf93ac23f74c72e26bcb99e19d9019e199943b', '0' * 64))
        # Recheck the exact prior observer before walking older collector versions.
        self.assertEqual(source.count("'22d2a8488456003e2912b912e7bf93ac23f74c72e26bcb99e19d9019e199943b',"), 1)
        source = source.replace("'22d2a8488456003e2912b912e7bf93ac23f74c72e26bcb99e19d9019e199943b',", '')
        price_lines = source.splitlines(keepends=True)
        for index in (289, 290, 292):
            self.assertEqual(len(price_lines[index]) - len(price_lines[index].lstrip()), 10)
            price_lines[index] = ' ' * 16 + price_lines[index]
        source = ''.join(price_lines)
        prior_source = source.replace(str(slot), '1796499900').replace(parent, 'fd9cd6153fe1002def170801588fbadd02df32cc')
        self.assertEqual(hashlib.sha256(prior_source.encode()).hexdigest(), 'b0aed40e6d02b8754f4b0aaff39efe864e2ad1ae175a5d6c35b41f3420cd8d6b')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('1de48697914d5856bccba2ff965d294127c16994c5f13079d7f4791d4b2b0dfb', '0' * 64))
        source = source.replace("'1de48697914d5856bccba2ff965d294127c16994c5f13079d7f4791d4b2b0dfb',", '')
        source_lines = source.splitlines(keepends=True)
        self.assertEqual(source_lines[230], '          if ($finish<$start || $finish>time() || $checkStart<$start || ($checkStart===$start && !hash_equals($checkHash,$collectionHash)))\n')
        source_lines[230] = '                      if ($finish<$start || $finish>time() || $checkStart<$start || ($checkStart===$start && !hash_equals($checkHash,$collectionHash)))\n'
        self.assertEqual(source_lines[236], "          if (AUTOMATIC && $busy) throw new RuntimeException('terminal_sql_busy');\n")
        source_lines[236] = "                      if (AUTOMATIC && $busy) throw new RuntimeException('terminal_sql_busy');\n"
        self.assertEqual(source_lines[247], "          if ($checkStart>=SLOT && $checkStart<SLOT+60 && !isset($check['result'])) {\n")
        source_lines[247] = "                  if ($checkStart>=SLOT && $checkStart<SLOT+60 && !isset($check['result'])) {\n"
        self.assertEqual(source_lines[285], '          if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart\n')
        source_lines[285] = '                  if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart\n'
        self.assertEqual(source_lines[286], '          && hash_equals($checkHash,$collectionHash) && time()<SLOT+900) {\n')
        source_lines[286] = '                      && hash_equals($checkHash,$collectionHash) && time()<SLOT+900) {\n'
        self.assertEqual(source_lines[288], '          if ($finish>=SLOT && $finish<=time()) {\n')
        source_lines[288] = '                      if ($finish>=SLOT && $finish<=time()) {\n'
        source = ''.join(source_lines)
        previous_recipe = re.sub(rb'(?m)^name: .*$', b'name: <observer>', source.encode())
        previous_recipe = re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$', rb'\1<slot>\2', previous_recipe)
        previous_recipe = re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'", rb"\1'<parent>'", previous_recipe)
        self.assertEqual(hashlib.sha256(previous_recipe).hexdigest(),'005e7a3cb696d3a21eaf0f9c8eb388341178a38944d16d2b6d38601a9b7db251')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('1d41f74aa78eb5a0b7864013c56f0f9a4e0d2021b55c14278906c0bfa679cade', '0' * 64))
        # Exact lead90 recipe -> previously admitted installed collector recipe, not a synthetic mixed version.
        self.assertEqual(source.count(",'"+adaptive_pin+"'"),1)
        source=source.replace(",'"+adaptive_pin+"'",'',1)
        lead_lines=source.splitlines(keepends=True)
        for index in (225, 226, 233, 234, 249, 251, 253):
            self.assertTrue(lead_lines[index].startswith(' '*10));self.assertFalse(lead_lines[index].startswith(' '*11))
            lead_lines[index]=' '*12+lead_lines[index]
        source=''.join(lead_lines)
        normalized=re.sub(rb'(?m)^name: .*$',b'name: <observer>',source.encode())
        normalized=re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$',rb'\1<slot>\2',normalized)
        normalized=re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'",rb"\1'<parent>'",normalized)
        self.assertEqual(hashlib.sha256(normalized).hexdigest(),'60ae7e62becf0d73957fc25778259549a24add2fa736f487f125654b2952cb25')
        verify(True,recipe=source)
        adaptive_pin='4548a76505ad74c02edc8ed010c3d624e7d50e45b72e9ed6140582f7ab0c22f9'
        # Recheck the exact prior observer before walking older collector versions.
        self.assertEqual(source.count("'1d41f74aa78eb5a0b7864013c56f0f9a4e0d2021b55c14278906c0bfa679cade',"), 1)
        source = source.replace("'1d41f74aa78eb5a0b7864013c56f0f9a4e0d2021b55c14278906c0bfa679cade',", '')
        price_lines = source.splitlines(keepends=True)
        for index in range(240, 245):
            self.assertTrue(price_lines[index].startswith("              '"))
            price_lines[index] = ' ' * 12 + price_lines[index]
        source = ''.join(price_lines)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('53a2130629b1d58b3ecf7d942e326ae23980dfb95951f6f31d47d93d4d2c3447', '0' * 64))
        # Reconstruct the previously admitted observer byte-for-byte before
        # replaying historical publisher-only recipe fixtures. Do not admit
        # combinations of new collector and old publisher that never existed.
        self.assertIn(",'"+adaptive_pin+"'", source)
        source = source.replace(",'"+adaptive_pin+"'", '', 1)
        previous_lines = source.splitlines(keepends=True)
        for index in (125,133,137,141,144,152,161,164,199,200,201,204,210,211,212,213,214):
            self.assertTrue(previous_lines[index].startswith('          '))
            self.assertFalse(previous_lines[index].startswith('              '))
            previous_lines[index] = '    ' + previous_lines[index]
        source = ''.join(previous_lines)
        normalized = re.sub(rb'(?m)^name: .*$', b'name: <observer>', source.encode())
        normalized = re.sub(rb'(?m)^( +(?:slot=|const SLOT = ))[0-9]{10}(;?)$', rb'\1<slot>\2', normalized)
        normalized = re.sub(rb"(github\.event\.before == )'[0-9a-f]{40}'", rb"\1'<parent>'", normalized)
        self.assertEqual(hashlib.sha256(normalized).hexdigest(),
                         'ca283a54fd3406d7d3acda2b6c53999d06141e0681925ea9b23a049a73fa3951')
        verify(True, recipe=source)
        source = source.replace("'53a2130629b1d58b3ecf7d942e326ae23980dfb95951f6f31d47d93d4d2c3447',", '')
        source_lines = source.splitlines(keepends=True)
        self.assertEqual(source_lines[296], "          emit('NATIVE_SLOT_SUPERSEDED',['slot'=>gmdate('c',SLOT),'check_start'=>$check['started_at'],\n")
        source_lines[296] = "                      emit('NATIVE_SLOT_SUPERSEDED',['slot'=>gmdate('c',SLOT),'check_start'=>$check['started_at'],\n"
        self.assertEqual(source_lines[300], '          $currentBusy = sqlBusy($db);\n')
        source_lines[300] = '                  $currentBusy = sqlBusy($db);\n'
        self.assertEqual(source_lines[303], "          emit('NATIVE_SLOT_LOCK',['slot'=>gmdate('c',SLOT),'sql_busy'=>$busy]);\n")
        source_lines[303] = "                      emit('NATIVE_SLOT_LOCK',['slot'=>gmdate('c',SLOT),'sql_busy'=>$busy]);\n"
        self.assertEqual(source_lines[305], '          sleep(min(6,max(0,SLOT+HORIZON-time())));\n')
        source_lines[305] = '                  sleep(min(6,max(0,SLOT+HORIZON-time())));\n'
        source = ''.join(source_lines)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('37368747aa1a79e20d25038a71d89493ba605bcce9a33833ac7c54af26f7d9d0', '0' * 64))
        source = source.replace("'37368747aa1a79e20d25038a71d89493ba605bcce9a33833ac7c54af26f7d9d0',", '')
        source_lines = source.splitlines(keepends=True)
        self.assertEqual(source_lines[231], "          throw new RuntimeException('native_terminal_evidence_mismatch');\n")
        source_lines[231] = "                          throw new RuntimeException('native_terminal_evidence_mismatch');\n"
        self.assertEqual(source_lines[239], "          emit('NATIVE_SLOT_TERMINAL',['started_at'=>$collection['started_at'],'finished_at'=>$collection['finished_at'],\n")
        source_lines[239] = "                      emit('NATIVE_SLOT_TERMINAL',['started_at'=>$collection['started_at'],'finished_at'=>$collection['finished_at'],\n"
        self.assertEqual(source_lines[250], "          throw new RuntimeException('unexpected_timer_state');\n")
        source_lines[250] = "                          throw new RuntimeException('unexpected_timer_state');\n"
        self.assertEqual(source_lines[265], "          emit('NATIVE_SLOT_CHECK_ONLY',['started_at'=>$check['started_at'],'finished_at'=>$check['finished_at'],\n")
        source_lines[265] = "                      emit('NATIVE_SLOT_CHECK_ONLY',['started_at'=>$check['started_at'],'finished_at'=>$check['finished_at'],\n"
        self.assertEqual(source_lines[281], "          emit('NATIVE_SLOT_COVERED',['slot'=>SLOT,'sql_busy'=>sqlBusy($db),'reason'=>'hourly_spacing']);\n")
        source_lines[281] = "                          emit('NATIVE_SLOT_COVERED',['slot'=>SLOT,'sql_busy'=>sqlBusy($db),'reason'=>'hourly_spacing']);\n"
        self.assertEqual(source_lines[291], "          emit('NATIVE_SLOT_COVERED',['slot'=>SLOT,'sql_busy'=>sqlBusy($db)]);\n")
        source_lines[291] = "                          emit('NATIVE_SLOT_COVERED',['slot'=>SLOT,'sql_busy'=>sqlBusy($db)]);\n"
        source = ''.join(source_lines)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('90d5b295d6342b20cd6dc81d2c112974e2ae7de484500290180ef874146e72a6', '0' * 64))
        source = source.replace(",'90d5b295d6342b20cd6dc81d2c112974e2ae7de484500290180ef874146e72a6'", '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('c9e591ecc44c5c4bc8240e674c55692766eb20c9fdf463d61d0c587e95d54d10', '0' * 64))
        source = source.replace("'c9e591ecc44c5c4bc8240e674c55692766eb20c9fdf463d61d0c587e95d54d10',", '')
        source_lines = source.splitlines(keepends=True)
        self.assertEqual(source_lines[220], "          [$check,$checkHash] = readReceipt('last-check');\n")
        source_lines[220] = "                  [$check,$checkHash] = readReceipt('last-check');\n"
        self.assertEqual(source_lines[221], "          [$collection,$collectionHash] = readReceipt('last-collection');\n")
        source_lines[221] = "                  [$collection,$collectionHash] = readReceipt('last-collection');\n"
        self.assertEqual(source_lines[222], "          $checkStart = utcStamp($check['started_at']);\n")
        source_lines[222] = "                  $checkStart = utcStamp($check['started_at']);\n"
        self.assertEqual(source_lines[223], "          $start = utcStamp($collection['started_at']);\n")
        source_lines[223] = "                  $start = utcStamp($collection['started_at']);\n"
        self.assertEqual(source_lines[227], "          [$check,$checkHash] = readReceipt('last-check');\n")
        source_lines[227] = "                          [$check,$checkHash] = readReceipt('last-check');\n"
        self.assertEqual(source_lines[228], "          $checkStart = utcStamp($check['started_at']);\n")
        source_lines[228] = "                          $checkStart = utcStamp($check['started_at']);\n"
        self.assertEqual(source_lines[232], '          $counts = checkCollection($collection);\n')
        source_lines[232] = '                      $counts = checkCollection($collection);\n'
        self.assertEqual(source_lines[238], '          $remaining = $start+1500-time();\n')
        source_lines[238] = '                      $remaining = $start+1500-time();\n'
        self.assertEqual(source_lines[245], '          exit(0);\n')
        source_lines[245] = '                      exit(0);\n'
        self.assertEqual(source_lines[248], "          $finish = utcStamp($check['finished_at']);\n")
        source_lines[248] = "                      $finish = utcStamp($check['finished_at']);\n"
        self.assertEqual(source_lines[273], "          $checked = utcStamp($check['finished_at']);\n")
        source_lines[273] = "                      $checked = utcStamp($check['finished_at']);\n"
        self.assertEqual(source_lines[274], '          $same = $checkStart===$start && hash_equals($checkHash,$collectionHash);\n')
        source_lines[274] = '                      $same = $checkStart===$start && hash_equals($checkHash,$collectionHash);\n'
        source = ''.join(source_lines)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('4b25e632686613092d537538d0821c7aab97bdaf2119f0cb8c79ba210f15184e', '0' * 64))
        source = source.replace("'4b25e632686613092d537538d0821c7aab97bdaf2119f0cb8c79ba210f15184e',", '')
        source = source.replace("          echo $kind, ' ', json_encode($fields + ['read_at'=>gmdate('c')], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), PHP_EOL;\n", "              echo $kind, ' ', json_encode($fields + ['read_at'=>gmdate('c')], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), PHP_EOL;\n", 1)
        source = source.replace('          flush();\n', '              flush();\n', 1)
        source = source.replace("          'hotel-price-timer-v1.php' => ['911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33', '0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a'],\n", "                  'hotel-price-timer-v1.php' => ['911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33', '0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a'],\n", 1)
        source = source.replace("          'top500-daily-collector-v1.php' => ['86ec5596b6d8335c8dd5e4071735651f8229bff28ce913683a737cf58a26e079'],\n", "                  'top500-daily-collector-v1.php' => ['86ec5596b6d8335c8dd5e4071735651f8229bff28ce913683a737cf58a26e079'],\n", 1)
        source = source.replace("          'monitor-price-hook.php' => [\n", "                  'monitor-price-hook.php' => [\n", 1)
        source = source.replace('          $adaptive = [\n', '              $adaptive = [\n', 1)
        source = source.replace('          $rank=array_replace($adaptive,[\n', '              $rank=array_replace($adaptive,[\n', 1)
        source = source.replace("          if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", 1)
        source = source.replace("          $path=DATA.'/'.$name;clearstatcache(true,$path);\n", "              $path=DATA.'/'.$name;clearstatcache(true,$path);\n", 1)
        source = source.replace("          if ($collector===$old && !in_array($name,['top500-daily-collector-v1.php','top500-monthly-plan-v1.php'],true)) {\n", "              if ($collector===$old && !in_array($name,['top500-daily-collector-v1.php','top500-monthly-plan-v1.php'],true)) {\n", 1)
        source = source.replace("          if (file_exists($path)||is_link($path)) throw new RuntimeException('adaptive_mixed_tuple');\n", "                  if (file_exists($path)||is_link($path)) throw new RuntimeException('adaptive_mixed_tuple');\n", 1)
        source = source.replace('          continue;\n', '                  continue;\n', 1)
        source = source.replace("          $expected=$collector===$old && $name==='top500-monthly-plan-v1.php'?'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2':($collector===$old?$old:$pin);\n", "              $expected=$collector===$old && $name==='top500-monthly-plan-v1.php'?'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2':($collector===$old?$old:$pin);\n", 1)
        source = source.replace("          if (realpath($path)!==$path || !is_file($path) || is_link($path) || hash_file('sha256',$path)!==$expected)\n", "              if (realpath($path)!==$path || !is_file($path) || is_link($path) || hash_file('sha256',$path)!==$expected)\n", 1)
        source = source.replace("          throw new RuntimeException('adaptive_mixed_tuple');\n", "                  throw new RuntimeException('adaptive_mixed_tuple');\n", 1)
        source = source.replace("          throw new RuntimeException('publisher_changed_during_observation');\n", "              throw new RuntimeException('publisher_changed_during_observation');\n", 1)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('8c25f111f2e3177bfbed88c1c024fdc140cd7a6a7b910226c9eab8d01c48302f', '0' * 64))
        source = source.replace("'8c25f111f2e3177bfbed88c1c024fdc140cd7a6a7b910226c9eab8d01c48302f',", '')
        source = source.replace('              // PRICE_RANK_SUCCESSOR_BEGIN\n', '              // PRICE_RANK_SUCCESSOR_BEGIN: exact tuple only.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('db66993c6831ec589aa122b86cc1c126ef5f53ca75399ef431045c7f974072d3', '0' * 64))
        source = source.replace("'db66993c6831ec589aa122b86cc1c126ef5f53ca75399ef431045c7f974072d3',", '')
        source = source.replace("          foreach ($files as $name=>$expected) {\n              $path = DATA.'/'.$name;clearstatcache(true,$path);if (realpath($path)!==$path || !is_file($path) || is_link($path)) throw new RuntimeException('installed_file_changed_'.$name);$digest = hash_file('sha256',$path);if (!in_array($digest,$expected,true)) throw new RuntimeException('installed_file_changed_'.$name);$digests[$name] = $digest;\n          }\n", "          foreach ($files as $name=>$expected) {\n              $path = DATA.'/'.$name;\n              clearstatcache(true,$path);\n              if (realpath($path)!==$path || !is_file($path) || is_link($path))\n                  throw new RuntimeException('installed_file_changed_'.$name);\n              $digest = hash_file('sha256',$path);\n              if (!in_array($digest,$expected,true))\n                  throw new RuntimeException('installed_file_changed_'.$name);\n              $digests[$name] = $digest;\n          }\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('1595166c9ed5816bedf7f9add0fdaeb8ad2053fa37105ec2fa8abf7d8125b28a', '0' * 64))
        source = source.replace("'1595166c9ed5816bedf7f9add0fdaeb8ad2053fa37105ec2fa8abf7d8125b28a',", '')
        source = source.replace('],];\n', '\n                  ],\n              ];\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('c43d0a0e842fc69f63393cbcc6fa8943e08477abf4a8999e6c7f81b6d280c2b0', '0' * 64))
        source = source.replace("'c43d0a0e842fc69f63393cbcc6fa8943e08477abf4a8999e6c7f81b6d280c2b0',", '')
        before, tail = source.split('              // PRICE_RANK_SUCCESSOR_END\n')
        body, after = tail.split('              // PRICE_ADAPTIVE_TUPLE_END\n')
        source = (before + '              // PRICE_RANK_SUCCESSOR_END\n'
                  + ''.join('    ' + line for line in body.splitlines(True))
                  + '              // PRICE_ADAPTIVE_TUPLE_END\n' + after)
        verify(True, recipe=source)
        verify(False, recipe=source.replace('e09bf4e58602ef823c3766a24c23396ff7ffbb043032a71152a54d5d51e44c92', '0' * 64))
        source = source.replace("'e09bf4e58602ef823c3766a24c23396ff7ffbb043032a71152a54d5d51e44c92',", '')
        source = source.replace('                  if (AUTOMATIC && time()>=SLOT+60 && time()<SLOT+900\n', '                  // Warmup.\n                  if (AUTOMATIC && time()>=SLOT+60 && time()<SLOT+900\n')
        source = source.replace('                  if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart\n', '                  // Busy.\n                  // Fresh.\n                  if ($start>=SLOT-900 && $start<SLOT-840 && $start===$checkStart\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('ecec61ce2ebdb6dec34e2e77de0f1cd6dd2556ff8b66f56df23b9e103d3e383c', '0' * 64))
        source = source.replace("'ecec61ce2ebdb6dec34e2e77de0f1cd6dd2556ff8b66f56df23b9e103d3e383c',", '')
        source = source.replace('                  // Warmup.\n', '                  // First three ticks cannot collect.\n')
        source = source.replace('                  // Busy.\n', '                  // A collection holding timer.lock suppresses a tick.\n')
        source = source.replace('                  // Fresh.\n', '                  // No earlier receipt reuse.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('f7d511dc9a049c78e162dd02454a123a991265c37b80a12a45e9f9e16ab6e2ff', '0' * 64))
        source = source.replace("'f7d511dc9a049c78e162dd02454a123a991265c37b80a12a45e9f9e16ab6e2ff',", '')
        source = source.replace('      - name: Wait\n', '      - name: Wait for the specified minute\n').replace('      - name: SSH\n', '      - name: Verify SSH host pin\n').replace('      - name: Slot\n', '      - name: Read the exact slot\n').replace('      - name: Clean\n', '      - name: Clean SSH files\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('b9433412a6e8f73e068837cdce9993fad9e1831181be4356ea2767e20ebda837', '0' * 64))
        source = source.replace("'b9433412a6e8f73e068837cdce9993fad9e1831181be4356ea2767e20ebda837',", '')
        source = source.replace('Verify SSH host pin', 'Prepare unchanged server connection and host pin').replace('Clean SSH files', 'Remove local connection files')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('c602a92508bf1ffc21b85be1a7720edeb2aa555f64d236d3a1859b6e627cedba', '0' * 64))
        source = source.replace("'c602a92508bf1ffc21b85be1a7720edeb2aa555f64d236d3a1859b6e627cedba',", '')
        source = source.replace('- name: Wait for the specified minute\n', '- name: Wait for the specified minute before communicating with the server\n')
        source = source.replace('- name: Read the exact slot\n', '- name: Read the exact slot from the native timer files\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('d0c7acab5c07e03f6aa824465d00c65eef7f6711ca8c5c20dc03234895557ad4', '0' * 64))
        source = source.replace("              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b','ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3','c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394','d0c7acab5c07e03f6aa824465d00c65eef7f6711ca8c5c20dc03234895557ad4'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b','ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3','c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        source = source.replace("              // PRICE_ADAPTIVE_TUPLE_END\n          $digests = [];\n          foreach ($files as $name=>$expected) {\n              $path = DATA.'/'.$name;\n              clearstatcache(true,$path);\n              if (realpath($path)!==$path || !is_file($path) || is_link($path))\n                  throw new RuntimeException('installed_file_changed_'.$name);\n              $digest = hash_file('sha256',$path);\n              if (!in_array($digest,$expected,true))\n                  throw new RuntimeException('installed_file_changed_'.$name);\n              $digests[$name] = $digest;\n          }\n          $publisher = $digests['monitor-price-hook.php'];\n          if ($observedPublisher!==null && $publisher!==$observedPublisher)\n              throw new RuntimeException('publisher_changed_during_observation');\n          return $publisher;\n          }\n", "              // PRICE_ADAPTIVE_TUPLE_END\n              $digests = [];\n              foreach ($files as $name=>$expected) {\n                  $path = DATA.'/'.$name;\n                  clearstatcache(true,$path);\n                  if (realpath($path)!==$path || !is_file($path) || is_link($path))\n                      throw new RuntimeException('installed_file_changed_'.$name);\n                  $digest = hash_file('sha256',$path);\n                  if (!in_array($digest,$expected,true))\n                      throw new RuntimeException('installed_file_changed_'.$name);\n                  $digests[$name] = $digest;\n              }\n              $publisher = $digests['monitor-price-hook.php'];\n              if ($observedPublisher!==null && $publisher!==$observedPublisher)\n                  throw new RuntimeException('publisher_changed_during_observation');\n              return $publisher;\n          }\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394', '0' * 64))
        source = source.replace("              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b','ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3','c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b','ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        source = source.replace('          function readReceipt(string $name): array {\n          $path = RECEIPTS.\'/\'.$name.\'.json\';\n          clearstatcache(true,$path);\n          if (realpath($path)!==$path || !is_file($path) || is_link($path)) throw new RuntimeException(\'bad_receipt_path\');\n          $raw = file_get_contents($path,false,null,0,262145);\n          if (!is_string($raw) || strlen($raw)>262144 || !str_ends_with($raw,"\\n")) throw new RuntimeException(\'bad_receipt_bytes\');\n          $row = json_decode($raw,true,32,JSON_THROW_ON_ERROR);\n          if (!is_array($row) || !isset($row[\'started_at\'],$row[\'finished_at\'],$row[\'state\'],$row[\'exit\'])) throw new RuntimeException(\'bad_receipt_fields\');\n          return [$row,hash(\'sha256\',$raw)];\n          }\n', '          function readReceipt(string $name): array {\n              $path = RECEIPTS.\'/\'.$name.\'.json\';\n              clearstatcache(true,$path);\n              if (realpath($path)!==$path || !is_file($path) || is_link($path)) throw new RuntimeException(\'bad_receipt_path\');\n              $raw = file_get_contents($path,false,null,0,262145);\n              if (!is_string($raw) || strlen($raw)>262144 || !str_ends_with($raw,"\\n")) throw new RuntimeException(\'bad_receipt_bytes\');\n              $row = json_decode($raw,true,32,JSON_THROW_ON_ERROR);\n              if (!is_array($row) || !isset($row[\'started_at\'],$row[\'finished_at\'],$row[\'state\'],$row[\'exit\'])) throw new RuntimeException(\'bad_receipt_fields\');\n              return [$row,hash(\'sha256\',$raw)];\n          }\n')
        source = source.replace("          function utcStamp(string $stamp): int {\n          $value = strtotime($stamp);\n          if ($value===false || gmdate('c',$value)!==$stamp) throw new RuntimeException('bad_native_utc_stamp');\n          return $value;\n          }\n", "          function utcStamp(string $stamp): int {\n              $value = strtotime($stamp);\n              if ($value===false || gmdate('c',$value)!==$stamp) throw new RuntimeException('bad_native_utc_stamp');\n              return $value;\n          }\n")
        source = source.replace('          function sqlBusy(PDO $db): bool {\n          $value = $db->query("SELECT IS_USED_LOCK(\'anytour_top500_monthly_v1\') IS NOT NULL")->fetchColumn();\n          if (!in_array((string)$value,[\'0\',\'1\'],true)) throw new RuntimeException(\'missing_sql_lock_state\');\n          return (string)$value===\'1\';\n          }\n', '          function sqlBusy(PDO $db): bool {\n              $value = $db->query("SELECT IS_USED_LOCK(\'anytour_top500_monthly_v1\') IS NOT NULL")->fetchColumn();\n              if (!in_array((string)$value,[\'0\',\'1\'],true)) throw new RuntimeException(\'missing_sql_lock_state\');\n              return (string)$value===\'1\';\n          }\n')
        source = source.replace("          function checkCollection(array $row): array {\n          $keys = ['processed','logical_processed','observations_written','failed','partial'];\n          $counts = [];\n          foreach ($keys as $key) {\n              $value = $row['result'][$key]??null;\n              if (!is_int($value) || $value<0) throw new RuntimeException('invalid_collection_counts');\n              $counts[$key] = $value;\n          }\n          if (!(($row['state']==='collected' && $row['exit']===0 && $counts['failed']===0) || ($row['state']==='partial' && $row['exit']===2 && $counts['failed']>0)))\n              throw new RuntimeException('native_terminal_state_mismatch');\n          if ($counts['processed']>100 || $counts['partial']>$counts['processed'] || $counts['failed']>$counts['processed']) throw new RuntimeException('invalid_collection_counts');\n          return $counts;\n          }\n", "          function checkCollection(array $row): array {\n              $keys = ['processed','logical_processed','observations_written','failed','partial'];\n              $counts = [];\n              foreach ($keys as $key) {\n                  $value = $row['result'][$key]??null;\n                  if (!is_int($value) || $value<0) throw new RuntimeException('invalid_collection_counts');\n                  $counts[$key] = $value;\n              }\n              if (!(($row['state']==='collected' && $row['exit']===0 && $counts['failed']===0) || ($row['state']==='partial' && $row['exit']===2 && $counts['failed']>0)))\n                  throw new RuntimeException('native_terminal_state_mismatch');\n              if ($counts['processed']>100 || $counts['partial']>$counts['processed'] || $counts['failed']>$counts['processed']) throw new RuntimeException('invalid_collection_counts');\n              return $counts;\n          }\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3', '0' * 64))
        source = source.replace("              $adaptive = [\n          'top500-price21-plan-v1.php'=>'72f2926587a7b66f7946b95e72a0528f231814ec7eb9f40220bc7055ae177b4b',\n          'top500-price-adaptive-v1.php'=>'468f5a81d524f420665e6ee0f3d0fb23f20605af4c8d25452f2808a7b2e5e96f',\n          'top500-price-raw-rank-v1.php'=>'3f6531dde2c070a795c252d03446c86397f0ebd1c250e2c0426c11bb01ad32f4',\n          'top500-price-runtime-v1.php'=>'679fde7759bf18dbd25b7ae5286dd39adca0c8b7a9effc7c27af0ed7cfcbe262',\n          'top500-monthly-plan-v1.php'=>'bf58f13d2ba4ad550aece58e45925fe8d012eb41f22ef3d629dc1322a87387c1',\n          'top500-daily-collector-v1.php'=>'a08ed7ac0f2ecdd0de6d0dab5beff799bba7dbdd712da75f638056c8c093fc2e',\n              ];\n          $collectorPath = DATA.'/top500-daily-collector-v1.php';\n          clearstatcache(true,$collectorPath);\n          $collector = is_file($collectorPath) && realpath($collectorPath)===$collectorPath ? hash_file('sha256',$collectorPath) : null;\n              // PRICE_RANK_SUCCESSOR_BEGIN: exact tuple only.\n              $rank=array_replace($adaptive,[\n          'top500-price-adaptive-v1.php'=>'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f',\n          'top500-daily-collector-v1.php'=>'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d',\n              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b','ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              $adaptive = [\n                  'top500-price21-plan-v1.php'=>'72f2926587a7b66f7946b95e72a0528f231814ec7eb9f40220bc7055ae177b4b',\n                  'top500-price-adaptive-v1.php'=>'468f5a81d524f420665e6ee0f3d0fb23f20605af4c8d25452f2808a7b2e5e96f',\n                  'top500-price-raw-rank-v1.php'=>'3f6531dde2c070a795c252d03446c86397f0ebd1c250e2c0426c11bb01ad32f4',\n                  'top500-price-runtime-v1.php'=>'679fde7759bf18dbd25b7ae5286dd39adca0c8b7a9effc7c27af0ed7cfcbe262',\n                  'top500-monthly-plan-v1.php'=>'bf58f13d2ba4ad550aece58e45925fe8d012eb41f22ef3d629dc1322a87387c1',\n                  'top500-daily-collector-v1.php'=>'a08ed7ac0f2ecdd0de6d0dab5beff799bba7dbdd712da75f638056c8c093fc2e',\n              ];\n              $collectorPath = DATA.'/top500-daily-collector-v1.php';\n              clearstatcache(true,$collectorPath);\n              $collector = is_file($collectorPath) && realpath($collectorPath)===$collectorPath ? hash_file('sha256',$collectorPath) : null;\n              // PRICE_RANK_SUCCESSOR_BEGIN: exact tuple only.\n              $rank=array_replace($adaptive,[\n              'top500-price-adaptive-v1.php'=>'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f',\n              'top500-daily-collector-v1.php'=>'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d',\n              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b', '0' * 64))
        source = source.replace("              $rank=array_replace($adaptive,[\n              'top500-price-adaptive-v1.php'=>'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f',\n              'top500-daily-collector-v1.php'=>'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d',\n              ]);\n", "              $rank=array_replace($adaptive,[\n                  'top500-price-adaptive-v1.php'=>'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f',\n                  'top500-daily-collector-v1.php'=>'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d',\n              ]);\n")
        source = source.replace("              ]);\n          if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f','9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              ]);\n              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f', '0' * 64))
        source = source.replace("              ]);\n              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a','6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              ]);\n              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        source = source.replace("                      $finish = utcStamp($collection['finished_at']);\n                      if ($checkStart<$start) {\n", "                      $finish = utcStamp($collection['finished_at']);\n                      // Timer replaces check before receipt.\n                      // Reads can race.\n                      if ($checkStart<$start) {\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('5fb0e2006aace883125f23b53592cab6a0375a60acf9fff33db325c1e852c778', '0' * 64))
        source = source.replace("'5fb0e2006aace883125f23b53592cab6a0375a60acf9fff33db325c1e852c778',", '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a', '0' * 64))
        source = source.replace("    paths: ['.github/workflows/price-native-observer-2115.yml']\n  workflow_run:\n", "    paths: ['.github/workflows/price-native-observer-2115.yml']\n  # Independent clocks.\n  workflow_run:\n")
        source = source.replace('               "$GITHUB_ACTOR" = pyatkoff && "$GITHUB_TRIGGERING_ACTOR" = pyatkoff ]]\n            read -r origin finished < <(jq -er --arg head "$GITHUB_SHA" --arg repo "$repo" \'\n', '               "$GITHUB_ACTOR" = pyatkoff && "$GITHUB_TRIGGERING_ACTOR" = pyatkoff ]]\n            # Reject unapproved runs.\n            read -r origin finished < <(jq -er --arg head "$GITHUB_SHA" --arg repo "$repo" \'\n')
        source = source.replace("              ]);\n              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6','82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n", "              ]);\n              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6'],true))$rank['top500-daily-collector-v1.php']=$collector;\n              if($collector===$rank['top500-daily-collector-v1.php'])$adaptive=$rank;\n")
        source = source.replace('          if [[ "$GITHUB_EVENT_NAME" = push ]]; then observe_slot "$FIRST_SLOT"; exit; fi\n          for offset in 0 900 1800 2700; do\n', '          if [[ "$GITHUB_EVENT_NAME" = push ]]; then observe_slot "$FIRST_SLOT"; exit; fi\n          # Verified ticks only.\n          # Read only.\n          for offset in 0 900 1800 2700; do\n')
        source = source.replace('            # PRICE_SLOT_WAIT_BEGIN\n            if (( rc == 4 )); then\n', '            # PRICE_SLOT_WAIT_BEGIN\n            # Busy: no receipt reuse.\n            if (( rc == 4 )); then\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6', '0' * 64))
        source = source.replace("              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa','51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6'],true))$rank['top500-daily-collector-v1.php']=$collector;\n", "              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa'],true))$rank['top500-daily-collector-v1.php']=$collector;\n")
        source = source.replace('          # Read only.\n', '          # No collector start or replay.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('ebac0ef69f6ae3b97cb340548751280d6476b6d3f100eef52a4be97d2032bc8e', '0' * 64))
        source = source.replace("'ebac0ef69f6ae3b97cb340548751280d6476b6d3f100eef52a4be97d2032bc8e',", '')
        source = source.replace('                  // A collection holding timer.lock suppresses a tick.\n', '                  // A collection holding timer.lock across this tick suppresses its check.\n')
        source = source.replace('                  // No earlier receipt reuse.\n', "                  // Never pass that earlier receipt to the writer as this slot's result.\n")
        source = source.replace('              // PRICE_RANK_SUCCESSOR_BEGIN: exact tuple only.\n', '              // PRICE_RANK_SUCCESSOR_BEGIN: admit the complete exact successor, never a mixed tuple.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa', '0' * 64))
        source = source.replace("              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573','f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa'],true))$rank['top500-daily-collector-v1.php']=$collector;\n", "              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573'],true))$rank['top500-daily-collector-v1.php']=$collector;\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573', '0' * 64))
        source = source.replace("              if(in_array($collector,['eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796','fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573'],true))$rank['top500-daily-collector-v1.php']=$collector;\n", "              if($collector==='eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796')$rank['top500-daily-collector-v1.php']=$collector;\n")
        source = source.replace('                      // Timer replaces check before receipt.\n', '                      // The timer atomically replaces last-check first, then last-collection.\n')
        source = source.replace('                      // Reads can race.\n', '                      // A replacement can occur between our two file reads.\n')
        source = source.replace('                  // First three ticks cannot collect.\n', '                  // The pinned timer cannot collect on the first three ticks after a start, even with no check.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('ff52cd2f9e111674f2597c8c570df7a47788af252320304f996951032ad37ccc', '0' * 64))
        source = source.replace("'ff52cd2f9e111674f2597c8c570df7a47788af252320304f996951032ad37ccc',", '')
        source = source.replace('            # Busy: no receipt reuse.\n', '            # A busy automatic tick can only consume its own turn, never a receipt.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796', '0' * 64))
        source = source.replace("              if($collector==='eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796')$rank['top500-daily-collector-v1.php']=$collector;\n", '')
        source = source.replace('  # Independent clocks.\n', '  # HOT and PRICE cron are independent; no observer self-trigger.\n')
        source = source.replace('            # Reject unapproved runs.\n', '            # A manual, replayed or foreign run must stop before any credential is loaded.\n')
        source = source.replace('          # Verified ticks only.\n', '          # Only a recent check or verified timer coverage can advance the clock.\n')
        source = source.replace('          # No collector start or replay.\n', '          # Never start a collector or reuse a receipt from an earlier slot.\n')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('b95fbd11fa3ff12ebc6d148a0695bf02e29ff9c9904606c0cceeed3d6f4d7064', '0' * 64))
        source = source.replace("'b95fbd11fa3ff12ebc6d148a0695bf02e29ff9c9904606c0cceeed3d6f4d7064',", '')
        # Reconstruct the exact predecessor bytes, including the comment shortened for transport.
        source = source.replace("  # HOT and PRICE cron are independent; no observer self-trigger.\n", "  # The existing HOT cron is independent of PRICE. A PRICE run can never trigger its own observer.\n")
        verify(True, recipe=source)
        verify(False, recipe=source.replace('209146cf0bc69bdaaa9efa1799e33712a0b5a29097b30f04ea71e89b30f9799e', '0' * 64))
        source = source.replace("'209146cf0bc69bdaaa9efa1799e33712a0b5a29097b30f04ea71e89b30f9799e',", '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('f44dafaa011c824da6e7e913c4e44234d5f4c223154bed9662ef47e35f802395', '0' * 64))
        source = source.replace("'f44dafaa011c824da6e7e913c4e44234d5f4c223154bed9662ef47e35f802395',", '')
        verify(True, recipe=source)
        # Verify the exact rank successor before replaying historical reader recipes.
        verify(False, recipe=source.replace('bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f', '0' * 64))
        source = re.sub(r'(?ms)^ +// PRICE_RANK_SUCCESSOR_BEGIN[^\n]*\n.*?^ +// PRICE_RANK_SUCCESSOR_END\n', '', source)
        # Restore the exact prior formatting; all historical hashes remain immutable.
        source = source.replace("          '45e6ef6fdad1f53f8ae1fb5b2779cabe17f24e842e80eda88e972e950085b41a','3e4f565d83660372236485ec628f8bdacd64517381eec6e9e5e5c26726df72e5','effa88e89d10dc032d5590ec36665e8eafd11dfc009f490812c16b30bfff400c','5f36af7994f125a0484827d54a9f79e3315de5aae5879887805f16227758cff5','928ac44999ae000de17df4f23c6ebd8307ad3e9898097247c70bc4ea08f6ac12','7ef9ab94482470655f3ef1a0d1ac3c99bc83ae3b862ba1646af91bda16ed32d5','add77da5702a16c16227a50f5c49e28a40b382d0a0d579192675bb1eaf516adf','39d76213927ea7f8dab0dd92106c19bdc2af7d53f4b0f79558fa3b823afb9200','9d30a93c276578942748ff4975e0986f3f56f67de6e9670a956bd11648607f3e','5da1fb87b4794641ef829ccce956bdac3d6250bbac0359456a66c4b6ce9a2111','e5c2024eee2dc5045526d7370e588b5087dd21acae00c6c774741ce3572656c9','dd4b2c4d152016490284530d95a7e23762cd5b4af92650a370e128ae81e58a39','a53a482d3f1b50f64e92eae337814ac0c23a2f41f4f7a8c2a261605b507923a8','be7ea6fe9ea8f797372df0b75e4fc9924c08cc2ba5447d0ac15c7580d908ea21','162dfe820e30293378f73bdefe85cdaf54db9587a7179a57cdf4a66ef8f389f2','7cf430de4f90b2ae67a98b2cd953956fab711da3609b2bd9976373ccb37f9ceb','e44da931d3c37d6f3bac2c78c96bf7d1418129e635f908b30241b3d5e8869319','e335c1079055dee6760583797b98f5049fec4ae121fcf3e74766fde9de420ac2','b98edd14b56400415dc2e621c8cdfc90614ce35a87f0dd7a16597fd6cae8a75a','714404ad63931be0453a2de47bda157c4b1f3a766e7bc3274e8b62f0e81e377e','f4b7cb63bd791da549d2d37469f7c8aec34c57311f726dd2f09ca66ef1979845','3ac289ebbfc7a37b5e8ed46ea8d9463b04f607c8d6e7e4ca14571a22f3e69554','7e33199388c6b4ce0ea15c841238f98e66da7cdff7707f371543f6790613f6f9','bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935','b473763c75b64f5b3da94162888055f979d1a32765f884b1d67300d8605cd3e7','dcd2f232a81bee5d05c9ee4a32dcb939a9f7ae039c3ac5acc24daf1622c174a0','b2f99d000bb98cd6baa26885bfac7acea46c96020accb0be0a5bf2b76c6ce09c','80e273d701768dc9014621114787ac2ac6b659fa289cc5bbd8a4c89f59c8f48a','b0e82f75df43ec0d8a024dcb9f5b3216d6d16bcb80b7ddc2d53ae88ca14fdc84','fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a','d5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564','6ad9892c40ce82d6d30248c5225018a538dc91641c5484279ca88580b5580ac2','a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e','382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9','97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444','7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e','4ddc6b868551a992dfefcb9a14e04ab8d0d254e4f0862de2338a482b2ea4a6ea','8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80','5945663087e91e56938a0638a1aededcc6095f221b977ae9f112ac3593d22858','004ed6f55dd84ed69bc424cd83fd7db8d9cd9d0f9bfa3e4fbaddcc2ea316ef76','e10aa6fc46863ab0c1065cfa2f253488fde0c7f26a68b05246f7400fc05c8189','262ff7bb335dfda6c11d97798c071e87cd64e5667252094bd99c48348c01142e','9215fd2f79643e425e81c5101917c811ba6ee1f5518ede4b970c6dd95cbad8ff','f8e7dd7b2adc4032e35f5247bddb93fb64642076bab89520567d7d58c6c806eb','c24c91cab638634f7c352407bc8ed68d4f618c8591fb3e2f9da9ec1c3b6e776a','88fa1453c13f787a9aef6a5ddb98bb7d6cc4747de0ef619b1a02f55f538d55a6','9aa376c25ac14076269d1bc759f72f33835cff3dae458f75694631ece484305d','c42e4b83f416320e997134d6d73d23810e64666a6e56784231f948a11bcb6717','4317501de9d6ec7f99397beec1482671e832cf75530cef34a079ad07b67dee4a','925829465c37d2d2dbb11e93b9b3073b4cfaf8389cb9913896f66bfcc587b403','92b4f142e4d06f82928cd5c9e2357c2df74a32132fa70453fb5b6eb3d873cbac','7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2','d445e9431b2e898caa479b92c839e6487063f8925d1427bbaf8cad30658b69fc','995a2f682c54027627f981499f5471b6d7614246c02c3ce0fb19b4838820fb3c','a00b679ec1ce4870bcaf80a1a72181b2d8493ed9d40f436869227e6356c3ac57','9f657b58bff7381068003a830997b404d7bc543d63cc3eb1bfcdea44ef51492b','96b271c3d932f2ab2fe3cfad2cfb76aa3df5cb7672c553fbab98347635e15ddf','5d390cc2b839dcffd1d7e32b19e2439a8ffbe8cf6e561678acbb0127cc418a7e','d60ea6c0a675be91a60d596bde5dcf3b83a3374d9ec5e07bcfb56ef8bf57cbc5','8bbc181322a61cf4760794b2c7b0ff9f25293f83552951d128a46bf8bca29226','5d0ad7446867ec65d0a6dd3d631221f4e61b8c7bd8c3be822d3d6f16b58a39dd','7d2cfb9817073e29fd6fe6df2db1d30eab8704338659c9fbef88d3b837cd56e5','6524f98cc24e10124dd59abc45e49cd6aa8bd543dfc5846f0010b39d82e376cd','1110931e399e137a6dca721d6812811ad19245492a730599199cb58151edd80d','0e6e88cb74051888fa82e64939e7ab7c921c5664c637e6d2e31e2618700fcfbe','11c828a299511ae5c7eed277485f5ccb7dbf5e701a574869c11c91c90471fd29','dc55e0ab63a097756d30822209691e0a5801f8bc38ecd631dacad907265f9c8d','f09f90c34084762c7bbfcca96ed07792b77b9a9ed9dac1d47d521073d46840d8','bd7afeb00aeadf74695f2a58f6a8d747e5cfc35aa0388ebe4af798e4f4229cec','4ea956d1f470d12db18a8e38b36cdd8f5d8096949544b44dc9716b8e9f4e7dbe','bcb2223598a41277faddb814b8db7f8fb3da93ebbf0fe7879736be3ededeca70','78fed153c9aa23e43d7f0c2e66b47e0619d693526b56a2c3fd6dd9f2ce8a4464',\n", "                      '45e6ef6fdad1f53f8ae1fb5b2779cabe17f24e842e80eda88e972e950085b41a', '3e4f565d83660372236485ec628f8bdacd64517381eec6e9e5e5c26726df72e5', 'effa88e89d10dc032d5590ec36665e8eafd11dfc009f490812c16b30bfff400c',\n                      '5f36af7994f125a0484827d54a9f79e3315de5aae5879887805f16227758cff5', '928ac44999ae000de17df4f23c6ebd8307ad3e9898097247c70bc4ea08f6ac12', '7ef9ab94482470655f3ef1a0d1ac3c99bc83ae3b862ba1646af91bda16ed32d5',\n                      'add77da5702a16c16227a50f5c49e28a40b382d0a0d579192675bb1eaf516adf', '39d76213927ea7f8dab0dd92106c19bdc2af7d53f4b0f79558fa3b823afb9200', '9d30a93c276578942748ff4975e0986f3f56f67de6e9670a956bd11648607f3e',\n                      '5da1fb87b4794641ef829ccce956bdac3d6250bbac0359456a66c4b6ce9a2111', 'e5c2024eee2dc5045526d7370e588b5087dd21acae00c6c774741ce3572656c9', 'dd4b2c4d152016490284530d95a7e23762cd5b4af92650a370e128ae81e58a39',\n                      'a53a482d3f1b50f64e92eae337814ac0c23a2f41f4f7a8c2a261605b507923a8', 'be7ea6fe9ea8f797372df0b75e4fc9924c08cc2ba5447d0ac15c7580d908ea21', '162dfe820e30293378f73bdefe85cdaf54db9587a7179a57cdf4a66ef8f389f2',\n                      '7cf430de4f90b2ae67a98b2cd953956fab711da3609b2bd9976373ccb37f9ceb', 'e44da931d3c37d6f3bac2c78c96bf7d1418129e635f908b30241b3d5e8869319', 'e335c1079055dee6760583797b98f5049fec4ae121fcf3e74766fde9de420ac2',\n                      'b98edd14b56400415dc2e621c8cdfc90614ce35a87f0dd7a16597fd6cae8a75a', '714404ad63931be0453a2de47bda157c4b1f3a766e7bc3274e8b62f0e81e377e', 'f4b7cb63bd791da549d2d37469f7c8aec34c57311f726dd2f09ca66ef1979845',\n                      '3ac289ebbfc7a37b5e8ed46ea8d9463b04f607c8d6e7e4ca14571a22f3e69554', '7e33199388c6b4ce0ea15c841238f98e66da7cdff7707f371543f6790613f6f9', 'bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935',\n                      'b473763c75b64f5b3da94162888055f979d1a32765f884b1d67300d8605cd3e7', 'dcd2f232a81bee5d05c9ee4a32dcb939a9f7ae039c3ac5acc24daf1622c174a0', 'b2f99d000bb98cd6baa26885bfac7acea46c96020accb0be0a5bf2b76c6ce09c',\n                      '80e273d701768dc9014621114787ac2ac6b659fa289cc5bbd8a4c89f59c8f48a', 'b0e82f75df43ec0d8a024dcb9f5b3216d6d16bcb80b7ddc2d53ae88ca14fdc84', 'fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a',\n                      'd5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564', '6ad9892c40ce82d6d30248c5225018a538dc91641c5484279ca88580b5580ac2', 'a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e',\n                      '382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9', '97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444', '7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e',\n                      '4ddc6b868551a992dfefcb9a14e04ab8d0d254e4f0862de2338a482b2ea4a6ea', '8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80', '5945663087e91e56938a0638a1aededcc6095f221b977ae9f112ac3593d22858',\n                      '004ed6f55dd84ed69bc424cd83fd7db8d9cd9d0f9bfa3e4fbaddcc2ea316ef76', 'e10aa6fc46863ab0c1065cfa2f253488fde0c7f26a68b05246f7400fc05c8189', '262ff7bb335dfda6c11d97798c071e87cd64e5667252094bd99c48348c01142e',\n                      '9215fd2f79643e425e81c5101917c811ba6ee1f5518ede4b970c6dd95cbad8ff', 'f8e7dd7b2adc4032e35f5247bddb93fb64642076bab89520567d7d58c6c806eb', 'c24c91cab638634f7c352407bc8ed68d4f618c8591fb3e2f9da9ec1c3b6e776a',\n                      '88fa1453c13f787a9aef6a5ddb98bb7d6cc4747de0ef619b1a02f55f538d55a6', '9aa376c25ac14076269d1bc759f72f33835cff3dae458f75694631ece484305d', 'c42e4b83f416320e997134d6d73d23810e64666a6e56784231f948a11bcb6717',\n                      '4317501de9d6ec7f99397beec1482671e832cf75530cef34a079ad07b67dee4a', '925829465c37d2d2dbb11e93b9b3073b4cfaf8389cb9913896f66bfcc587b403', '92b4f142e4d06f82928cd5c9e2357c2df74a32132fa70453fb5b6eb3d873cbac',\n                      '7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2',\n                      'd445e9431b2e898caa479b92c839e6487063f8925d1427bbaf8cad30658b69fc',\n                      '995a2f682c54027627f981499f5471b6d7614246c02c3ce0fb19b4838820fb3c',\n                      'a00b679ec1ce4870bcaf80a1a72181b2d8493ed9d40f436869227e6356c3ac57',\n                      '9f657b58bff7381068003a830997b404d7bc543d63cc3eb1bfcdea44ef51492b',\n                      '96b271c3d932f2ab2fe3cfad2cfb76aa3df5cb7672c553fbab98347635e15ddf',\n                      '5d390cc2b839dcffd1d7e32b19e2439a8ffbe8cf6e561678acbb0127cc418a7e',\n                      'd60ea6c0a675be91a60d596bde5dcf3b83a3374d9ec5e07bcfb56ef8bf57cbc5', '8bbc181322a61cf4760794b2c7b0ff9f25293f83552951d128a46bf8bca29226', '5d0ad7446867ec65d0a6dd3d631221f4e61b8c7bd8c3be822d3d6f16b58a39dd',\n                      '7d2cfb9817073e29fd6fe6df2db1d30eab8704338659c9fbef88d3b837cd56e5', '6524f98cc24e10124dd59abc45e49cd6aa8bd543dfc5846f0010b39d82e376cd', '1110931e399e137a6dca721d6812811ad19245492a730599199cb58151edd80d',\n                      '0e6e88cb74051888fa82e64939e7ab7c921c5664c637e6d2e31e2618700fcfbe', '11c828a299511ae5c7eed277485f5ccb7dbf5e701a574869c11c91c90471fd29', 'dc55e0ab63a097756d30822209691e0a5801f8bc38ecd631dacad907265f9c8d',\n                      'f09f90c34084762c7bbfcca96ed07792b77b9a9ed9dac1d47d521073d46840d8', 'bd7afeb00aeadf74695f2a58f6a8d747e5cfc35aa0388ebe4af798e4f4229cec', '4ea956d1f470d12db18a8e38b36cdd8f5d8096949544b44dc9716b8e9f4e7dbe',\n                      'bcb2223598a41277faddb814b8db7f8fb3da93ebbf0fe7879736be3ededeca70', '78fed153c9aa23e43d7f0c2e66b47e0619d693526b56a2c3fd6dd9f2ce8a4464',\n")
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '5d390cc2b839dcffd1d7e32b19e2439a8ffbe8cf6e561678acbb0127cc418a7e' in line]
        verify(False, recipe=source.replace('5d390cc2b839dcffd1d7e32b19e2439a8ffbe8cf6e561678acbb0127cc418a7e', '0' * 64))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '96b271c3d932f2ab2fe3cfad2cfb76aa3df5cb7672c553fbab98347635e15ddf' in line]
        verify(False, recipe=source.replace('96b271c3d932f2ab2fe3cfad2cfb76aa3df5cb7672c553fbab98347635e15ddf', '0' * 64))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '9f657b58bff7381068003a830997b404d7bc543d63cc3eb1bfcdea44ef51492b' in line]
        verify(False, recipe=source.replace('9f657b58bff7381068003a830997b404d7bc543d63cc3eb1bfcdea44ef51492b', '0' * 64))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'a00b679ec1ce4870bcaf80a1a72181b2d8493ed9d40f436869227e6356c3ac57' in line]
        verify(False, recipe=source.replace('a00b679ec1ce4870bcaf80a1a72181b2d8493ed9d40f436869227e6356c3ac57', '0' * 64))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        independent_timer = hashlib.sha256((ROOT / 'v2/data/hotel-price-timer-v1.php').read_bytes()).hexdigest()
        self.assertEqual(independent_timer, '0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a')
        self.assertEqual(source.count(independent_timer), 2)
        verify(False, recipe=source.replace(independent_timer, '0' * 64))
        source = source.replace(f"'911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33', '{independent_timer}'", f"'911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33'")
        source = source.replace("              $timer = hash_file('sha256',DATA.'/hotel-price-timer-v1.php');\n", '')
        source = source.replace(f"              if(!in_array($timer,['911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33','{independent_timer}'],true)) throw new RuntimeException('timer_changed_during_observation');\n", '')
        source = source.replace("'timer_sha256'=>$timer", f"'timer_sha256'=>'911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33'")
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '995a2f682c54027627f981499f5471b6d7614246c02c3ce0fb19b4838820fb3c' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        source = re.sub(r'(?ms)^ +(?://|#) PRICE_SLOT_WAIT_BEGIN\n.*?^ +(?://|#) PRICE_SLOT_WAIT_END\n', '', source)
        source = source.replace("'check_sha256'=>$checkHash,'sql_busy'=>$busy",
                                "'check_sha256'=>$checkHash,'sql_busy'=>sqlBusy($db)")
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'd445e9431b2e898caa479b92c839e6487063f8925d1427bbaf8cad30658b69fc' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        # Historical one-shot recipes used the exact prior tuple, not the
        # six-file gate. Remove only the new marked block before reconstructing
        # their already-admitted bytes; all historical mutation tests remain.
        source = re.sub(r'(?ms)^              // PRICE_ADAPTIVE_TUPLE_BEGIN\n.*?^              // PRICE_ADAPTIVE_TUPLE_END\n', '', source)
        # Reconstruct the previously admitted push-only recipe for historical transition tests.
        # Its PHP blank lines and one digest per line are part of the signed bytes.
        source = source.replace('          const AUTOMATIC = 0;\n', '').replace('\n\n', '\n          \n')
        source = re.sub(r", '(?=[0-9a-f]{64}',)", ",\n                      '", source)
        def remove(keep, resume):
            nonlocal source
            left, right = source.split(keep,1)
            source = left + keep + resume + right.split(resume,1)[1]
        remove(".github/workflows/price-native-observer-2115.yml']\n", 'permissions:')
        source = re.sub(r'    if: >-\n      \((github.repository[^\n]+)\) \|\|[\s\S]*?    runs-on:', r'    if: \1\n    runs-on:', source)
        remove('before communicating with the server\n', '        shell: bash')
        remove('          slot='+str(slot)+'\n','          while :; do')
        remove('          (( now < slot + 1860 ))\n','      - name: Prepare unchanged')
        remove('        env:\n          FIRST_SLOT:', '          DEPLOY_HOST:')
        source = source.replace('          FIRST_SLOT:          DEPLOY_HOST:', '          DEPLOY_HOST:')
        remove('ServerAliveCountMax=3)\n','ssh "${opts[@]}"')
        source = source.replace('\nssh "${opts[@]}"','\n          ssh "${opts[@]}"').replace(
            "-d log_errors=0'\n", "-d log_errors=0' <<'PHP'\n")
        remove("                      exit($check['state']==='failed' ? 1 : 0);\n                  }\n",
               '                  if ($checkStart>=SLOT+60 || $start>=SLOT+60) {')
        remove('          PHP\n','      - name: Remove local connection files')
        verify(True,recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2' in line]
        collector = '86ec5596b6d8335c8dd5e4071735651f8229bff28ce913683a737cf58a26e079'
        self.assertIn(collector, source)
        # Admit the exact Telegram publisher transition. Prior collectors keep only their original recipes.
        verify(False, recipe=source.replace(collector, 'e5f2b05664e8e42ff0114a1e5ba4f50153afc6e39b04727a324a213ed9daace3'))
        verify(False, recipe=source.replace(collector, '099219eb694be5af1e5f39fa3c67cae690d7e701ae0baffea7767ede1f52f7b6'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '92b4f142e4d06f82928cd5c9e2357c2df74a32132fa70453fb5b6eb3d873cbac' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '925829465c37d2d2dbb11e93b9b3073b4cfaf8389cb9913896f66bfcc587b403' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '4317501de9d6ec7f99397beec1482671e832cf75530cef34a079ad07b67dee4a' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'c42e4b83f416320e997134d6d73d23810e64666a6e56784231f948a11bcb6717' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '9aa376c25ac14076269d1bc759f72f33835cff3dae458f75694631ece484305d' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '88fa1453c13f787a9aef6a5ddb98bb7d6cc4747de0ef619b1a02f55f538d55a6' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'c24c91cab638634f7c352407bc8ed68d4f618c8591fb3e2f9da9ec1c3b6e776a' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'f8e7dd7b2adc4032e35f5247bddb93fb64642076bab89520567d7d58c6c806eb' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '9215fd2f79643e425e81c5101917c811ba6ee1f5518ede4b970c6dd95cbad8ff' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '262ff7bb335dfda6c11d97798c071e87cd64e5667252094bd99c48348c01142e' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if 'e10aa6fc46863ab0c1065cfa2f253488fde0c7f26a68b05246f7400fc05c8189' in line]
        verify(False, recipe=source.replace(collector, '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'))
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '004ed6f55dd84ed69bc424cd83fd7db8d9cd9d0f9bfa3e4fbaddcc2ea316ef76' in line]
        previous_collector = '9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'
        self.assertNotEqual(collector, previous_collector)
        verify(False, recipe=source.replace(collector, previous_collector))
        verify(False, recipe=source.replace(collector, '6e5a727add866f285104294ab0f226ab0e6d71f07325bc150d6bc6caa01bc46e'))
        verify(False, recipe=source.replace(new_line, ''))
        installed_single = 'e5f2b05664e8e42ff0114a1e5ba4f50153afc6e39b04727a324a213ed9daace3'
        self.assertNotEqual(collector, installed_single)
        source = source.replace(collector, installed_single)
        collector = installed_single
        verify(True, recipe=source)
        verify(False, recipe=source.replace(new_line, ''))
        installed_vn = '099219eb694be5af1e5f39fa3c67cae690d7e701ae0baffea7767ede1f52f7b6'
        self.assertNotEqual(collector, installed_vn)
        source = source.replace(collector, installed_vn)
        collector = installed_vn
        verify(True, recipe=source)
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        new_line, = [line for line in source.splitlines(keepends=True) if '5945663087e91e56938a0638a1aededcc6095f221b977ae9f112ac3593d22858' in line]
        installed = '6e5a727add866f285104294ab0f226ab0e6d71f07325bc150d6bc6caa01bc46e'
        self.assertNotEqual(collector, installed)
        verify(True, recipe=source.replace(collector, installed))
        verify(False, recipe=source.replace(collector, installed).replace(new_line, ''))
        # Rejected collector: the original was restored. Never treat the failed version as installed.
        verify(False, recipe=source.replace(collector, '6a500c4e958b54b38b95f673a3a08a7b38a7facb9cc1a999cb65e05f2ec06476'))
        self.assertEqual(source.count(collector), 1)
        verify(False, recipe=source.replace(collector, '0' * 64))
        # Historical publisher recipes were approved only with their original collector.
        verify(False, recipe=source.replace(new_line, ''))
        source = source.replace(collector, previous_collector)
        verify(True, recipe=source)
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('4ddc6b868551a992dfefcb9a14e04ab8d0d254e4f0862de2338a482b2ea4a6ea', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '4ddc6b868551a992dfefcb9a14e04ab8d0d254e4f0862de2338a482b2ea4a6ea' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('6ad9892c40ce82d6d30248c5225018a538dc91641c5484279ca88580b5580ac2', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '6ad9892c40ce82d6d30248c5225018a538dc91641c5484279ca88580b5580ac2' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('d5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'd5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('b0e82f75df43ec0d8a024dcb9f5b3216d6d16bcb80b7ddc2d53ae88ca14fdc84', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'b0e82f75df43ec0d8a024dcb9f5b3216d6d16bcb80b7ddc2d53ae88ca14fdc84' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('80e273d701768dc9014621114787ac2ac6b659fa289cc5bbd8a4c89f59c8f48a', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if '80e273d701768dc9014621114787ac2ac6b659fa289cc5bbd8a4c89f59c8f48a' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('b2f99d000bb98cd6baa26885bfac7acea46c96020accb0be0a5bf2b76c6ce09c', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'b2f99d000bb98cd6baa26885bfac7acea46c96020accb0be0a5bf2b76c6ce09c' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('dcd2f232a81bee5d05c9ee4a32dcb939a9f7ae039c3ac5acc24daf1622c174a0', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'dcd2f232a81bee5d05c9ee4a32dcb939a9f7ae039c3ac5acc24daf1622c174a0' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        verify(False, recipe=source.replace('b473763c75b64f5b3da94162888055f979d1a32765f884b1d67300d8605cd3e7', '0' * 64))
        new_line, = [line for line in source.splitlines(keepends=True) if 'b473763c75b64f5b3da94162888055f979d1a32765f884b1d67300d8605cd3e7' in line]
        source = source.replace(new_line, '')
        verify(True, recipe=source)
        timer = '911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33'
        self.assertEqual(source.count(timer), 2)
        self.assertEqual(source.count(previous_collector), 1)
        verify(False, recipe=source.replace(previous_collector, '0' * 64))
        verify(False, recipe=source.replace(timer, '06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67'))
        source = source.replace(timer, '06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67').replace(f"                  'top500-daily-collector-v1.php' => ['{previous_collector}'],\n", '')
        verify(True, recipe=source)
        # The in-flight observer predates this pin. Its exact recipe must still
        # validate, while an arbitrary replacement must not reach publication.
        pin = next(line for line in source.splitlines(keepends=True) if 'bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935' in line)
        prior_source = source.replace(pin, '')
        verify(True, recipe=prior_source)
        previous_delivery_pin = next(line for line in prior_source.splitlines(keepends=True) if '7e33199388c6b4ce0ea15c841238f98e66da7cdff7707f371543f6790613f6f9' in line)
        prior_source = prior_source.replace(previous_delivery_pin, '')
        verify(True, recipe=prior_source)
        previous_split_pin = next(line for line in prior_source.splitlines(keepends=True) if '3ac289ebbfc7a37b5e8ed46ea8d9463b04f607c8d6e7e4ca14571a22f3e69554' in line)
        prior_source = prior_source.replace(previous_split_pin, '')
        verify(True, recipe=prior_source)
        previous_clock_pin = next(line for line in prior_source.splitlines(keepends=True) if 'f4b7cb63bd791da549d2d37469f7c8aec34c57311f726dd2f09ca66ef1979845' in line)
        prior_source = prior_source.replace(previous_clock_pin, '')
        verify(True, recipe=prior_source)
        uninstalled_pin = next(line for line in prior_source.splitlines(keepends=True) if '714404ad63931be0453a2de47bda157c4b1f3a766e7bc3274e8b62f0e81e377e' in line)
        prior_source = prior_source.replace(uninstalled_pin, '')
        verify(True, recipe=prior_source)
        last_pin = next(line for line in prior_source.splitlines(keepends=True) if 'b98edd14b56400415dc2e621c8cdfc90614ce35a87f0dd7a16597fd6cae8a75a' in line)
        prior_source = prior_source.replace(last_pin, '')
        verify(True, recipe=prior_source)
        prior_pin = next(line for line in prior_source.splitlines(keepends=True)
                         if 'e335c1079055dee6760583797b98f5049fec4ae121fcf3e74766fde9de420ac2' in line)
        previous = prior_source.replace('06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67', '4eee53109452502067b5a14fdeb1e847530107da0180c48664fb8c8fb959ed51')
        self.assertNotEqual(previous, source)
        verify(True, recipe=previous)
        verify(True, recipe=previous.replace(prior_pin, ''))
        # This combination of old timer and new publisher was never registered.
        verify(False, recipe=source.replace('06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67', '4eee53109452502067b5a14fdeb1e847530107da0180c48664fb8c8fb959ed51'))
        verify(False, recipe=source.replace('06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67', '0' * 64))
        verify(False, recipe=source.replace('bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935', '0' * 64))
        verify(False, upstream=dict(observer, run_attempt=2))
        verify(False, recipe=source.replace('checkCollection', 'changedCollection', 1))
        verify(False, terminal={k: v for k, v in receipt.items() if k != 'collector_run_id'})
        previous_id = 'native-top500:' + hashlib.sha256(utc(slot - 3600).encode()).hexdigest()
        verify(False, terminal=dict(receipt, collector_run_id=previous_id))
        verify(False, terminal=dict(receipt, exit=False))
        verify(False, terminal=dict(receipt, counts=dict(receipt['counts'], processed=True)))
        verify(False, terminal=dict(receipt, counts=dict(receipt['counts'], observations_written=1.5)))
        verify(False, terminal=dict(receipt, sql_busy=True))
        verify(False, terminal=dict(receipt, started_at=utc(slot - 1)))
        verify(False, duplicate=True)
        verify(False, raw='')
        verify(False, raw='{"sql_busy":true,' + json.dumps(receipt)[1:])
        verify(False, raw=json.dumps(receipt).replace('"processed":', '"processed":0,"processed":'))
        verify(False, raw=json.dumps(receipt) + ' trailing')
        verify(False, terminal=dict(receipt, strict_admission_cutoff=utc(now - 1)))
        verify(False, owner=origin + 1)
        verify(True, policy=self.standing(), standing=True)
        verify(False, policy=self.standing() + '\n' + self.standing(state='revoked'))
        verify(False, policy=self.standing(scope='all-promoted'))
        verify(False, policy=self.standing(), terminal=dict(receipt, sql_busy=True))

    def test_manual_receipt_rejects_replay_and_requires_exact_sha(self):
        for requested, attempt, actor in [('invalid', '1', 'pyatkoff'), (self.receipt, '2', 'pyatkoff'),
                                          (self.receipt, '1', 'other')]:
            result = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT=requested,
                                   GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_RUN_ATTEMPT=attempt, GITHUB_ACTOR=actor)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(self.gh_output.read_text(), '')
        accepted = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT=self.receipt,
                                 GITHUB_EVENT_NAME='workflow_dispatch')
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        self.assertEqual(self.gh_output.read_text(), f'sha256={self.receipt}\n')

    def test_schedule_stops_if_same_receipt_becomes_observer_only(self):
        self.write_records(self.window())
        selection = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT='')
        self.assertEqual(selection.returncode, 0, selection.stderr)
        self.assertEqual(self.gh_output.read_text(), f'sha256={self.receipt}\n')
        self.write_records(self.window() + '\n' + self.window(observer_run_id=25))
        result = self.run_step('Publish only from the verified native TOP500 receipt',
                               RECEIPT_SHA256=self.receipt)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.ssh_log.exists())
        self.assertFalse(self.diagnostic_log.exists())

    def test_selected_receipt_is_rechecked_after_wait(self):
        grant = self.window()
        self.write_records(grant)
        selection = self.run_step('Select a current PRICE receipt', REQUESTED_RECEIPT='')
        self.assertEqual(selection.returncode, 0, selection.stderr)
        self.assertEqual(self.gh_output.read_text(), f'sha256={self.receipt}\n')
        selected = self.gh_output.read_text().strip().split('=', 1)[1]
        publish = 'Publish only from the verified native TOP500 receipt'
        for label, current, changes in [
            ('removed', '', {}),
            ('expired', self.window(expires_at='2020-01-01T00:00:00Z'), {}),
            ('superseded', grant + '\n' + self.window(receipt_sha256='d' * 64), {}),
            ('missing output', grant, {'RECEIPT_SHA256': ''}),
            ('rerun', grant, {'GITHUB_RUN_ATTEMPT': '2'}),
        ]:
            with self.subTest(case=label):
                self.write_records(current)
                result = self.run_step(publish, **dict({'RECEIPT_SHA256': selected}, **changes))
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.ssh_log.exists())
                self.assertFalse(self.diagnostic_log.exists())
        self.write_records(grant)
        accepted = self.run_step(publish, RECEIPT_SHA256=selected)
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        command = json.loads(self.ssh_log.read_text())[-1]
        self.assertIn(f"--native-receipt '{selected}'", command)

    def test_relay_rechecks_handoff_before_ssh(self):
        for label, body, feed, actor in [
            ('missing', '', 'FEED55_PERMIT_NONE', 'pyatkoff'),
            ('expired', self.window(expires_at='2020-01-01T00:00:00Z'), 'FEED55_PERMIT_NONE', 'pyatkoff'),
            ('changed CONTENT', self.window(content_issue_updated_at=self.handoff_at), 'FEED55_PERMIT_NONE', 'pyatkoff'),
            ('other writer', self.window(), 'FEED55_ACTIVE', 'pyatkoff'),
            ('other owner', self.window(), 'FEED55_PERMIT_NONE', 'other'),
            ('other receipt', self.window(receipt_sha256='d' * 64), 'FEED55_PERMIT_NONE', 'pyatkoff'),
            ('unreviewed bundle', self.window(bundle_sha256='0' * 64), 'FEED55_PERMIT_NONE', 'pyatkoff'),
        ]:
            with self.subTest(case=label):
                self.write_records(body, feed=feed, actor=actor)
                result = self.run_step('Publish only from the verified native TOP500 receipt',
                                       RECEIPT_SHA256=self.receipt)
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertFalse(self.ssh_log.exists())

    def test_original_only_settlement_cannot_publish_or_mask_next_standing_receipt(self):
        step = 'Publish only from the verified native TOP500 receipt'
        module = '55b2af2c79e3ee57e2d42b805756b2513c9b626f527a97448fe74d32e219a3df'
        recovery = dict(bundle_sha256=module, publisher_sha256=self.bundle,
                        settlement_key='8' * 64, observer_run_id=111, provider_writes=0)
        policy = self.standing()
        for when in (self.window(**recovery), self.window(**recovery, expires_at='2020-01-01T00:00:00Z')):
            self.write_records(policy + '\n' + when)
            for event in ('workflow_dispatch', 'schedule', 'workflow_run'):
                with self.subTest(event=event, window=when):
                    denied = self.run_step(step, RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME=event)
                    self.assertNotEqual(denied.returncode, 0)
                    self.assertFalse(self.ssh_log.exists())
                    self.assertFalse(self.diagnostic_log.exists())
        fresh = 'd' * 64
        digest = hashlib.sha256(policy.encode()).hexdigest()
        result = self.run_step(step, RECEIPT_SHA256=fresh, GITHUB_EVENT_NAME='workflow_run',
                               PRICE_STANDING_SHA256=digest,
                               PRICE_STANDING_CUTOFF=str(int(datetime.now(timezone.utc).timestamp()) + 180))
        self.assertEqual(result.returncode, 0, result.stderr)
        command = json.loads(self.ssh_log.read_text())[-1]
        self.assertIn(f"--native-receipt '{fresh}' '{self.head}' '{digest}'", command)
        self.assertNotIn(self.receipt, command)
        self.assertNotIn(module, command)

    def test_retired_bundle_cannot_use_an_old_one_shot_window(self):
        self.write_records(self.window(bundle_sha256='fec952eb4f402018001ba7108783c978569a62b3561bb0d6fee37afbb3c7d51a'))
        result = self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.ssh_log.exists())

    def test_retired_publisher_cannot_consume_a_new_window(self):
        for retired in ('bf8a724c29c7e73eee0d9ef26ae2a3eae618c8f2268af72dd7234762ae2eafc6', '20fd450f8bf0c720c5da37426c427213ad97f85f0d7ce0bb7fa278d1e80b2783', '14c2b7b33f0b0334cb58eea097c2bd4a71e74e9557ba88c1c33f7bd475c2e16a', 'a84cf6c67a5cfd73cb9bb683213eb5119a8faf3e0a4f2688ea4f95c2dce01130', '9562bbd7302cdf467265fbd63ff6d83c34fa93287f9b7027e6f20c4a448fd53e', 'e5a28baa8276ecad9da44bd8c0e1c2b6f41748cacb9889c91cf8721c6265db2f', '7107fee84c004178dad2d716c614a59fae5011fe1bb3100bc5f622fd94994b4d', 'ebbfc60f64c04e69cfa87e51ef2054acd795ca38df8733945cbf7cd2d574a522', 'ef442b1b5d2394652f47bfd96a6ad644afab4ad7505db9e0cd70ec2de3d0e82f', 'fe60ce3dcb7370bd6aae8396ebf0e2e0dc8a1488694b4519df63948d95b55b4a', '3fb0bc81c98723c18eab340e686755355262517415d60b69e552c9530acfdb66', '6aeb7df81b3e66d79e635c13580f03fcb579d6beded0213ff8f0be24fd5952be', '22d2a8488456003e2912b912e7bf93ac23f74c72e26bcb99e19d9019e199943b', '1de48697914d5856bccba2ff965d294127c16994c5f13079d7f4791d4b2b0dfb', '1d41f74aa78eb5a0b7864013c56f0f9a4e0d2021b55c14278906c0bfa679cade', '37368747aa1a79e20d25038a71d89493ba605bcce9a33833ac7c54af26f7d9d0', '995a2f682c54027627f981499f5471b6d7614246c02c3ce0fb19b4838820fb3c', 'd445e9431b2e898caa479b92c839e6487063f8925d1427bbaf8cad30658b69fc', '7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2', '92b4f142e4d06f82928cd5c9e2357c2df74a32132fa70453fb5b6eb3d873cbac', '925829465c37d2d2dbb11e93b9b3073b4cfaf8389cb9913896f66bfcc587b403', '8a37d136258c39e49a274d1530c2e3d2d4f0d12692e766ab88a8dab42a977c80', '7a5d6b34efe6f8a2ba12ccc6bfb472dcb5acdd742aa08922578f5af4ca8b372e', '97e86296658756fd2f2b38f3616c1d4c4dd3e019bca3c9f318657c4c7716f444', '382f95bde9dfbb4a93f8054fec92f0cdbea680a69a9ca4179fec7554044352d9', 'a6b081358a5f2b704a05e741406f30305e41ef01148f2251365575299383b39e', 'd5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564', '0' * 64):
            self.write_records(self.window(bundle_sha256=retired))
            result = self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(self.ssh_log.exists())

    def test_existing_one_shot_grant_can_use_the_previous_installed_bundle(self):
        prior = 'e1991dc967bbbb1bbf9d298de37060fb1c25fbe3cfeafdbee2f0e6bbf4448407'
        self.write_records(self.window(bundle_sha256=prior))
        result = self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt)
        self.assertEqual(result.returncode, 0, result.stderr)
        command = json.loads(self.ssh_log.read_text())[-1]
        self.assertIn(f"""test "$installed_bundle" = '{prior}';""", command)
        self.assertNotIn('|| test "$installed_bundle"', command)
        self.assertIn(f"--native-receipt '{self.receipt}' '{self.head}' '{self.handoff_at}'", command)

    def test_standing_grant_uses_observer_cutoff_and_refuses_changes_before_ssh(self):
        policy = self.standing()
        digest = hashlib.sha256(policy.encode()).hexdigest()
        expiry = int(datetime.now(timezone.utc).timestamp()) + 90
        args = dict(RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run',
                    PRICE_STANDING_SHA256=digest, PRICE_STANDING_CUTOFF=str(expiry))
        cases = [
            (policy + '\n' + self.standing(state='revoked'), 'FEED55_PERMIT_NONE', {}),
            (policy, 'FEED55_ACTIVE', {}),
            (policy, 'FEED55_PERMIT_NONE', {'GITHUB_EVENT_NAME': 'workflow_dispatch'}),
            (policy, 'FEED55_PERMIT_NONE', {'GITHUB_RUN_ATTEMPT': '2'}),
            (policy, 'FEED55_PERMIT_NONE', {'RECEIPT_SHA256': ''}),
            (policy, 'FEED55_PERMIT_NONE', {'RECEIPT_SHA256': self.receipt[:-1]}),
            (policy, 'FEED55_PERMIT_NONE', {'PRICE_STANDING_CUTOFF': str(expiry - 100)}),
        ]
        step = 'Publish only from the verified native TOP500 receipt'
        for body, feed, overrides in cases:
            with self.subTest(feed=feed, overrides=overrides, body=body):
                self.write_records(body, feed=feed)
                result = self.run_step(step, **dict(args, **overrides))
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertFalse(self.ssh_log.exists())
        self.write_records('Existing note\n' + policy + '\nAnother note')
        records = json.loads(self.records.read_text())
        del records['repos/pyatkoff/max-search-bot/issues/1566']
        self.records.write_text(json.dumps(records))
        result = self.run_step(step, **args)
        self.assertEqual(result.returncode, 0, result.stderr)
        command = json.loads(self.ssh_log.read_text())[-1]
        self.assertIn(f"-lt '{expiry}'", command)
        self.assertIn(f"--native-receipt '{self.receipt}' '{self.head}' '{digest}'", command)
        self.assertIn(f"""test "$installed_bundle" = '{self.bundle}'""", command)
        self.assertNotIn("|| test", command)
        self.assertTrue(command.endswith("'" + 'c'*64 + "'"))
        self.assertNotIn('d5e489e8878e8c04630bc8be0d8c27c1f5b75d553f82b98f98452cdd79923564', command)

    def test_only_exact_isolated_app_pr_checks_can_run_with_standing_price(self):
        app = 'pyatkoff/max-search-bot'
        # Run 47713867004 was still active after PR #1877 had advanced.
        run_head = '806c60e17d874659dae187fe760cfbc180cfe132'
        pr_head = '857b7753c42afe4e027ce38734b99e0d390c3a0a'
        base = 'bdd5cb023bf0c6252bf40506ffbb8d62359c2d8f'
        path, scope = '.github/workflows/regression-tests.yml', '.github/workflows/ci-change-scope.yml'
        visual_path = '.github/workflows/workspace-v2-visual-qa.yml'
        channel_path = '.github/workflows/channel-post-context.yml'
        photo_path = '.github/workflows/workspace-photo-viewer.yml'
        sound_path = '.github/workflows/workspace-sound.yml'
        expected = {photo_path: 'e192cfd7621d985eec3f3aa409d4b016262198e3',
                    sound_path: 'f721461249e6b14968174b90cf7cb37c61f5a84b',
                    channel_path: 'cdb4136effb11d72b88dc0b741099335579bd5e3', path: 'b7fe8ae9974e349ab413765b1f54f233c5cf98b9',
                    scope: 'bc80641a2ebf7caac4fe7a23eb28e73971cde196',
                    visual_path: '750a0f43bfbb6b82c4da4655b9664f20b8ead996',
                    '.github/workflows/manager-personal-workspace.yml': '3b5a481e7b642428cc223fe2f86a6605906102e9',
                    '.github/workflows/retired-domain-guard.yml': 'fa0391596dde3f8a39e734d2e71d1fdb4597633a'}
        regression = dict(id=47713867004, workflow_id=340550044, event='pull_request', path=path,
                          repository={'full_name': app}, head_repository={'full_name': app}, head_sha=run_head,
                          pull_requests=[{'head': {'sha': run_head}, 'base': {'sha': base}}])
        advanced_pr = dict(regression, pull_requests=[{'head': {'sha': pr_head}, 'base': {'sha': base}}])
        deployment = dict(regression, workflow_id=340734782, event='push')
        manager = dict(regression, id=47714547767, workflow_id=384671093,
                       path='.github/workflows/manager-personal-workspace.yml')
        guard = dict(regression, id=47713867058, workflow_id=348353174,
                     path='.github/workflows/retired-domain-guard.yml')
        visual = dict(regression, id=48977882878, workflow_id=343986842, path=visual_path)
        app2180 = 'd86cbe86534dd11782c0df97ead0aa0c22556159'
        app2168 = '4f02e22da0dc7528a08e77fd1c7c24baa098ec66'
        app2165 = '3fe22f63a9df461b62fffd77d3175a361ac9a338'
        observer_sha = '262a32293263964372d1e559d8c7cc9a3da0717f'
        installed_sha = '116957270e363507bd886cc73d6237c8302f07a7'
        app2093 = '9e48bd98ab02d90254e7eda15c5d337016fc5052'
        app2086 = '5e17cd16b5164a0f0263ee6a1a8f16f7aac27fb4'
        app2066 = '1ac8d1e730470dd1454a61ae138677706f82e75d'
        current_sha = 'ab78e8122c407a2dfde2f0140a35f4c0dc493d49'
        observer_path = '.github/workflows/release-ci-observer.yml'
        observer = dict(regression, id=49569384163, event='workflow_run', workflow_id=448821500,
                        head_branch='main', head_sha=observer_sha, path=observer_path, run_attempt=1,
                        actor={'login': 'pyatkoff'}, triggering_actor={'login': 'pyatkoff'}, pull_requests=[])
        policy = self.standing()
        env = dict(RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run',
                   PRICE_STANDING_SHA256=hashlib.sha256(policy.encode()).hexdigest())
        def verify(rows, admitted, *, blob_override=None, count=None, queued=(), trees=None, jobs=None):
            # Independent scenarios do not spend each other’s admission time.
            env["PRICE_STANDING_CUTOFF"] = str(int(datetime.now(timezone.utc).timestamp()) + 45)
            self.ssh_log.unlink(missing_ok=True)
            reads = self.records.with_suffix('.contents')
            reads.unlink(missing_ok=True)
            self.write_records(policy)
            records = json.loads(self.records.read_text())
            running = f'repos/{app}/actions/runs?status=in_progress&per_page=100'
            records[running] = {'total_count': len(rows) if count is None else count, 'workflow_runs': rows}
            if queued:
                records[running.replace('in_progress', 'queued')] = {
                    'total_count': len(queued), 'workflow_runs': queued}
            for commit in (base, run_head):
                for source, digest in expected.items():
                    records[f'repos/{app}/contents/{source}?ref={commit}'] = {'sha': digest}
            if jobs is not None:
                records[f'repos/{app}/actions/runs/50066233541/attempts/1/jobs?per_page=100'] = dict(total_count=len(jobs),jobs=jobs)
                for source, digest in release_files.items():
                    records[f'repos/{app}/contents/{source}?ref={installed_sha}'] = {'sha':digest}
            for ref, tree in (trees or {}).items():
                records[f'repos/{app}/git/trees/{ref}'] = tree
            for commit in (observer_sha, current_sha, app2066, app2086, app2093, app2165, app2168, app2180, *(trees or {})):
                records[f'repos/{app}/contents/{observer_path}?ref={commit}'] = {
                    'sha': 'ecedfa3cbea56005ba4505cc1cd28eacc1ee7e39'}
            if blob_override:
                commit, source = blob_override
                records[f'repos/{app}/contents/{source}?ref={commit}'] = {'sha': '0' * 40}
            self.records.write_text(json.dumps(records))
            result = self.run_step('Publish only from the verified native TOP500 receipt', **env)
            self.assertEqual(self.ssh_log.exists(), admitted, result.stdout + result.stderr)
            self.assertEqual(result.returncode == 0, admitted)
            if admitted:
                for row in (*rows, *queued):
                    self.assertIn(f"PRICE_ISOLATED_APP_TESTS_OK run_id={row['id']}", result.stdout)
                required = set()
                for row in (*rows, *queued):
                    if row['workflow_id'] == 340734782:
                        required.update((source, installed_sha) for source in release_files)
                    elif row['workflow_id'] == 448821500:
                        required.add((observer_path, row['head_sha']))
                    else:
                        for commit in (base, run_head):
                            required.add((row['path'], commit))
                            if row['path'] in (path, visual_path, channel_path, sound_path):
                                required.add((scope, commit))
                self.assertCountEqual(reads.read_text().splitlines(), [
                    f'repos/{app}/contents/{source}?ref={commit}' for source, commit in required])
        current = dict(observer, id=49670114307, head_sha=current_sha)
        identity = dict(login='pyatkoff', id=226193297)
        repo = dict(full_name=app, id=1342493152)
        observed = dict(observer, id=49695967234, head_sha=app2066, actor=identity,
                        triggering_actor=identity, repository=repo, head_repository=repo)
        channel = dict(regression, id=49906917985, workflow_id=384242777, path=channel_path,
                       run_attempt=1, actor=identity, triggering_actor=identity, repository=repo,
                       head_repository=repo, pull_requests=[{'head': {'sha': run_head, 'repo': repo},
                                                            'base': {'sha': base, 'repo': repo, 'ref': 'main'}}])
        # PR #2201, read-only browser jobs. Manual runs and changed trees stay blocked.
        app2201 = '78ece7f7c0b74d267d08aa7c925a1ed29e53a83b'
        verify([dict(observed,head_sha=app2201)], True, trees={app2201:{}})
        branch = 'feature/ghost-display-live-20261221'
        def qa_tree(ref):
            return dict(sha=ref,truncated=False,tree=[
                dict(path='tools',mode='040000',type='tree',sha='01764ea347b5e1f2cec747acfdf4b4fb1e00b8b1'),
                dict(path='.github',mode='040000',type='tree',sha='9a3c9a9998f056a8f1f171074183b1e9e9674e1b')])
        qa = {ref:qa_tree(ref) for ref in (base,run_head)}
        pr = dict(channel['pull_requests'][0],number=2201,head=dict(channel['pull_requests'][0]['head'],ref=branch))
        photo = dict(channel,id=50690748347,workflow_id=359853352,path=photo_path,status='in_progress',
                     conclusion=None,head_branch=branch,pull_requests=[pr])
        sound = dict(photo,id=50690748344,workflow_id=363300483,path=sound_path)
        verify([photo, sound], True, trees=qa)
        verify([photo, sound], False, queued=[deployment], trees=qa)
        for ref in (base,run_head):
            verify([sound], False, trees=qa, blob_override=(ref,scope))
            verify([photo], False, trees=qa, blob_override=(ref,photo_path))
            verify([photo], False, trees={**qa,ref:dict(qa[ref],truncated=True)})
            changed = qa_tree(ref)
            changed['tree'][0]['sha']='0'*40
            verify([sound], False, trees={**qa,ref:changed})
        for change in (dict(event='workflow_dispatch'),dict(run_attempt=2),dict(status='queued'),
                       dict(head_branch='main'),dict(actor=dict(identity,id=1)),dict(path=sound_path)):
            verify([dict(photo,**change)], False, trees=qa)
        release_read = dict(observed, id=49907446412, head_sha=app2086)
        current_read = dict(observed, id=49936745788, head_sha=app2093)
        deploy_path = '.github/workflows/deploy.yml'
        release_files = {deploy_path: '4c57d77bb2b4e1d9ea25dc89e428c2682089bb89',
                         'tools/deploy_monitor_lock.sh': '4b324827048b10a9c14f209b9dbaa3bb2cfb1f26',
                         'tools/deploy_locked_migrations.sh': '437df7029636e658b914797241d77e722d56bc38',
                         'tools/run_deploy_sync.py': 'd961506bd357f6b29773b952fab712ec73193eaf'}
        release = dict(observed, id=50066233541, workflow_id=340734782, path=deploy_path,
                       head_sha=installed_sha, event='push', status='in_progress')
        install = dict(name='deploy', run_id=release['id'], head_sha=installed_sha,
                       run_attempt=1, status='completed', conclusion='success')
        tail = dict(install, name='verify', status='in_progress', conclusion=None)
        pre = dict(tail, name='verify-syntax')
        verify([release], True, jobs=[pre])
        verify([release], True, jobs=[pre,dict(install,status='queued',conclusion=None)])
        verify([release], False, jobs=[pre,dict(install,status='in_progress',conclusion=None)])
        sync = dict(number=9,name='Sync canonical production checkout',status='pending',conclusion=None)
        proof = dict(sync,number=10,name='Apply database migrations and fence the old hotel contour')
        active = dict(number=8,status='in_progress',name='Build exact deployment bundle')
        done = dict(status='completed',conclusion='success')
        busy = dict(install,status='in_progress',conclusion=None)
        verify([release], True, jobs=[dict(busy,steps=[active,sync,proof])])
        after = dict(active,number=12,name='Ensure Metrika offline uploader cron')
        verify([release], True, jobs=[dict(busy,steps=[dict(sync,**done),dict(proof,**done),after])])
        for steps in ([active,sync],[active,sync,sync,proof],[active,dict(sync,name='other'),proof],
                      [dict(sync,status='in_progress'),proof],
                      [dict(sync,**done),dict(proof,status='in_progress')],
                      [dict(sync,**done),dict(proof,status='completed',conclusion='failure'),after]):
            verify([release], False, jobs=[dict(busy,steps=steps)])
        verify([release], True, jobs=[install,tail])
        for bad in ([], [tail], [install,install], [dict(install,run_attempt=2)],
                    [dict(install,head_sha=base)], [dict(install,status='in_progress')],
                    [dict(install,conclusion='failure')], [install,dict(tail,name='writer')]):
            verify([release], False, jobs=bad)
        for source in release_files:
            verify([release], False, jobs=[install], blob_override=(installed_sha,source))
        verify([dict(release,event='workflow_dispatch')], False, jobs=[install])
        # Replay the #2111 protocol. Preflight and verification can overlap PRICE.
        release_files['tools/deploy_locked_migrations.sh'] = '30566d682e233e84e0dd6e754d35695a04add6f9'
        verify([release], True, jobs=[pre])
        verify([release], True, jobs=[install, tail])
        verify([release], False, jobs=[dict(busy, steps=[dict(sync, status='in_progress'), proof])])
        verify([release], False, jobs=[dict(busy, steps=[dict(sync, **done), dict(proof, status='in_progress')])])
        verify([release], False, jobs=[pre], blob_override=(installed_sha, 'tools/deploy_monitor_lock.sh'))
        verify([release], False, jobs=[pre], blob_override=(installed_sha, 'tools/deploy_locked_migrations.sh'))

        verify([channel, current_read, regression], True)
        verify([current_read], False, blob_override=(app2093, observer_path))
        verify([current_read], False, queued=[deployment])
        verify([dict(current_read, run_attempt=2)], False)
        verify([channel, release_read, regression], True)
        verify([release_read], False, blob_override=(app2086, observer_path))
        verify([dict(release_read, actor=dict(identity, id=1))], False)
        verify([release_read], False, queued=[deployment])
        verify([dict(release_read, workflow_id=454798596, event='workflow_dispatch',
                     path='.github/workflows/manager3-ui-route.yml')], False)
        verify([channel, regression], True)
        for ref in (run_head, base):
            for file in (channel_path, scope):
                verify([channel], False, blob_override=(ref, file))
        for change in (dict(event='workflow_dispatch'), dict(run_attempt=2), dict(actor={'id':1}),
                       dict(path='.github/workflows/manager3-ui-route.yml'), dict(head_repository=dict(repo,id=1))):
            verify([dict(channel, **change)], False)
        verify([channel], False, queued=[deployment])
        # An unreviewed workflow blocks the entire response before any blob reads.
        verify([regression, dict(guard, workflow_id=999999999)], False)
        self.assertFalse(self.records.with_suffix('.contents').exists())
        verify([observed], True)
        # The photo fix changed services and resources, leaving the observer
        # and its tools intact. Verify the previously installed release too.
        verify([dict(observed, head_sha=app2165)], True)
        verify([dict(observed, head_sha=app2165)], False, blob_override=(app2165, observer_path))
        # Only the exact release observer may use this reference.
        verify([dict(observed, head_sha=app2180)], True)
        verify([dict(observed, head_sha=app2180)], False, blob_override=(app2180, observer_path))
        installed_read = dict(observed, head_sha=app2168)
        verify([installed_read], True)
        verify([installed_read], False, blob_override=(app2168, observer_path))
        verify([installed_read], False, queued=[deployment])
        verify([dict(installed_read, workflow_id=454798596,
                     path='.github/workflows/manager3-ui-route.yml', event='workflow_dispatch')], False)
        verify([dict(installed_read, run_attempt=2)], False)
        newer = 'd' * 40
        newer_observer = dict(observed, head_sha=newer)
        def directory(name, digit):
            return dict(path=name, type='tree', mode='040000', sha=digit * 40)
        baseline = [directory('tools','1'), directory('.github','2'), directory('manager3','3')]
        proposal = [directory('manager3','4'), *baseline[:2]]
        def inventories(entries, **changes):
            candidate = dict(sha=newer, truncated=False, tree=entries)
            return {app2168: dict(sha=app2168, truncated=False, tree=baseline),
                    newer: dict(candidate, **changes)}
        extension = [directory('services','5'),directory('migrations','6')]
        later = inventories(proposal+extension)
        later[app2180] = dict(sha=app2180,truncated=False,tree=baseline+extension)
        verify([newer_observer], True, trees=later)
        later[newer]['tree'] = proposal+extension+[directory('other','7')]
        verify([newer_observer], False, trees=later)
        trees = inventories(proposal)
        verify([newer_observer], True, trees=trees)
        verify([newer_observer], False, trees=trees, queued=[deployment])
        verify([newer_observer], False, trees=trees, blob_override=(newer,observer_path))
        verify([dict(newer_observer,actor=dict(identity,id=1))], False, trees=trees)
        for invalid in (inventories(proposal, truncated=True), inventories(proposal, sha=app2066),
                        inventories(proposal + [directory('node_modules','5')]),
                        inventories(proposal + [proposal[0]]), inventories(proposal[:2]),
                        inventories([dict(proposal[0],type='blob',mode='120000'),*baseline[:2]]),
                        inventories([proposal[0],directory('tools','6'),baseline[1]])):
            verify([newer_observer], False, trees=invalid)
        verify([observed], False, queued=[deployment])
        verify([observed], False, blob_override=(app2066, observer_path))
        for field, value in [('actor', dict(identity,id=1)), ('triggering_actor',dict(identity,id=2)),
                             ('repository',dict(repo,id=3)), ('head_repository',dict(repo,id=4)),
                             ('run_attempt',2), ('event','workflow_dispatch'), ('head_sha','1'*40),
                             ('path','.github/workflows/manager3-ui-route.yml')]:
            with self.subTest(app2066=field):
                verify([dict(observed, **{field:value})], False)
        verify([current], True)
        verify([current], False, queued=[deployment])
        verify([current], False, blob_override=(current_sha, observer_path))
        verify([dict(current, run_attempt=2)], False)
        verify([dict(current, event='push')], False)
        verify([dict(current, head_sha='0' * 40)], False)
        verify([observer], True)
        verify([regression, observer], True, queued=[visual])
        verify([observer], False, queued=[deployment])
        verify([observer], False, blob_override=(observer_sha, observer_path))
        verify([observer, observer], False)
        for key, value in [('head_sha', run_head), ('head_branch', 'other'), ('run_attempt', 2),
                           ('path', path), ('workflow_id', 340734782), ('event', 'pull_request'),
                           ('head_repository', {'full_name': 'other/app'}), ('actor', {'login': 'other'}),
                           ('triggering_actor', {'login': 'other'}), ('pull_requests', regression['pull_requests'])]:
            with self.subTest(field=key):
                verify([dict(observer, **{key: value})], False)
        verify([regression], True)
        verify([regression, visual], True)
        # Reuse only identical immutable blobs. Validate each new queue independently.
        verify([regression], True, queued=[visual])
        verify([regression], True, queued=[dict(regression, id=48977882879)])
        verify([regression], False, queued=[visual], blob_override=(base, visual_path))
        verify([regression], False, queued=[dict(regression, event='push')])
        verify([regression], False, queued=[dict(regression, head_sha='1' * 40)])
        verify([regression], False, queued=[deployment])
        verify([regression, visual], False, blob_override=(run_head, scope))
        verify([advanced_pr, manager, guard, visual], True)
        verify([advanced_pr, deployment], False)
        verify([regression, dict(guard, event='push')], False)
        verify([advanced_pr], False, blob_override=(run_head, path))
        verify([advanced_pr], False, blob_override=(base, scope))
        verify([advanced_pr, visual], False, blob_override=(run_head, visual_path))
        verify([visual], False, blob_override=(base, scope))
        expected[visual_path] = 'ba1ca3fedc6db52bc290fd203d9c03bf1c200942'
        verify([visual], True)
        verify([visual], False, blob_override=(base, visual_path))
        verify([visual], False, blob_override=(run_head, scope))
        verify([dict(visual, event='workflow_dispatch')], False)
        expected[visual_path] = '75b9d845e24effc3c94c3a79a3987570392955cc'
        verify([visual], True)
        verify([visual], False, blob_override=(base, visual_path))
        verify([visual], False, blob_override=(run_head, scope))
        verify([dict(visual, event='workflow_dispatch')], False)
        expected[visual_path] = '5d1ab5b5f2d013c7c548b2f3ba9230304411a793'
        verify([visual], True)
        verify([visual], False, blob_override=(base, visual_path))
        verify([visual], False, blob_override=(run_head, scope))
        verify([dict(visual, event='workflow_dispatch')], False)
        expected[visual_path] = '750a0f43bfbb6b82c4da4655b9664f20b8ead996'
        verify([dict(advanced_pr, head_sha='')], False)
        verify([regression, regression], False)
        verify([dict(regression, id=1.5)], False)
        verify([], False, count=1)
        verify([advanced_pr], False, count=2)

    def exercise_authority_protocol(self, *, reject_feed=False, final_permit=None, standing=False, child_result=None):
        script = RELAY.read_text()
        names = ('main', 'feed', 'handoff') if standing else ('main', 'content', 'feed', 'handoff')
        permit = self.standing() if standing else self.window()
        responses = {
            'main': {'object': {'sha': self.head}},
            'content': {'updated_at': self.content_at},
            'feed': {'body': json.dumps({'state': 'FEED55_PERMIT_NONE'})},
            'handoff': {'updated_at': self.handoff_at, 'user': {'login': 'pyatkoff', 'id': 226193297},
                        'body': permit + '\n' + 'Цена ' * 33000 + '\n' + (final_permit or permit)},
        }
        paths = {
            '/git/ref/heads/main': 'main',
            '/issues/1566': 'content',
            '/issues/comments/7029866773': 'feed',
            '/issues/comments/7336465222': 'handoff',
        }
        requested = []
        completed = []
        barrier = threading.Barrier(len(names) - 1)
        requests = [f'PRICE_AUTHORITY_REQUEST {name}\n' for name in names]
        if child_result is not None:
            requests.append(child_result)
        received = []

        class FakeResponse(io.BytesIO):
            headers = {'ETag': '"fixture"'}

        class FakeOpener:
            def open(self, request, timeout):
                name = next(name for suffix, name in paths.items() if request.full_url.endswith(suffix))
                requested.append(name)
                if name == 'handoff':
                    if sorted(completed) != sorted(names[:-1]):
                        raise AssertionError('The final handoff preceded the independent checks')
                else:
                    barrier.wait(timeout=2)
                if name == 'feed' and reject_feed:
                    raise URLError('synthetic FEED failure')
                completed.append(name)
                return FakeResponse(json.dumps(responses[name], ensure_ascii=False).encode())

        class FakeStdin(io.StringIO):
            def write(self, data):
                received.append(data)
                return super().write(data)

        class FakeChild:
            def __init__(self):
                self.stdout = iter(requests)
                self.stdin = FakeStdin()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.stdin.close()

            def wait(self):
                return 0

        expiry = str(int(datetime.now(timezone.utc).timestamp()) + 90)
        revision = 'a' * 64 if standing else self.handoff_at
        with patch('urllib.request.build_opener', return_value=FakeOpener()), \
                patch('subprocess.Popen', return_value=FakeChild()), \
                patch('sys.argv', ['fixture', expiry, revision, self.bundle]), \
                patch.dict(os.environ, dict(self.env, RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run', PRICE_STANDING_CUTOFF=expiry, PRICE_STANDING_SHA256='a' * 64 if standing else '')), \
                patch('sys.stdout', new=io.StringIO()) as output:
            with self.assertRaises(SystemExit) as status:
                exec(compile(script, '<price-authority-relay>', 'exec'), {})
        if child_result is not None:
            self.assertTrue(output.getvalue().endswith(child_result))
        return status.exception.code, requested, [json.loads(row) for row in received], responses

    def test_authority_parallel_reads_keep_handoff_last_and_preserve_latest_line(self):
        newest = 'PRICE_NATIVE_WINDOW {malformed new permit'
        status, requested, actual, source = self.exercise_authority_protocol(final_permit=newest)
        self.assertEqual(status, 0)
        self.assertCountEqual(requested[:-1], ('main', 'content', 'feed'))
        self.assertEqual(requested[-1], 'handoff')
        self.assertEqual(actual[:3], [source[name] for name in ('main', 'content', 'feed')])
        self.assertEqual(actual[-1], dict(source['handoff'], body=newest))

    def test_unavailable_independent_authority_stops_before_serving_a_window(self):
        status, requested, actual, _ = self.exercise_authority_protocol(reject_feed=True)
        self.assertEqual(status, 1)
        self.assertCountEqual(requested, ('main', 'content', 'feed'))
        self.assertEqual(actual, [])

    def test_refused_authority_drains_large_original_receipt_without_sending_permit(self):
        receipt = 'MONITOR_POST_FEED_RESULT=' + json.dumps({'padding': 'x' * 131072}) + '\n'
        status, requested, actual, _ = self.exercise_authority_protocol(
            reject_feed=True, child_result=receipt)
        self.assertEqual(status, 1)
        self.assertCountEqual(requested, ('main', 'content', 'feed'))
        self.assertEqual(actual, [])

    def test_standing_relay_delivers_latest_policy_without_reading_content_comment_activity(self):
        revoked = self.standing(state='revoked')
        status, requested, actual, source = self.exercise_authority_protocol(standing=True, final_permit=revoked)
        self.assertEqual(status, 0)
        self.assertCountEqual(requested[:-1], ('main', 'feed'))
        self.assertEqual(requested[-1], 'handoff')
        self.assertEqual(actual, [source['main'], source['feed'], dict(source['handoff'], body=revoked)])

    def test_standing_relay_preserves_exact_feed55_grants_for_server_validation(self):
        policy = self.standing()
        exact = 'PRICE_NATIVE_FEED55 178cbce4cabe82cc84a6d6b9ccf2f40882987193283d4667bae584ab1ef6b8e3'
        malformed = 'PRICE_NATIVE_FEED55 invalid'
        telegram = 'PRICE_NATIVE_TELEGRAM ' + 'c' * 64
        for grants in ([exact], [exact, exact], [exact, malformed], [exact, telegram],
                       [telegram, exact, telegram], [exact, telegram, 'PRICE_NATIVE_TELEGRAM invalid']):
            with self.subTest(grants=grants):
                status, _, actual, source = self.exercise_authority_protocol(
                    standing=True, final_permit='\n'.join([policy, *grants]))
                self.assertEqual(status, 0)
                self.assertEqual(actual[-1], dict(source['handoff'], body='\n'.join([policy, *grants])))

    def test_legacy_relay_does_not_forward_standing_feed55_grants(self):
        window = self.window()
        status, _, actual, source = self.exercise_authority_protocol(
            final_permit=window + '\nPRICE_NATIVE_FEED55 ' + 'a' * 64 + '\nPRICE_NATIVE_TELEGRAM ' + 'b' * 64)
        self.assertEqual(status, 0)
        self.assertEqual(actual[-1], dict(source['handoff'], body=window))

    def pending_editor(self, **changes):
        error = 'hook_pending_operation_requires_reconciliation'
        record = dict(ok=False, mode='existing_monitor_post_feed_hook', run_policy='native_timer_saved_monitor',
                      result_status='blocked', error=error, skipped=error, nightly_cycle_completed=False,
                      new_posts=0, supplier_calls=0, site_writes=0, updated_pairs=0, scanned_pairs=0,
                      native_receipt={'receipt_sha256': self.receipt})
        record.update(changes)
        return 'MONITOR_POST_FEED_RESULT=' + json.dumps(record) + '\n'

    def diagnostic_receipt(self, **changes):
        op = 'commercial-monitor-price-h1582-090be3192ced4be979d94452c63d3243001b8f871e49b24dc7704d79ccd6d943'
        record = dict(run_id='46557339098', hotel_id=1582, operation=op, read_status='observed')
        record.update(changes)
        return 'PRICE_TV1582_READBACK ' + json.dumps(record) + '\n'

    def install_diagnostic_fixture(self):
        directory = self.root / 'www/anytoour.ru/data'
        directory.mkdir(parents=True, exist_ok=True)
        package = ROOT / 'tools/price-tv1582-readback/build.py'
        path = subprocess.check_output(['python3', str(package), str(directory)], text=True).strip()
        return Path(path)

    def run_blocked(self, editor_output, diagnostic_output, *, editor_exit=2, diagnostic_exit=0):
        self.write_records(self.window(), scheduled_ids=(999,))
        return self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt,
                             EDITOR_OUTPUT=editor_output, EDITOR_EXIT=str(editor_exit),
                             DIAGNOSTIC_OUTPUT=diagnostic_output, DIAGNOSTIC_EXIT=str(diagnostic_exit))

    def test_only_exact_zero_write_receipt_starts_addressed_diagnostic(self):
        for label, receipt, code in [
            ('no receipt', '', 2),
            ('duplicate', self.pending_editor() * 2, 2),
            ('other receipt', self.pending_editor(native_receipt={'receipt_sha256': 'd' * 64}), 2),
            ('unknown write', self.pending_editor(updated_pairs=1), 2),
            ('boolean zero', self.pending_editor(scanned_pairs=False), 2),
            ('legacy mode', self.pending_editor(run_policy='collector_saved_monitor'), 2),
            ('other exit', self.pending_editor(), 7),
        ]:
            with self.subTest(case=label):
                result = self.run_blocked(receipt, self.diagnostic_receipt(), editor_exit=code)
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertFalse(self.diagnostic_log.exists())

    def test_diagnostic_preserves_original_failure_and_checks_source_identity(self):
        artifact = self.install_diagnostic_fixture()
        executed = Path(str(self.diagnostic_log) + '.executed')
        for output, diagnostic_exit, accepted in [(self.diagnostic_receipt(), 0, True),
                                                  (self.diagnostic_receipt(read_status='partial'), 3, True),
                                                  (self.diagnostic_receipt(hotel_id=1), 0, False),
                                                  (self.diagnostic_receipt(hotel_id=1582.0), 0, False),
                                                  (self.diagnostic_receipt() * 2, 0, False)]:
            with self.subTest(output=output, diagnostic_exit=diagnostic_exit):
                result = self.run_blocked(self.pending_editor(), output, diagnostic_exit=diagnostic_exit)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertEqual(Path(executed.read_text()), artifact)
                self.assertEqual('PRICE_TV1582_READBACK ' in result.stdout, accepted, result.stdout)

    def test_diagnostic_withholds_private_failure_fields(self):
        self.install_diagnostic_fixture()
        result = self.run_blocked(self.pending_editor(), self.diagnostic_receipt(
            error='operation_changed', internal='SYNTHETIC_INTERNAL_DETAIL'), diagnostic_exit=2)
        self.assertEqual(result.returncode, 2, result.stderr)
        rows = [json.loads(line.removeprefix('PRICE_TV1582_READBACK ')) for line in result.stdout.splitlines()
                if line.startswith('PRICE_TV1582_READBACK ')]
        self.assertEqual(rows, [{'run_id': '46557339098', 'error': 'operation_changed'}])
        self.assertNotIn('SYNTHETIC_INTERNAL_DETAIL', result.stdout + result.stderr)

    def test_diagnostic_requires_the_original_non_symlink_artifact(self):
        artifact = self.install_diagnostic_fixture()
        preserved = artifact.with_suffix('.saved')
        artifact.rename(preserved)
        for state in ('missing', 'symlink', 'tampered'):
            with self.subTest(state=state):
                if state == 'symlink':
                    artifact.symlink_to(preserved)
                elif state == 'tampered':
                    artifact.unlink()
                    artifact.write_text('different bytes')
                result = self.run_blocked(self.pending_editor(), self.diagnostic_receipt())
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertTrue(self.diagnostic_log.exists(), result.stdout)
                self.assertFalse(Path(str(self.diagnostic_log) + '.executed').exists())
                self.assertNotIn('PRICE_TV1582_READBACK ', result.stdout)

    def test_same_revision_tours_can_overlap_without_a_second_publisher(self):
        self.write_records(self.window())
        data = json.loads(self.records.read_text())
        route = 'repos/pyatkoff/poisk-turov-test/actions/'
        row = dict(id=1000,workflow_id=346454799,event='schedule',head_branch='main',
                   head_sha=self.head,run_attempt=1,status='in_progress')
        job = dict(run_id=1000,head_sha=self.head,run_attempt=1,name='collect-production',
                   status='completed',conclusion='success')
        tail = dict(job,name='tour-maintenance',status='queued',conclusion=None)
        checks = dict(tail,name='validate-tours',status='in_progress')
        # Simultaneous schedule 51859152588: both publication stages and verification skipped.
        verification = dict(job,name='telegram-verification',conclusion='skipped')
        scheduled = [dict(job,name='validate'),dict(job,name='validate-tours'),
                     dict(checks,name='price-calculation'),dict(job,name='price-minima',conclusion='skipped'),
                     dict(job,conclusion='skipped')]
        for sha, jobs, ok in [('0'*40,[job,tail],False),(self.head,[tail],False),
                              (self.head,[job,dict(tail,status='in_progress')],True),
                              (self.head,[dict(job,conclusion='skipped'),tail],True),
                              (self.head,[dict(job,name='validate'),tail],True),
                              (self.head,[dict(job,status='queued',conclusion=None)],True),
                              (self.head,[dict(job,status='in_progress',conclusion=None)],False),
                              (self.head,scheduled+[verification],True),
                              (self.head,scheduled+[dict(verification,status='queued',conclusion=None)],False),
                              (self.head,scheduled+[dict(verification,status='in_progress',conclusion=None)],False),
                              (self.head,scheduled+[dict(verification,conclusion='success')],False),
                              (self.head,scheduled+[dict(verification,conclusion='failure')],False),
                              (self.head,scheduled+[verification,verification],False),
                              (self.head,scheduled+[dict(verification,run_attempt=2)],False),
                              (self.head,scheduled+[dict(verification,head_sha='0'*40)],False),
                              (self.head,[job,dict(checks,name='unknown')],False),
                              (self.head,[job,dict(checks,run_attempt=2)],False),
                              (self.head,[job,dict(checks,name='price-calculation')],True),
                              (self.head,[job,dict(checks,head_sha='0'*40)],False),
                              (self.head,[job,tail,checks],True),
                              (self.head,[job,tail],True)]:
            self.ssh_log.unlink(missing_ok=True)
            data[route+'workflows/346454799/runs?event=schedule&status=in_progress&per_page=2'] = dict(
                total_count=1,workflow_runs=[dict(row,head_sha=sha)])
            data[route+'runs/1000/attempts/1/jobs?per_page=100'] = dict(total_count=len(jobs),jobs=jobs)
            self.records.write_text(json.dumps(data))
            result = self.run_step('Publish only from the verified native TOP500 receipt',RECEIPT_SHA256=self.receipt)
            self.assertEqual(result.returncode == 0,ok,result.stderr)
            self.assertEqual(self.ssh_log.exists(),ok)

    def test_relay_ignores_only_its_own_scheduler_run(self):
        self.write_records(self.window(), scheduled_ids=(999, 1000))
        blocked = self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt)
        self.assertNotEqual(blocked.returncode, 0, blocked.stdout)
        self.assertFalse(self.ssh_log.exists())
        self.write_records(self.window(), scheduled_ids=(999,))
        accepted = self.run_step('Publish only from the verified native TOP500 receipt', RECEIPT_SHA256=self.receipt)
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        remote = json.loads(self.ssh_log.read_text())[-1]
        self.assertIn(f"--native-receipt '{self.receipt}' '{self.head}' '{self.handoff_at}'", remote)
        self.assertNotIn('--nightly', remote)
        self.assertNotIn('inert-test-value', remote)

    def test_app_retry_reuses_only_verified_commit_paths(self):
        repo = 'pyatkoff/max-search-bot'
        app = 'repos/' + repo
        running = app + '/actions/runs?status=in_progress&per_page=100'
        queued = running.replace('in_progress', 'queued')
        path = '.github/workflows/retired-domain-guard.yml'
        first, base, second = 'a'*40, 'b'*40, 'c'*40
        row = dict(id=25, workflow_id=348353174, path=path, event='pull_request',
                   repository={'full_name':repo}, head_repository={'full_name':repo},
                   head_sha=first, pull_requests=[{'head':{'sha':first}, 'base':{'sha':base}}])
        policy = self.standing()
        self.write_records(policy)
        data = json.loads(self.records.read_text())
        data[running] = dict(total_count=1, workflow_runs=[row])
        data[queued] = dict(total_count=1, workflow_runs=[dict(row,id=26,event='push')])
        urls = [f'{app}/contents/{path}?ref={sha}' for sha in (first,base,second)]
        for url in urls:
            data[url] = {'sha':'fa0391596dde3f8a39e734d2e71d1fdb4597633a'}
        self.records.write_text(json.dumps(data))
        data[running] = dict(total_count=2, workflow_runs=[row,dict(row,id=27,head_sha=second)])
        data[queued] = dict(total_count=0, workflow_runs=[])
        self.records.with_suffix('.next').write_text(json.dumps(data))
        stub = self.root / 'sleep'
        stub.write_text('#!/bin/sh\nmv api.next api.json\n')
        stub.chmod(0o755)
        result = self.run_step('Publish only from the verified native TOP500 receipt',
                               RECEIPT_SHA256=self.receipt, GITHUB_EVENT_NAME='workflow_run',
                               PRICE_STANDING_SHA256=hashlib.sha256(policy.encode()).hexdigest(),
                               PRICE_STANDING_CUTOFF=str(int(datetime.now(timezone.utc).timestamp()) + 180))
        self.assertEqual(result.returncode,0,result.stdout + result.stderr)
        self.assertIn('PRICE_APP_WAIT_END outcome=clear retries=1',result.stdout)
        self.assertIn('PRICE_ISOLATED_APP_TESTS_OK run_id=27',result.stdout)
        self.assertCountEqual(self.records.with_suffix('.contents').read_text().splitlines(), urls)

    def test_expiry_during_app_sleep_stops_before_another_queue_scan(self):
        deadline = int(datetime.now(timezone.utc).timestamp()) + 180
        self.write_records(self.window(expires_at=datetime.fromtimestamp(
            deadline, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')))
        data = json.loads(self.records.read_text())
        self.records.write_text(json.dumps(dict(data, app_active_once=True)))
        # Resume at the exact deadline. Any new GitHub read is observable.
        stub = self.root / 'sleep'
        stub.write_text(f"""#!/bin/sh
printf '#!/bin/sh\\necho {deadline}\\n' > date
chmod +x date
printf '#!/bin/sh\\ntouch extra-read\\n' > gh
""")
        stub.chmod(0o755)
        result = self.run_step('Publish only from the verified native TOP500 receipt',
                               RECEIPT_SHA256=self.receipt)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('PRICE_APP_WAIT_END outcome=expired retries=1', result.stdout)
        self.assertNotIn('outcome=clear', result.stdout)
        self.assertFalse((self.root / 'extra-read').exists())
        self.assertFalse(self.ssh_log.exists())
        self.assertFalse(self.diagnostic_log.exists())

    def test_same_second_reassignment_during_app_wait_stops_before_ssh(self):
        grant = self.window()
        self.write_records(grant)
        data = json.loads(self.records.read_text())
        data['app_active_once'] = True
        self.records.write_text(json.dumps(data))
        # Preserve updated_at while reserving the same receipt for another executor.
        data['repos/pyatkoff/max-search-bot/issues/comments/7336465222']['body'] = self.window(observer_run_id=25)
        self.records.with_suffix('.changed').write_text(json.dumps(data))
        stub = self.root / 'sleep'
        stub.write_text('#!/bin/sh\ncp api.changed api.json\n')
        stub.chmod(0o755)
        result = self.run_step('Publish only from the verified native TOP500 receipt',
                               RECEIPT_SHA256=self.receipt)
        self.assertIn('PRICE_APP_WAIT_END outcome=clear retries=1', result.stdout)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.ssh_log.exists())
        self.assertFalse(self.diagnostic_log.exists())

    def test_relay_rechecks_transient_app_activity_and_keeps_cutoff(self):
        stub_sleep = self.root / 'sleep'
        stub_sleep.write_text('#!/bin/sh\nexit 0\n')
        stub_sleep.chmod(0o755)
        self.write_records(self.window())
        data = json.loads(self.records.read_text())
        self.records.write_text(json.dumps(dict(data, app_active_once=True)))
        step = 'Publish only from the verified native TOP500 receipt'
        cleared = self.run_step(step, RECEIPT_SHA256=self.receipt)
        self.assertEqual(cleared.returncode, 0, cleared.stderr)
        self.assertIn('PRICE_APP_ACTIONS_WAIT status=in_progress', cleared.stdout)
        self.assertEqual(cleared.stdout.count('PRICE_APP_WAIT_END'), 1)
        self.assertRegex(cleared.stdout, r'PRICE_APP_WAIT_END outcome=clear retries=1 elapsed_s=[0-9]+')
        self.assertTrue(self.ssh_log.exists())

        self.ssh_log.unlink()
        expiry = datetime.now(timezone.utc) + timedelta(seconds=50)
        self.write_records(self.window(expires_at=expiry.strftime('%Y-%m-%dT%H:%M:%SZ')))
        data = json.loads(self.records.read_text())
        data['other_runs'] = {'total_count': 1, 'workflow_runs': [{'id': 1001}]}
        self.records.write_text(json.dumps(data))
        blocked = self.run_step(step, RECEIPT_SHA256=self.receipt)
        self.assertNotEqual(blocked.returncode, 0, blocked.stdout)
        self.assertIn('PRICE_APP_ACTIONS_BUSY_STOP status=in_progress', blocked.stdout)
        self.assertEqual(blocked.stdout.count('PRICE_APP_WAIT_END'), 1)
        self.assertRegex(blocked.stdout, r'PRICE_APP_WAIT_END outcome=blocked retries=0 elapsed_s=[0-9]+')
        self.assertFalse(self.ssh_log.exists())


class CycleSLA(unittest.TestCase):
    def setUp(self):
        src = RELAY.read_text()
        ns = dict(json=json, os=os, re=re)
        exec(src[src.index('def cycle_metrics'):src.index('remote = publication()')], ns)
        self.measure = ns['cycle_metrics']
        self.report = ns['report_cycle']
        self.digest = 'b'*64
        self.key = 'native-top500:' + 'a'*64
        self.stamp = lambda s: (datetime(2026,1,1,tzinfo=timezone.utc) + timedelta(seconds=s)).isoformat()
        source = dict(collector_run_id=self.key, collection_started_at=self.stamp(-60))
        self.row = dict(native_receipt=dict(source, receipt_sha256=self.digest, finished_at=self.stamp(0)),
                        nightly_cycle=dict(source, native_receipt_sha256=self.digest, started_at=self.stamp(599),
                                           state='budget_exhausted'), completed_at=self.stamp(1810),
                        channel_delivery=dict(max=dict(post_writes=0), source_records=2),
                        held_pairs=1, deferred_counts=dict(no_fresh_observation=2, monitor_price_expired=1),
                        remaining_unscanned_pairs=4, timings_ms=dict(journal_prepared_read=90))

    def test_journal_lookup_and_suffix_are_timed_separately(self):
        self.assertEqual(self.measure(self.row,self.digest)['journal_ms'],90)
        self.row.update(journal_preparation='miss',timings_ms=dict(journal_prepared_read=5,journal_read=470223))
        self.assertEqual(self.measure(self.row,self.digest)['journal_ms'],470228)
        self.assertIsNone(self.measure(self.row,self.digest)['fraction'])
        for bad in ({}, {'journal_read': -1}, {'journal_read': True}):
            with self.assertRaises(ValueError):
                self.measure(dict(self.row,timings_ms=bad),self.digest)

    def test_partial_is_not_zero_or_success(self):
        result = self.measure(self.row,self.digest)
        self.assertIsNone(result['fraction'])
        self.assertIsNone(result['delivery_ok']['max2'])
        self.assertTrue(result['start_ok'])
        self.assertEqual(result['skips'],dict(hold=1,no_fresh=2,expired=1,budget=4))
        self.row['nightly_cycle']['started_at']=self.stamp(600)
        self.assertFalse(self.measure(self.row,self.digest)['start_ok'])
        with self.assertRaises(ValueError):
            self.measure(self.row,'c'*64)

    def test_exact_delivery_and_deadline(self):
        names = self.measure(self.row,self.digest)['delivery_s']
        def event(tv,s):
            return dict(tv=tv,at=self.stamp(s),terms_verified=True,destination_verified=True,display_verified=True)
        channels = {k:[event(1,1799),event(2,1799)] for k in names}
        self.row['channel_delivery']['verified_destinations']=dict(
            collector_run_id=self.key,receipt_sha256=self.digest,admitted=[1,2],channels=channels)
        channels['max2'].pop()
        self.assertEqual(self.measure(self.row,self.digest)['fraction'],.5)
        channels['max2'].append(event(2,1800))
        result = self.measure(self.row,self.digest)
        self.assertEqual(result['fraction'],1)
        self.assertFalse(result['delivery_ok']['max2'])
        self.assertTrue(result['delivery_ok']['telegram'])
        channels['max2'][1]['display_verified']=False
        with self.assertRaises(ValueError):
            self.measure(self.row,self.digest)
        channels['max2'][1]=event(1,1799)
        with self.assertRaises(ValueError):
            self.measure(self.row,self.digest)

    def test_individual_readback_times_are_not_complete_delivery(self):
        names = ('hotel-posts-telegram.xml','hotel-posts-max.xml','hotel-posts-all.xml')
        receipt = dict(receipt_sha256=self.digest,files=dict.fromkeys(names,'d'*64),
                       at=self.stamp(800),verified_at={n:self.stamp(700+i) for i,n in enumerate(names)})
        self.row['channel_delivery'].update(xml=dict(batches=[receipt]),
            telegram=dict(confirmed=[1],verified_at={'1':self.stamp(900)}))
        result = self.measure(self.row,self.digest)
        self.assertEqual(list(result['last_verified_s'].values()),[900,700,701,702])
        self.assertIsNone(result['fraction'])
        receipt['receipt_sha256']='a'*64
        result = self.measure(self.row,self.digest)
        self.assertIsNone(result['xml_batch_last_s'])
        self.assertIsNone(result['last_verified_s'][names[0]])

    def test_summary(self):
        with tempfile.TemporaryDirectory() as tmp:
            report=Path(tmp)/'summary'
            with patch.dict(os.environ, RECEIPT_SHA256=self.digest, GITHUB_STEP_SUMMARY=str(report)), patch('sys.stdout',new=io.StringIO()) as log:
                self.report('MONITOR_POST_FEED_RESULT='+json.dumps(self.row))
                self.assertIn('PRICE_SLA_V1 ', log.getvalue())
                self.assertIn('нет данных',report.read_text())

if __name__=='__main__':unittest.main()

