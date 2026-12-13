"""Offline replay of POISK main changes during PRICE. No API or publication."""
import itertools
from pathlib import Path
import subprocess
import sys
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts' / 'diagnostics'))
import price_main_check as check

BASE = 'c036b5de07300f44d6188ddb609a4849267b0796'
MERGE = '0085caa25efc619c4110aa3eeac4b8a3d9805b06'


def run(**fields):
    return dict(dict(id=49024507742, run_attempt=1, event='workflow_run', head_sha=BASE,
                     status='in_progress', conclusion=None, workflow_id=346454799, repository={'full_name':check.REPO},
                     path='.github/workflows/collect-anytour-tours.yml'), **fields)


def page(*runs):
    return {'total_count':len(runs), 'workflow_runs':list(runs)}


def snapshot(pages, before=BASE, after=BASE):
    heads = iter((before, after))
    def get(path):
        if path == check.MAIN:
            return {'ref':'refs/heads/main', 'object':{'type':'commit', 'sha':next(heads)}}
        key = path.partition('&status=')[2] or 'latest'
        data = pages.get(key, page())
        if isinstance(data, Exception):
            raise data
        return data
    return check.observe(BASE, get)


class PriceCheck(unittest.TestCase):
    def test_5518_during_publish_and_after_merge(self):
        pages = {'in_progress':page(run())}
        report, code = snapshot(pages)
        self.assertEqual(code, 1)
        self.assertEqual(report['writers_seen'][0]['id'], 49024507742)
        report, code = snapshot(pages, after=MERGE)
        self.assertEqual(code, 2)
        self.assertEqual(report['problems'], ['after_main_differs'])
        self.assertEqual(len(report['writers_seen']), 1)
        self.assertEqual(snapshot({}, MERGE, MERGE)[1], 2)

    def test_every_possible_writer_even_old_attempts_and_other_heads(self):
        for event in ('schedule','workflow_dispatch','workflow_run'):
            for status in ('requested','waiting','pending','queued','in_progress'):
                with self.subTest(event=event,status=status):
                    item = run(event=event,status=status,head_sha='a'*40,run_attempt=2)
                    report, code = snapshot({status:page(item)})
                    self.assertEqual(code, 1)
                    self.assertEqual(report['writers_seen'][0]['run_attempt'], 2)

    def test_transition_and_new_arrival_on_final_page(self):
        for pages in ({'latest':page(run())},
                      {'queued':page(run(status='queued')), 'in_progress':page(run())},
                      {'in_progress':page(run()), 'latest':page(run(status='completed',conclusion='failure'))}):
            report, code = snapshot(pages)
            self.assertEqual(code, 1)
            self.assertEqual(len(report['writers_seen']), 1)

    def test_validation_only_and_previous_failed_receipt(self):
        report, code = snapshot({'in_progress':page(run(event='pull_request',id=1),run(event='push',id=2)),
                                 'latest':page(run(status='completed',conclusion='failure'))})
        self.assertEqual(code, 0)
        self.assertEqual(report['writers_seen'], [])
        self.assertEqual(report['sample_completed_run']['conclusion'], 'failure')

    def test_malformed_result_does_not_hide_a_later_writer_or_leak_raw_data(self):
        for invalid in (run(status='completed'), run(status='completed',conclusion={'private':1}),
                        run(status='completed',conclusion='private'), run(conclusion='success')):
            report, code = snapshot({'latest':page(invalid,run(id=2))})
            self.assertEqual(code, 2)
            self.assertEqual(report['writers_seen'][0]['id'], 2)
            self.assertNotIn('private', str(report))

    def test_incomplete_or_unexpected_input_keeps_known_holds_and_redacts_errors(self):
        for data in (page(run(event='unknown')), page(run(path='wrong')), page(run(id=True)),
                     page(run(workflow_id=3)), page(run(repository={})), page(run(head_sha='x')),
                     page(run(),run()), page(run(status='queued')), None, {},
                     {'total_count':101,'workflow_runs':[]}, {'total_count':False,'workflow_runs':[]},
                     subprocess.CalledProcessError(1,'private'), subprocess.TimeoutExpired('private',12)):
            with self.subTest(data=data):
                report, code = snapshot({'queued':page(run(id=8,status='queued')), 'in_progress':data})
                self.assertEqual(code, 2)
                self.assertEqual(report['writers_seen'][0]['id'], 8)
                self.assertNotIn('private', str(report))



