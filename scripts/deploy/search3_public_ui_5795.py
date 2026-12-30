"""Install only the pinned UI files from Search3 #5795 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5793 as predecessor
from search3_public_ui_5793 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = 'aca69a96e3da89a6f41fbcd15379273fc81d0dda'
TREE = '3881bead6e3de484a1f2558615ccd3641dbb4374'
RELEASE = '0aff48ab1d3b34425a5f08098a5f942a978f87ca'
BASE = 'c11b4933cf6a08e8aef3e3920cabee6e904d8996'
BUILD = 52845438969
BROWSER = 52845438904
ARTIFACT = 18279308728
ARCHIVE = '3fc717ad368f4323d3d6deca46cb7443569998c73d74cf2c188f7d5f7cf63bb0'
TAR_SHA256 = '33aae39be8d4eaee74af18cd6b70171d4b686b80e0cad56eb2cbf4596f9dd233'
PREDECESSOR_RUN = 52842862086
OFFER = 'public-search3-ui-5795-v1'
INVERSE = 'public-search3-ui-5795-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5795'
UNDO_COMMAND = '/rollback-search3-ui-5795'
JOB = 'search3-ui-5795-public-install'
CONTRACT_JOB = 'search3-ui-5795-public-contracts'


PREDECESSOR_CONTROL = '91f9ce83b3cbce1779af3aa9ed5913e64cbe5cf4'
CONTROL_PARENT = '91f9ce83b3cbce1779af3aa9ed5913e64cbe5cf4'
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
MEALS = ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php')
DB = 'data/db-v1.php'
DB_PINS = ('c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13', 'ca7f11d6ec53e0cd3d4464e0f645f15b761bb734da1323689479838868d4abc4')
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER, **{p: {'state': 'absent'} for p in MEALS}}
AFTER = {
    'data/anytour-search-meal-catalog-v1.php': asset(9423,
        '41f93859397539bdf2a46d29bcf7a7c51e45cf8bd82364b0366abb9720f5ed63'),
    'data/search3-meal-catalog-read-v1.php': asset(3348,
        '6b412955b43bed889f4ef4e71f6a3503a57e8a14b07c8af460c2d6a5a0b4c18f'),
    'visual-search/home-data-v1.js': asset(23876,
        '77de902011d50acad431ca1f4717b6467bf0df38308540004b3d9c80b308c686'),
    'visual-search/home-form-v1.js': asset(87676,
        'f088884c39b631576a4ddf3014850aa3f869b7a33977325bf9557b28f4c8f705'),
    'visual-search/home-form-v1.css': asset(61310,
        '200e5d80d3ead31a9165795a2fe5607efbfad5fba27bda142a51a78c77ec08fa'),
    'visual-search/entry-app-v1.js': asset(138790,
        '598f50385ee2dabbbb8bcd2499c884b2e10c0fff7784b984ff5985315e02010e'),
    'visual-search/result-styles-v1.js': asset(95942,
        '59e77c1318004e41cfbf021c0468851d6f8a33d9f0d6fc6dd10ffa6b1d35b318'),
    'visual-search/entry-styles-v1.css': asset(73578,
        '493639f7f91dad7cc081084a9fbee02ca111beb1e5f2fef36d9962c51c2ae6a9'),
}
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
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def ui_history():
    current = predecessor
    releases = []
    for expected in (5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5765, 5763, 5760, 5755, 5686):
        need(current.__name__ == f'search3_public_ui_{expected}', 'ui_history')
        releases.append(current)
        current = current.predecessor
    return tuple(releases)


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = ui_history()
    need(BASE == predecessor.RELEASE == 'c11b4933cf6a08e8aef3e3920cabee6e904d8996'
         and CONTROL_PARENT == '91f9ce83b3cbce1779af3aa9ed5913e64cbe5cf4' and PREDECESSOR_RUN == 52842862086
         and PREDECESSOR_CONTROL == '91f9ce83b3cbce1779af3aa9ed5913e64cbe5cf4'
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE not in (p.SOURCE, p.RELEASE) and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and PREDECESSOR_RUN not in (FAILED_RUN, BUILD, BROWSER)
         and all(PREDECESSOR_RUN != p.PREDECESSOR_RUN for p in earlier)
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/home-form-v1.css', 'visual-search/entry-app-v1.js', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css')
         and MEALS == ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php') and tuple(AFTER)[:2] == MEALS
         and DB == 'data/db-v1.php' and DB in GUARDS and DB_PINS == ('c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13', 'ca7f11d6ec53e0cd3d4464e0f645f15b761bb734da1323689479838868d4abc4')
         and len(BEFORE) == 53 and set(MEALS).isdisjoint(predecessor.BEFORE)
         and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER, **{p: {'state': 'absent'} for p in MEALS}}
         and all(row['state'] == 'present' for p, row in BEFORE.items() if p not in MEALS)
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
        ))
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == '0644'
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES
                 and (k in MEALS or (BEFORE[k]['mode'] == '0644' and AFTER[k]['sha256'] != BEFORE[k]['sha256']))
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
    need(result.get('control_source') == PREDECESSOR_CONTROL and result.get('command_comment_id') == 8235098395
         and result.get('snapshot_sha256') == '5a2606ce7b34d26c7cd7b31af3de226aee388fa5008d8dc8826851f370e19072'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and 'media' not in result
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18277319171')
    need(meta.get('id') == 18277319171 and meta.get('digest') == 'sha256:6c4450bc1b844d7d950f0ea81a1311e19dc3698efc55a2078d96ab3261b35f8e'
         and meta.get('name') == f'search3-public-ui-5793-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 598
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == PREDECESSOR_CONTROL, 'predecessor_artifact')
    job = api('/actions/jobs/163580667178')
    need(job.get('id') == 163580667178 and job.get('run_id') == PREDECESSOR_RUN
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
    pr = api('/pulls/5795')
    need(pr.get('number') == 5795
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


def complete_scope(result, original=None):
    kept = result.get('kept')
    if not isinstance(kept, list) or kept != [key for key in MEALS if key in kept]:
        return False
    if original is not None and original.get('kept') != kept:
        return False
    changed = [key for key in AFTER if key not in kept]
    if original is not None:
        changed.reverse()
    return result.get('changed') == changed


# All files start from the exact previous graph. Only the two additions
# can be present at their exact candidate digest, mode and owner. Preserve
# those inodes as guards, including during an inverse transaction.
MEAL_PREFLIGHT = r'''
  db,identity,body=public.read(DB,True)
  require((db,identity)==guards[DB] and db.get('sha256') in DB_PINS
          and b'function v2_data_db(): PDO' in body,'database_helper')
  if ACCEPTED is None:
   kept=[p for p in MEALS if baseline[p][0]==AFTER[p]]
  else:
   kept=ACCEPTED.get('kept')
   require(isinstance(kept,list) and kept==[p for p in MEALS if p in kept]
           and ACCEPTED.get('changed')==[p for p in AFTER if p not in kept],'inverse_scope')
  for path in kept:
   row,ident=baseline.pop(path)
   require(row==AFTER[path] and ident[6]==os.getuid(),'kept_meal')
   guards[path]=(row,ident)
  GUARDED=GUARDED+tuple(kept)
  AFTER={p:v for p,v in AFTER.items() if p not in kept}
  result['kept']=kept
'''


def transaction_code():
    # Keep the reviewed file primitive implementation and its original
    # preconditions. Bind the narrowed lists locally for this invocation.
    signature = 'def transaction(public_name, backup_name):'
    marker = '  baseline=public.inventory(tuple(AFTER))'
    need(REMOTE.count(signature) == REMOTE.count(marker) == 1, 'transaction_template')
    return REMOTE.replace(signature, 'def transaction(public_name, backup_name, AFTER=AFTER, GUARDED=GUARDED):').replace(
        marker, marker + MEAL_PREFLIGHT)


def original_install(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'original_control')
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5795-{run_id}-1')
    evidence = previous.evidence_from(artifact)
    result = evidence.get('remote', {})
    need(evidence.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('source') == SOURCE and result.get('run_id') == run_id
         and result.get('control_source') == control and complete_scope(result)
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
    wanted = {'payload/' + key: key for key in AFTER}
    payload = {}
    with tarfile.open(fileobj=io.BytesIO(content), mode='r:gz') as package:
        for member in package:
            need(member.name not in ('payload/visual-search/result-view-v1.js',
                                     'payload/visual-search/tour-view-v1.js',
                                     'payload/visual-search/result-view-v2.js',
                                     'payload/visual-search/tour-view-v2.js'), 'legacy_view_payload')
            path = wanted.get(member.name)
            if path is None:
                continue
            pin = AFTER[path]
            need(path not in payload and member.isfile() and member.mode == 0o644
                 and 0 < member.size == pin['size'] <= root.MAX_BYTES, 'candidate_member')
            data = package.extractfile(member).read()
            need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
            payload[path] = base64.b64encode(data).decode('ascii')
    need(payload.keys() == AFTER.keys(), 'candidate_missing')
    return payload


def remote_program(ident, candidate, accepted):
    pins = {
        'MEALS': MEALS, 'DB': DB, 'DB_PINS': DB_PINS,
        'IDENT': ident, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + file_operations + transaction_code() + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5795'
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
                    and complete_scope(result, accepted if original else None)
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
