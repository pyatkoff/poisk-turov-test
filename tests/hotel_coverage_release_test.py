"""Offline release checks. No real SSH, provider calls, timers or publisher."""
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT/'scripts/deploy'
DATA = ROOT/'v2/data'
sys.path.insert(0,str(TOOLS))
import anytour_data_bootstrap_scope as scope
import deliver_hotel_offers as delivery

HEAD = 'a'*40
LOCAL = {
    'price-observer-v1.php': '7112b84b7de1ddc901663f48bacc120c6f870b41ea7b39ba2b472e94a8564ae5',
    'tourvisor-client-v1.php': 'f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17',
    'local-tv-catalog-v1.php': '9dc60eb39100126d97307b83083d6a1b190cfdf8f684a18af47d8edd87b1c3b5',
    'hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
}
UPDATE = 'hotel-offers-coverage-update'
ROLLBACK = 'hotel-offers-coverage-rollback'
COLLECTOR = delivery.COLLECTOR
OLD = delivery.PREVIOUS_COLLECTOR
NEW = delivery.REVIEWED_COLLECTOR


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


# The previous single-file carrier must remain pinned to its predecessor.
# Its regression uses immutable exact pre-adaptive bytes, never the new
# working-tree collector/monthly files as if they were the old release.
LEGACY = ROOT/'tests/fixtures/price-coverage-legacy'
def legacy_bytes(name):
    pins={COLLECTOR:NEW,'top500-monthly-plan-v1.php':'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2'}
    if name not in pins:
        return (DATA/name).read_bytes()
    path=LEGACY/(name+'.txt')
    body=path.read_bytes() if path.exists() else (DATA/name).read_bytes()
    if sha(body)!=pins[name]:raise AssertionError('legacy fixture changed: '+name)
    return body


def source(mode):
    return dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test', GITHUB_REF='refs/heads/main',
                GITHUB_ACTOR='pyatkoff', GITHUB_ACTOR_ID='226193297', GITHUB_RUN_ATTEMPT='1',
                GITHUB_SHA=HEAD, GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_TRIGGERING_ACTOR='pyatkoff',
                CORE_SHA256=delivery.COVERAGE_TARGETS[mode], REVIEWED_SHA=HEAD)