# Follow a writer from a previous observation across a POISK main change.
OLD = '3bd92ab68d3eb7c39cd742ee384d55926bf2a8b0'
CURRENT = 'cd45699febc16e70235c998650df30682c76bda4'
ID = 49033864089
PRIOR = (ID, 1, OLD, 'workflow_run')


def terminal(**fields):
    return run(**dict(dict(id=ID, head_sha=OLD, status='completed', conclusion='success'), **fields))


def crowded():
    # The old run is outside the latest 100, even if still active.
    return dict(page(*(terminal(id=ID+i+1) for i in range(100))), total_count=101)


class TransitionCheck(unittest.TestCase):
    def test_untracked_old_writer_cannot_cross_the_scan_once_unseen(self):
        # Include both directions and every boundary, even the two ends.
        for old, new in itertools.permutations(check.ACTIVE, 2):
            for boundary in range(10):
                with self.subTest(old=old, new=new, boundary=boundary):
                    seen = []
                    lock = threading.Lock()
                    def get(url):
                        if url == check.MAIN:
                            return {'ref':'refs/heads/main','object':{'type':'commit','sha':CURRENT}}
                        if url == check.RUNS:
                            return crowded()
                        status = url.split('&status=')[1]
                        with lock:
                            state = old if len(seen) < boundary else new
                            seen.append(status)
                        return page(run(id=ID, status=state, head_sha=OLD)) if state == status else page()

                    report, code = check.observe(CURRENT, get)
                    self.assertEqual(code, 1)
                    self.assertEqual([r['id'] for r in report['writers_seen']], [ID])
                    self.assertEqual(len(seen), 9)

    def test_complete_latest_needs_no_extra_pages(self):
        for count, expected in [(100, 8), (101, 12)]:
            pages = crowded()
            pages['total_count'] = count
            calls = []
            def get(url):
                calls.append(url)
                if url == check.MAIN:
                    return {'ref':'refs/heads/main','object':{'type':'commit','sha':CURRENT}}
                return pages if url == check.RUNS else page()
            report, code = check.observe(CURRENT, get)
            self.assertEqual((code, len(calls)), (0, expected))
            self.assertEqual(report['writers_seen'], [])
            self.assertEqual(calls[-1], check.MAIN)

    def test_either_wave_can_fail_without_losing_the_other_or_its_writer(self):
        for failed in (1, 2):
            duplicate = run(id=123, status='queued')
            for error in (subprocess.TimeoutExpired('private', 12), page(duplicate, duplicate)):
                queue = iter([error if i == failed else page(run(status='queued')) for i in (1,2)])
                def get(url):
                    if url == check.MAIN:
                        return {'ref':'refs/heads/main','object':{'type':'commit','sha':CURRENT}}
                    if url == check.RUNS:
                        return crowded()
                    if url.endswith('status=queued'):
                        data = next(queue)
                        if isinstance(data, Exception):
                            raise data
                        return data
                    return page()
                report, code = check.observe(CURRENT, get)
                self.assertEqual(code, 2)
                self.assertEqual(report['after'], CURRENT)
                self.assertIn(49024507742, [r['id'] for r in report['writers_seen']])
                self.assertNotIn('private', str(report))


