import copy
import datetime as dt
import importlib.util
import json
import pathlib
import sys
import types
from contextlib import ExitStack
import tempfile
import unittest
from unittest import mock

ROOT=pathlib.Path(__file__).parent
SPEC=importlib.util.spec_from_file_location('reconcile', ROOT/'reconcile-fenced-20261230.py')
r=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(r)
PLAN=json.loads((ROOT/'reconcile-plan-20261230.json').read_text())
DAYS=PLAN['days']
BY={d['date']:d for d in DAYS}

def manifest(d):
    n=d['source']['observations']
    if n is None:n=d['candidate']['exact']['observations']
    return {'date':d['date'],'source':{'date':d['date'],'upper_id':d['source']['upper_id'],'observations':n},'generated_at':d['source']['generated_at'],**d['candidate']['exact'],'coarse':d['candidate']['coarse']}

class FakePrice:
    def snapshot_identity(self,m):return {'exact':{k:m[k] for k in ('groups','observations','sha256')},'coarse':m['coarse']}
    def fresh_today(self,m,now):
        if not dt.timedelta()<=now-r.parse_time(m['generated_at'])<dt.timedelta(hours=2):raise r.Stop('stale')

class Tests(unittest.TestCase):
    def setUp(self):self.state=r.initial_state();self.partial=BY['2026-12-10'];self.insert=BY['2026-12-13'];self.adopt=BY['2026-12-11'];self.price=FakePrice()
    def test_exact_plan_file_hash_and_scope(self):
        self.assertEqual(r.digest((ROOT/'reconcile-plan-20261230.json').read_bytes()),r.PLAN_SHA);self.assertEqual(len(r.validate_plan(PLAN)),31)
    def test_plan_cannot_expand(self):
        p=copy.deepcopy(PLAN);p['days'].append(p['days'][-1]);self.assertRaises(r.Stop,r.validate_plan,p)
    def test_plan_cannot_relabel_adopt(self):
        p=copy.deepcopy(PLAN);p['days'][0]['action']='insert';self.assertRaises(r.Stop,r.validate_plan,p)
    def test_adopt_no_db_write(self):
        d=self.adopt;self.assertEqual(r.decision(d['before'],d['candidate'],d['candidate'],0,d['action']),'ack')
    def test_healthy_partial_apply(self):
        d=self.partial;self.assertEqual(r.decision(d['before'],d['candidate'],d['before'],0,d['action']),'apply')
    def test_empty_apply(self):
        d=self.insert;self.assertEqual(r.decision(d['before'],d['candidate'],d['before'],0,d['action']),'apply')
    def test_crash_after_commit_ack_only(self):
        d=self.partial;self.assertEqual(r.decision(d['before'],d['candidate'],d['candidate'],1,d['action']),'ack')
    def test_crash_before_commit_one_readmitted_retry(self):
        d=self.partial;self.assertEqual(r.decision(d['before'],d['candidate'],d['before'],1,d['action']),'apply')
    def test_retry_limit(self):
        d=self.partial;self.assertEqual(r.decision(d['before'],d['candidate'],d['before'],2,d['action']),'hold')
    def test_unknown_partial_hold(self):
        d=self.partial;actual=copy.deepcopy(d['before']);actual['exact']=d['candidate']['exact'];self.assertEqual(r.decision(d['before'],d['candidate'],actual,1,d['action']),'hold')
    def test_sealed_manifest_drift(self):
        m=manifest(self.partial);m['source']['upper_id']='999';self.assertRaises(r.Stop,r.target_manifest,self.price,self.partial,m)
    def test_sealed_watermark_drift(self):
        m=manifest(self.partial);m['source']['observations']+=1;self.assertRaises(r.Stop,r.target_manifest,self.price,self.partial,m)
    def test_current_day_monotonic_and_fresh(self):
        d=BY[r.WINDOW];m=manifest(d)
        with mock.patch.object(r,'now',return_value=r.parse_time(m['generated_at'])+dt.timedelta(minutes=5)):
            self.assertEqual(r.target_manifest(self.price,d,m),d['candidate']);m['source']['observations']-=1;self.assertRaises(r.Stop,r.target_manifest,self.price,d,m)
    def test_expired_current_intent_may_only_readback(self):
        d=BY[r.WINDOW];m=manifest(d)
        with mock.patch.object(r,'now',return_value=r.parse_time(m['generated_at'])+dt.timedelta(hours=3)):
            self.assertEqual(r.target_manifest(self.price,d,m,fresh=False),d['candidate']);self.assertRaises(r.Stop,r.target_manifest,self.price,d,m)
    def test_incomplete_cannot_finalize(self): self.assertRaises(r.Stop,r.final_journal,self.state,DAYS)
    def test_utc_deadline_caps_native_window(self):
        request=r.parse_time('2026-12-31T00:10:00Z')
        self.assertEqual(r.window_deadline(request),r.parse_time('2026-12-30T23:59:30Z'))
    def test_before_midnight_late_admission_stops(self):
        with mock.patch.object(r,'now',return_value=r.parse_time('2026-12-30T23:59:20Z')),mock.patch.object(r.subprocess,'Popen') as popen:
            with self.assertRaises(r.Stop):r.run_command(['php','apply'],r.parse_time('2026-12-31T00:10:00Z'),240)
            popen.assert_not_called()
    def test_after_midnight_late_admission_stops(self):
        with mock.patch.object(r,'now',return_value=r.parse_time('2026-12-31T00:00:01Z')):
            self.assertRaises(r.Stop,r.stop_if_late,r.parse_time('2026-12-31T00:10:00Z'),1)
    def test_immutable_archive_collision(self):
        with tempfile.TemporaryDirectory() as p:
            path=pathlib.Path(p)/'archive';r.archive_exact(path,b'original');r.archive_exact(path,b'original');self.assertRaises(r.Stop,r.archive_exact,path,b'changed');self.assertEqual(path.read_bytes(),b'original')
    def test_atomic_save_mode_and_symlink_refusal(self):
        with tempfile.TemporaryDirectory() as p:
            path=pathlib.Path(p)/'state';r.safe_save(path,b'old');r.safe_save(path,b'new');self.assertEqual(path.read_bytes(),b'new');self.assertEqual(path.stat().st_mode&0o777,0o600);link=pathlib.Path(p)/'link';link.symlink_to(path);self.assertRaises(OSError,r.safe_save,link,b'x')
    def test_database_child_inherits_original_locks(self):
        class FakeProcess:
            returncode=0
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def communicate(self,timeout):return b'OK',b''
        with mock.patch.object(r.subprocess,'Popen',return_value=FakeProcess()) as popen:
            self.assertEqual(r.run_command(['php','apply'],r.now()+dt.timedelta(seconds=100),75,(7,8)),b'OK');self.assertEqual(popen.call_args.kwargs['pass_fds'],(7,8))
    def test_archive_failure_does_not_prepare_intent(self):
        t=mock.Mock();t.archive.side_effect=r.Stop('archive unavailable');callback=mock.Mock();m=manifest(self.partial)
        self.assertRaises(r.Stop,r.apply_one,self.price,t,ROOT,ROOT,m,r.now()+dt.timedelta(minutes=5),callback,(7,8));callback.assert_not_called()
    def test_complete_journal_only_31_window_and_state_validation(self):
        for d in DAYS:
            m=manifest(d);self.state['receipts'][d['date']]={'target':d['candidate'],'manifest':m,'source':m['source'],'attempts':0}
        r.validate_state(self.state,DAYS);new=r.final_journal(self.state,DAYS);self.assertEqual(len(json.loads(new)['dates']),31);self.state['final']={'journal_sha256':r.digest(new)};r.validate_state(self.state,DAYS)
        self.state['final']['journal_sha256']='bad';self.assertRaises(r.Stop,r.validate_state,self.state,DAYS)

