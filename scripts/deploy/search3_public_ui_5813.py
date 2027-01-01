"""Install only the pinned UI files from Search3 #5813 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5811 as predecessor
from search3_public_ui_5811 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '445fd17f24f0648a6c5547e406be06637be4ae55'
TREE = 'c83f301a96e519301e1ca877dc0c84675a49762f'
RELEASE = '7f60683ed1af5d551ccf83f6a564e2fd09014276'
BASE = '532df7bacf195605918091ceb9509f8399ee6d8d'
BUILD = 53141164027
BROWSER = 53141164030
ARTIFACT = 18402567854
ARCHIVE = 'a9e568b3477d9c7ce0e79742bc7e81819be657738a9d9d043f6e9bb779af4552'
TAR_SHA256 = '90c67f40378cbfb3013bed84e6e5f508a74ec9c5ee0dc18aa62b0d630206b2e0'
PREDECESSOR_RUN = 53136137474
OFFER = 'public-search3-ui-5813-v1'
INVERSE = 'public-search3-ui-5813-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5813'
UNDO_COMMAND = '/rollback-search3-ui-5813'
JOB = 'search3-ui-5813-public-install'
CONTRACT_JOB = 'search3-ui-5813-public-contracts'


PREDECESSOR_CONTROL = 'abb93be6e40867ea0c7488ac86201208401381a7'
CONTROL_PARENT = '7c1586ef1b418a4850792ad34f04c06538a88a2a'
UI_BASE = '44f24167878bdff81856ca42ca12c7e5fcca8aca'
FAILED_CONTROL = 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567'
FAILED_RUN = 52636268499
FAILED_JOB = 162886674923
FAILED_RECEIPT = 18194055930
FAILED_ZIP = '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed'
FAILED_COMMENT = 8203256314
FAILED_TREE = 'c51d2b1e91e1712907fe753b3f924587bc977544'
FAILED_SOURCE = '4bb3a1cd2a610cd8e75abf65fc93e2f93fba4c06'
FAILED_BUILD = 52631913283
FAILED_BROWSER = 52631913136
FAILED_ARTIFACT = 18192231105
FAILED_ARCHIVE = 'd955fa27e1de37ade0307cfeb6ddbdbe942ee4bd646abff15eefd536563c1252'
FAILED_TAR = 'a742a648bdd22af029ed711d351474eef66b83ce167d417131cd3f49d39bd878'
FAILED_CONFIG = '4879c589eea56eed197e645f192a65fc77bb6d1b26da3bc6857c5337969b12f1'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Switch in pinned order and undo in reverse. Keep the entire installed graph pinned.
# Preserve installed thumbnails and the index. Dependencies switch before their consumers.
# Retain the installed thumbnails, map, fonts and lazy modules.
# Install the PHP entry last so all its dependencies are available.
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
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
AFTER = {
    'visual-search/public-bootstrap-v1.js': asset(11612,
        '95d5b56809687dd4b837525d1b1e135f820624d9059192a2c3ea2bb01878bfcc'),
    'visual-search/entry-bootstrap-v1.js': asset(8902,
        '2ebf596c818bdbaacdbe256c606f7724ef7734dd96a114a2009b89598a118c9c'),
    'visual-search/home-form-v1.js': asset(88006,
        '0b829519ad73db5789e66c56a52578bf238d6516d0f288cb9b90481e89557058'),
    'visual-search/home-data-v1.js': asset(24076,
        'f24c1f22d972588a9863a9adbc6193098492a4b9f9605da237c0e04a40379ca7'),
    'visual-search/home-form-v1.css': asset(58686,
        'c631768d9e1856e65016a0fe6e346d040997eec6f7f59780a841e15d1fa92776'),
    'visual-search/result-styles-v2.js': asset(83979,
        'bbf40cdb6000b8374dd638158f5a9931a781dcd0499e11d53d67c6a1743be6f0'),
    'visual-search/entry-styles-v1.css': asset(70595,
        '0aba5f8b2d0c1df902461cb6b43dc107445e834e0805b48efe564c9f86aa2bb5'),
    'visual-search/entry-v1.php': asset(69101,
        '2788a9b70da12e784bf009d5cba13a1f8a4990e302df7ca5a157009736651236'),
}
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
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def ui_history():
    current = predecessor
    releases = []
    for expected in (5811, 5807, 5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5765, 5763, 5760, 5755, 5686):
        need(current.__name__ == f'search3_public_ui_{expected}', 'ui_history')
        releases.append(current)
        current = current.predecessor
    return tuple(releases)


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = ui_history()
    need(BASE == predecessor.RELEASE == '532df7bacf195605918091ceb9509f8399ee6d8d'
         and CONTROL_PARENT == '7c1586ef1b418a4850792ad34f04c06538a88a2a' and PREDECESSOR_RUN == 53136137474
         and PREDECESSOR_CONTROL == 'abb93be6e40867ea0c7488ac86201208401381a7'
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE not in (p.SOURCE, p.RELEASE) and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and PREDECESSOR_RUN not in (FAILED_RUN, BUILD, BROWSER)
         and all(PREDECESSOR_RUN != p.PREDECESSOR_RUN for p in earlier)
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == NEW + ('visual-search/public-bootstrap-v1.js', 'visual-search/entry-bootstrap-v1.js', 'visual-search/home-form-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.css', 'visual-search/result-styles-v2.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php')
         and len(BEFORE) == 213 and len(NEW) == 0
         and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
         and set(NEW).isdisjoint({*predecessor.BEFORE, *predecessor.AFTER, *predecessor.GUARDS})
         and LIVE == predecessor.LIVE and set(LIVE).issubset(BEFORE)
         and (set(LIVE) - set(AFTER)).issubset(GUARDS)
         and all(row['state'] == ('absent' if k in NEW else 'present') for k, row in BEFORE.items())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and tuple(EXPECTED) == tuple(AFTER) and set(AFTER) <= set(BEFORE)
         and all(name in GUARDS for name in (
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
        ))
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == '0644'
                 and (k in NEW or BEFORE[k]['mode'] == '0644')
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES and AFTER[k]['sha256'] != BEFORE[k].get('sha256')
                 for k in AFTER)
         and all((AFTER[k]['size'], AFTER[k]['sha256']) == EXPECTED[k] for k in AFTER)
         and all(type(pin['size']) is int and re.fullmatch('[0-9a-f]{64}', pin['sha256'])
                 for pin in AFTER.values())
         and GUARDS == tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER))), 'distinct_assets')
    need(APPLY_COMMAND != '/update-search3-ui-5767' and UNDO_COMMAND != '/rollback-search3-ui-5767'
         and OFFER != 'public-search3-ui-5767-v1' and INVERSE != 'public-search3-ui-5767-v1-rollback'
         and all(APPLY_COMMAND != p.APPLY_COMMAND and UNDO_COMMAND != p.UNDO_COMMAND
                 and OFFER != p.OFFER and INVERSE != p.INVERSE for p in earlier), 'distinct_operation')


def check_predecessor():
    # Keep the native journal and receipt checks, including the immutable
    # run, owner, job, operation, ordered write set and restore proof.
    result = predecessor.original_install(PREDECESSOR_RUN)
    need(result.get('control_source') == PREDECESSOR_CONTROL and result.get('command_comment_id') == 8280619858
         and result.get('snapshot_sha256') == '50bf539f99b997e7804e60d919defb1124c2397aa2874201ba68eaf275aa60d4'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and 'kept' not in result and result.get('changed') == list(predecessor.AFTER)
         and 'media' not in result
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18400283425')
    need(meta.get('id') == 18400283425 and meta.get('digest') == 'sha256:c579d84a48f802ba08af9c1f547674b398f92361cfaa7654b25ea365e9078794'
         and meta.get('name') == f'search3-public-ui-5811-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 1514
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == PREDECESSOR_CONTROL, 'predecessor_artifact')
    job = api('/actions/jobs/164543292952')
    need(job.get('id') == 164543292952 and job.get('run_id') == PREDECESSOR_RUN
         and job.get('run_attempt') == 1 and job.get('name') == predecessor.JOB
         and job.get('head_sha') == PREDECESSOR_CONTROL and job.get('status') == 'completed'
         and job.get('conclusion') == 'success', 'predecessor_job')


def check_stopped_attempt():
    # Pin the exact retained receipt reviewed offline. It proves refusal before
    # executing the remote script, not whether a host-key probe took place.
    command = f'/update-search3-ui-5767 {FAILED_CONTROL} public-search3-ui-5767-v1'
    comment = api(f'/issues/comments/{FAILED_COMMENT}')
    need(comment.get('id') == FAILED_COMMENT
         and comment.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}'
         and comment.get('created_at') == '2026-12-29T23:23:57Z', 'stopped_comment')
    previous.owner(comment, command)
    previous.check_journal({'command_comment_id': FAILED_COMMENT}, command)
    run = api(f'/actions/runs/{FAILED_RUN}')
    need(run.get('id') == FAILED_RUN and run.get('path') == root.WORKFLOW
         and run.get('head_sha') == FAILED_CONTROL and run.get('head_branch') == 'main'
         and run.get('event') == 'issue_comment' and run.get('run_attempt') == 1
         and run.get('status') == 'completed' and run.get('conclusion') == 'failure'
         and run.get('actor', {}).get('id') == run.get('triggering_actor', {}).get('id') == 226193297,
         'stopped_run')
    job = api(f'/actions/jobs/{FAILED_JOB}')
    need(job.get('id') == FAILED_JOB and job.get('run_id') == FAILED_RUN and job.get('run_attempt') == 1
         and job.get('head_sha') == FAILED_CONTROL and job.get('name') == 'search3-ui-5767-public-install'
         and job.get('status') == 'completed' and job.get('conclusion') == 'failure', 'stopped_job')
    meta = api(f'/actions/artifacts/{FAILED_RECEIPT}')
    need(meta.get('id') == FAILED_RECEIPT and meta.get('name') == f'search3-public-ui-5767-{FAILED_RUN}-1'
         and meta.get('digest') == 'sha256:' + FAILED_ZIP and meta.get('size_in_bytes') == 388
         and meta.get('expired') is False and meta.get('workflow_run', {}).get('id') == FAILED_RUN
         and meta.get('workflow_run', {}).get('head_sha') == FAILED_CONTROL, 'stopped_receipt')


def identity(event, env):
    control = env.get('GITHUB_SHA', '')
    comment = event.get('comment', {})
    command = comment.get('body', '')
    original = None
    if command != f'{APPLY_COMMAND} {control} {OFFER}':
        match = re.fullmatch(re.escape(UNDO_COMMAND + ' ' + control + ' ')
                             + r'([1-9][0-9]{0,19}) ' + re.escape(INVERSE), command)
        need(match is not None, 'command')
        original = int(match[1])
    previous.owner(comment, command)
    synthetic = {**event, 'comment': {**comment, 'body': f'{AGE_RECOVERY_PREFIX} {control} {AGE_RECOVERY_OPERATION}'}}
    _, comment_id = readiness_event(synthetic, env, age_recovery=True)
    run = int(env['GITHUB_RUN_ID'])
    history = {PREDECESSOR_RUN, FAILED_RUN, *(p.PREDECESSOR_RUN for p in ui_history())}
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # Delegate pre-5771 checks to the last installer without a pinned merge parent.
    earlier = ui_history()
    base = next(p for p in earlier if p.__name__ == 'search3_public_ui_5765')
    base.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    required = ('search3-ui-5767-public-contracts',
                *(p.CONTRACT_JOB for p in earlier[:earlier.index(base)]), CONTRACT_JOB)
    for name in required:
        rows = [c for c in checks if c.get('name') == name and c.get('head_sha') == reviewed]
        need(rows and root.green(max(rows, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    check_distinct_release()
    pr = api('/pulls/5813')
    need(pr.get('number') == 5813
         and pr.get('head', {}).get('sha') == SOURCE and pr.get('head', {}).get('repo', {}).get('full_name') == root.REPO
         and pr.get('base', {}).get('ref') == 'release/search3-production-ready-v1'
         and pr.get('merged') is True and pr.get('merge_commit_sha') == RELEASE, 'candidate_pr')
    source = api('/git/commits/' + SOURCE)
    need(source.get('tree', {}).get('sha') == TREE, 'candidate_tree')
    release = api('/git/commits/' + RELEASE)
    need(release['tree']['sha'] == TREE and [p['sha'] for p in release['parents']] == [BASE, SOURCE]
         and api('/git/ref/heads/release/search3-production-ready-v1')['object']['sha'] == RELEASE,
         'release_moved')
    for run_id, workflow in ((BUILD, 'build-search3-whole-site-preview'), (BROWSER, 'search3-visual-migration')):
        run = api('/actions/runs/' + str(run_id))
        need(run.get('id') == run_id and run.get('event') == 'pull_request'
             and run.get('path') == f'.github/workflows/{workflow}.yml'
             and run.get('head_sha') == SOURCE and run.get('run_attempt') == 1
             and run.get('status') == 'completed' and run.get('conclusion') == 'success', 'candidate_checks')
    artifacts = root.pages(f'/actions/runs/{BUILD}/artifacts', 'artifacts')
    matching = [a for a in artifacts if a.get('id') == ARTIFACT]
    need(len(matching) == 1 and matching[0].get('expired') is False
         and matching[0].get('digest') == 'sha256:' + ARCHIVE
         and matching[0].get('name') == f'search3-site-preview-{SOURCE}-{BUILD}-1', 'candidate_artifact')
    raw = root.download(ARTIFACT, ARCHIVE)
    need(len(raw) == matching[0]['size_in_bytes'], 'candidate_archive')
    return checked_payload(raw)


def original_install(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'original_control')
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5813-{run_id}-1')
    evidence = previous.evidence_from(artifact)
    result = evidence.get('remote', {})
    need(evidence.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('source') == SOURCE and result.get('run_id') == run_id
         and result.get('control_source') == control and result.get('changed') == list(AFTER) and 'kept' not in result
         and result.get('restored') == [] and 'media' not in result
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('snapshot_verified') is result.get('restore_drill_verified') is True, 'original_receipt')
    command = api('/issues/comments/' + str(result['command_comment_id']))
    previous.owner(command, f'{APPLY_COMMAND} {control} {OFFER}')
    need(command.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}',
         'original_journal')
    return result


def checked_payload(raw):
    """Read pinned regular files in memory. Never unpack or execute the preview site."""
    need(root.sha(raw) == ARCHIVE, 'archive_digest')
    with root.zip_files(raw) as archive:
        name = 'search3-whole-site-preview.tar.gz'
        need(archive.namelist().count(name) == 1, 'candidate_archive')
        content = archive.read(name)
    need(root.sha(content) == TAR_SHA256, 'tar_digest')
    # Some LIVE variants are built alongside the isolated review graph.
    # No review fallback or remapping of arbitrary archive paths is allowed.
    # All projected LIVE files must be present in the artifact. Verify unchanged
    # projections against installed pins without rewriting them on the host.
    required = set(AFTER) | set(LIVE)
    wanted = {('payload/visual-search/live-artifacts/' if k in LIVE else 'payload/') + k: k for k in required}
    need(len(wanted) == len(required), 'candidate_order')
    checked = set()
    payload = {}
    with tarfile.open(fileobj=io.BytesIO(content), mode='r:gz') as package:
        for member in package:
            need(member.name not in ('payload/visual-search/result-styles-v1.js', 'payload/visual-search/result-view-v1.js', 'payload/visual-search/result-view-v2.js', 'payload/visual-search/result-view-v3.js', 'payload/visual-search/result-view-v4.js', 'payload/visual-search/tour-view-v1.js', 'payload/visual-search/tour-view-v2.js', 'payload/visual-search/tour-view-v3.js'), 'legacy_view_payload')
            if member.isfile() and member.name.startswith('payload/visual-search/live-artifacts/'):
                need(member.name in wanted, 'unreviewed_live_asset')
            path = wanted.get(member.name)
            if path is None:
                continue
            pin = AFTER[path] if path in AFTER else BEFORE[path]
            need(path not in checked and member.isfile() and member.mode == 0o644
                 and 0 < member.size == pin['size'] <= root.MAX_BYTES, 'candidate_member')
            data = package.extractfile(member).read()
            need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
            checked.add(path)
            if path in AFTER:
                payload[path] = base64.b64encode(data).decode('ascii')
    need(checked == required and payload.keys() == AFTER.keys(), 'candidate_missing')
    return payload


def remote_program(ident, candidate, accepted):
    pins = {
        'IDENT': ident, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + file_operations + REMOTE + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5813'
    work.mkdir(mode=0o700)
    key, known = work / 'key', work / 'known'
    evidence = {'status': 'blocked_no_replay', 'ssh_requested': False}
    complete = False
    try:
        event = root._tv_json(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
        ident, original, command = identity(event, os.environ)
        evidence.update(ident, predecessor_run=PREDECESSOR_RUN, source_artifact=ARTIFACT, next_release=RELEASE)
        control = ident['control_source']
        check_main(control)
        previous.check_journal(ident, command)
        check_distinct_release()
        check_stopped_attempt()
        if original:
            accepted = original_install(original)
            payload = remote_program(ident, {}, accepted)
        else:
            check_reviewed_control(control)
            candidate = check_candidate()
            check_predecessor()
            payload = remote_program(ident, candidate, None)

        host, user = os.environ['PREVIEW_HOST'], os.environ['PREVIEW_USER']
        need(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}', host)
             and re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'ssh_identity')
        raw = os.environ['PREVIEW_KEY'].replace('\r', '')
        need(0 < len(raw) <= 32768, 'ssh_key')
        if not raw.startswith('-----BEGIN '):
            raw = base64.b64decode(raw, validate=True).decode()
        with key.open('x') as out:
            out.write(raw.rstrip() + '\n')
        key.chmod(0o600)
        scan = root.carrier.run(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host])
        need(0 < len(scan) <= 8192, 'host_key')
        known.write_bytes(scan)
        known.chmod(0o600)
        options = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                   '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                   '-o', 'ConnectTimeout=15']
        previous.check_journal(ident, command)
        check_main(control)
        evidence.update(status='unknown_no_replay', ssh_requested=True)
        root.home_finish_checkpoint(work, evidence)
        output = root.carrier.run(['ssh', *options, user+'@'+host, 'python3 -I -S -B -'],
                                  input=payload.encode(), timeout=180)
        need(len(output) < 16384, 'remote_receipt_size')
        result = root._tv_json(output)
        expected = 'restored_verified' if original else 'installed_verified'
        need(all(result.get(k) == v for k, v in ident.items()) and result.get('source') == SOURCE
             and result.get('operation') == (INVERSE if original else OFFER), 'remote_receipt_identity')
        evidence.update(status=result['status'], remote=result)
        complete = (result['status'] == expected and 'media' not in result
                    and 'kept' not in result and result.get('changed') == (list(reversed(AFTER)) if original else list(AFTER))
                    and result.get('restored') == [] and result.get('snapshot_verified') is True
                    and result.get('restore_drill_verified') is True
                    and result.get('supplier_calls') == result.get('real_leads') == 0)
    except (RuntimeError, KeyError, ValueError, OSError, subprocess.SubprocessError, tarfile.TarError, zipfile.BadZipFile) as error:
        evidence['error_type'] = type(error).__name__
        if isinstance(error, RuntimeError) and re.fullmatch(r'[a-z0-9_]{1,80}', str(error)):
            evidence['error_code'] = str(error)
    finally:
        key.unlink(missing_ok=True)
        known.unlink(missing_ok=True)
        root.home_finish_checkpoint(work, evidence)
    need(complete, 'operation_not_verified_no_replay')


if __name__ == '__main__':
    run()
