"""Admission, guarded writes, and rollback for the single #5423 public asset."""
import base64
from copy import deepcopy
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_anex_5423 as release

CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-01T14:00:00Z'
COMMAND = f'{release.APPLY_COMMAND} {CONTROL} {release.OFFER}'
EVENT = {
    'repository': {'full_name': release.root.REPO}, 'action': 'created',
    'issue': {'number': release.AGE_RECOVERY_ISSUE},
    'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                'user': {'id': 226193297}, 'author_association': 'OWNER'},
}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


class Admission(unittest.TestCase):
    def test_scoped_install_and_rollback(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        event = deepcopy(EVENT)
        command = f'{release.UNDO_COMMAND} {CONTROL} 999 {release.INVERSE}'
        event['comment']['body'] = command
        self.assertEqual(release.identity(event, ENV), (IDENT, 999, command))
        self.assertEqual(tuple(release.AFTER), ('visual-search/app.js',))
        self.assertNotIn(release.APP, release.GUARDS)
        self.assertIn('visual-search/styles.css', release.GUARDS)
        self.assertEqual(release.BEFORE[release.APP], release.predecessor.AFTER[release.APP])

    def test_reject_out_of_scope_commands(self):
        for part, key, wrong in [('issue', 'number', 5354), ('comment', 'user', {'id': 1}),
                                 ('comment', 'author_association', 'MEMBER'), ('comment', 'updated_at', 'edited'),
                                 ('comment', 'body', COMMAND+' styles.css'), ('comment', 'body', COMMAND+'\n')]:
            event = deepcopy(EVENT)
            event[part][key] = wrong
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ATTEMPT': '2'})
        event = deepcopy(EVENT)
        event['comment']['body'] = f'{release.UNDO_COMMAND} {CONTROL} {release.PREDECESSOR_RUN} {release.INVERSE}'
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)

    def test_candidate_must_be_the_merged_5423(self):
        pr = {
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1'},
            'merged': True, 'merge_commit_sha': release.RELEASE,
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL}, {'head': {'sha': CONTROL}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5423')


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        def row(raw):
            return {'state': 'present', 'mode': '0644', 'size': len(raw), 'sha256': release.root.sha(raw)}

        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.public = home / 'public'
        self.backup = home / 'private'
        self.backup.mkdir(mode=0o700)
        self.guard = 'visual-search/styles.css'
        self.app = self.public / release.APP
        self.css = self.public / self.guard
        self.app.parent.mkdir(parents=True)
        self.app.write_bytes(b'old app')
        self.css.write_bytes(b'old styles')
        self.app.chmod(0o644)
        self.css.chmod(0o644)
        self.inode = self.app.stat().st_ino
        data = patch.multiple(release, BEFORE={release.APP: row(b'old app'), self.guard: row(b'old styles')},
                              AFTER={release.APP: row(b'new app')}, GUARDS=(self.guard,))
        data.start()
        self.addCleanup(data.stop)

    def execute(self, accepted=None, fail=False):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else {release.APP: base64.b64encode(b'new app').decode()}
        scope = {}
        exec(compile(release.remote_program(ident, payload, accepted).rsplit('\nhome = ', 1)[0],
                     '<public-asset-transaction>', 'exec'), scope)
        if fail:
            checked_pair = scope['checked_pair']
            def fail_after_first(*args):
                checked_pair(*args)
                scope['checked_pair'] = checked_pair
                raise OSError('simulated failed completion after the exchange')
            scope['checked_pair'] = fail_after_first
        return scope['transaction'](str(self.public), str(self.backup))

    def test_install_and_exact_rollback(self):
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        self.assertTrue(result['snapshot_verified'] and result['restore_drill_verified'])
        self.assertEqual(result['changed'], [release.APP])
        self.assertEqual(self.app.read_bytes(), b'new app')
        self.assertEqual(self.css.read_bytes(), b'old styles')
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        self.assertEqual(self.execute(result)['status'], 'restored_verified')
        self.assertEqual(self.app.stat().st_ino, self.inode)
        self.assertEqual(self.app.read_bytes(), b'old app')

    def test_guard_drift_refuses_to_write(self):
        self.css.write_bytes(b'new owner update')
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        self.assertEqual(self.app.stat().st_ino, self.inode)
        self.assertEqual(list(self.backup.iterdir()), [])

    def test_failed_install_restores_original(self):
        result = self.execute(fail=True)
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['restored'], [release.APP])
        self.assertEqual(self.app.stat().st_ino, self.inode)
        self.assertEqual(self.app.read_bytes(), b'old app')
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')


if __name__ == '__main__':
    unittest.main()