class FixedWindow(unittest.TestCase):
    def test_singles_seven_day_receipt_and_private_fields(self):
        code="""require 'scripts/deploy/read_hotel_window.php';
        $row=['id'=>99,'target_key'=>'single:265:1:16:2027-01-22:2027-01-28','departure_id'=>1,'country_id'=>16,
              'region_id'=>null,'hotel_ids_json'=>'[265]','date_from'=>'2027-01-22','date_to'=>'2027-01-28',
              'nights_from'=>5,'nights_to'=>14,'status'=>'failure','search_id'=>123987,'rows_received'=>0,
              'observations_written'=>0,'error_text'=>'private message','proof'=>0,
              'started_epoch'=>1800000001,'finished_epoch'=>1800003601,'now_epoch'=>1800004000];
        $older=['id'=>98,'status'=>'success','rows_received'=>1,'observations_written'=>5,
                'started_epoch'=>1799990000,'finished_epoch'=>1799990300,'search_id'=>123986,'proof'=>2]+$row;
        $second=['id'=>97,'status'=>'empty','hotel_ids_json'=>'[269]','search_id'=>123985,
                 'target_key'=>'single:269:1:16:2027-01-22:2027-01-28']+$row;
        $partial=['id'=>96,'hotel_ids_json'=>'[302]','status'=>'timeout','proof'=>1,'search_id'=>123984,
                  'target_key'=>'single:302:1:16:2027-01-22:2027-01-28']+$older;
        $other=['id'=>95,'hotel_ids_json'=>'[104973]','search_id'=>123983,
                'target_key'=>'single:104973:1:16:2027-01-22:2027-01-28']+$older;
        echo hw_format([]),PHP_EOL,hw_single_format([$row,$older,$second,$partial,$other]),PHP_EOL;
        echo hw_single_format([]),PHP_EOL;
        foreach (['date_from'=>'2027-01-21','hotel_ids_json'=>'[265,269]','country_id'=>3,'target_key'=>'other',
                  'nights_from'=>6,'status'=>'invalid','started_epoch'=>1799399199,'proof'=>1,'region_id'=>2,
                  'finished_epoch'=>1800004001,'departure_id'=>2] as $name=>$value) {
            try { hw_single_format([[$name=>$value]+$row]);exit(2); } catch (RuntimeException $expected) {}
        }
        foreach ([[$older,$row],[$row,$row],array_fill(0,20001,$row)] as $bad) {
            try { hw_single_format($bad);exit(3); } catch (RuntimeException $expected) {}
        }
        foreach (["a.target_key LIKE 'single:%'","INTERVAL 7 DAY","INTERVAL 36 HOUR",
                  'o.search_id=a.search_id','o.country_id=a.country_id','o.departure_date BETWEEN a.date_from AND a.date_to',
                  'TRIM(o.room_type)','TRIM(o.tour_id)','LIMIT 20001'] as $fragment)
            if (!str_contains(hw_single_sql(),$fragment)) exit(4);
        echo json_encode(HW_SINGLE_IDS),PHP_EOL;"""
        raw=subprocess.check_output(['php','-r',code],cwd=ROOT,text=True)
        window,summary,none,ids=raw.splitlines()
        self.assertEqual(window,'HOTEL_WINDOW_OK current=none previous=none same=0')
        cohort=json.loads(ids)
        self.assertEqual(cohort,sorted(set(cohort)))
        self.assertEqual(len(cohort),239)
        self.assertTrue(set(cohort).issubset(json.loads((DATA/'hotel-offers-ids-v1.json').read_text())))
        self.assertIn('cohort='+sha(','.join(map(str,cohort)).encode()),summary)
        self.assertIn('attempts=5 status=SET'+'N'*236+' price=201'+'0'*236+' other=1,0,0,0,0,1,1',summary)
        self.assertNotIn('private',summary)
        self.assertNotIn('12398',summary)
        for line in (summary,none):
            delivery.window_receipt([window,line])
        for bad in (summary+' secret', summary.replace('cohort=0','cohort=1'),
                    summary.replace('price=2010','price=2011'), summary.replace('price=201','price=901'),
                    summary.replace('status=SET','status=SE'), summary.replace('attempts=5','attempts=3'),
                    summary.replace('other=1','other=1351'), summary[:-1]+'2', none.replace('attempts=0','attempts=1')):
            with self.assertRaises(delivery.Stop):
                delivery.window_receipt([window,bad])
        for bad in ([window],[window,summary,none],[window.replace('same=0','same=1'),summary]):
            with self.assertRaises(delivery.Stop):
                delivery.window_receipt(bad)

    def test_scoped_read_only_and_exact_owner(self):
        files=sorted(scope.WINDOW_RELEASE)
        self.assertEqual(len(files),5)
        self.assertEqual(scope.choose_scope('push',files)['mode'],'validate-only')
        for bad in (files[1:],files+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',bad)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',files,[files[-1]])
        mode=scope.WINDOW_AUDIT
        self.assertEqual(delivery.WINDOW_AUDIT,mode)
        env=dict(source(UPDATE),CORE_SHA256=delivery.WINDOW_PIN)
        delivery.require_event(env,mode)
        for key in env:
            with self.assertRaises(delivery.Stop):
                delivery.require_event({**env,key:'push' if key=='GITHUB_EVENT_NAME' else 'unexpected'},mode)
        with patch.object(scope,'git_read',return_value=HEAD.encode()):
            inputs=dict(operation=mode,reviewed_sha=HEAD,core_sha256=delivery.WINDOW_PIN)
            self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':inputs},HEAD)['mode'],mode)
            with self.assertRaises(scope.ScopeError):
                scope.inspect_scope('workflow_dispatch',{'inputs':dict(inputs,reviewed_sha='b'*40)},HEAD)
        raw=(TOOLS/'read_hotel_window.php').read_bytes()
        self.assertIn(NEW.encode(),raw)
        with patch.object(delivery,'run',return_value=raw) as read:
            self.assertEqual(delivery.prepare('coverage-audit',HEAD),(sha(raw),raw))
            read.assert_called_once_with(['git','show',HEAD+':scripts/deploy/read_hotel_window.php'])
        with patch.object(delivery,'run',return_value=raw+b' '):
            with self.assertRaises(delivery.Stop):
                delivery.prepare('coverage-audit',HEAD)

    def test_fixed_window_receipt_has_no_provider_identifiers_or_raw_errors(self):
        code="""require 'scripts/deploy/read_hotel_window.php';
        $row=['id'=>99,'criterion'=>'hotel_batch','target_key'=>HW_KEY,'departure_id'=>1,'country_id'=>16,
              'region_id'=>null,'hotel_ids_json'=>'[103063,46569,68194,126101,68663,69130,82751,23723,66681,80225,80955,98713,104973,111414,4090,22785,22789,23721,82067,4076,4077,131884,70778,126417,52256,65253,15862,41494,74110,113553]','date_from'=>'2027-01-22','date_to'=>'2027-01-28',
              'nights_from'=>5,'nights_to'=>14,'status'=>'failure','search_id'=>123987,'rows_received'=>0,
              'observations_written'=>0,'error_text'=>'Tourvisor HTTP 404 after 1 attempt(s)',
              'started_epoch'=>1800000001,'finished_epoch'=>1800003601,'now_epoch'=>1800004000];
        $older=['id'=>97,'search_id'=>123986,'status'=>'empty','error_text'=>null,'started_epoch'=>1799990000,
                'finished_epoch'=>1799990300]+$row;
        echo hw_format([$row,$older]),PHP_EOL;
        echo hw_format([['error_text'=>'sensitive error']+$row]),PHP_EOL;
        foreach (['date_from'=>'2027-01-21','hotel_ids_json'=>'[1,2]','country_id'=>3,'target_key'=>'other',
                  'nights_from'=>6,'status'=>'invalid'] as $name=>$value) {
            try { hw_format([[$name=>$value]+$row]);exit(2); } catch (RuntimeException $expected) {}
        }"""
        lines=subprocess.check_output(['php','-r',code],cwd=ROOT,text=True).splitlines()
        self.assertEqual(len(lines),2)
        empty=subprocess.check_output(['php','-r',"require 'scripts/deploy/read_hotel_window.php'; echo hw_single_format([]);"],cwd=ROOT,text=True)
        for line in lines:
            delivery.window_receipt([line,empty])
            self.assertNotIn('12398',line)
            self.assertNotIn('sensitive',line)
        self.assertIn('http_404 previous=empty',lines[0])
        self.assertIn('unknown previous=none',lines[1])
        for bad in (lines,[],[lines[0]+' secret',empty],[lines[0].replace('http_404','sensitive'),empty]):
            with self.assertRaises(delivery.Stop):
                delivery.window_receipt(bad)


