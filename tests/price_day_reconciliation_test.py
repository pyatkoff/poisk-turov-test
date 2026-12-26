import datetime as dt
import pathlib, sys, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'scripts' / 'diagnostics'))
from price_day_reconciliation import identity, reconcile_day, preparation_result, fresh_manifest


def dataset(char, groups=10, obs=12):
    return {'sha256': char*64, 'groups': groups, 'observations': obs}

class Recovery(unittest.TestCase):
    def setUp(self):
        self.before = {'exact': dataset('a'), 'coarse': dataset('b')}
        self.after = {'exact': dataset('c', 13, 15), 'coarse': dataset('d', 11, 15)}
        self.intent = {'version': 2, 'day':'2026-12-11', 'operation_id':'original', 'runtime_release':'r1',
                       'baseline':self.before, 'candidate':self.after, 'old_only':{'exact':0,'coarse':0}, 'source_verified':True}
    def verify(self, actual, intent=None, **kw):
        r={'day':'2026-12-11','consistent_snapshot':True,'runtime_release':'r1','datasets':actual}
        r.update(kw)
        return reconcile_day(self.intent if intent is None else intent,r,lock_held=True,original_id='original')
    def test_lost_receipt_no_replay(self): self.assertEqual(self.verify(self.after),'close_committed_no_replay')
    def test_rollback_no_replay(self): self.assertEqual(self.verify(self.before),'close_not_applied_no_replay')
    def test_mixed_digests(self): self.assertEqual(self.verify({'exact':self.after['exact'],'coarse':self.before['coarse']}),'quarantine_day_inconsistent')
    def test_legacy_marker(self): self.assertEqual(self.verify(self.before,{}),'hold_legacy_or_identity')
    def test_no_lock(self): self.assertEqual(reconcile_day(self.intent,{},original_id='original'),'hold_missing_proof')
    def test_stale_runtime(self): self.assertEqual(self.verify(self.after,runtime_release='r2'),'hold_scope_mismatch')
    def test_no_synthetic_receipt(self): self.assertEqual(self.verify(self.after,{**self.intent,'old_only': {'exact':1,'coarse':0}}),'hold_unverified_candidate')
    def test_wrong_day(self): self.assertEqual(self.verify(self.after,day='2026-12-12'),'hold_scope_mismatch')
    def test_prewrite_failure_does_not_quarantine(self): self.assertEqual(preparation_result(stage='manifest',write_started=False),'defer_before_write')
    def test_unknown_after_start_not_retry(self): self.assertEqual(preparation_result(stage='archive',write_started=True),'quarantine_day_requires_readback')
    def test_manifest_freshness(self):
        now=dt.datetime(2026,12,25,21,tzinfo=dt.timezone.utc)
        self.assertTrue(fresh_manifest({'generated_at':'2026-12-25T20:01:00Z'},now))
        self.assertFalse(fresh_manifest({'generated_at':'2026-12-25T19:00:00Z'},now))
        self.assertFalse(fresh_manifest({'generated_at':'2026-12-25T21:01:00Z'},now))

if __name__ == '__main__': unittest.main()
