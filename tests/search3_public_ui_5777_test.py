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
import search3_public_ui_5777 as release

EXPECTED = {
    'visual-search/result-view-v3.js': (169364, 'f4ff8e49edf303fd12814c508d272bae0c57532bdc6a3037837a65d6a74331be'),
    'visual-search/tour-view-v3.js': (145343, 'fd0f6eea603726f69b24f3a148da7f6ae5bbfdb8548fa0448fb77f5b768584ea'),
    'visual-search/styles.css': (258724, 'c6048453e54e5c198429f1c4291ff0e1919f5cbf308ff0c1d27e4e3c4008547b'),
    'visual-search/initial-form-v1.css': (25270, '88f7b0384debf2cb7dff1f12f393cd3961467f985809e7d9a710deb7ab63b883'),
    'visual-search/home-mobile-v1.css': (1137, 'a2fccd77e44350b0522d7d6a206079dd40feed3482cf7b182d2476406ed78fc2'),
    'visual-search/home-form-v1.css': (63595, '622c147bc70025348b203cc8506e0ef5b31d1781a8f6b19c6e7f30462a09fe44'),
    'search3-canonical-profiles-v1.js': (13648, '4543891318125e43ebbea1e029caf3ef9d220a0c387ed206e117254bed3784da'),
    'visual-search/public-config-v1.js': (9672, '24110d4a9d21703f17cd062322262f312ad97907beef1caaa20d38d889fba25f'),
    'prototype-search/data.js': (143156, '837b328d39968587a0995e7166fa2b12cd792f2b59b31126affdf7bca058b70f'),
    'visual-search/app.js': (383149, 'ad62dcc0dd4bb5870b451576724591632f63558cb2011f1540851d1a12cb85a4'),
    'visual-search/public-contact-v1.js': (551, 'cc30642eaf79dd156d514575df8acb0bc905a74e717c155496be2ffc57c104c6'),
    'visual-search/home-form-v1.js': (94391, '4811daa5887c933e7d1a392426c761e63e159872b2e58d498a017e82f5187818'),
    'visual-search/home-data-v1.js': (24311, '0e2b7eddb93d7985edc48b353180841a3ff08c2cdc63582003de4addae5c7f2b'),
    'visual-search/public-data-v1.js': (86650, '33792ff7b97ff686cf5a0560b0188a10673c1733d75daa1b8022b99f4811a937'),
    'visual-search/public-app-v1.js': (275158, 'cb750297cc3672549e09558d2e66a227ca5e0a5c0a81e8fdfb9725cdf4bca2bc'),
    'visual-search/result-styles-v1.js': (212100, 'a62b37a7fe2adb05e56c75cd780c2f6c312c6d45f61f98c0ab92f3b305238fa3'),
    'visual-search/entry-styles-v1.css': (75860, '6bdc9bb671e918af5b76e47163abd91c4e3d9d0a9301b3a64969a30c2aba97f2'),
    'visual-search/entry-app-v1.js': (139632, 'f11cad32a362d0619ba047f98415859bc91740e012e9b54cbb0d06226ffca61f'),
    'home-v1.php': (12507, '70f187bce3bf631cc80e199c804423543563d2df459c8a89c2c09c203d10c0e1'),
    'visual-search/entry-v1.php': (57855, '29a78f03d26c51e9e0e30228740a2af936bb97a859160fb940823e7e51f86f0c'),
}
PATHS = set(EXPECTED)
OLD_VIEWS = {f'visual-search/{view}-view-v{version}.js'
             for view in ('result', 'tour') for version in (1, 2)}