class Authorization(unittest.TestCase):
    def test_exact_package_only_and_no_push_install(self):
        combined = sorted(scope.TELEGRAM_RELEASE)
        self.assertEqual(len(combined), 14)
        self.assertEqual(scope.choose_scope('push',combined), {
            'mode':'validate-only', 'reason':'telegram_requires_two_reviewed_switches',
            'changed_paths':len(combined), 'deleted_paths':0})
        for path in combined:
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',combined,[path])
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',[p for p in combined if p != path])
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',combined+['v2/data/db-v1.php'])
        files = sorted(scope.COVERAGE_RELEASE)
        self.assertEqual(len(files),10)
        self.assertEqual(scope.choose_scope('push',files)['mode'],'validate-only')
        for path in files:
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',[f for f in files if f!=path])
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files,[path])
        for extra in ('v2/data/hotel-price-timer-v1.php','v2/data/db-v1.php','v2/data/schema-v1.sql',
                      'scripts/deploy/install_hotel_monitor.php','v2/data/hotel-offers-core-v1.php'):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files+[extra])
        for path in (*scope.COVERAGE_TOOLS,'v2/data/'+COLLECTOR):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',[path])
        self.assertEqual(sha(legacy_bytes(COLLECTOR)), NEW)
        self.assertNotEqual(OLD, NEW)
        self.assertEqual(set(scope.COVERAGE_MODES),set(delivery.COVERAGE_TARGETS))
        self.assertEqual(delivery.COVERAGE_BASE_SHA,'a9cf17a959bbaed1311baf607e0d910f2fbfc4aa')

    def test_dependency_proof_only_never_installs(self):
        files=sorted(scope.COVERAGE_LOCAL_PINS)
        self.assertEqual(len(files),3)
        self.assertEqual(scope.choose_scope('push',files)['mode'],'validate-only')
        for path in files:
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files,[path])
        for extra in ('v2/data/db-v1.php', 'v2/data/'+COLLECTOR, 'scripts/deploy/deliver_hotel_offers.py'):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files+[extra])
        for workflow in ('collect-anytour-tours.yml','collect-hotel-details.yml'):
            self.assertIn('ref: 4473719a21b10633fcdc506fb007ad3496282f4b',
                          (ROOT/'.github/workflows'/workflow).read_text())

    def test_dispatch_requires_the_reviewed_target_and_owner(self):
        for mode,expected in delivery.COVERAGE_TARGETS.items():
            env = source(mode)
            delivery.require_event(env,mode)
            for key in env:
                with self.assertRaises(delivery.Stop):
                    delivery.require_event({**env,key:'push' if key=='GITHUB_EVENT_NAME' else 'unexpected'},mode)
            for pin in ('',OLD if expected==NEW else NEW,delivery.REVIEWED_CORE):
                with self.assertRaises(delivery.Stop):
                    delivery.require_event(dict(env,CORE_SHA256=pin),mode)
            with patch.object(scope,'git_read',return_value=HEAD.encode()):
                inputs = dict(operation=mode,reviewed_sha=HEAD,core_sha256=expected)
                def event(**kw):
                    return scope.inspect_scope('workflow_dispatch',{'inputs':{**inputs,**kw}},HEAD)
                self.assertEqual(event()['mode'],mode)
                for bad in (dict(reviewed_sha='b'*40),dict(core_sha256=''),dict(core_sha256='g'*64),
                            dict(operation='bootstrap'),dict(operation='hotel-offers-monitor')):
                    with self.assertRaises(scope.ScopeError):
                        event(**bad)

    def test_receipt_requires_one_complete_exact_result(self):
        check = delivery.coverage_receipt
        update = f'HOTEL_COVERAGE_OK coverage-update {OLD} {NEW} '
        rollback = f'HOTEL_COVERAGE_OK coverage-rollback {NEW} {OLD} '
        evidence = 'missing=239 covered=1350 due=3122 selected=100 retained=3 eligible=200 in_pass=160 with_history=14'
        check(UPDATE,NEW,[update+evidence])
        check(ROLLBACK,OLD,[rollback+'restored=1'])
        for bad in ([],[update+evidence]*2,[update+evidence,''],[update+'restored=1'],[rollback+evidence],
                    [update+evidence.replace('1350','1349')],[update+evidence.replace('100','101')],
                    [update+evidence.replace('3122','99')],[update+evidence.replace('=3','=101')],
                    [update+evidence.replace('200','240')],[update+evidence.replace('160','201')],
                    [update+evidence.replace('14','201')],[update+evidence.split(' eligible')[0]],
                    [update+evidence.replace('239','-239')],[update+evidence+' extra']):
            with self.assertRaises(delivery.Stop):
                check(UPDATE,NEW,bad)
        with self.assertRaises(delivery.Stop):
            check(ROLLBACK,OLD,[rollback+'restored=0'])
        with self.assertRaises(delivery.Stop):
            check(ROLLBACK,NEW,[rollback+'restored=1'])

    def test_stale_head_and_busy_delivery_stop_before_ssh(self):
        with tempfile.TemporaryDirectory() as work:
            for mode in delivery.COVERAGE_TARGETS:
                env = dict(source(mode),HOST_VALUE='offline',USER_VALUE='offline',OFFERS_MODE=mode,
                           GITHUB_RUN_ID='1', RUNNER_TEMP=work)
                for busy in (True,False):
                    reason = 'parallel_data_delivery' if busy else 'stale_main'
                    def read(args,**kw):
                        if args[0]=='ssh-keyscan':
                            return b''
                        self.assertEqual(args[:2],['gh','api'])
                        if args[2].endswith('/git/ref/heads/main'):
                            return b'b'*40
                        self.assertIn('/actions/runs?status=',args[2])
                        jobs = ([dict(id=2,event='schedule',path='.github/workflows/collect-anytour-tours.yml')]
                                if busy else [])
                        return json.dumps(dict(total_count=len(jobs),workflow_runs=jobs)).encode()
                    with patch.dict(os.environ,env,clear=True),patch.object(delivery,'run',side_effect=read), \
                         patch.object(delivery,'prepare',return_value=(env['CORE_SHA256'],b'offline')), \
                         patch.object(delivery,'known_host',return_value='offline'),patch.object(subprocess,'run') as ssh:
                        with self.assertRaisesRegex(delivery.Stop,reason):
                            delivery.main()
                        ssh.assert_not_called()

    def test_refuse_source_or_receiver_drift(self):
        def read(args):
            if args[0]=='gh':
                self.assertTrue(args[2].endswith('/'+COLLECTOR+'?ref='+delivery.COVERAGE_BASE_SHA))
                return b'foreign'
            self.assertEqual(args[:2],['git','show'])
            self.assertTrue(args[2].startswith(HEAD+':'))
            return legacy_bytes(COLLECTOR) if args[2].endswith('/'+COLLECTOR) else b'<?php\n'
        with patch.object(delivery,'run',side_effect=read):
            for mode,reason in (('coverage-update','coverage_receiver_drift'),
                                ('coverage-rollback','coverage_base_drift')):
                with self.assertRaisesRegex(delivery.Stop,reason):
                    delivery.prepare(mode,HEAD)
        with patch.object(delivery,'run',return_value=b'foreign'):
            for mode in ('coverage-update','coverage-rollback'):
                with self.assertRaisesRegex(delivery.Stop,'coverage_source_drift'):
                    delivery.prepare(mode,HEAD)


