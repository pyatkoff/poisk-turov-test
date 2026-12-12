"""Offline replay of POISK main changes during PRICE. No API or publication."""
from pathlib import Path
import subprocess
import sys
import unittest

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


if __name__=='__main__':
    unittest.main()
