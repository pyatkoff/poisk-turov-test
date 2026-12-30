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
import search3_public_ui_5795 as release

EXPECTED = {
    'data/anytour-search-meal-catalog-v1.php': (9423, '41f93859397539bdf2a46d29bcf7a7c51e45cf8bd82364b0366abb9720f5ed63'),
    'data/search3-meal-catalog-read-v1.php': (3348, '6b412955b43bed889f4ef4e71f6a3503a57e8a14b07c8af460c2d6a5a0b4c18f'),
    'visual-search/home-data-v1.js': (23876, '77de902011d50acad431ca1f4717b6467bf0df38308540004b3d9c80b308c686'),
    'visual-search/home-form-v1.js': (87676, 'f088884c39b631576a4ddf3014850aa3f869b7a33977325bf9557b28f4c8f705'),
    'visual-search/home-form-v1.css': (61310, '200e5d80d3ead31a9165795a2fe5607efbfad5fba27bda142a51a78c77ec08fa'),
    'visual-search/entry-app-v1.js': (138790, '598f50385ee2dabbbb8bcd2499c884b2e10c0fff7784b984ff5985315e02010e'),
    'visual-search/result-styles-v1.js': (95942, '59e77c1318004e41cfbf021c0468851d6f8a33d9f0d6fc6dd10ffa6b1d35b318'),
    'visual-search/entry-styles-v1.css': (73578, '493639f7f91dad7cc081084a9fbee02ca111beb1e5f2fef36d9962c51c2ae6a9'),
}
PATHS = set(EXPECTED)
OLD_VIEWS = {f'visual-search/{view}-view-v{version}.js'
             for view in ('result', 'tour') for version in (1, 2)}
