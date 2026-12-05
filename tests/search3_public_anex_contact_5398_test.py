"""Admission, guard drift and exact rollback for the two contact assets."""

import base64
from copy import deepcopy
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_anex_contact_5398 as release

CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-06T00:00:00Z'
COMMAND = f'{release.APPLY_COMMAND} {CONTROL} {release.OFFER}'
EVENT = {
    'repository': {'full_name': release.root.REPO}, 'action': 'created',
    'issue': {'number': release.AGE_RECOVERY_ISSUE},
    'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                'user': {'id': 226193297}, 'author_association': 'OWNER'},
}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


def pin(data):
    return {'state': 'present', 'mode': '0644', 'size': len(data), 'sha256': release.root.sha(data)}


class Admission(unittest.TestCase):
    def test_scoped_install_and_rollback(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        event = deepcopy(EVENT)
        rollback = f'{release.UNDO_COMMAND} {CONTROL} 999 {release.INVERSE}'
        event['comment']['body'] = rollback
        self.assertEqual(release.identity(event, ENV), (IDENT, 999, rollback))
        self.assertEqual(list(release.AFTER), [release.DATA, release.CONTEXT])
        self.assertTrue(set(release.AFTER).isdisjoint(release.GUARDS))
        self.assertIn('visual-search/styles.css', release.GUARDS)
        self.assertIn('visual-search/app.js', release.GUARDS)
        self.assertEqual(release.BEFORE['visual-search/app.js'], release.predecessor.AFTER['visual-search/app.js'])

    def test_reject_out_of_scope_commands(self):
        changes = [('issue', 'number', 5354), ('comment', 'user', {'id': 1}),
                   ('comment', 'author_association', 'MEMBER'), ('comment', 'updated_at', 'edited'),
                   ('comment', 'body', COMMAND + ' visual-search/app.js'), ('comment', 'body', COMMAND + '\n'),
                   ('comment', 'body', f'/update-search3-anex-contact-5398 {CONTROL} public-search3-anex-contact-5398-v1'),
                   ('comment', 'body', f'{release.predecessor.APPLY_COMMAND} {CONTROL} {release.predecessor.OFFER}')]
        for section, key, wrong in changes:
            event = deepcopy(EVENT)
            event[section][key] = wrong
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ATTEMPT': '2'})
        event = deepcopy(EVENT)
        event['comment']['body'] = f'{release.UNDO_COMMAND} {CONTROL} {release.PREDECESSOR_RUN} {release.INVERSE}'
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)

    def test_candidate_rejects_an_unmerged_or_different_pr(self):
        pr = {
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1'},
            'merged': True, 'merge_commit_sha': release.RELEASE,
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL}, {'head': {'sha': CONTROL}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5398')

    def test_both_payload_hashes_are_required(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            payload = root / 'search3-public-anex-contact-5398-build' / 'payload'
            payload.mkdir(parents=True)
            files = {release.DATA: b'data', release.CONTEXT: b'context'}
            for name, data in files.items():
                (payload / Path(name).name).write_bytes(data)
            with patch.object(release, 'AFTER', {name: pin(data) for name, data in files.items()}):
                result = release.checked_payload(root)
                self.assertEqual({name: base64.b64decode(value) for name, value in result.items()}, files)
                (payload / Path(release.CONTEXT).name).write_bytes(b'changed')
                with self.assertRaisesRegex(RuntimeError, 'candidate_payload'):
                    release.checked_payload(root)

    def test_runner_checks_main_twice_and_accepts_only_the_two_file_receipt(self):
        def fixture_checkpoint(work, evidence):
            (work / 'evidence.json').write_text(json.dumps(evidence), encoding='utf-8')

        checkpoint = release.root.home_finish_checkpoint if sys.platform == 'linux' else fixture_checkpoint
        result = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': [release.DATA, release.CONTEXT], 'restored': [],
                  'snapshot_verified': True, 'restore_drill_verified': True, 'supplier_calls': 0, 'real_leads': 0}
        with tempfile.TemporaryDirectory() as work:
            event = Path(work) / 'event.json'
            event.write_text(json.dumps(EVENT), encoding='utf-8')
            env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event), 'PREVIEW_HOST': 'fixture.invalid',
                   'PREVIEW_USER': 'fixture', 'PREVIEW_KEY': '-----BEGIN FIXTURE-----'}
            transport_responses = [b'fixture-host-key', json.dumps(result).encode()]
            with (patch.dict(os.environ, env),
                  patch.object(release, 'check_main', autospec=True) as main,
                  patch.object(release.previous, 'check_journal', autospec=True) as journal,
                  patch.object(release, 'check_reviewed_control', autospec=True) as control,
                  patch.object(release, 'check_candidate', autospec=True) as candidate,
                  patch.object(release.predecessor, 'original_install', autospec=True) as predecessor,
                  patch.object(release, 'checked_payload', return_value={}),
                  patch.object(release.root, 'home_finish_checkpoint', side_effect=checkpoint),
                  patch.object(release.root.carrier, 'run', side_effect=transport_responses) as transport):
                release.run()
            self.assertEqual(main.call_args_list, [call(CONTROL), call(CONTROL)])
            self.assertEqual(journal.call_args_list, [call(IDENT, COMMAND), call(IDENT, COMMAND)])
            control.assert_called_once_with(CONTROL)
            candidate.assert_called_once_with()
            predecessor.assert_called_once_with(release.PREDECESSOR_RUN)
            self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
            evidence = Path(work) / 'search3-public-anex-contact-5398' / 'evidence.json'
            self.assertEqual(json.loads(evidence.read_text(encoding='utf-8'))['remote'], result)


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.public = home / 'public'
        self.backup = home / 'private'
        self.backup.mkdir(mode=0o700)
        self.guard = 'visual-search/app.js'
        self.old = {release.DATA: b'old data', release.CONTEXT: b'old context', self.guard: b'public app'}
        self.new = {release.DATA: b'new data', release.CONTEXT: b'new context'}
        for name, data in self.old.items():
            file = self.public / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(0o644)
        self.inodes = {name: (self.public / name).stat().st_ino for name in self.old}
        policy = patch.multiple(release, BEFORE={name: pin(data) for name, data in self.old.items()},
                                AFTER={name: pin(data) for name, data in self.new.items()}, GUARDS=(self.guard,))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail=False):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else {name: base64.b64encode(data).decode() for name, data in self.new.items()}
        scope = {}
        exec(compile(release.remote_program(ident, payload, accepted).rsplit('\nhome = ', 1)[0],
                     '<public-contact-transaction>', 'exec'), scope)
        if fail:
            checked_pair = scope['checked_pair']

            def fail_after_first(*args):
                checked_pair(*args)
                scope['checked_pair'] = checked_pair
                raise OSError('simulated failure after first exchange')

            scope['checked_pair'] = fail_after_first
        return scope['transaction'](str(self.public), str(self.backup))

    def assert_original(self):
        for name, data in self.old.items():
            file = self.public / name
            self.assertEqual(file.read_bytes(), data)
            self.assertEqual(file.stat().st_ino, self.inodes[name])

    def test_install_and_exact_rollback(self):
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        self.assertTrue(result['snapshot_verified'] and result['restore_drill_verified'])
        self.assertEqual(result['changed'], list(self.new))
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), data)
        self.assertEqual((self.public / self.guard).stat().st_ino, self.inodes[self.guard])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assert_original()

    def test_guard_drift_refuses_to_write(self):
        (self.public / self.guard).write_bytes(b'new owner update')
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        self.assertEqual(list(self.backup.iterdir()), [])
        for name in self.new:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])

    def test_failed_install_restores_first_file_and_leaves_second(self):
        result = self.execute(fail=True)
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['restored'], [release.DATA])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')


if __name__ == '__main__':
    unittest.main()
