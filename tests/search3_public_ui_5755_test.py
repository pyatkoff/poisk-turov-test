"""Offline admission, mixed publication and recovery for the Search3 UI."""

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
import search3_public_ui_5755 as release

PATHS = {
    'home-hero-v1-1100.avif',
    'home-hero-v1-680.avif',
    'home-hero-v1-680.jpg',
    'visual-search/assets/inter-form-v1.woff2',
    'visual-search/assets/inter-home-ru-v1.woff2',
    'visual-search/assets/inter-home-v1.woff2',
    'visual-search/entry-app-v1.js',
    'visual-search/entry-styles-v1.css',
    'visual-search/home-data-v1.js',
    'visual-search/home-form-v1.css',
    'visual-search/home-form-v1.js',
    'visual-search/home-mobile-v1.css',
    'visual-search/initial-form-v1.css',
    'visual-search/public-app-v1.js',
    'visual-search/public-contact-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/result-styles-v1.js',
    'visual-search/result-view-v1.js',
    'visual-search/tour-view-v1.js',
    'prototype-search/calendar-exact-hotel-v1.js',
    'prototype-search/data.js',
    'prototype-search/hotel-popularity-v1.js',
    'prototype-search/lead.js',
    'prototype-search/messenger-context-v1.js',
    'prototype-search/messenger-flow-v1.js',
    'prototype-search/search-lifecycle-v1.js',
    'prototype-search/source-receipt-v1.js',
    'search3-canonical-profiles-v1.js',
    'search3-local-db-provider-v1.js',
    'visual-search/filter-panel-v1.js',
    'visual-search/flight-picker-ui-v1.js',
    'visual-search/flight-picker-v18.js',
    'visual-search/hotel-details-v1.js',
    'visual-search/lead-runtime-v1.js',
    'visual-search/mobile-controls-v1.css',
    'visual-search/offer-list-v1.js',
    'visual-search/styles.css',
    'visual-search/live-bridge.js',
    'visual-search/public-analytics-v1.js',
    'visual-search/public-bootstrap-v1.js',
    'visual-search/public-config-v1.js',
    'visual-search/public-url-v1.js',
    'visual-search/app.js',
    'visual-search/entry-v1.php',
    'poisk-turov/index.php',
    'home-v1.php',
}
CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-28T00:00:00Z'
COMMAND = f'/update-search3-ui-5755 {CONTROL} public-search3-ui-5755-v1'
ROLLBACK = f'/rollback-search3-ui-5755 {CONTROL} 999 public-search3-ui-5755-v1-rollback'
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
        self.assertEqual(release.SOURCE, '7fd13ea601ccf16d1de6fb287a847a98ec857bdb')
        self.assertEqual(release.TREE, '98c9b5d37eb4659ce941d1cb769a7eeae45710a1')
        self.assertEqual(release.RELEASE, '6d0e17d412e48fc676daba581973c55a1520cc3a')
        self.assertEqual(release.PREDECESSOR_RUN, 52379981118)
        self.assertEqual(list(release.AFTER)[-3:], ['visual-search/entry-v1.php', 'poisk-turov/index.php', 'home-v1.php'])
        self.assertEqual(set(release.AFTER), PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertTrue(set(release.BEFORE) - PATHS <= set(release.GUARDS))
        for name in PATHS:
            self.assertNotEqual(release.BEFORE[name].get('sha256'), release.AFTER[name]['sha256'])
        for name, metadata in {**release.predecessor.BEFORE, **release.predecessor.AFTER}.items():
            self.assertEqual(release.BEFORE[name], metadata)
        self.assertEqual(sum(row == {'state': 'absent'} for row in release.BEFORE.values()), 19)
        for name in ('site-header-v2.css', 'home-hero-v1.jpg', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js', 'lead-search-context.js', 'analytics-config.php'):
            self.assertIn(name, release.GUARDS)
        self.assertFalse(any(name.startswith('data/') for name in PATHS))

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
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5755}),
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
            'number': 5755, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5755')

    def test_artifact_accepts_only_the_checked_files(self):
        files = {name: ('sample ' + name).encode() for name in release.AFTER}
        policy = {name: pin(data) for name, data in files.items()}

        def check(entries, wrong_pin=None):
            content = io.BytesIO()
            with tarfile.open(fileobj=content, mode='w:gz') as archive:
                for name, data in entries:
                    entry = tarfile.TarInfo('payload/' + name)
                    entry.mode, entry.size = 0o644, len(data)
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
        for wrong in (entries[:-1], entries + [entries[0]]):
            with self.subTest(count=len(wrong)), self.assertRaises(RuntimeError):
                check(wrong)
        for key in ('ARCHIVE', 'TAR_SHA256'):
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check(entries, key)

    def test_runner_requires_full_receipt(self):
        for changed in (list(release.AFTER), list(release.AFTER)[:-1]):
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
                    if len(changed) == len(PATHS):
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
                folder = Path(work) / 'search3-public-ui-5755'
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
        self.old = {name: ('old ' + name).encode() for name in release.AFTER}
        self.old[self.guard] = b'unchanged analytics'
        self.new = {name: ('new ' + name).encode() for name in release.AFTER}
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
            for copy in ('snapshot', 'drill'):
                self.assertEqual((private / copy / str(index)).read_bytes(), self.old[name])
        self.assertEqual((self.public / self.guard).stat().st_ino, self.inodes[self.guard])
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

    def test_failed_install_restores_only_exchanged_files_in_reverse(self):
        changed = list(self.new)[:5]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_rollback_rejects_an_intervening_edit(self):
        installed = self.execute()
        path = list(self.new)[5]
        (self.public / path).write_bytes(b'new owner update')
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), b'new owner update' if name == path else data)

    def absent_fixture(self):
        names = tuple(self.new)
        # Interleave two additions with replacements to cover both directions.
        for name in (names[0], names[3]):
            (self.public / name).unlink()
            self.old.pop(name)
            release.BEFORE[name] = {'state': 'absent'}
        return names[0], names[3]

    def test_mixed_install_and_inverse_restore_absence(self):
        additions = self.absent_fixture()
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        self.assertEqual(installed['changed'], list(self.new))
        private = self.backup / release.OFFER
        manifest = json.loads((private / 'snapshot/manifest.json').read_bytes())
        for name in additions:
            self.assertEqual(manifest['baseline'][name], [{'state': 'absent'}, None])
            self.assertEqual((self.public / name).read_bytes(), self.new[name])
        restored = self.execute(installed)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assertEqual(restored['changed'], list(reversed(self.new)))
        self.assert_original()
        for name in additions:
            self.assertFalse(os.path.lexists(self.public / name))
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_mixed_failure_after_addition_restores_absence(self):
        additions = self.absent_fixture()
        failed = self.execute(fail_at=additions[-1])
        self.assertEqual(failed['status'], 'automatically_restored_no_replay')
        self.assertEqual(failed['changed'], list(self.new)[:4])
        self.assertEqual(failed['restored'], failed['changed'][::-1])
        self.assert_original()
        for name in additions:
            self.assertFalse(os.path.lexists(self.public / name))

    def test_mixed_failure_during_inverse_restores_install(self):
        additions = self.absent_fixture()
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        inodes = {p: (self.public / p).stat().st_ino for p in self.new}
        failed = self.execute(installed, fail_at=additions[-1])
        self.assertEqual(failed['status'], 'automatically_restored_no_replay')
        self.assertEqual(failed['restored'], failed['changed'][::-1])
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), data)
            self.assertEqual((self.public / name).stat().st_ino, inodes[name])

    def test_mixed_foreign_file_blocks_addition_and_rollback(self):
        name = self.absent_fixture()[0]
        foreign = self.public / name
        foreign.write_bytes(b'owner copy')
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        self.assertFalse(list(self.backup.iterdir()))
        self.assertEqual(foreign.read_bytes(), b'owner copy')
        foreign.unlink()
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        clone = self.public / 'owner-copy'
        clone.write_bytes(self.new[name])
        clone.chmod(0o644)
        inode = clone.stat().st_ino
        clone.replace(foreign)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        self.assertEqual(foreign.stat().st_ino, inode)


if __name__ == '__main__':
    unittest.main()
