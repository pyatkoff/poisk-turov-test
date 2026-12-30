import copy
import datetime as dt
import importlib.util
import json
import pathlib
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

if __name__=='__main__':unittest.main()