RETAINED_VIEWS = OLD_VIEWS | ({'visual-search/result-view-v3.js', 'visual-search/tour-view-v3.js'} - PATHS)
CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-28T00:00:00Z'
COMMAND = f'/update-search3-ui-5795 {CONTROL} public-search3-ui-5795-v1'
ROLLBACK = f'/rollback-search3-ui-5795 {CONTROL} 999 public-search3-ui-5795-v1-rollback'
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
        self.assertEqual(release.SOURCE, 'aca69a96e3da89a6f41fbcd15379273fc81d0dda')
        self.assertEqual(release.TREE, '3881bead6e3de484a1f2558615ccd3641dbb4374')
        self.assertEqual(release.RELEASE, '0aff48ab1d3b34425a5f08098a5f942a978f87ca')
        self.assertEqual(release.BASE, 'c11b4933cf6a08e8aef3e3920cabee6e904d8996')
        self.assertEqual(release.BUILD, 52845438969)
        self.assertEqual(release.BROWSER, 52845438904)
        self.assertEqual(release.ARTIFACT, 18279308728)
        self.assertEqual(release.ARCHIVE, '3fc717ad368f4323d3d6deca46cb7443569998c73d74cf2c188f7d5f7cf63bb0')
        self.assertEqual(release.TAR_SHA256, '33aae39be8d4eaee74af18cd6b70171d4b686b80e0cad56eb2cbf4596f9dd233')
        self.assertEqual(release.PREDECESSOR_RUN, 52842862086)
        self.assertEqual(release.PREDECESSOR_CONTROL, '91f9ce83b3cbce1779af3aa9ed5913e64cbe5cf4')
        self.assertEqual(release.CONTROL_PARENT, '9212130cc9ebd6c7f6e12858ad786afaf3f1cdeb')
        prior = release.predecessor
        self.assertEqual(prior.__name__, 'search3_public_ui_5793')
        self.assertEqual(release.BASE, prior.RELEASE)
        release.check_distinct_release()
        self.assertEqual(release.MEALS, ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php'))
        self.assertEqual(release.DB, 'data/db-v1.php')
        self.assertEqual(release.DB_PINS, ('c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13', 'ca7f11d6ec53e0cd3d4464e0f645f15b761bb734da1323689479838868d4abc4'))
        self.assertEqual(len(release.BEFORE), 53)
        self.assertEqual(release.BEFORE, {**prior.BEFORE, **prior.AFTER,
                                         **{k: {'state': 'absent'} for k in release.MEALS}})
        self.assertTrue(all(pin['state'] == 'present' for k, pin in release.BEFORE.items() if k not in release.MEALS))
        self.assertTrue(RETAINED_VIEWS.issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.isdisjoint(release.AFTER))
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        self.assertEqual(tuple(EXPECTED), ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/home-form-v1.css', 'visual-search/entry-app-v1.js', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css'))
        for name, (size, sha) in EXPECTED.items():
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            if name in release.MEALS:
                self.assertEqual(release.BEFORE[name], {'state': 'absent'})
            else:
                self.assertEqual(release.BEFORE[name]['state'], 'present')
                self.assertNotEqual(release.BEFORE[name]['sha256'], sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_closed_scope_and_last_switch(self):
        self.assertEqual(tuple(release.AFTER)[-1], 'visual-search/entry-styles-v1.css')
        self.assertEqual(release.EXPECTED, EXPECTED)
        self.assertTrue(PATHS.issubset(release.BEFORE))
        for name in release.AFTER:
            for field, value in (('size', 1), ('sha256', '0' * 64)):
                wrong = deepcopy(release.AFTER)
                wrong[name][field] = value
                with (self.subTest(name=name, field=field), patch.object(release, 'AFTER', wrong),
                      self.assertRaisesRegex(RuntimeError, 'distinct_assets')):
                    release.check_distinct_release()
        for bad in (dict(reversed(list(release.AFTER.items()))), dict(list(release.AFTER.items())[:-1]),
                    {**release.AFTER, 'home-v1.php': release.BEFORE['home-v1.php']},
                    {**release.AFTER, 'visual-search/entry-styles-v1.css': release.BEFORE['visual-search/entry-styles-v1.css']}):
            with patch.object(release, 'AFTER', bad), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
                release.check_distinct_release()
        for name in (
            '_preview/search3-anex-candidate/api-anex-search3-preview.php',
            '_preview/search3-anex-candidate/app/integrations/anex-additional-prices-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-initial-week-gate.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-runtime.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-evidence.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-store.php',
            '_preview/search3-anex-candidate/app/integrations/search3-messenger-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-interactive-client.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-passive-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-retained-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-preview-gateway.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-selected-tour-handoff.php',
            '_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-destination-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-hotel-stay-catalog-v2.php',
            '_preview/search3-local-candidate/data/anytour-offer-scope-index-v1.php',
            '_preview/search3-local-candidate/data/anytour-offer-store-read-v2.php',
            '_preview/search3-local-candidate/data/anytour-provider-identity-bridge-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-meal-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-scope-v1.php',
            '_preview/search3-local-candidate/data/anytour-stay-catalog-v1.php',
            '_preview/search3-local-candidate/data/db-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-read-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-v1.php',
            '_preview/search3-local-candidate/data/hotel-presentation-read-v1.php',
            '_preview/search3-local-candidate/data/price-calendar-core-v1.php',
            '_preview/search3-local-candidate/data/search3-destination-read-v1.php',
            '_preview/search3-local-candidate/data/search3-local-results-read-v1.php',
            '_preview/search3-next-candidate/data/db-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-v1.php',
            '_preview/search3-next-candidate/prototype-search/config.js',
            '_preview/search3-next-candidate/visual-search/index.php',
            'analytics-config.php',
            'analytics-v4.js',
            'api-v2.php',
            'data/db-v1.php',
            'data/departures-v1.php',
            'data/hotel-search-v1.php',
            'home-entry-v1.php',
            'home-hero-v1-1100.avif',
            'home-hero-v1-680.avif',
            'home-hero-v1-680.jpg',
            'home-hero-v1.jpg',
            'home-v1.css',
            'home-v1.php',
            'index.php',
            'lead-form-guard-v1.js',
            'lead-search-context.js',
            'poisk-turov/index.php',
            'prototype-search/calendar-exact-hotel-v1.js',
            'prototype-search/data.js',
            'prototype-search/hotel-popularity-v1.js',
            'prototype-search/lead.js',
            'prototype-search/messenger-context-v1.js',
            'prototype-search/messenger-flow-v1.js',
            'prototype-search/search-lifecycle-v1.js',
            'prototype-search/source-receipt-v1.js',
            'runtime-v3.js',
            'search-page-v2.php',
            'search3-canonical-profiles-v1.js',
            'search3-local-db-provider-v1.js',
            'seo-config.php',
            'site-footer-v1.php',
            'site-header-v2.css',
            'site-header-v2.php',
            'tour-controller-v4.js',
            'visual-search/app.js',
            'visual-search/assets/inter-form-v1.woff2',
            'visual-search/assets/inter-home-ru-v1.woff2',
            'visual-search/assets/inter-home-v1.woff2',
            'visual-search/entry-v1.php',
            'visual-search/filter-panel-v1.js',
            'visual-search/flight-picker-ui-v1.js',
            'visual-search/flight-picker-v18.js',
            'visual-search/home-mobile-v1.css',
            'visual-search/hotel-details-v1.js',
            'visual-search/index.html',
            'visual-search/initial-form-v1.css',
            'visual-search/lead-runtime-v1.js',
            'visual-search/live-bridge.js',
            'visual-search/mobile-controls-v1.css',
            'visual-search/offer-list-v1.js',
            'visual-search/public-analytics-v1.js',
            'visual-search/public-app-v1.js',
            'visual-search/public-bootstrap-v1.js',
            'visual-search/public-build.json',
            'visual-search/public-config-v1.js',
            'visual-search/public-contact-v1.js',
            'visual-search/public-data-v1.js',
            'visual-search/public-url-v1.js',
            'visual-search/result-view-v1.js',
            'visual-search/result-view-v2.js',
            'visual-search/result-view-v3.js',
            'visual-search/styles.css',
            'visual-search/tour-view-v1.js',
            'visual-search/tour-view-v2.js',
            'visual-search/tour-view-v3.js',
        ):
            self.assertIn(name, release.GUARDS)
        for name in ('_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
                     'data/hotel-search-v1.php', 'visual-search/public-analytics-v1.js'):
            self.assertIn(name, release.GUARDS)
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            for previous in release.ui_history():
                with (self.subTest(key=key, previous=previous.__name__),
                      patch.object(release, key, getattr(previous, key)), self.assertRaises(RuntimeError)):
                    release.check_distinct_release()

    def test_review_requires_entire_control_chain(self):
        tree = {'parents': [{'sha': release.CONTROL_PARENT}, {'sha': CONTROL}]}
        required = tuple(f'search3-ui-{n}-public-contracts' for n in (5767, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5795))
        base = release.ui_history()[11]
        self.assertEqual(base.__name__, 'search3_public_ui_5765')
        with (patch.object(base, 'check_reviewed_control'), patch.object(release, 'api', return_value={
                'parents': [{'sha': '0' * 40}, {'sha': CONTROL}]}), self.assertRaisesRegex(RuntimeError, 'control_base')):
            release.check_reviewed_control(CONTROL)
        for omit in (*required, None):
            checks = [{'id': i, 'name': name, 'head_sha': CONTROL, 'status': 'completed', 'conclusion': 'success',
                       'app': {'slug': 'github-actions'}}
                      for i, name in enumerate(required) if name != omit]
            with (self.subTest(omit=omit), patch.object(release, 'api', return_value=tree),
                  patch.object(release.root, 'pages', return_value=checks),
                  patch.object(base, 'check_reviewed_control') as chain):
                if omit:
                    with self.assertRaises(RuntimeError):
                        release.check_reviewed_control(CONTROL)
                else:
                    release.check_reviewed_control(CONTROL)
                chain.assert_called_once_with(CONTROL)

    def test_reject_older_commands_wrong_owner_and_replay(self):
        old = [value for prior in release.ui_history() for value in (
            f'{prior.APPLY_COMMAND} {CONTROL} {prior.OFFER}',
            f'{prior.UNDO_COMMAND} {CONTROL} 999 {prior.INVERSE}',
            ROLLBACK.replace('999', str(prior.PREDECESSOR_RUN)))]
        for wrong in (COMMAND + ' visual-search/app.js', COMMAND + '\n',
                      COMMAND.replace(CONTROL, 'a' * 40), *old,
                      f'/update-search3-ui-5767 {CONTROL} public-search3-ui-5767-v1',
                      f'/rollback-search3-ui-5767 {CONTROL} 999 public-search3-ui-5767-v1-rollback',
                      ROLLBACK.replace('999', str(release.FAILED_RUN)),
                      ROLLBACK.replace('999', str(release.PREDECESSOR_RUN)),
                      ROLLBACK.replace('999', ENV['GITHUB_RUN_ID']), ROLLBACK + ' x'):
            event = deepcopy(EVENT)
            event['comment']['body'] = wrong
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5795}),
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
            'number': 5795, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5795')

    def test_receipt_requires_complete_ordered_install_and_owner(self):
        record = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': list(EXPECTED), 'kept': [],
                  'restored': [], 'real_leads': 0, 'supplier_calls': 0,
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
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5795-1000-1')

    def test_only_exact_ordered_meal_subsets_can_be_retained(self):
        a, b = release.MEALS
        for kept in ([], [a], [b], [a, b]):
            paths = [k for k in EXPECTED if k not in kept]
            original = {'kept': kept, 'changed': paths}
            self.assertTrue(release.complete_scope(original))
            self.assertTrue(release.complete_scope({'kept': kept, 'changed': paths[::-1]}, original))
            self.assertFalse(release.complete_scope({'kept': kept, 'changed': paths[:-1]}))
        for wrong in (None, [b, a], [a, a], [next(k for k in EXPECTED if k not in release.MEALS)], ['data/db-v1.php']):
            self.assertFalse(release.complete_scope({'kept': wrong, 'changed': list(EXPECTED)}))
        self.assertFalse(release.complete_scope({'kept': [a], 'changed': list(EXPECTED)[1:][::-1]}, {'kept': []}))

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
        config['visual-search/entry-styles-v1.css'] = release.BEFORE['visual-search/entry-styles-v1.css']
        with patch.object(release, 'AFTER', config), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
            release.check_distinct_release()
        event = deepcopy(EVENT)
        event['comment']['id'] = release.FAILED_COMMENT
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ID': str(release.FAILED_RUN)})

    def test_pinned_predecessor(self):
        record = {'control_source': release.PREDECESSOR_CONTROL, 'command_comment_id': 8235098395,
                  'snapshot_sha256': '5a2606ce7b34d26c7cd7b31af3de226aee388fa5008d8dc8826851f370e19072',
                  'supplier_calls': 0, 'real_leads': 0, 'restored': []}
        artifact = {'id': 18277319171, 'name': 'search3-public-ui-5793-52842862086-1',
                    'digest': 'sha256:6c4450bc1b844d7d950f0ea81a1311e19dc3698efc55a2078d96ab3261b35f8e', 'size_in_bytes': 598,
                    'expired': False, 'workflow_run': {'id': 52842862086, 'head_sha': release.PREDECESSOR_CONTROL}}
        job = {'id': 163580667178, 'run_id': 52842862086, 'run_attempt': 1,
               'name': release.predecessor.JOB, 'head_sha': release.PREDECESSOR_CONTROL,
               'status': 'completed', 'conclusion': 'success'}
        for wrong in ({'digest': 'sha256:' + '0'*64}, {'id': 1}, {'expired': True}, {'workflow_run': {}}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[{**artifact, **wrong}, job]) as api,
                  patch.object(release.predecessor, 'original_install', return_value=record) as checked):
                calls = [call('/actions/artifacts/18277319171')]
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'predecessor_artifact'):
                        release.check_predecessor()
                else:
                    release.check_predecessor()
                    calls.append(call('/actions/jobs/163580667178'))
                checked.assert_called_once_with(52842862086)
                self.assertEqual(api.call_args_list, calls)
        for key in job:
            with (self.subTest(key=key), patch.object(release, 'api', side_effect=[artifact, {**job, key: None}]),
                  patch.object(release.predecessor, 'original_install', return_value=record),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_job')):
                release.check_predecessor()
        for wrong in ({'control_source': CONTROL}, {'snapshot_sha256': '0'*64}, {'real_leads': 1},
                      {'supplier_calls': 1}, {'command_comment_id': 1}, {'restored': ['other']}, {'media': {}}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api') as api,
                  patch.object(release.predecessor, 'original_install', return_value={**record, **wrong}),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_receipt')):
                release.check_predecessor()
            api.assert_not_called()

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

    def test_no_media_reinstallation(self):
        self.assertFalse(hasattr(release, 'media_archive'))
        self.assertFalse(hasattr(release, 'MEDIA_REMOTE'))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, None))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, {}))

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
                          'status': 'installed_verified', 'changed': changed, 'restored': [], 'kept': [],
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
                      patch.object(release, 'check_predecessor', autospec=True) as predecessor,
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
                predecessor.assert_called_once_with()
                self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
                folder = Path(work) / 'search3-public-ui-5795'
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
        self.php = 'home-v1.php'
        self.old = {name: ('old ' + name).encode() for name in release.AFTER if name not in release.MEALS}
        self.old[release.DB] = b'<?php function v2_data_db(): PDO {}'
        self.old.update({name: ('retained ' + name).encode() for name in RETAINED_VIEWS})
        self.old[self.guard] = b'unchanged analytics'
        self.old[self.php] = b'unchanged PHP'
        self.new = {name: ('updated ' + name).encode() for name in release.AFTER}
        for name, data in self.old.items():
            file = self.public / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(0o644)
        self.inodes = {name: (self.public / name).stat().st_ino for name in self.old}
        baseline = {name: pin(data) for name, data in self.old.items()}
        baseline.update({k: {'state': 'absent'} for k in release.MEALS})
        db_hash = release.root.sha(self.old[release.DB])
        policy = patch.multiple(release, BEFORE=baseline, AFTER={name: pin(data) for name, data in self.new.items()},
                                DB_PINS=(db_hash,),
                                GUARDS=tuple(sorted(RETAINED_VIEWS | {self.guard, self.php, release.DB})))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail_at=None, observe=None, before_exchange=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else encoded(self.new)
        scope = {}
        program, sep, _ = release.remote_program(ident, payload, accepted).rpartition('\nhome = ')
        self.assertTrue(sep)
        exec(compile(program, '<public-ui-transaction>', 'exec'), scope)
        if before_exchange:
            target, action = before_exchange
            original = scope['checked_pair']

            def inject(*args):
                if args[2] == target:
                    scope['checked_pair'] = original
                    action()
                return original(*args)

            scope['checked_pair'] = inject
        if observe is not None:
            exchange = scope['checked_pair']

            def record(*args):
                exchange(*args)
                if args[2] in EXPECTED:
                    observe.append((args[2], tuple((self.public / path).read_bytes() if (self.public / path).exists()
                                                   else None for path in EXPECTED)))

            scope['checked_pair'] = record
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
        for name in release.MEALS:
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
            for copy in ('snapshot', 'drill'):
                saved = private / copy / str(index)
                if name in release.MEALS:
                    self.assertFalse(os.path.lexists(saved))
                else:
                    self.assertEqual(saved.read_bytes(), self.old[name])
        for name in RETAINED_VIEWS | {self.guard, self.php}:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assert_original()

    def _keep(self, *paths):
        identities = {}
        for name in paths:
            file = self.public / name
            file.write_bytes(self.new[name])
            file.chmod(0o644)
            identities[name] = file.stat().st_ino
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        changed = [k for k in self.new if k not in paths]
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['kept'], list(paths))
        for name in paths:
            self.assertEqual((self.public / name).stat().st_ino, identities[name])
        inverse = self.execute(result)
        self.assertEqual(inverse['status'], 'restored_verified')
        self.assertEqual(inverse['changed'], changed[::-1])
        self.assertEqual(inverse['kept'], list(paths))
        for name in paths:
            file = self.public / name
            self.assertEqual(file.read_bytes(), self.new[name])
            self.assertEqual(file.stat().st_ino, identities[name])
            file.unlink()
        self.assert_original()

    def test_keep_exact_class(self):
        self._keep(release.MEALS[0])

    def test_keep_exact_endpoint(self):
        self._keep(release.MEALS[1])

    def test_keep_both(self):
        self._keep(*release.MEALS)

    def test_existing_untrusted_meal_files_block_before_reservation(self):
        for name in release.MEALS:
            path = self.public / name
            with self.subTest(path=name):
                for body, mode in ((b'foreign', 0o644), (self.new[name], 0o600)):
                    path.write_bytes(body)
                    path.chmod(mode)
                    self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                    self.assertEqual(path.read_bytes(), body)
                    path.unlink()
                path.symlink_to(self.public / self.guard)
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertTrue(path.is_symlink())
                path.unlink()
                self.assertFalse(list(self.backup.iterdir()))
                self.assert_original()

    def test_kept_meal_edit_blocks_inverse(self):
        path = self.public / release.MEALS[0]
        path.write_bytes(self.new[release.MEALS[0]])
        path.chmod(0o644)
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        path.write_bytes(b'changed')
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        self.assertEqual(path.read_bytes(), b'changed')

    def test_incompatible_db_helper_blocks_before_any_exchange(self):
        with patch.object(release, 'DB_PINS', ('0' * 64,)):
            self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        self.assertFalse(list(self.backup.iterdir()))
        self.assert_original()

    def test_foreign_creation_between_inventory_and_exchange_is_never_replaced(self):
        helper, reader = release.MEALS
        path = self.public / reader
        observed = []

        def collide():
            path.write_bytes(b'other writer')
            observed.append(path.stat().st_ino)

        result = self.execute(before_exchange=(reader, collide))
        self.assertEqual(result['status'], 'unknown_no_replay')
        self.assertEqual(result['changed'], [helper])
        self.assertEqual(result['restored'], [helper])
        self.assertFalse((self.public / helper).exists())
        self.assertEqual(path.read_bytes(), b'other writer')
        self.assertEqual(observed, [path.stat().st_ino])
        path.unlink()
        self.assert_original()

    def test_kept_file_is_a_guard_during_all_exchanges(self):
        helper, reader = release.MEALS
        path = self.public / helper
        path.write_bytes(self.new[helper])
        path.chmod(0o644)
        inode = path.stat().st_ino
        status = self.execute(before_exchange=(reader, lambda: path.write_bytes(b'other writer')))
        self.assertEqual(status['status'], 'unknown_no_replay')
        self.assertEqual(status['kept'], [helper])
        self.assertEqual(status['changed'], [k for k in self.new if k != helper])
        self.assertEqual(status['restored'], status['changed'][::-1])
        self.assertEqual(path.stat().st_ino, inode)
        self.assertEqual(path.read_bytes(), b'other writer')
        path.unlink()
        self.assert_original()

    def test_forged_kept_and_changed_pair_cannot_omit_an_installed_file(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        changed = installed['changed']
        forged = {**installed, 'kept': [changed[0]], 'changed': changed[1:]}
        self.assertTrue(release.complete_scope(forged))
        self.assertEqual(self.execute(forged)['status'], 'blocked_no_replay')
        self.assertEqual(self.execute(installed)['status'], 'restored_verified')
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

    def test_missing_installed_asset_never_created(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                parked = self.public / 'parked'
                current.rename(parked)
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(os.path.lexists(current))
                self.assertFalse(list(self.backup.iterdir()))
                parked.rename(current)
                self.assert_original()

    def test_rollback_rejects_replaced_inode(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        name = list(self.new)[0]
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

    def test_inverse_interrupted_after_reverse_exchange_restores_installed_graph(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        changed = list(reversed(self.new))
        self.assertEqual(changed[0], 'visual-search/entry-styles-v1.css')
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
        for name in RETAINED_VIEWS:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])

    def test_exchange_order_in_both_directions(self):
        order = list(EXPECTED)
        events = []
        installed = self.execute(observe=events)
        self.assertEqual(installed['status'], 'installed_verified')
        old, new = {**dict.fromkeys(release.MEALS), **self.old}, self.new
        self.assertEqual(events, [
            (path, tuple(new[key] if j <= i else old[key] for j, key in enumerate(order)))
            for i, path in enumerate(order)])
        events.clear()
        restored = self.execute(installed, observe=events)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assertEqual(events, [
            (order[i], tuple(new[key] if j < i else old[key] for j, key in enumerate(order)))
            for i in reversed(range(len(order)))])
        self.assert_original()

    def _interruption(self, index):
        changed = list(self.new)[:index+1]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()

    def _inverse_interruption(self, index):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        changed = list(reversed(self.new))[:index+1]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])

    def test_interruption_after_exchange_1(self):
        self._interruption(0)

    def test_inverse_interruption_after_exchange_1(self):
        self._inverse_interruption(0)

    def test_interruption_after_exchange_2(self):
        self._interruption(1)

    def test_inverse_interruption_after_exchange_2(self):
        self._inverse_interruption(1)

    def test_interruption_after_exchange_3(self):
        self._interruption(2)

    def test_inverse_interruption_after_exchange_3(self):
        self._inverse_interruption(2)

    def test_interruption_after_exchange_4(self):
        self._interruption(3)

    def test_inverse_interruption_after_exchange_4(self):
        self._inverse_interruption(3)

    def test_interruption_after_exchange_5(self):
        self._interruption(4)

    def test_inverse_interruption_after_exchange_5(self):
        self._inverse_interruption(4)

    def test_interruption_after_exchange_6(self):
        self._interruption(5)

    def test_inverse_interruption_after_exchange_6(self):
        self._inverse_interruption(5)

    def test_interruption_after_exchange_7(self):
        self._interruption(6)

    def test_inverse_interruption_after_exchange_7(self):
        self._inverse_interruption(6)

    def test_interruption_after_exchange_8(self):
        self._interruption(7)

    def test_inverse_interruption_after_exchange_8(self):
        self._inverse_interruption(7)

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
