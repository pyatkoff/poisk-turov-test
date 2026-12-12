from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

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

    def test_search3_hourly_cutover(self):
        anchor, period = TIMERS['search3']
        self.assertEqual((anchor, period), ('2026-12-12T09:44:00Z', 3600))
        first = int(unix(anchor))
        for t in (first-270, first+330, first+600):
            with self.assertRaises(Stop):
                identify('search3',stamp(t),stamp(t+600),None,None,t)
        self.assertEqual(identify('search3', stamp(first+4),
                        '2026-12-12T12:44:00+02:00', None,None,first+10)['slot'], first)
        self.assertEqual((first-int(unix(TIMERS['development'][0])))%600, 300)

    def test_search3_early_dispatch_waits_without_holding_lock(self):
        started = '2026-12-12T09:43:38.550658+00:00'
        s = int(unix('2026-12-12T09:44:00Z'))
        def waiting(seconds):
            self.assertEqual(seconds, 10)
            self.assertFalse(self.db.in_transaction)
            self.assertEqual(self.db.execute('SELECT count(*) FROM ticks').fetchone()[0], 0)
        with patch('tick.time.time', side_effect=[s-10, s]), patch('tick.time.sleep', waiting):
            row = transact(self.db, 'search3', 'begin', started=started,
                           upcoming='2026-12-12T11:44:00+02:00')
        self.assertEqual((row['slot'], row['admitted_utc'], row['observed_start']),
                         (s, stamp(s), started))
        self.assertEqual(row['lag_ms'], -21449)
        self.assertIsNone(row['native_run_id'])
        self.assertEqual(row['deadline_utc'], '2026-12-12T09:49:38+00:00')
        with self.assertRaisesRegex(Stop, 'budget'):
            transact(self.db, 'search3', 'check', run=row['run'], now=unix(started)+360)

    def test_search3_waiter_loses_race_and_cannot_replay_after_close(self):
        s = int(unix(TIMERS['search3'][0]))
        other = ledger(self.path)
        self.addCleanup(other.close)
        def on_time(seconds):
            winner = transact(other, 'search3', 'begin', started=stamp(s),
                              upcoming=stamp(s+3600), now=s)
            transact(other, 'search3', 'idle', run=winner['run'], result='OK', now=s+1)
        with patch('tick.time.time', side_effect=[s-1, s+2]), patch('tick.time.sleep', on_time):
            with self.assertRaisesRegex(Stop, 'replayed'):
                transact(self.db, 'search3', 'begin', started=stamp(s-21), upcoming=stamp(s))
        self.assertEqual(len(transact(other, 'search3', 'history')['recent']), 1)

    def test_search3_native_and_calendar_boundaries(self):
        s = int(unix(TIMERS['search3'][0]))
        for nxt in (s, s+3600):
            for delta in (-30, -1, 0, 1):
                row = identify('search3', stamp(s+delta), stamp(nxt), 'qa', stamp(s), s+5)
                self.assertEqual((row['slot'], row['run']), (s, 'qa'))
        for delta, nxt, native, scheduled, now in [
                (-31, s, None, None, s), (-20, s-3600, None, None, s),
                (-20, s, 'qa', stamp(s-3600), s), (-20, s, 'qa', None, s),
                (-20, s, None, None, s-21), (-20, s, None, None, s-1),
                (-20, s, None, None, s+340)]:
            with self.assertRaises(Stop):
                transact(self.db, 'search3', 'begin', started=stamp(s+delta), upcoming=stamp(nxt),
                         native=native, scheduled=scheduled, now=now)
        self.assertFalse(transact(self.db, 'search3', 'history')['recent'])

    def test_early_boundaries_all_lanes(self):
        for lane, (anchor, period) in TIMERS.items():
            t = int(unix(anchor))+period
            early = 180 if lane == 'price' else 30
            for nxt in (t,t+period):
                with self.subTest(lane=lane, nxt=nxt):
                    self.assertEqual(identify(lane,stamp(t-early),stamp(nxt),None,None,t)['slot'],t)
                    self.assertEqual(identify(lane,stamp(t-1),stamp(nxt),'id',stamp(t),t)['slot'],t)
                    with self.assertRaises(Stop):
                        identify(lane,stamp(t-early-1),stamp(nxt),None,None,t)
                    with self.assertRaises(Stop):
                        identify(lane,stamp(t-1),stamp(nxt),'id',stamp(t-period),t)

    def test_price_dispatch_1203_waits_once_and_preserves_budget(self):
        started = '2026-12-12T12:01:05.821118+00:00'
        upcoming = '2026-12-12T14:03:00+02:00'
        slot = int(unix(upcoming))
        def wait(seconds):
            self.assertEqual(seconds, 100)
            self.assertFalse(self.db.in_transaction)
            self.assertEqual(self.db.execute('SELECT count(*) FROM ticks').fetchone()[0], 0)
        with patch('tick.time.time', side_effect=[slot-100, slot]), patch('tick.time.sleep', wait):
            row = transact(self.db, 'price', 'begin', started=started, upcoming=upcoming)
        self.assertEqual(row['slot'], slot)
        self.assertEqual(row['observed_start'], started)
        self.assertEqual(row['lag_ms'], -114179)
        self.assertIsNone(row['native_run_id'])
        self.assertEqual(row['deadline_utc'], '2026-12-12T12:07:05+00:00')
        with self.assertRaisesRegex(Stop, 'budget'):
            transact(self.db, 'price', 'check', run=row['run'], now=unix(started)+360)

    def test_price_cannot_replay_or_fill_a_missed_hour(self):
        first = int(unix('2026-12-12T12:03:00Z'))
        for offset in (0, 2, 3, 4):
            t = first + 3600*offset
            nxt = stamp(t+3600)
            row = transact(self.db, 'price', 'begin', started=stamp(t-180),
                           upcoming=nxt, scheduled=stamp(t), native=f'p{offset}', now=t)
            self.assertEqual(row['slot'], t)
            with self.assertRaisesRegex(Stop, 'unresolved'):
                transact(self.db, 'price', 'begin', started=stamp(t), upcoming=nxt, now=t+1)
            transact(self.db, 'price', 'idle', run=row['run'], result='test', now=t+2)
            with self.assertRaisesRegex(Stop, 'replayed'):
                transact(self.db, 'price', 'begin', started=stamp(t+1), upcoming=nxt, now=t+3)
            self.assertEqual(transact(self.db, 'price', 'history')['consecutive'], offset==4)

    def test_price_rejects_bad_evidence(self):
        t = int(unix('2026-12-12T12:03:00Z'))
        for start, nxt, now in [(t-181,t,t), (t-114,t+600,t), (t-114,t,t-1),
                                (t-114,t,t+246), (t+1,t+3600,t)]:
            with self.assertRaises(Stop):
                transact(self.db, 'price', 'begin', started=stamp(start),
                         upcoming=stamp(nxt), now=now)
        self.assertEqual(transact(self.db, 'price', 'history')['recent'], [])

    def test_development_0849_dispatch_and_duplicate(self):
        s = int(unix('2026-12-12T08:49:00Z'))
        started = '2026-12-12T08:48:52.501852+00:00'
        def waiting(seconds):
            self.assertEqual(seconds, 4)
            self.assertFalse(self.db.in_transaction)
        with patch('tick.time.time', side_effect=[s-4, s]), patch('tick.time.sleep', waiting):
            row = transact(self.db,'development','begin',started=started,
                           upcoming='2026-12-12T10:59:00+02:00')
        self.assertEqual((row['slot'],row['lag_ms'],row['observed_start']), (s,-7498,started))
        self.assertEqual(row['deadline_utc'], '2026-12-12T08:54:52+00:00')
        transact(self.db,'development','idle',run=row['run'],result='OK',now=s+10)
        with self.assertRaisesRegex(Stop,'replayed'):
            transact(self.db,'development','begin',started=stamp(s+1),upcoming=stamp(s+600),now=s+12)

    def test_search3_early_winner_blocks_late_duplicate_and_preserves_series(self):
        s = int(unix(TIMERS['search3'][0]))
        for n in range(3):
            slot = s+3600*n
            row = transact(self.db, 'search3', 'begin', started=stamp(slot-22),
                           upcoming=stamp(slot+3600), now=slot+2)
            for closed in (False, True):
                if closed:
                    transact(self.db, 'search3', 'idle', run=row['run'], result='OK', now=slot+5)
                with self.assertRaisesRegex(Stop, 'replayed' if closed else 'unresolved'):
                    transact(self.db, 'search3', 'begin', started=stamp(slot+3),
                             upcoming=stamp(slot+3600), native='late', scheduled=stamp(slot),
                             now=slot+6)
        self.assertTrue(transact(self.db, 'search3', 'history')['consecutive'])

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