class FollowCheck(unittest.TestCase):
    def replay(self, detail, *, latest=None, pending=None, after=CURRENT, follow=(PRIOR,)):
        calls = []
        heads = iter((CURRENT, after))
        def get(url):
            calls.append(url)
            if url == check.MAIN:
                return {'ref':'refs/heads/main', 'object':{'type':'commit', 'sha':next(heads)}}
            if url == f'actions/runs/{ID}':
                if isinstance(detail, Exception):
                    raise detail
                return detail
            if url == check.RUNS:
                if isinstance(latest, Exception):
                    raise latest
                return latest or page()
            if url.endswith('&status=pending'):
                return pending or page()
            self.assertTrue(url.startswith(check.RUNS + '&status='))
            return page()
        report, code = check.observe(CURRENT, get, follow=follow)
        self.assertEqual(calls[0], check.MAIN)
        self.assertEqual(calls[-1], check.MAIN)
        self.assertCountEqual(calls[1:5], [check.RUNS + '&status=' + status for status in check.ACTIVE[:-1]])
        self.assertEqual(calls[5:7], [check.RUNS + '&status=in_progress', check.RUNS])
        self.assertNotIn('private', str(report))
        return report, code, calls

    def test_failed_latest_does_not_trigger_extra_requests(self):
        report, code, calls = self.replay(terminal(), latest=subprocess.CalledProcessError(1,'private'))
        self.assertEqual(code, 2)
        self.assertIn('latest_unknown', report['problems'])
        self.assertEqual(len(calls), 9)
        self.assertEqual(report['followed'][0]['id'], ID)

    def test_thread_unavailable_still_checks_followed_run_and_main(self):
        calls = []
        def get(url):
            calls.append(url)
            if url == check.MAIN:
                return {'ref':'refs/heads/main','object':{'type':'commit','sha':CURRENT}}
            self.assertEqual(url, f'actions/runs/{ID}')
            return terminal(status='in_progress', conclusion=None)
        with patch.object(check.ThreadPoolExecutor, 'submit', side_effect=RuntimeError('private')):
            report, code = check.observe(CURRENT, get, follow=(PRIOR,))
        self.assertEqual(code, 2)
        self.assertEqual(calls, [check.MAIN,f'actions/runs/{ID}',check.MAIN])
        self.assertEqual(report['problems'], ['pages_unknown'])
        self.assertEqual(report['writers_seen'][0]['id'], ID)
        self.assertNotIn('private', str(report))

    def test_5522_failure_hidden_by_newer_success(self):
        for latest in (page(terminal(id=ID+1)), page(terminal(id=ID+1),terminal(conclusion='failure'))):
            report, code, calls = self.replay(terminal(conclusion='failure'), latest=latest)
            self.assertEqual(code, 2)
            self.assertEqual(report['sample_completed_run']['id'], ID+1)
            self.assertEqual(report['followed'][0]['conclusion'], 'failure')
            self.assertEqual(calls[-2], f'actions/runs/{ID}')

    def test_previous_success_is_observation_only(self):
        report, code, calls = self.replay(terminal(), follow=(PRIOR,PRIOR))
        self.assertEqual(code, 0)
        self.assertEqual(report['followed'][0]['head_sha'], OLD)
        self.assertEqual(len(calls), 9)
        self.assertIn('observation_only', report['scope'])

    def test_old_writer_active_and_transient_sighting(self):
        active = terminal(status='in_progress', conclusion=None)
        report, code, _ = self.replay(active)
        self.assertEqual(code, 1)
        self.assertEqual(report['writers_seen'][0]['id'], ID)
        report, code, _ = self.replay(terminal(), pending=page(terminal(status='pending',conclusion=None)))
        self.assertEqual(code, 1)
        self.assertEqual(report['writers_seen'][0]['status'], 'pending')

    def test_mismatch_failure_or_missing_run_never_disappears(self):
        for detail in [None, {}, terminal(id=ID+1), terminal(run_attempt=2), terminal(run_attempt=True),
                       terminal(event='push'), terminal(event='schedule'), terminal(head_sha=CURRENT),
                       terminal(path='private'), terminal(repository={'full_name':'private'}),
                       terminal(workflow_id=1), terminal(conclusion='private'),
                       subprocess.CalledProcessError(1,'private'), subprocess.TimeoutExpired('private',12),
                       *(terminal(conclusion=c) for c in check.TERMINAL - {'success'})]:
            with self.subTest(detail=detail):
                report, code, _ = self.replay(detail)
                self.assertEqual(code, 2)
                self.assertTrue(report['problems'])

    def test_new_attempt_and_contradictory_history(self):
        for row in (terminal(run_attempt=2),terminal(head_sha=CURRENT),terminal(conclusion='failure'),
                    terminal(event='push'),terminal(event='schedule')):
            self.assertEqual(self.replay(terminal(), latest=page(row))[1], 2)
        report, code, _ = self.replay(terminal(run_attempt=2,status='queued',conclusion=None))
        self.assertEqual(code, 2)
        self.assertEqual(report['writers_seen'][0]['run_attempt'], 2)
        self.assertEqual(self.replay(terminal(),after=OLD)[1], 2)

    def test_conflicting_active_sightings_keep_original_identity(self):
        for extra in (dict(head_sha=CURRENT),dict(event='schedule'),dict(event='push')):
            first = terminal(status='pending',conclusion=None)
            later = dict(first, status='in_progress', **extra)
            report, code = snapshot({'pending':page(first),'in_progress':page(later,run(id=3))})
            self.assertEqual(code, 2)
            self.assertEqual([item['id'] for item in report['writers_seen']], [ID,3])
            self.assertEqual(report['writers_seen'][0]['head_sha'], OLD)
            self.assertEqual(report['writers_seen'][0]['event'], 'workflow_run')

    def test_failed_lookup_does_not_hide_other_followed_run(self):
        calls = []
        def get(path):
            calls.append(path)
            if path == check.MAIN:
                return {'ref':'refs/heads/main','object':{'type':'commit','sha':CURRENT}}
            if path == f'actions/runs/{ID}':
                raise subprocess.TimeoutExpired('private',12)
            if path == f'actions/runs/{ID+1}':
                return terminal(id=ID+1)
            return page()
        report, code = check.observe(CURRENT, get, follow=(PRIOR, (ID+1,1,OLD,'workflow_run')))
        self.assertEqual(code, 2)
        self.assertNotIn('private', str(report))
        self.assertEqual([item['id'] for item in report['followed']], [ID+1])
        self.assertEqual(len(calls), 10)
        self.assertEqual(calls[-1], check.MAIN)

    def test_invalid_tracking_is_rejected_before_reading(self):
        for bad in ((True,1,OLD,'workflow_run'),(ID,0,OLD,'workflow_run'),(ID,1,'private','schedule'),
                    (ID,1,OLD,'pull_request'),(ID,2,OLD,'workflow_run')):
            with self.assertRaises(ValueError):
                check.observe(CURRENT, lambda _:self.fail('unexpected read'), follow=(PRIOR,bad))


