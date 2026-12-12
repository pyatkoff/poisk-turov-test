from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from cycle import Stop, stamp
from tick import TIMERS, identify, ledger, transact, unix


class TimerTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'test.sqlite'
        self.db = ledger(self.path)
        self.addCleanup(self.db.close)
        self.slot = int(unix('2026-12-12T00:29:00Z'))

    def start(self, n=0, **kwargs):
        s = self.slot+600*n
        return transact(self.db, 'development', 'begin', started=stamp(s+5),
                        upcoming=stamp(s+600), now=s+16, **kwargs)

    def test_missing_native_history_actual_timestamp(self):
        row = identify('development','2026-12-12T00:29:05.089952+00:00',
                       '2026-12-12T02:39:00+02:00',None,None,self.slot+16)
        self.assertEqual((row['slot'],row['lag_ms']), (self.slot,5090))
        self.assertIsNone(row['native_run_id'])
        self.assertTrue(row['run'].startswith('worker-'))

    def test_native_mismatch(self):
        with self.assertRaises(Stop):
            self.start(native='wrong',scheduled=stamp(self.slot-600))
        with self.assertRaises(Stop):
            self.start(native='no-time')
        self.assertEqual(self.start(native='correct',scheduled=stamp(self.slot))['run'],'correct')

    def test_all_timers_near_boundary(self):
        for lane,(origin,period) in TIMERS.items():
            s=int(unix(origin))+period*3
            for nxt in [s, s+period]:
                self.assertEqual(identify(lane,stamp(s+1),stamp(nxt),None,None,s+10)['slot'],s)
            for now,nxt in [(s-1,s),(s+361,s+period),(s+12,s+period+1)]:
                with self.assertRaises(Stop):
                    identify(lane,stamp(s+1),stamp(nxt),None,None,now)

    def test_cross_connection_and_replay(self):
        first=self.start()
        other=ledger(self.path)
        self.addCleanup(other.close)
        with self.assertRaises(Stop):
            transact(other,'development','begin',started=stamp(self.slot+6),
                     upcoming=stamp(self.slot+600),now=self.slot+10)
        with self.assertRaises(Stop):
            self.start(1)
        with self.assertRaises(Stop):
            transact(other,'development','done',run='wrong',result='x')
        transact(other,'development','idle',run=first['run'],result='OK',now=self.slot+30)
        with self.assertRaises(Stop):
            self.start()

    def test_skipped_slot_and_three_real_records(self):
        for n in (0,2,3,4):
            row=self.start(n)
            transact(self.db,'development','idle',run=row['run'],result='unchanged',now=row['slot']+30)
            self.assertEqual(transact(self.db,'development','history')['consecutive'],n==4)

    def test_timeout_and_missing_evidence(self):
        with self.assertRaises(Stop):
            transact(self.db,'development','begin')
        row=self.start()
        with self.assertRaises(Stop):
            transact(self.db,'development','check',run=row['run'],now=self.slot+365)
        self.assertTrue(transact(self.db,'development','history',now=self.slot+550)['stale'])


if __name__ == '__main__':
    unittest.main()
