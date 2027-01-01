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
import search3_public_ui_5813 as release

EXPECTED = {
    'visual-search/public-bootstrap-v1.js': (11612, '95d5b56809687dd4b837525d1b1e135f820624d9059192a2c3ea2bb01878bfcc'),
    'visual-search/entry-bootstrap-v1.js': (8902, '2ebf596c818bdbaacdbe256c606f7724ef7734dd96a114a2009b89598a118c9c'),
    'visual-search/home-form-v1.js': (88006, '0b829519ad73db5789e66c56a52578bf238d6516d0f288cb9b90481e89557058'),
    'visual-search/home-data-v1.js': (24076, 'f24c1f22d972588a9863a9adbc6193098492a4b9f9605da237c0e04a40379ca7'),
    'visual-search/home-form-v1.css': (58686, 'c631768d9e1856e65016a0fe6e346d040997eec6f7f59780a841e15d1fa92776'),
    'visual-search/result-styles-v2.js': (83979, 'bbf40cdb6000b8374dd638158f5a9931a781dcd0499e11d53d67c6a1743be6f0'),
    'visual-search/entry-styles-v1.css': (70595, '0aba5f8b2d0c1df902461cb6b43dc107445e834e0805b48efe564c9f86aa2bb5'),
    'visual-search/entry-v1.php': (69101, '2788a9b70da12e784bf009d5cba13a1f8a4990e302df7ca5a157009736651236'),
}
PATHS = set(EXPECTED)
OLD_VIEWS = ('visual-search/result-styles-v1.js', 'visual-search/result-view-v1.js', 'visual-search/result-view-v2.js', 'visual-search/result-view-v3.js', 'visual-search/result-view-v4.js', 'visual-search/tour-view-v1.js', 'visual-search/tour-view-v2.js', 'visual-search/tour-view-v3.js')
OLD_VIEWS = set(OLD_VIEWS)
NEW = (
)
LIVE = (
    'search3-local-db-provider-v1.js',
    'visual-search/entry-app-v1.js',
    'visual-search/entry-bootstrap-v1.js',
    'visual-search/entry-styles-v1.css',
    'visual-search/public-app-v1.js',
    'visual-search/public-bootstrap-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/public-profiles-v1.js',
    'visual-search/result-styles-v2.js',
)
MEAL_GUARDS = ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php')
RETAINED_VIEWS = set(MEAL_GUARDS) | (OLD_VIEWS - {'visual-search/result-view-v4.js'}) | {
    'visual-search/tour-view-v4.js',
    'visual-search/result-view-v5.js',
    'visual-search/hotel-suggestions-v1.php',
    'visual-search/hotel-suggestions-v1.json',
    'visual-search/assets/inter-first-ru-v1.woff2',
    'visual-search/hotel-covers-d901e14b9bf5.json',
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-64.webp',
    'visual-search/hotel-f55b13c928903df9645352060809ff92-768.webp',
    'search3-local-db-provider-v1.js',
    'visual-search/entry-app-v1.js',
    'visual-search/public-app-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/public-profiles-v1.js',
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
COMMAND = f'/update-search3-ui-5813 {CONTROL} public-search3-ui-5813-v1'
ROLLBACK = f'/rollback-search3-ui-5813 {CONTROL} 999 public-search3-ui-5813-v1-rollback'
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
        self.assertEqual(release.SOURCE, '445fd17f24f0648a6c5547e406be06637be4ae55')
        self.assertEqual(release.TREE, 'c83f301a96e519301e1ca877dc0c84675a49762f')
        self.assertEqual(release.RELEASE, '7f60683ed1af5d551ccf83f6a564e2fd09014276')
        self.assertEqual(release.BASE, '532df7bacf195605918091ceb9509f8399ee6d8d')
        self.assertEqual(release.BUILD, 53141164027)
        self.assertEqual(release.BROWSER, 53141164030)
        self.assertEqual(release.ARTIFACT, 18402567854)
        self.assertEqual(release.ARCHIVE, 'a9e568b3477d9c7ce0e79742bc7e81819be657738a9d9d043f6e9bb779af4552')
        self.assertEqual(release.TAR_SHA256, '90c67f40378cbfb3013bed84e6e5f508a74ec9c5ee0dc18aa62b0d630206b2e0')
        self.assertEqual(release.PREDECESSOR_RUN, 53136137474)
        self.assertEqual(release.PREDECESSOR_CONTROL, 'abb93be6e40867ea0c7488ac86201208401381a7')
        self.assertEqual(release.CONTROL_PARENT, '7c1586ef1b418a4850792ad34f04c06538a88a2a')
        prior = release.predecessor
        self.assertEqual(prior.__name__, 'search3_public_ui_5811')
        self.assertEqual(release.BASE, prior.RELEASE)
        release.check_distinct_release()
        self.assertEqual(release.NEW, NEW)
        self.assertEqual(release.LIVE, LIVE)
        self.assertEqual(len(release.BEFORE), 213)
        self.assertEqual(release.BEFORE, {**prior.BEFORE, **prior.AFTER, **{k: {'state': 'absent'} for k in NEW}})
        self.assertTrue(set(NEW).isdisjoint(prior.GUARDS))
        self.assertTrue(set(NEW).isdisjoint({*prior.BEFORE, *prior.AFTER}))
        self.assertEqual(NEW, ())
        self.assertTrue(all(k.endswith(('.js', '.css')) for k in tuple(release.AFTER)[:-1]))
        self.assertTrue(all(k not in release.AFTER for k in RETAINED_VIEWS))
        self.assertTrue(set(MEAL_GUARDS).issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.isdisjoint(release.AFTER))
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        self.assertEqual(tuple(EXPECTED), NEW + ('visual-search/public-bootstrap-v1.js', 'visual-search/entry-bootstrap-v1.js', 'visual-search/home-form-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.css', 'visual-search/result-styles-v2.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php'))
        for name, (size, sha) in EXPECTED.items():
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            self.assertEqual(release.BEFORE[name]['state'], 'absent' if name in NEW else 'present')
            self.assertNotEqual(release.BEFORE[name].get('sha256'), sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_closed_scope_and_last_switch(self):
        self.assertEqual(tuple(release.AFTER)[-1], 'visual-search/entry-v1.php')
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
                    {**release.AFTER, 'poisk-turov/index.php': release.BEFORE['poisk-turov/index.php']},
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
            'data/anytour-search-meal-catalog-v1.php',
            'data/db-v1.php',
            'data/departures-v1.php',
            'data/hotel-search-v1.php',
            'data/search3-meal-catalog-read-v1.php',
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
            'visual-search/assets/inter-first-ru-v1.woff2',
            'visual-search/assets/inter-form-v1.woff2',
            'visual-search/assets/inter-home-ru-v1.woff2',
            'visual-search/assets/inter-home-v1.woff2',
            'visual-search/entry-app-v1.js',
            'visual-search/filter-panel-v1.js',
            'visual-search/flight-picker-ui-v1.js',
            'visual-search/flight-picker-v18.js',
            'visual-search/home-mobile-v1.css',
            'visual-search/hotel-0016389a50c143f118d49222c06d810e-128.webp',
            'visual-search/hotel-0016389a50c143f118d49222c06d810e-64.webp',
            'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-128.webp',
            'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-64.webp',
            'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-128.webp',
            'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-64.webp',
            'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-128.webp',
            'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-384.webp',
            'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-64.webp',
            'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-768.webp',
            'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-128.webp',
            'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-64.webp',
            'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-128.webp',
            'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-384.webp',
            'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-64.webp',
            'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-768.webp',
            'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-128.webp',
            'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-384.webp',
            'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-64.webp',
            'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-768.webp',
            'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-128.webp',
            'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-64.webp',
            'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-128.webp',
            'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-64.webp',
            'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-128.webp',
            'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-64.webp',
            'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-128.webp',
            'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-384.webp',
            'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-64.webp',
            'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-768.webp',
            'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-128.webp',
            'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-384.webp',
            'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-64.webp',
            'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-768.webp',
            'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-128.webp',
            'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-64.webp',
            'visual-search/hotel-558cc788138dcbba2e955a683e41e467-128.webp',
            'visual-search/hotel-558cc788138dcbba2e955a683e41e467-64.webp',
            'visual-search/hotel-5a66da544babde4f584175f461e168f3-128.webp',
            'visual-search/hotel-5a66da544babde4f584175f461e168f3-64.webp',
            'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-128.webp',
            'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-384.webp',
            'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-64.webp',
            'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-768.webp',
            'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-128.webp',
            'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-64.webp',
            'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-128.webp',
            'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-64.webp',
            'visual-search/hotel-68723f1418315542906709998a017015-128.webp',
            'visual-search/hotel-68723f1418315542906709998a017015-64.webp',
            'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-128.webp',
            'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-384.webp',
            'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-64.webp',
            'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-768.webp',
            'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-128.webp',
            'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-384.webp',
            'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-64.webp',
            'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-768.webp',
            'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-128.webp',
            'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-384.webp',
            'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-64.webp',
            'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-768.webp',
            'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-128.webp',
            'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-384.webp',
            'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-64.webp',
            'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-768.webp',
            'visual-search/hotel-76df281832df741e577fad938262c50d-128.webp',
            'visual-search/hotel-76df281832df741e577fad938262c50d-64.webp',
            'visual-search/hotel-84315827910905b4fb39095e240b0611-128.webp',
            'visual-search/hotel-84315827910905b4fb39095e240b0611-384.webp',
            'visual-search/hotel-84315827910905b4fb39095e240b0611-64.webp',
            'visual-search/hotel-84315827910905b4fb39095e240b0611-768.webp',
            'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-128.webp',
            'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-384.webp',
            'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-64.webp',
            'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-768.webp',
            'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-128.webp',
            'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-384.webp',
            'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-64.webp',
            'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-768.webp',
            'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-128.webp',
            'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-384.webp',
            'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-64.webp',
            'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-768.webp',
            'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-128.webp',
            'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-384.webp',
            'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-64.webp',
            'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-768.webp',
            'visual-search/hotel-937726219f4c6031576f586f20c6f051-128.webp',
            'visual-search/hotel-937726219f4c6031576f586f20c6f051-384.webp',
            'visual-search/hotel-937726219f4c6031576f586f20c6f051-64.webp',
            'visual-search/hotel-937726219f4c6031576f586f20c6f051-768.webp',
            'visual-search/hotel-94593567d173a1f208eb522233dea6c9-128.webp',
            'visual-search/hotel-94593567d173a1f208eb522233dea6c9-64.webp',
            'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-128.webp',
            'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-384.webp',
            'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-64.webp',
            'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-768.webp',
            'visual-search/hotel-97a7a57e2e237353ec23c39436485098-128.webp',
            'visual-search/hotel-97a7a57e2e237353ec23c39436485098-64.webp',
            'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-128.webp',
            'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-384.webp',
            'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-64.webp',
            'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-768.webp',
            'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-128.webp',
            'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-384.webp',
            'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-64.webp',
            'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-768.webp',
            'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-128.webp',
            'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-64.webp',
            'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-128.webp',
            'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-64.webp',
            'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-128.webp',
            'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-64.webp',
            'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-128.webp',
            'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-384.webp',
            'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-64.webp',
            'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-768.webp',
            'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-128.webp',
            'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-64.webp',
            'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-128.webp',
            'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-384.webp',
            'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-64.webp',
            'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-768.webp',
            'visual-search/hotel-covers-d901e14b9bf5.json',
            'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-128.webp',
            'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-64.webp',
            'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-128.webp',
            'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-384.webp',
            'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-64.webp',
            'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-768.webp',
            'visual-search/hotel-details-v1.js',
            'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-128.webp',
            'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-384.webp',
            'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-64.webp',
            'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-768.webp',
            'visual-search/hotel-e1f542de78a293d28a38273882715194-128.webp',
            'visual-search/hotel-e1f542de78a293d28a38273882715194-384.webp',
            'visual-search/hotel-e1f542de78a293d28a38273882715194-64.webp',
            'visual-search/hotel-e1f542de78a293d28a38273882715194-768.webp',
            'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-128.webp',
            'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-384.webp',
            'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-64.webp',
            'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-768.webp',
            'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-128.webp',
            'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-64.webp',
            'visual-search/hotel-f55b13c928903df9645352060809ff92-128.webp',
            'visual-search/hotel-f55b13c928903df9645352060809ff92-384.webp',
            'visual-search/hotel-f55b13c928903df9645352060809ff92-64.webp',
            'visual-search/hotel-f55b13c928903df9645352060809ff92-768.webp',
            'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-128.webp',
            'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-64.webp',
            'visual-search/hotel-suggestions-v1.json',
            'visual-search/hotel-suggestions-v1.php',
            'visual-search/index.html',
            'visual-search/initial-form-v1.css',
            'visual-search/lead-runtime-v1.js',
            'visual-search/live-bridge.js',
            'visual-search/mobile-controls-v1.css',
            'visual-search/offer-list-v1.js',
            'visual-search/public-analytics-v1.js',
            'visual-search/public-app-v1.js',
            'visual-search/public-build.json',
            'visual-search/public-calendar-receipt-v1.js',
            'visual-search/public-config-v1.js',
            'visual-search/public-contact-v1.js',
            'visual-search/public-data-v1.js',
            'visual-search/public-profiles-v1.js',
            'visual-search/public-url-v1.js',
            'visual-search/result-styles-v1.js',
            'visual-search/result-view-v1.js',
            'visual-search/result-view-v2.js',
            'visual-search/result-view-v3.js',
            'visual-search/result-view-v5.js',
            'visual-search/styles.css',
            'visual-search/tour-view-v1.js',
            'visual-search/tour-view-v2.js',
            'visual-search/tour-view-v3.js',
            'visual-search/tour-view-v4.js',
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
        required = tuple(f'search3-ui-{n}-public-contracts' for n in (5767, 5811, 5807, 5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5813))
        base = release.ui_history()[16]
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
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5813}),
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
            'number': 5813, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5813')

    def test_receipt_requires_complete_ordered_install_and_owner(self):
        record = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': list(EXPECTED),
                  'restored': [], 'real_leads': 0, 'supplier_calls': 0,
                  'snapshot_verified': True, 'restore_drill_verified': True}
        command = {**EVENT['comment'], 'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646'}
        for wrong in ({'changed': list(EXPECTED)[:-1]}, {'kept': []}, {'snapshot_verified': False},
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
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5813-1000-1')

    def test_artifact_accepts_only_the_checked_files(self):
        files = {name: ('sample ' + name).encode() for name in release.AFTER}
        policy = {name: pin(data) for name, data in files.items()}
        retained = {k: ('kept ' + k).encode() for k in LIVE if k not in files}
        kept_pins = {k: pin(data) for k, data in retained.items()}
        archive_files = {**files, **retained}

        def check(entries, wrong_pin=None, mode=0o644):
            content = io.BytesIO()
            with tarfile.open(fileobj=content, mode='w:gz') as archive:
                for name, data in entries:
                    prefix = 'payload/visual-search/live-artifacts/' if name in LIVE else 'payload/'
                    entry = tarfile.TarInfo(prefix + name)
                    entry.mode, entry.size = mode, len(data)
                    archive.addfile(entry, io.BytesIO(data))
            container = io.BytesIO()
            with zipfile.ZipFile(container, 'w') as archive:
                archive.writestr('search3-whole-site-preview.tar.gz', content.getvalue())
            raw = container.getvalue()
            pins = dict(AFTER=policy, BEFORE={**release.BEFORE, **kept_pins},
                        TAR_SHA256=release.root.sha(content.getvalue()),
                        ARCHIVE=release.root.sha(raw))
            if wrong_pin:
                pins[wrong_pin] = '0' * 64
            with patch.multiple(release, **pins):
                return release.checked_payload(raw)

        entries = list(archive_files.items())
        self.assertEqual(check(entries + [('analytics-v4.js', b'not selected'),
                                          ('visual-search/public-build.json', b'preview only')]), encoded(files))
        for name in archive_files:
            with self.subTest(changed=name), self.assertRaisesRegex(RuntimeError, 'candidate_payload'):
                check({**archive_files, name: b'X' + archive_files[name][1:]}.items())
        for name in OLD_VIEWS:
            with self.subTest(legacy=name), self.assertRaisesRegex(RuntimeError, 'legacy_view_payload'):
                check(entries + [(name, b'not part of this package')])
        with self.assertRaisesRegex(RuntimeError, 'unreviewed_live_asset'):
            check(entries + [('visual-search/live-artifacts/unapproved.js', b'not approved')])
        missing = [e for e in entries if e[0] != LIVE[0]]
        with self.assertRaisesRegex(RuntimeError, 'candidate_missing'):
            check(missing)
        for retained_name in retained:
            with self.assertRaisesRegex(RuntimeError, 'candidate_missing'):
                check([e for e in entries if e[0] != retained_name])
            with self.assertRaisesRegex(RuntimeError, 'candidate_member'):
                check(entries + [(retained_name, retained[retained_name])])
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
        record = {'control_source': release.PREDECESSOR_CONTROL, 'command_comment_id': 8280619858,
                  'snapshot_sha256': '50bf539f99b997e7804e60d919defb1124c2397aa2874201ba68eaf275aa60d4',
                  'supplier_calls': 0, 'real_leads': 0, 'restored': [], 'changed': list(release.predecessor.AFTER)}
        artifact = {'id': 18400283425, 'name': 'search3-public-ui-5811-53136137474-1',
                    'digest': 'sha256:c579d84a48f802ba08af9c1f547674b398f92361cfaa7654b25ea365e9078794', 'size_in_bytes': 1514,
                    'expired': False, 'workflow_run': {'id': 53136137474, 'head_sha': release.PREDECESSOR_CONTROL}}
        job = {'id': 164543292952, 'run_id': 53136137474, 'run_attempt': 1,
               'name': release.predecessor.JOB, 'head_sha': release.PREDECESSOR_CONTROL,
               'status': 'completed', 'conclusion': 'success'}
        for wrong in ({'digest': 'sha256:' + '0'*64}, {'id': 1}, {'expired': True}, {'workflow_run': {}}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[{**artifact, **wrong}, job]) as api,
                  patch.object(release.predecessor, 'original_install', return_value=record) as checked):
                calls = [call('/actions/artifacts/18400283425')]
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'predecessor_artifact'):
                        release.check_predecessor()
                else:
                    release.check_predecessor()
                    calls.append(call('/actions/jobs/164543292952'))
                checked.assert_called_once_with(53136137474)
                self.assertEqual(api.call_args_list, calls)
        for key in job:
            with (self.subTest(key=key), patch.object(release, 'api', side_effect=[artifact, {**job, key: None}]),
                  patch.object(release.predecessor, 'original_install', return_value=record),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_job')):
                release.check_predecessor()
        for wrong in ({'control_source': CONTROL}, {'snapshot_sha256': '0'*64}, {'real_leads': 1},
                      {'supplier_calls': 1}, {'command_comment_id': 1}, {'restored': ['other']}, {'media': {}},
                      {'kept': list(MEAL_GUARDS)}, {'kept': []}, {'changed': []}):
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
                folder = Path(work) / 'search3-public-ui-5813'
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
        (self.public / 'visual-search/assets').mkdir(parents=True)
        self.guard = 'analytics-v4.js'
        self.php = 'poisk-turov/index.php'
        self.old = {name: ('old ' + name).encode() for name in release.AFTER if name not in NEW}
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
        baseline.update({k: {'state': 'absent'} for k in NEW})
        policy = patch.multiple(release, BEFORE=baseline, AFTER={name: pin(data) for name, data in self.new.items()},
                                GUARDS=tuple(sorted(RETAINED_VIEWS | {self.guard, self.php})))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail_at=None, observe=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else encoded(self.new)
        scope = {}
        program, sep, _ = release.remote_program(ident, payload, accepted).rpartition('\nhome = ')
        self.assertTrue(sep)
        exec(compile(program, '<public-ui-transaction>', 'exec'), scope)
        if observe is not None:
            exchange = scope['checked_pair']

            def record(*args):
                exchange(*args)
                if args[2].startswith('drill/'):
                    return
                observe.append((args[2], tuple((self.public / path).read_bytes()
                                              if (self.public / path).exists() else None for path in EXPECTED)))

            scope['checked_pair'] = record
        if fail_at:
            checked_pair = scope['checked_pair']

            def fail_once(*args):
                checked_pair(*args)
                if args[2] == fail_at:
                    scope['checked_pair'] = checked_pair
                    raise OSError('simulated failure after intermediate exchange')

            scope['checked_pair'] = fail_once
        result = scope['transaction'](str(self.public), str(self.backup))
        # Include both path journals and large identifiers in interruption tests.
        receipt = {**result, 'run_id': 10**20 - 1, 'command_comment_id': 10**20 - 1}
        self.assertLess(len((json.dumps(receipt, sort_keys=True) + '\n').encode()), 16384)
        return result

    def assert_original(self):
        for name in NEW:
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
                if name in NEW:
                    self.assertFalse(os.path.lexists(private / copy / str(index)))
                else:
                    self.assertEqual((private / copy / str(index)).read_bytes(), self.old[name])
        for name in RETAINED_VIEWS | {self.guard, self.php}:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assertNotIn('kept', result)
        self.assertNotIn('kept', undone)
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

    def test_meal_catalog_drift_blocks_inverse_before_reservation(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        for name in MEAL_GUARDS:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'owner update')
                result = self.execute(installed)
                self.assertEqual(result['status'], 'blocked_no_replay')
                self.assertEqual(result['changed'], [])
                self.assertFalse((self.backup / release.INVERSE).exists())
                self.assertEqual(current.read_bytes(), b'owner update')
                self.assertEqual(current.stat().st_ino, self.inodes[name])
                self.assertTrue(all((self.public / k).read_bytes() == v for k, v in self.new.items()))
                current.write_bytes(self.old[name])
        self.assertEqual(self.execute(installed)['status'], 'restored_verified')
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
        self.assertEqual(changed[0], 'visual-search/entry-v1.php')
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
        old, new = self.old, self.new
        self.assertEqual(events, [
            (path, tuple(new[key] if j <= i else old.get(key) for j, key in enumerate(order)))
            for i, path in enumerate(order)])
        events.clear()
        restored = self.execute(installed, observe=events)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assertEqual(events, [
            (order[i], tuple(new[key] if j < i else old.get(key) for j, key in enumerate(order)))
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

    def test_update_does_not_add_or_remove_assets(self):
        names = {path.relative_to(self.public).as_posix() for path in self.public.rglob('*') if path.is_file()}
        self.assertEqual(names, set(self.old))
        self.assertEqual(NEW, ())
        receipt = self.execute()
        self.assertEqual(receipt['status'], 'installed_verified')
        self.assertEqual(names, {path.relative_to(self.public).as_posix() for path in self.public.rglob('*') if path.is_file()})
        self.assertEqual(self.execute(receipt)['status'], 'restored_verified')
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


# Each interruption needs its own fresh operation directory and inode set.
for index in range(len(EXPECTED)):
    setattr(Transaction, f'test_install_after_exchange_{index + 1}', lambda self, i=index: self._interruption(i))
    setattr(Transaction, f'test_restore_after_exchange_{index + 1}', lambda self, i=index: self._inverse_interruption(i))


if __name__ == '__main__':
    unittest.main()
