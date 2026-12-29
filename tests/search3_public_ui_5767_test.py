"""Offline admission, ordered publication and recovery for the Search3 UI."""

import base64
from copy import deepcopy
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
import zipfile
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_ui_5767 as release

EXPECTED = {
    'visual-search/result-view-v2.js': (143167, '1dcb73ec51d7761bd1301a01b702b66a22891fe8adfa70850fa83c4b3270245c'),
    'visual-search/tour-view-v2.js': (114060, '5707d501a0a277eaf9d547adf8f9d9e44dd6d82e0ccd9d4a99013e258a60f6e7'),
    'visual-search/public-contact-v1.js': (551, '02aa1703f95b4ec3cd887bfb53a464f4e294919b4a51d0f8099133b285884101'),
    'visual-search/public-data-v1.js': (115755, 'bc53baf9ed0b4b5af03af6b1df02d7a8a1eecaf5a8db8c7122f757f91ffff56b'),
    'visual-search/home-data-v1.js': (23956, 'a81f9a5157fcfa90c3e74c63a403ea25909e4342a0fb308d010fecca35f1e97b'),
    'prototype-search/data.js': (142460, 'fbdf2b80c3cf15faa6be814014847e111baa60efc0137aea7bece1f130b46f2e'),
    'visual-search/public-config-v1.js': (9278, '4879c589eea56eed197e645f192a65fc77bb6d1b26da3bc6857c5337969b12f1'),
    'visual-search/public-app-v1.js': (273942, 'e159348470b90a0d83b16fd03624e420669d9ae077b287210caf3a9c1a2b3541'),
    'visual-search/result-styles-v1.js': (212605, 'd548fb83ce30481ea878f042748232fa97ed7c92bbba79c274a56265182c9130'),
    'visual-search/entry-app-v1.js': (158978, 'd6d34f8e34eba07a2b65954f1ec3d3cf82c7988103907a26cc7731f5569e06cf'),
    'visual-search/entry-styles-v1.css': (76542, '4ae174bd2c54eb17bb87c1908906050845e02964e5e3a7d3d8541132a097fa8b'),
    'visual-search/entry-v1.php': (51436, 'b87815cd847558602c9453df5d609b3d215e8079a31c90d459a554f8f6f477a2'),
}
PATHS = set(EXPECTED)
OLD_VIEWS = {'visual-search/result-view-v1.js', 'visual-search/tour-view-v1.js'}
NEW_VIEWS = {'visual-search/result-view-v2.js', 'visual-search/tour-view-v2.js'}
ABSENT = {'state': 'absent'}
CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-28T00:00:00Z'
COMMAND = f'/update-search3-ui-5767 {CONTROL} public-search3-ui-5767-v1'
ROLLBACK = f'/rollback-search3-ui-5767 {CONTROL} 999 public-search3-ui-5767-v1-rollback'
EVENT = {
    'repository': {'full_name': release.root.REPO}, 'action': 'created',
    'issue': {'number': 1646},
    'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                'user': {'id': 226193297}, 'author_association': 'OWNER'},
}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


def pin(data):
    return {'state': 'present', 'mode': '0644', 'size': len(data), 'sha256': release.root.sha(data)}


def encoded(files):
    return {path: base64.b64encode(data).decode('ascii') for path, data in files.items()}


