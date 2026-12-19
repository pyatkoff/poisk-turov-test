import copy
import unittest
from cycle import advance, Stop


class Memory:
    lane = 'development'

    def __init__(self):
        self.data = dict(version=1, lane=self.lane, last=None, seen=[])
        self.version = 0

    def read(self):
        return self.version, copy.deepcopy(self.data)

    def write(self, sha, doc):
        if sha != self.version:
            raise Stop('CAS lost')
        self.version += 1
        self.data = copy.deepcopy(doc)


class CycleTest(unittest.TestCase):
    def setUp(self):
        self.store = Memory()
        self.owner = ('one', 'work', 100)
        advance(self.store, 'claim', *self.owner, now=103)

    def test_overlap_and_cas(self):
        with self.assertRaisesRegex(Stop, 'busy'):
            advance(self.store, 'claim', 'other', 'second', 110, now=111)
        with self.assertRaisesRegex(Stop, 'CAS'):
            self.store.write(0, {})
        with self.assertRaisesRegex(Stop, 'not owner'):
            advance(self.store, 'done', 'other', 'work', 100, 'ok', now=115)

    def test_budget_and_stale(self):
        with self.assertRaisesRegex(Stop, 'budget'):
            advance(self.store, 'check', *self.owner, now=463)
        with self.assertRaisesRegex(Stop, 'stale'):
            advance(self.store, 'claim', 'other', 'second', 700, now=707)
        advance(self.store, 'reconciled', *self.owner, 'verified stopped', now=710)
        advance(self.store, 'claim', 'other', 'second', 700, now=711)

    def test_dedup(self):
        terminal = advance(self.store, 'blocked', *self.owner, 'dependency', now=120)
        self.assertEqual((terminal['lag_s'], terminal['elapsed_s']), (3, 17))
        for task, slot in [('work', 700), ('new', 100)]:
            with self.assertRaisesRegex(Stop, 'duplicate'):
                advance(self.store, 'claim', 'other', task, slot, now=slot+5)
        self.assertEqual(self.store.version, 2)

    def test_late_future_and_empty(self):
        for slot in (101, 1000):
            with self.assertRaises(Stop):
                advance(Memory(), 'claim', 'id', 'new', slot, now=900)
        with self.assertRaises(Stop):
            advance(self.store, 'done', *self.owner, '', now=115)


if __name__ == '__main__':
    unittest.main()