NEW_VIEWS = {'visual-search/result-view-v3.js', 'visual-search/tour-view-v3.js'}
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
COMMAND = f'/update-search3-ui-5777 {CONTROL} public-search3-ui-5777-v1'
ROLLBACK = f'/rollback-search3-ui-5777 {CONTROL} 999 public-search3-ui-5777-v1-rollback'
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
        self.assertEqual(release.SOURCE, 'c1cfc57a101febf865eba3924d7fa597bfe4691b')
        self.assertEqual(release.TREE, '32124ec2df8d3d4a18d274ecd4f214fce271550f')
        self.assertEqual(release.BASE, '873c7327135ae4744c5fedc3fbfc58bc7eba7328')
        self.assertEqual(release.BUILD, 52746714597)
        self.assertEqual(release.BROWSER, 52746714599)
        self.assertEqual(release.ARTIFACT, 18240115956)
        self.assertEqual(release.ARCHIVE, '71bba01b7d999cc763139d25d3bd73648edf91568c11e8839889791d15019ccd')
        self.assertEqual(release.TAR_SHA256, '1bb05ab664551504dbfcc01787f04cbbe7a59cf9141807efbe54369ca7ae6243')
        self.assertEqual(release.RELEASE, 'e44737e86b9327d83b3f5997d9fc1177db09b35d')
        self.assertEqual(release.PREDECESSOR_RUN, 52650417795)
        self.assertEqual(release.CONTROL_PARENT, '7cbdb371ddf3de656285883eb5a0cc854179da65')
        prior = release.predecessor
        self.assertEqual(prior.__name__, 'search3_public_ui_5773')
        self.assertEqual(release.BASE, prior.RELEASE)
        release.check_distinct_release()
        self.assertEqual(len(release.BEFORE), 51)
        self.assertEqual(release.BEFORE, {**prior.BEFORE, **prior.AFTER, **dict.fromkeys(NEW_VIEWS, ABSENT)})
        self.assertEqual({name for name, row in release.BEFORE.items() if row['state'] == 'absent'}, NEW_VIEWS)
        self.assertTrue(OLD_VIEWS.issubset(release.GUARDS))
        self.assertTrue(OLD_VIEWS.isdisjoint(release.AFTER))
        self.assertEqual(set(list(release.AFTER)[:2]), NEW_VIEWS)
        self.assertEqual(len(PATHS), 20)
        self.assertFalse(any(name.startswith(('data/', '_preview/', 'hotel-media-v1/')) for name in PATHS))
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        for name, (size, sha) in EXPECTED.items():
            self.assertRegex(name, r'^(?:(?:visual-search|prototype-search)/[a-zA-Z0-9][a-zA-Z0-9_-]*\.(?:js|css)'
                                   r'|home-v1\.php|search3-canonical-profiles-v1\.js'
                                   r'|visual-search/entry-v1\.php)\Z')
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            if name in NEW_VIEWS:
                self.assertEqual(release.BEFORE[name], ABSENT)
                continue
            self.assertEqual(release.BEFORE[name]['state'], 'present')
            self.assertNotEqual(release.BEFORE[name]['sha256'], sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_selector_last_and_closed_scope(self):
        self.assertEqual(list(release.AFTER)[-2:], ['home-v1.php', 'visual-search/entry-v1.php'])
        for item in ('entry-app-v1.js', 'home-form-v1.js', 'public-data-v1.js', 'styles.css'):
            name = 'visual-search/' + item
            self.assertLess(release.AFTER[name]['size'], release.BEFORE[name]['size'])
        for name in ('_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
                     'data/hotel-search-v1.php', 'visual-search/public-analytics-v1.js'):
            self.assertIn(name, release.GUARDS)
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            for previous in (release.predecessor, release.predecessor.predecessor):
                with (self.subTest(key=key, previous=previous.__name__),
                      patch.object(release, key, getattr(previous, key)), self.assertRaises(RuntimeError)):
                    release.check_distinct_release()

    def test_review_requires_entire_control_chain(self):
        tree = {'parents': [{'sha': release.CONTROL_PARENT}, {'sha': CONTROL}]}
        required = ('search3-ui-5767-public-contracts', release.predecessor.predecessor.CONTRACT_JOB,
                    release.predecessor.CONTRACT_JOB, release.CONTRACT_JOB)
        for omit in (*required, None):
            checks = [{'id': i, 'name': name, 'head_sha': CONTROL, 'status': 'completed', 'conclusion': 'success',
                       'app': {'slug': 'github-actions'}}
                      for i, name in enumerate(required) if name != omit]
            with (self.subTest(omit=omit), patch.object(release, 'api', return_value=tree),
                  patch.object(release.root, 'pages', return_value=checks),
                  patch.object(release.predecessor.predecessor.predecessor, 'check_reviewed_control') as chain):
                if omit:
                    with self.assertRaises(RuntimeError):
                        release.check_reviewed_control(CONTROL)
                else:
                    release.check_reviewed_control(CONTROL)
                chain.assert_called_once_with(CONTROL)

    def test_reject_older_commands_wrong_owner_and_replay(self):
        prior = release.predecessor
        for wrong in (COMMAND + ' visual-search/app.js', COMMAND + '\n',
                      COMMAND.replace(CONTROL, 'a' * 40),
                      f'{prior.predecessor.APPLY_COMMAND} {CONTROL} {prior.predecessor.OFFER}',
                      f'{prior.predecessor.UNDO_COMMAND} {CONTROL} 999 {prior.predecessor.INVERSE}',
                      ROLLBACK.replace('999', str(prior.PREDECESSOR_RUN)),
                      f'{prior.APPLY_COMMAND} {CONTROL} {prior.OFFER}',
                      f'{prior.UNDO_COMMAND} {CONTROL} 999 {prior.INVERSE}',
                      f'/update-search3-ui-5767 {CONTROL} public-search3-ui-5767-v1',
                      f'/rollback-search3-ui-5767 {CONTROL} 999 public-search3-ui-5767-v1-rollback',
                      ROLLBACK.replace('999', str(release.FAILED_RUN)),
                      ROLLBACK.replace('999', str(release.PREDECESSOR_RUN)),
                      ROLLBACK.replace('999', ENV['GITHUB_RUN_ID']), ROLLBACK + ' x'):
            event = deepcopy(EVENT)
            event['comment']['body'] = wrong
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5777}),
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
            'number': 5777, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5777')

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
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5777-1000-1')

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

    def test_refused_command_and_payload_stay_consumed(self):
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            with (self.subTest(key=key), patch.object(release, key, getattr(release, 'FAILED_TAR' if key == 'TAR_SHA256' else 'FAILED_' + key)),
                  self.assertRaises(RuntimeError)):
                release.check_distinct_release()
        with patch.object(release, 'RELEASE', release.UI_BASE), self.assertRaises(RuntimeError):
            release.check_distinct_release()
        config = deepcopy(release.AFTER)
        config['visual-search/entry-app-v1.js'] = release.BEFORE['visual-search/entry-app-v1.js']
        with patch.object(release, 'AFTER', config), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
            release.check_distinct_release()
        event = deepcopy(EVENT)
        event['comment']['id'] = release.FAILED_COMMENT
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ID': str(release.FAILED_RUN)})

    def test_exact_frozen_failure_proof(self):
        self.assertEqual(release.FAILED_RECEIPT, 18194055930)
        self.assertEqual(release.FAILED_JOB, 162886674923)
        self.assertEqual(release.FAILED_RUN, 52636268499)
        self.assertEqual(release.FAILED_COMMENT, 8203256314)
        self.assertEqual(release.FAILED_CONTROL, 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567')
        self.assertEqual(release.FAILED_ZIP, '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed')
        text = f'/update-search3-ui-5767 {release.FAILED_CONTROL} public-search3-ui-5767-v1'
        old = '2026-12-29T23:23:57Z'
        owner = {'id': 226193297}
        comment = {'id': release.FAILED_COMMENT, 'body': text, 'author_association': 'OWNER', 'user': owner,
                   'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646',
                   'created_at': old, 'updated_at': old}
        common = {'status': 'completed', 'conclusion': 'failure', 'run_attempt': 1, 'head_sha': release.FAILED_CONTROL}
        run = {**common, 'id': release.FAILED_RUN, 'head_branch': 'main', 'event': 'issue_comment',
               'path': release.root.WORKFLOW, 'actor': owner, 'triggering_actor': owner}
        job = {**common, 'id': release.FAILED_JOB, 'run_id': release.FAILED_RUN,
               'name': 'search3-ui-5767-public-install'}
        meta = {'id': release.FAILED_RECEIPT, 'workflow_run': run, 'size_in_bytes': 388, 'expired': False,
                'name': 'search3-public-ui-5767-52636268499-1', 'digest': 'sha256:' + release.FAILED_ZIP}
        for index, wrong in ((0, {'updated_at': 'edited'}), (1, {'run_attempt': 2}), (1, {'conclusion': 'success'}),
                             (2, {'run_id': 1}), (3, {'expired': True}), (3, {'digest': 'sha256:' + 'a'*64}),
                             (3, {'size_in_bytes': 389}), (3, {})):
            rows = [comment, run, job, meta]
            rows[index] = {**rows[index], **wrong}
            with (self.subTest(index=index, wrong=wrong), patch.object(release, 'api', side_effect=rows),
                  patch.object(release.previous, 'check_journal', autospec=True) as journal):
                if wrong:
                    with self.assertRaises(RuntimeError):
                        release.check_stopped_attempt()
                else:
                    release.check_stopped_attempt()
                    journal.assert_called_once_with({'command_comment_id': release.FAILED_COMMENT}, text)

    def test_refusal_proof_failure_stops_before_transport(self):
        with tempfile.TemporaryDirectory() as work:
            event = Path(work) / 'event.json'
            event.write_text(json.dumps(EVENT), encoding='utf-8')
            env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event)}
            with (patch.dict(os.environ, env), patch.object(release, 'check_main', autospec=True),
                  patch.object(release.previous, 'check_journal', autospec=True),
                  patch.object(release, 'check_stopped_attempt', side_effect=RuntimeError('stopped_receipt')) as stopped,
                  patch.object(release.root.carrier, 'run') as transport,
                  patch.object(release, 'check_candidate') as candidate, self.assertRaises(RuntimeError)):
                release.run()
            stopped.assert_called_once_with()
            transport.assert_not_called()
            candidate.assert_not_called()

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
                      patch.object(release, 'check_stopped_attempt', autospec=True) as stopped,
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
                stopped.assert_called_once_with()
                control.assert_called_once_with(CONTROL)
                candidate.assert_called_once_with()
                predecessor.assert_called_once_with(release.PREDECESSOR_RUN)
                self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
                folder = Path(work) / 'search3-public-ui-5777'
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

    def test_foreign_v3_never_overwritten_or_removed(self):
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

    def test_failure_after_inverse_removes_new_views_is_reversible(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        changed = list(reversed(self.new))
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        outcome = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(outcome['status'], 'automatically_restored_no_replay')
        self.assertEqual(outcome['changed'], changed)
        self.assertEqual(outcome['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])

    def test_interruption_before_selector_preserves_original(self):
        changed = list(self.new)[:-1]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()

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