# Exercise the exact PHP receiver on a private directory. Only the two lock
# checks and the read-only review transaction are allowed by the stand-in.
DATABASE = b"""<?php
function v2_data_db() {
    return new class {
        public bool $reading=false;
        function query(string $sql) {
            if ($sql!=="SELECT GET_LOCK('anytour_top500_monthly_v1',0)"
                && $sql!=="SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")
                throw new Exception('unexpected query');
            return $this;
        }
        function fetchColumn() {return 1;}
        function exec(string $sql) {
            if ($sql==='START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY') $this->reading=true;
            elseif ($sql==='ROLLBACK' && $this->reading) $this->reading=false;
            else throw new Exception('unexpected transaction');
        }
    };
}
"""
BEFORE = b'<?php // previous collector fixture'
AFTER = b"""<?php
require_once __DIR__.'/db-v1.php';
function top500_coverage_review($db) {
    if (!$db->reading) throw new Exception('unguarded read');
    return ['missing'=>239,'covered'=>1350,'due'=>3122,'selected'=>100,'retained'=>3,
            'eligible'=>200,'in_pass'=>160,'with_history'=>14];
}
"""


class AtomicRelease(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name).resolve()
        self.site = self.home/'www/anytoour.ru'
        self.data = self.site/'data'
        self.data.mkdir(parents=True)
        self.timer = self.home/'hotel-price-monitor/timer.lock'
        self.journal = self.home/'channel-post-operations/monitor-price-after-collection-v1.jsonl'
        self.warm = self.timer.with_name('journal-prepare.lock')
        for file in (self.timer,self.warm,self.journal):
            file.parent.mkdir(exist_ok=True)
            file.touch()
        self.private = self.home/'anytour-hotel-offers-v1'
        self.private.mkdir(mode=0o700)
        self.marker = self.private/'monitor-active-v1'
        pins = ' '.join(sha(legacy_bytes(name)) for name in delivery.PLANNERS)
        self.marker.write_text(sha(pins.encode()))
        self.marker.chmod(0o600)
        registry = Path('app/integrations/anex-search-mapping-registry.php')
        (self.site/registry).parent.mkdir(parents=True)
        shutil.copyfile(ROOT/registry,self.site/registry)
        self.base = 'scripts/deploy/install_hotel_monitor.php'
        self.extension = 'scripts/deploy/switch_hotel_coverage.php'
        self.receivers = {name:(ROOT/name).read_bytes() for name in (self.base,self.extension)}
        for path in DATA.iterdir():
            if path.is_file() and any(path.name.encode()+b"'=>" in body for body in self.receivers.values()):
                (self.data/path.name).write_bytes(legacy_bytes(path.name))
        for name,pin in LOCAL.items():
            code=self.receivers[self.extension]
            self.assertIn(f"'{name}'=>'{pin}'".encode(),code)
            sample=b'<?php // offline LOCAL fixture '+name.encode()
            (self.data/name).write_bytes(sample)
            self.receivers[self.extension]=code.replace(pin.encode(),sha(sample).encode())
        self.installed = self.data/COLLECTOR
        self.installed.write_bytes(BEFORE)
        self.installed.chmod(0o640)
        (self.data/'db-v1.php').write_bytes(DATABASE)
        self.database_pin = sha((DATA/'db-v1.php').read_bytes())

    def exercise(self,mode=UPDATE,after=AFTER,reason=None):
        def read(args):
            if args[0]=='gh':
                self.assertEqual(args,['gh','api','repos/pyatkoff/poisk-turov-test/contents/v2/data/'+COLLECTOR
                                       +'?ref='+delivery.COVERAGE_BASE_SHA,'-H','Accept: application/vnd.github.raw+json'])
                self.assertEqual(mode,ROLLBACK)
                return BEFORE
            self.assertEqual(args[:2],['git','show'])
            self.assertTrue(args[2].startswith(HEAD+':'))
            name = args[2].split(':',1)[1]
            if name=='v2/data/'+COLLECTOR:
                return after
            body = self.receivers[name]
            for src,dst in (('/var/www/anytoour/data',str(self.home)),('/usr/bin/php',shutil.which('php')),
                            ('hcov_idle_window(time())','true'),(OLD,sha(BEFORE)),(NEW,sha(after)),
                            (self.database_pin,sha(DATABASE))):
                body = body.replace(src.encode(),dst.encode())
            return body

        targets = {UPDATE:sha(after),ROLLBACK:sha(BEFORE)}
        action = mode.removeprefix('hotel-offers-')
        with patch.multiple(delivery,PREVIOUS_COLLECTOR=sha(BEFORE),REVIEWED_COLLECTOR=sha(after),
                            COVERAGE_TARGETS=targets,run=read):
            release,packet = delivery.prepare(action,HEAD)
            self.assertEqual(release,targets[mode])
            files = json.loads(packet.split(b"coverage_switch('"+action.encode()+b"',json_decode('")[1].split(b"'")[0])
            self.assertEqual(files,{COLLECTOR:[release,base64.b64encode(after if mode==UPDATE else BEFORE).decode()]})
            result = subprocess.run(['php'],input=packet,capture_output=True,timeout=12)
            if reason:
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(result.stdout.decode(),'stop_'+reason)
            else:
                self.assertEqual(result.returncode,0,(result.stdout,result.stderr))
                delivery.coverage_receipt(mode,release,result.stdout.decode().splitlines())

    def test_exact_exchange_and_rollback_preserve_mode_and_frozen_files(self):
        original = self.installed.stat().st_ino
        def snapshot():
            return {f:sha(f.read_bytes()) for f in self.home.rglob('*') if f.is_file()
                    and f!=self.installed and not f.parent.name.startswith('coverage-')}
        initial = snapshot()
        self.exercise()
        self.assertEqual(self.installed.read_bytes(),AFTER)
        self.assertEqual(self.installed.stat().st_mode & 0o7777,0o640)
        backup, = self.private.glob('coverage-*/'+COLLECTOR)
        self.assertEqual(backup.stat().st_ino,original)
        self.assertEqual(backup.read_bytes(),BEFORE)
        self.exercise(reason='collector_version')
        self.exercise(ROLLBACK)
        self.assertEqual(self.installed.read_bytes(),BEFORE)
        self.assertEqual(self.installed.stat().st_mode & 0o7777,0o640)
        self.assertEqual(snapshot(),initial)

    def test_each_local_dependency_is_pinned_before_exchange(self):
        inode=self.installed.stat().st_ino
        for name in LOCAL:
            path=self.data/name
            original=path.read_bytes()
            path.write_bytes(original+b'changed')
            self.exercise(reason='dependency_changed')
            self.assertEqual(self.installed.stat().st_ino,inode)
            self.assertEqual(self.installed.read_bytes(),BEFORE)
            self.assertEqual(path.read_bytes(),original+b'changed')
            path.write_bytes(original)

    def test_collisions_fail_closed(self):
        for path in (self.timer,self.warm,self.journal):
            with path.open('rb') as guard:
                fcntl.flock(guard,fcntl.LOCK_EX | fcntl.LOCK_NB)
                self.exercise(reason='busy')
            self.assertEqual(self.installed.read_bytes(),BEFORE)
        self.marker.write_text('foreign')
        self.exercise(reason='monitor_inactive')
        self.assertEqual(self.installed.read_bytes(),BEFORE)

    def test_timeout_and_early_124_both_restore_with_distinct_reasons(self):
        pin = b'HCOV_REVIEW_SECONDS = 100'
        self.assertIn(pin,self.receivers[self.extension])
        self.receivers[self.extension]=self.receivers[self.extension].replace(pin,b'HCOV_REVIEW_SECONDS = 1')
        original = self.installed.stat().st_ino
        for line,reason in ((b'exit(124);', 'review_error'),(b'sleep(3);', 'review_timeout')):
            self.exercise(after=AFTER.replace(b'if (!$db->reading)',line+b' if (!$db->reading)'),
                          reason='coverage_restored_'+reason)
            self.assertEqual(self.installed.stat().st_ino,original)
            self.assertEqual(self.installed.read_bytes(),BEFORE)

    def test_invalid_installed_measurement_restores_original_inode(self):
        original = self.installed.stat().st_ino
        for bad in (b"'covered'=>1088", b"'retained'=>101", b"'in_pass'=>201", b"'with_history'=>250"):
            name = bad.split(b'=>')[0]
            prev = next(v for v in (b"'covered'=>1350", b"'retained'=>3", b"'in_pass'=>160", b"'with_history'=>14")
                        if v.startswith(name))
            self.exercise(after=AFTER.replace(prev,bad),reason='coverage_restored_review_error')
            self.assertEqual(self.installed.stat().st_ino,original)
            self.assertEqual(self.installed.read_bytes(),BEFORE)


if __name__=='__main__':
    unittest.main()