class IntegrationTests(unittest.TestCase):
    """Exercise the normal CLI controller in a fake state directory; no network/DB."""
    def setUp(self):
        self.stack=ExitStack();self.addCleanup(self.stack.close)
        self.home=pathlib.Path(self.stack.enter_context(tempfile.TemporaryDirectory()));self.root=self.home/'.anytour-price-result';self.root.mkdir()
        self.pkg=self.root/'releases'/r.RELEASE;self.pkg.mkdir(parents=True)
        self.marker=self.root/'publication-pending';self.original_marker=(r.RELEASE+' both 2026-12-11T03:18:28Z\n').encode();self.marker.write_bytes(self.original_marker);self.marker.chmod(0o600)
        self.journal=self.root/'publication.json';self.original_journal=b'{"version":1,"dates":{}}';self.journal.write_bytes(self.original_journal);self.journal.chmod(0o600)
        active=self.root/'active-release';active.write_text(r.RELEASE+'\n');active.chmod(0o600)
        for name in ('dispatch.lock','publication.lock','return_ed25519'):
            path=self.root/name;path.write_bytes(b'');path.chmod(0o600)
        self.config=self.home/'www/anytoour.ru/data/db-v1.php';self.config.parent.mkdir(parents=True);self.config.write_bytes(b'fixture')
        pins={}
        source="""import json,pathlib
VPS='fixture'
class Transfer:
    def __init__(self,key,known): pass
    def manifest(self,day): return json.loads((pathlib.Path(__file__).parent/'manifests.json').read_text())[day]
def private_file(p):return True
def snapshot_identity(m):return {'exact':{k:m[k] for k in ('groups','observations','sha256')},'coarse':m['coarse']}
def fresh_today(m,now):pass
"""
        for name in r.PINS:
            data=source.encode() if name=='rolling-publication.py' else b'fixture\n';(self.pkg/name).write_bytes(data);pins[name]=r.blob(data)
        (self.pkg/'manifests.json').write_text(json.dumps({d['date']:manifest(d) for d in DAYS}))
        self.actual={d['date']:copy.deepcopy(d['before']) for d in DAYS};self.applies=[];self.fail_after_commit=False
        current=r.parse_time('2026-12-30T06:00:00Z')
        fixture_plan=copy.deepcopy(PLAN);fixture_plan['journal_sha256']=r.digest(self.original_journal);self.planpath=self.home/'plan.json';self.planpath.write_bytes(r.encoded(fixture_plan))
        for name,val in [('JOURNAL_SHA',r.digest(self.original_journal)),('DB_SHA',r.digest(b'fixture')),('PINS',pins),('PLAN_SHA',r.digest(self.planpath.read_bytes()))]:self.stack.enter_context(mock.patch.object(r,name,val))
        self.stack.enter_context(mock.patch.object(r.pathlib.Path,'home',return_value=self.home));self.stack.enter_context(mock.patch.object(r.pwd,'getpwuid',return_value=types.SimpleNamespace(pw_name='anytoour')))
        self.stack.enter_context(mock.patch.object(r,'now',return_value=current));self.stack.enter_context(mock.patch.object(r,'native_deadline',return_value=current+dt.timedelta(minutes=10)))
        self.stack.enter_context(mock.patch.object(r,'read_db',side_effect=lambda price,pkg,config,day,deadline:copy.deepcopy(self.actual[day])))
        self.stack.enter_context(mock.patch.object(r,'apply_one',side_effect=self.fake_apply))
    def fake_apply(self,price,transfer,pkg,config,m,deadline,before_apply,locks):
        before_apply();self.applies.append(m['date']);self.actual[m['date']]=price.snapshot_identity(m)
        if self.fail_after_commit:raise r.Stop('simulated_lost_receipt')
    def command(self, maxdates=4, finalize=False):
        args=['reconcile','--plan',str(self.planpath),'--approved-plan-sha',r.PLAN_SHA,'--deadline','2026-12-30T06:10:00Z','--max-dates',str(maxdates)]
        if finalize: args.append('--finalize')
        with mock.patch.object(sys,'argv',args),mock.patch('builtins.print'):
            r.main()
    def test_interruption_after_commit_is_acked_not_replayed(self):
        self.command();self.command();self.command(maxdates=2);self.assertEqual(len(self.applies),0)
        self.fail_after_commit=True
        with self.assertRaises(r.Stop):self.command(maxdates=1)
        self.assertEqual(self.applies,['2026-12-10']);self.assertEqual(self.journal.read_bytes(),self.original_journal);self.assertEqual(self.marker.read_bytes(),self.original_marker)
        self.fail_after_commit=False;self.command(maxdates=1);self.assertEqual(self.applies,['2026-12-10'])
        state=json.loads((self.root/r.STATE_NAME).read_text());self.assertIsNone(state['intent']);self.assertIn('2026-12-10',state['receipts'])
    def test_whole_fake_recovery_and_finalization(self):
        while not (self.root/r.STATE_NAME).exists() or len(json.loads((self.root/r.STATE_NAME).read_text())['receipts'])<31:self.command()
        self.assertEqual(len(self.applies),20);self.assertEqual(set(self.applies),{d['date'] for d in DAYS if d['action']!='adopt'})
        self.assertEqual(self.marker.read_bytes(),self.original_marker);self.assertEqual(self.journal.read_bytes(),self.original_journal)
        self.command(finalize=True);self.assertFalse(self.marker.exists());self.assertEqual((self.root/r.MARKER_ARCHIVE).read_bytes(),self.original_marker)
        self.assertEqual((self.root/r.OLD_JOURNAL_NAME).read_bytes(),self.original_journal);self.assertEqual(len(json.loads(self.journal.read_text())['dates']),31)
    def test_finalization_refuses_changed_database(self):
        self.actual={d['date']:copy.deepcopy(d['candidate']) for d in DAYS}
        for _ in range(8):self.command()
        self.actual['2026-12-10']=copy.deepcopy(BY['2026-12-10']['before'])
        with self.assertRaises(r.Stop):self.command(finalize=True)
        self.assertEqual(self.marker.read_bytes(),self.original_marker);self.assertEqual(self.journal.read_bytes(),self.original_journal)

    def test_finalization_after_digest_crosses_cutoff_keeps_marker(self):
        self.actual={d['date']:copy.deepcopy(d['candidate']) for d in DAYS}
        for _ in range(8):self.command()
        tick=[r.parse_time('2026-12-30T06:00:00Z')]
        def read_late(price,pkg,config,day,deadline):
            if day==r.WINDOW:tick[0]=r.parse_time('2026-12-31T00:00:01Z')
            return copy.deepcopy(self.actual[day])
        with mock.patch.object(r,'now',side_effect=lambda:tick[0]),mock.patch.object(r,'read_db',side_effect=read_late):
            with self.assertRaises(r.Stop):self.command(finalize=True)
        self.assertEqual(self.marker.read_bytes(),self.original_marker);self.assertEqual(self.journal.read_bytes(),self.original_journal)
    def test_cutoff_after_marker_archive_never_unlinks_pending(self):
        self.actual={d['date']:copy.deepcopy(d['candidate']) for d in DAYS}
        for _ in range(8):self.command()
        tick=[r.parse_time('2026-12-30T06:00:00Z')];archive=r.archive_exact
        def archive_late(path,value):
            archive(path,value)
            if path.name==r.MARKER_ARCHIVE:tick[0]=r.parse_time('2026-12-31T00:00:01Z')
        with mock.patch.object(r,'now',side_effect=lambda:tick[0]),mock.patch.object(r,'archive_exact',side_effect=archive_late):
            with self.assertRaises(r.Stop):self.command(finalize=True)
        self.assertEqual(self.marker.read_bytes(),self.original_marker)
        self.assertEqual((self.root/r.MARKER_ARCHIVE).read_bytes(),self.original_marker)
        self.assertFalse(json.loads((self.root/r.STATE_NAME).read_text())['complete'])

if __name__=='__main__':unittest.main()
