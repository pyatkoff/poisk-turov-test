"""Admission and real Linux file transaction fixtures for the fixed #5381 operation."""
from copy import deepcopy
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_age_recovery as release


CONTROL = 'b' * 40
ENV = {'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
       'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
       'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff', 'GITHUB_EVENT_NAME': 'issue_comment',
       'GITHUB_RUN_ATTEMPT': '1', 'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL}
TIME = '2026-11-30T09:14:27Z'
COMMAND = f'{release.APPLY_COMMAND} {CONTROL} {release.OFFER}'
EVENT = {'repository': {'full_name': release.root.REPO}, 'action': 'created',
         'issue': {'number': release.AGE_RECOVERY_ISSUE},
         'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                     'user': {'id': 226193297}, 'author_association': 'OWNER'}}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


class Admission(unittest.TestCase):
    def test_apply_and_bound_rollback_identity(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        rollback = deepcopy(EVENT)
        text = f'{release.UNDO_COMMAND} {CONTROL} 928 {release.INVERSE}'
        rollback['comment']['body'] = text
        self.assertEqual(release.identity(rollback, ENV), (IDENT, 928, text))

    def test_reject_wrong_journal_owner_attempt_or_edit(self):
        for group, key, value in (('issue', 'number', 5354), ('issue', 'pull_request', {'url': 'x'}),
                                  ('comment', 'user', {'id': 999}), ('comment', 'updated_at', 'edited'),
                                  ('comment', 'body', COMMAND+'\n'), ('comment', 'body', COMMAND+' app.js')):
            event = deepcopy(EVENT)
            event[group][key] = value
            with self.subTest(group=group, key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ATTEMPT': '2'})

    def test_release_never_accepts_caller_defined_paths(self):
        self.assertEqual(tuple(release.AFTER), ('visual-search/styles.css', 'visual-search/app.js'))
        self.assertEqual(set(release.BEFORE)-set(release.AFTER), {
            'poisk-turov/index.php','visual-search/entry-v1.php','visual-search/public-build.json','visual-search/live-bridge.js'})
        self.assertFalse(set(release.AFTER) & set(release.PUBLIC_GUARDS))


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        def row(data):
            return {'state': 'present', 'size': len(data), 'mode': '0644', 'sha256': release.root.sha(data)}
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.public = Path(self.work.name) / 'public'
        self.backup = Path(self.work.name) / 'private'
        self.public.mkdir()
        self.backup.mkdir(mode=0o700)
        self.target = tuple(release.AFTER)
        self.guard = 'poisk-turov/index.php'
        self.old = {name: ('previous '+name).encode() for name in (*self.target, self.guard)}
        self.new = {name: ('candidate '+name).encode() for name in self.target}
        for name, data in self.old.items():
            target = self.public / name
            target.parent.mkdir(exist_ok=True)
            target.write_bytes(data)
            target.chmod(0o644)
        self.original_inodes = {name: (self.public / name).stat().st_ino for name in self.target}
        settings = patch.multiple(release, BEFORE={path: row(data) for path, data in self.old.items()},
                                  AFTER={path: row(data) for path, data in self.new.items()}, PUBLIC_GUARDS=(self.guard,))
        settings.start()
        self.addCleanup(settings.stop)

    def run_transaction(self, accepted=None, failure=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        program = release.remote_program(ident, self.new if accepted is None else {}, accepted)
        scope = {}
        exec(compile(program.rsplit('\nhome = ', 1)[0], '<production-file-program>', 'exec'), scope)
        if failure is not None:
            exchange = scope['exchange']
            count = 0
            def fail_before_second(*args):
                nonlocal count
                count += 1
                if count == failure:
                    raise OSError('simulated second exchange failure')
                return exchange(*args)
            scope['exchange'] = fail_before_second
        return scope['transaction'](str(self.public), str(self.backup))

    def assert_original(self):
        for name, data in self.old.items():
            self.assertEqual((self.public / name).read_bytes(), data)
        for name, inode in self.original_inodes.items():
            self.assertEqual((self.public / name).stat().st_ino, inode)

    def test_install_and_rollback_restore_exact_original_inodes(self):
        installed = self.run_transaction()
        self.assertEqual(installed['status'], 'installed_verified')
        self.assertEqual(installed['changed'], list(self.target))
        self.assertTrue(installed['restore_drill_verified'])
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), data)
        restored = self.run_transaction(installed)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assert_original()

    def test_boundary_drift_leaves_every_target_unwritten(self):
        (self.public / self.guard).write_text('changed by independently owned deploy')
        result = self.run_transaction()
        self.assertEqual(result['status'], 'blocked_no_replay')
        self.assertEqual(list(self.backup.iterdir()), [])
        for name in self.target:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])

    def test_reversed_partial_write_uses_original_inode_and_cannot_replay(self):
        failed = self.run_transaction(failure=2)
        self.assertEqual(failed['status'], 'automatically_restored_no_replay')
        self.assertEqual(failed['changed'], failed['restored'])
        self.assert_original()
        repeat = self.run_transaction()
        self.assertEqual(repeat['status'], 'blocked_no_replay')
        self.assert_original()

    def test_manual_rollback_refuses_overwriting_a_later_change(self):
        installed = self.run_transaction()
        path = self.public / self.target[1]
        path.write_text('independent newer asset')
        self.assertEqual(self.run_transaction(installed)['status'], 'blocked_no_replay')
        self.assertEqual(path.read_text(), 'independent newer asset')
        self.assertEqual((self.public / self.target[0]).read_bytes(), self.new[self.target[0]])


if __name__ == '__main__':
    unittest.main()