PARENT = (49034044481, 1, 'a'*40)


def observer(**fields):
    return run(**dict(dict(id=PARENT[0], event='push', head_sha=PARENT[2],
                           workflow_id=441222060, path='.github/workflows/price-native-observer-2115.yml',
                           name='Read TOP500 native receipt for PRICE',
                           head_branch='ops/price-hook-reviewed-pass-20261117',
                           head_repository={'full_name':check.REPO}, actor={'login':'pyatkoff'},
                           triggering_actor={'login':'pyatkoff'}), **fields))


class ObserverCheck(unittest.TestCase):
    def replay(self, details, *, follow=(), observers=(PARENT,), pages=None, after=CURRENT):
        calls = []
        heads = iter((CURRENT, after))

        def get(path):
            calls.append(path)
            if path == check.MAIN:
                return {'ref':'refs/heads/main', 'object':{'type':'commit','sha':next(heads)}}
            if path.startswith('actions/runs/'):
                item = details[int(path.rsplit('/', 1)[1])]
                if isinstance(item, Exception):
                    raise item
                return item
            return (pages or {}).get(path.partition('&status=')[2] or 'latest', page())

        report, code = check.observe(CURRENT, get, follow=follow, observers=observers)
        self.assertEqual(calls[-1], check.MAIN)
        self.assertNotIn('private', str(report))
        return report, code, calls

    def test_observer_is_not_a_writer_and_does_not_hide_one(self):
        rid = PARENT[0]
        for pages in ({}, {'queued':page(run(status='queued'))}):
            report, code, calls = self.replay({rid:observer()}, observers=(PARENT,PARENT), pages=pages)
            self.assertEqual(code, 1 if pages else 0)
            self.assertEqual(len(report['writers_seen']), int(bool(pages)))
            self.assertEqual(report['observers'][0]['state'], 'active_at_read')
            self.assertEqual(len(calls), 9)
            self.assertEqual(calls[-2], f'actions/runs/{rid}')

    def test_success_still_needs_handoff_even_with_other_collect_runs(self):
        done = observer(status='completed',conclusion='success')
        for latest in (page(), page(terminal()), crowded()):
            report, code, calls = self.replay({PARENT[0]:done, ID:terminal()}, follow=(PRIOR,),
                                              pages={'latest':latest})
            self.assertEqual(code, 2)
            self.assertEqual(report['observers'][0]['state'], 'handoff_unverified')
            self.assertEqual(report['followed'][0]['conclusion'], 'success')
            self.assertEqual(calls[-3:-1], [f'actions/runs/{ID}',f'actions/runs/{PARENT[0]}'])
        report, code, _ = self.replay({PARENT[0]:done}, pages={'queued':page(run(status='queued'))})
        self.assertEqual(code, 2)
        self.assertEqual(report['writers_seen'][0]['status'], 'queued')

    def test_missing_changed_and_unsuccessful_observer_keep_requested_identity(self):
        rid, attempt, sha = PARENT
        for item in (None,{},subprocess.TimeoutExpired('private',12),observer(id=rid+1),
                     observer(head_sha=OLD),observer(run_attempt=2),observer(run_attempt=True),
                     observer(workflow_id=346454799),observer(path='private'),observer(name='private'),
                     observer(head_branch='private'),observer(event='pull_request'),observer(actor=None),
                     observer(triggering_actor={'login':'private'}),observer(head_repository=None),
                     observer(repository={'full_name':'private'}),observer(status='completed'),
                     observer(conclusion='success'),observer(status='completed',conclusion='failure')):
            with self.subTest(item=item):
                report, code, _ = self.replay({rid:item})
                self.assertEqual(code, 2)
                result, = report['observers']
                self.assertEqual((result['id'],result['run_attempt'],result['head_sha']), PARENT)
                self.assertTrue(report['problems'])

    def test_missing_parent_keeps_other_parent_writer_and_final_base_check(self):
        rid = PARENT[0]
        report, code, calls = self.replay({rid:None, rid+1:observer(id=rid+1,head_sha=OLD), ID:terminal()},
            observers=(PARENT, (rid+1,1,OLD)), follow=(PRIOR,), after=MERGE)
        self.assertEqual(code, 2)
        self.assertEqual([p['state'] for p in report['observers']], ['unknown','active_at_read'])
        self.assertEqual(report['followed'][0]['id'],ID)
        self.assertEqual(report['problems'], [f'observer_{rid}_unknown','after_main_differs'])
        self.assertEqual(len(calls), 11)

    def test_same_run_id_on_collect_page_is_contradictory(self):
        rid = PARENT[0]
        report, code, _ = self.replay({rid:observer()}, pages={'latest':page(run(id=rid,event='push'))})
        self.assertEqual(code, 2)
        self.assertEqual(report['observers'][0]['state'], 'changed')

    def test_conflicting_or_invalid_observer_rejected_before_reads(self):
        for bad in ((True,1,OLD),(ID,1,OLD),(ID+1,True,OLD),(ID+1,2,OLD),(ID+2,1,'private'),
                    (PARENT[0],1,OLD)):
            with self.assertRaises(ValueError):
                check.observe(CURRENT, lambda _:self.fail('unexpected read'), follow=(PRIOR,),
                              observers=(PARENT,bad))


if __name__=='__main__':
    unittest.main()