class Admission(unittest.TestCase):
    def test_exact_commands_source_and_write_set(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        event = deepcopy(EVENT)
        event['comment']['body'] = ROLLBACK
        self.assertEqual(release.identity(event, ENV), (IDENT, 999, ROLLBACK))
        self.assertEqual(release.SOURCE, '4bb3a1cd2a610cd8e75abf65fc93e2f93fba4c06')
        self.assertEqual(release.TREE, 'c51d2b1e91e1712907fe753b3f924587bc977544')
        self.assertEqual(release.RELEASE, '44f24167878bdff81856ca42ca12c7e5fcca8aca')
        self.assertEqual(release.BASE, 'a0d78a3a24e29472e4eb3830e5bde5d4fdc354ed')
        self.assertEqual(release.BUILD, 52631913283)
        self.assertEqual(release.BROWSER, 52631913136)
        self.assertEqual(release.ARTIFACT, 18192231105)
        self.assertEqual(release.ARCHIVE, 'd955fa27e1de37ade0307cfeb6ddbdbe942ee4bd646abff15eefd536563c1252')
        self.assertEqual(release.TAR_SHA256, 'a742a648bdd22af029ed711d351474eef66b83ce167d417131cd3f49d39bd878')
        self.assertEqual(release.PREDECESSOR_RUN, 52626658186)
        prior = release.predecessor
        self.assertEqual(prior.RELEASE, release.BASE)
        baseline = {**prior.BEFORE, **prior.AFTER}
        self.assertEqual(len(baseline), 47)
        self.assertTrue(NEW_VIEWS.isdisjoint(baseline))
        self.assertEqual(release.BEFORE, {**baseline, **dict.fromkeys(NEW_VIEWS, ABSENT)})
        self.assertEqual({name for name, row in release.BEFORE.items() if row == ABSENT}, NEW_VIEWS)
        self.assertEqual(set(tuple(release.AFTER)[:2]), NEW_VIEWS)
        self.assertEqual(list(release.AFTER)[-1], 'visual-search/entry-v1.php')
        self.assertTrue(OLD_VIEWS.issubset(release.GUARDS))
        self.assertTrue(OLD_VIEWS.isdisjoint(release.AFTER))
        for name in OLD_VIEWS:
            self.assertEqual(release.BEFORE[name]['state'], 'present')
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        for name, (size, sha) in EXPECTED.items():
            self.assertRegex(name, r'^(?:(?:visual-search|prototype-search)/[a-zA-Z0-9][a-zA-Z0-9_-]*\.(?:js|css)'
                                   r'|visual-search/entry-v1\.php)\Z')
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            if name in NEW_VIEWS:
                self.assertEqual(release.BEFORE[name], ABSENT)
            else:
                self.assertEqual(release.BEFORE[name]['state'], 'present')
                self.assertNotEqual(release.BEFORE[name]['sha256'], sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('home-v1.php', 'poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_catalogue_projections_precede_their_owners(self):
        order = tuple(release.AFTER)
        self.assertEqual(len(order), 12)
        for dependency, owner in (
            ('visual-search/home-data-v1.js', 'prototype-search/data.js'),
            ('visual-search/public-data-v1.js', 'prototype-search/data.js'),
            ('visual-search/public-data-v1.js', 'visual-search/public-config-v1.js'),
            ('visual-search/public-contact-v1.js', 'visual-search/public-config-v1.js'),
        ):
            self.assertLess(order.index(dependency), order.index(owner))
        self.assertNotIn('visual-search/migration-manifest.json', release.AFTER)
        self.assertFalse(any(path.startswith('data/') for path in release.AFTER))

    def test_reject_older_commands_wrong_owner_and_replay(self):
        prior = release.predecessor
        for wrong in (COMMAND + ' visual-search/app.js', COMMAND + '\n',
                      COMMAND.replace(CONTROL, 'a' * 40),
                      f'{prior.APPLY_COMMAND} {CONTROL} {prior.OFFER}',
                      f'{prior.UNDO_COMMAND} {CONTROL} 999 {prior.INVERSE}',
                      ROLLBACK.replace('999', str(release.PREDECESSOR_RUN)),
                      ROLLBACK.replace('999', ENV['GITHUB_RUN_ID']), ROLLBACK + ' x'):
            event = deepcopy(EVENT)
            event['comment']['body'] = wrong
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5767}),
                                    ('comment', 'user', {'id': 1}), ('comment', 'author_association', 'MEMBER'),
                                    ('comment', 'updated_at', 'edited')]:
            event = deepcopy(EVENT)
            event[section][key] = wrong
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for key, wrong in [('GITHUB_RUN_ATTEMPT', '2'), ('GITHUB_REF', 'refs/heads/unreviewed'),
                           ('GITHUB_TRIGGERING_ACTOR', 'other')]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(EVENT, {**ENV, key: wrong})

    def test_reject_unmerged_or_replaced_candidate(self):
        pr = {
            'number': 5767, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5767')

    def test_receipt_requires_complete_ordered_install_and_owner(self):
        record = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': list(EXPECTED),
                  'snapshot_verified': True, 'restore_drill_verified': True}
        command = {**EVENT['comment'], 'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646'}
        for wrong in ({'changed': list(EXPECTED)[:-1]}, {'snapshot_verified': False},
                      {'restore_drill_verified': False}, {'source': release.predecessor.SOURCE},
                      {'operation': release.predecessor.OFFER}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[
                    {'head_sha': CONTROL}, command]) as api,
                  patch.object(release.previous, 'native_receipt', return_value='fixture') as meta,
                  patch.object(release.previous, 'evidence_from', return_value={
                      'status': 'installed_verified', 'remote': {**record, **wrong}})):
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'original_receipt'):
                        release.original_install(IDENT['run_id'])
                    api.assert_called_once_with('/actions/runs/1000')
                else:
                    self.assertEqual(release.original_install(IDENT['run_id']), record)
                    self.assertEqual(api.call_args_list, [call('/actions/runs/1000'), call('/issues/comments/100')])
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5767-1000-1')

    def test_artifact_accepts_only_the_checked_files(self):
        files = {name: ('sample ' + name).encode() for name in release.AFTER}
        policy = {name: pin(data) for name, data in files.items()}

        def check(entries, wrong_pin=None, mode=0o644):
            content = io.BytesIO()
            with tarfile.open(fileobj=content, mode='w:gz') as archive:
                for name, data in entries:
                    entry = tarfile.TarInfo('payload/' + name)
                    entry.mode, entry.size = mode, len(data)
                    archive.addfile(entry, io.BytesIO(data))
            container = io.BytesIO()
            with zipfile.ZipFile(container, 'w') as archive:
                archive.writestr('search3-whole-site-preview.tar.gz', content.getvalue())
            raw = container.getvalue()
            pins = dict(AFTER=policy, TAR_SHA256=release.root.sha(content.getvalue()),
                        ARCHIVE=release.root.sha(raw))
            if wrong_pin:
                pins[wrong_pin] = '0' * 64
            with patch.multiple(release, **pins):
                return release.checked_payload(raw)

        entries = list(files.items())
        self.assertEqual(check(entries + [('analytics-v4.js', b'not selected'),
                                          ('visual-search/public-build.json', b'preview only')]), encoded(files))
        for name in files:
            with self.subTest(changed=name), self.assertRaisesRegex(RuntimeError, 'candidate_payload'):
                check({**files, name: b'X' + files[name][1:]}.items())
        for name in OLD_VIEWS:
            with self.subTest(legacy=name), self.assertRaisesRegex(RuntimeError, 'legacy_view_payload'):
                check(entries + [(name, b'not part of this package')])
        for wrong_mode in (0o600, 0o755):
            with self.subTest(mode=wrong_mode), self.assertRaisesRegex(RuntimeError, 'candidate_member'):
                check(entries, mode=wrong_mode)
        for wrong in (entries[:-1], entries + [entries[0]]):
            with self.subTest(count=len(wrong)), self.assertRaises(RuntimeError):
                check(wrong)
        for key in ('ARCHIVE', 'TAR_SHA256'):
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check(entries, key)

    def test_runner_requires_full_receipt(self):
        examples = [list(release.AFTER), list(release.AFTER)[:-1]]
        if len(release.AFTER) > 1:
            examples.append(list(reversed(release.AFTER)))
        for changed in examples:
            with self.subTest(changed=len(changed)), tempfile.TemporaryDirectory() as work:
                event = Path(work) / 'event.json'
                event.write_text(json.dumps(EVENT), encoding='utf-8')
                env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event),
                       'PREVIEW_HOST': 'fixture.invalid', 'PREVIEW_USER': 'fixture',
                       'PREVIEW_KEY': '-----BEGIN FIXTURE-----'}
                result = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                          'status': 'installed_verified', 'changed': changed, 'restored': [],
                          'snapshot_verified': True, 'restore_drill_verified': True,
                          'supplier_calls': 0, 'real_leads': 0}
                responses = [b'fixture-host-key', json.dumps(result).encode()]
                with (patch.dict(os.environ, env),
                      patch.object(release, 'check_main', autospec=True) as main,
                      patch.object(release.previous, 'check_journal', autospec=True) as journal,
                      patch.object(release, 'check_reviewed_control', autospec=True) as control,
                      patch.object(release, 'check_candidate', return_value=encoded(
                          {name: b'fixture' for name in release.AFTER})) as candidate,
                      patch.object(release.predecessor, 'original_install', autospec=True) as predecessor,
                      patch.object(release.root.carrier, 'run', side_effect=responses) as transport):
                    if changed == list(EXPECTED):
                        release.run()
                    else:
                        with self.assertRaises(RuntimeError):
                            release.run()
                self.assertEqual(main.call_args_list, [call(CONTROL), call(CONTROL)])
                self.assertEqual(journal.call_args_list, [call(IDENT, COMMAND), call(IDENT, COMMAND)])
                control.assert_called_once_with(CONTROL)
                candidate.assert_called_once_with()
                predecessor.assert_called_once_with(release.PREDECESSOR_RUN)
                self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
                folder = Path(work) / 'search3-public-ui-5767'
                self.assertFalse((folder / 'key').exists())
                self.assertFalse((folder / 'known').exists())
                receipt = json.loads((folder / 'evidence.json').read_text(encoding='utf-8'))
                self.assertEqual(receipt['remote'], result)


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.public = home / 'public'
        self.backup = home / 'private'
        self.backup.mkdir(mode=0o700)
        self.guard = 'analytics-v4.js'
        self.old = {name: ('old ' + name).encode() for name in release.AFTER if name not in NEW_VIEWS}
        self.old.update({name: ('retained ' + name).encode() for name in OLD_VIEWS})
        self.old[self.guard] = b'unchanged analytics'
        self.new = {name: ('new ' + name).encode() for name in release.AFTER}
        for name, data in self.old.items():
            file = self.public / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(0o644)
        self.inodes = {name: (self.public / name).stat().st_ino for name in self.old}
        baseline = {name: pin(data) for name, data in self.old.items()}
        baseline.update(dict.fromkeys(NEW_VIEWS, ABSENT))
        policy = patch.multiple(release, BEFORE=baseline, AFTER={name: pin(data) for name, data in self.new.items()},
                                GUARDS=tuple(sorted(OLD_VIEWS | {self.guard})))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail_at=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else encoded(self.new)
        scope = {}
        program, sep, _ = release.remote_program(ident, payload, accepted).rpartition('\nhome = ')
        self.assertTrue(sep)
        exec(compile(program, '<public-ui-transaction>', 'exec'), scope)
        if fail_at:
            checked_pair = scope['checked_pair']

            def fail_once(*args):
                checked_pair(*args)
                if args[2] == fail_at:
                    scope['checked_pair'] = checked_pair
                    raise OSError('simulated failure after intermediate exchange')

            scope['checked_pair'] = fail_once
        return scope['transaction'](str(self.public), str(self.backup))

    def assert_original(self):
        for name in NEW_VIEWS:
            self.assertFalse(os.path.lexists(self.public / name))
        for name, data in self.old.items():
            file = self.public / name
            self.assertEqual(file.read_bytes(), data)
            self.assertEqual(file.stat().st_ino, self.inodes[name])
            self.assertEqual(file.stat().st_mode & 0o777, 0o644)

    def test_install_snapshot_drill_and_exact_rollback(self):
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        self.assertTrue(result['snapshot_verified'] and result['restore_drill_verified'])
        self.assertEqual(result['changed'], list(self.new))
        private = self.backup / release.OFFER
        self.assertEqual(release.root.sha((private / 'snapshot/manifest.json').read_bytes()), result['snapshot_sha256'])
        for index, (name, data) in enumerate(self.new.items()):
            self.assertEqual((self.public / name).read_bytes(), data)
            if name in NEW_VIEWS:
                manifest = json.loads((private / 'snapshot/manifest.json').read_bytes())
                self.assertEqual(manifest['baseline'][name], [ABSENT, None])
                self.assertFalse((private / 'snapshot' / str(index)).exists())
                continue
            for copy in ('snapshot', 'drill'):
                self.assertEqual((private / copy / str(index)).read_bytes(), self.old[name])
        for name in OLD_VIEWS | {self.guard}:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assert_original()

    def test_predecessor_and_guard_drift_refuse_before_write(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'new owner update')
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(list(self.backup.iterdir()))
                self.assertEqual(current.read_bytes(), b'new owner update')
                current.write_bytes(self.old[name])
                self.assert_original()

    def test_foreign_v2_never_overwritten_or_removed(self):
        for name in NEW_VIEWS:
            foreign = self.public / name
            foreign.write_bytes(self.new[name])
            foreign.chmod(0o644)
            inode = foreign.stat().st_ino
            self.assertEqual(self.execute()['status'], 'blocked_no_replay')
            self.assertFalse(list(self.backup.iterdir()))
            self.assertEqual(foreign.stat().st_ino, inode)
            self.assertEqual(foreign.read_bytes(), self.new[name])
            foreign.unlink()
        self.assert_original()
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        name = list(self.new)[0]
        self.assertIn(name, NEW_VIEWS)
        foreign = self.public / name
        clone = self.public / 'replacement'
        clone.write_bytes(self.new[name])
        clone.chmod(0o644)
        inode = clone.stat().st_ino
        clone.replace(foreign)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        self.assertEqual(foreign.stat().st_ino, inode)
        for key, data in self.new.items():
            self.assertEqual((self.public / key).read_bytes(), data)

    def test_interruption_after_creating_views_restores_both_absences(self):
        changed = list(self.new)[:2]
        self.assertEqual(set(changed), NEW_VIEWS)
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()

    def test_inverse_interrupted_after_removing_views_restores_both_versions(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        changed = list(reversed(self.new))
        self.assertEqual(set(changed[-2:]), NEW_VIEWS)
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), data)
            self.assertEqual((self.public / name).stat().st_ino, before[name])
        for name in OLD_VIEWS:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])

    def test_partial_install_preserves_the_original_set(self):
        changed = list(self.new)[:max(1, len(self.new) // 2)]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_failed_install_restores_the_original_set(self):
        changed = list(self.new)
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_rollback_rejects_an_intervening_edit(self):
        installed = self.execute()
        path = list(self.new)[len(self.new) // 2]
        (self.public / path).write_bytes(b'new owner update')
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), b'new owner update' if name == path else data)

    def test_failed_inverse_restores_installed_set(self):
        installed = self.execute()
        order = list(reversed(self.new))
        changed = order[:max(1, len(order) // 2)]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        outcome = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(outcome['status'], 'automatically_restored_no_replay')
        self.assertEqual(outcome['changed'], changed)
        self.assertEqual(outcome['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
            self.assertEqual(current.stat().st_mode & 0o777, 0o644)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')


if __name__ == '__main__':
    unittest.main()
