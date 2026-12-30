"""Install only the pinned UI files from Search3 #5787 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5785 as predecessor
from search3_public_ui_5785 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '72ebeb17c5860058ee385824537825d4cfda7e89'
TREE = '29e31308fc2b99c9884d4c71e1b9eee6b885b772'
RELEASE = 'cfe697680a78e2bc489bbd1e021f87c2e2fcb5a3'
BASE = 'effff7646ed225316bbeb681299799335e4cb9ce'
BUILD = 52820054336
BROWSER = 52820054534
ARTIFACT = 18269449551
ARCHIVE = 'dfaec93e610dce5145a8513beae592116696a4b0dca80d5ffef66b1389cb3079'
TAR_SHA256 = '033417d554c9e7dfa3a4883de0e8e74e6af3c768b23a18e90aaaa14075e83eb4'
PREDECESSOR_RUN = 52797599144
OFFER = 'public-search3-ui-5787-v1'
INVERSE = 'public-search3-ui-5787-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5787'
UNDO_COMMAND = '/rollback-search3-ui-5787'
JOB = 'search3-ui-5787-public-install'
CONTRACT_JOB = 'search3-ui-5787-public-contracts'


CONTROL_PARENT = '78f2727a6c2605b781b761056da9734d8673ad80'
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
# Keep legacy views pinned. Publish the PHP selector last and restore it first.
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER}
AFTER = {
    'prototype-search/calendar-exact-hotel-v1.js': asset(4618,
        'b79e58e7acf9548dd03a17d7ac4399622736d40ee0ac0f63e74e14afe4d70b60'),
    'prototype-search/source-receipt-v1.js': asset(5315,
        '44ee369b1ae218d0f83e3df42c77fcc5806c60ab1e3f898e4db7f0df4a516a95'),
    'visual-search/public-url-v1.js': asset(5858,
        'cd3f373d947cdc1439b03d0d3be95416a77171e4802dc45b80efe3ef087b458e'),
    'visual-search/home-data-v1.js': asset(24311,
        'a49b3f5a469efe17ba76b9389b88f1dd314702042becea51ff369a64b1201838'),
    'visual-search/home-form-v1.js': asset(92104,
        '6ba716446a4051dbfc7e20c02a996cabff82632a26c58821640c04eb9bcaaeb2'),
    'visual-search/home-form-v1.css': asset(63246,
        '0f4be539edbbff6873a0357093d03cd43b26f0a1296d05cd4d675390cb641d71'),
    'visual-search/home-mobile-v1.css': asset(1095,
        '8fa2e38dd243e24a83f96ada3f33d48962031b6fcc1fc5a1ee484d1ca3bfe81c'),
    'visual-search/result-styles-v1.js': asset(94798,
        'c37de370b9cb0f824cfb1b940a66e6ef038f2032a005d2299f77eb2dba666b21'),
    'visual-search/entry-styles-v1.css': asset(75514,
        '264dbf2c2e3bffc8a834d0c59bce07c8a618595d822764d8d5de5675d7d2cbd3'),
    'visual-search/public-bootstrap-v1.js': asset(12045,
        '7caf5bcc339f9e4df826c0d43ec3a6cb31bd5d327310d5757c03dbbd80f6b2c3'),
    'visual-search/entry-v1.php': asset(62846,
        '1c1279afd204f690fa58c1be88c5812777d8a9633ea0953e6845fc4167ca9071'),
}
EXPECTED = {
    'prototype-search/calendar-exact-hotel-v1.js': (4618, 'b79e58e7acf9548dd03a17d7ac4399622736d40ee0ac0f63e74e14afe4d70b60'),
    'prototype-search/source-receipt-v1.js': (5315, '44ee369b1ae218d0f83e3df42c77fcc5806c60ab1e3f898e4db7f0df4a516a95'),
    'visual-search/public-url-v1.js': (5858, 'cd3f373d947cdc1439b03d0d3be95416a77171e4802dc45b80efe3ef087b458e'),
    'visual-search/home-data-v1.js': (24311, 'a49b3f5a469efe17ba76b9389b88f1dd314702042becea51ff369a64b1201838'),
    'visual-search/home-form-v1.js': (92104, '6ba716446a4051dbfc7e20c02a996cabff82632a26c58821640c04eb9bcaaeb2'),
    'visual-search/home-form-v1.css': (63246, '0f4be539edbbff6873a0357093d03cd43b26f0a1296d05cd4d675390cb641d71'),
    'visual-search/home-mobile-v1.css': (1095, '8fa2e38dd243e24a83f96ada3f33d48962031b6fcc1fc5a1ee484d1ca3bfe81c'),
    'visual-search/result-styles-v1.js': (94798, 'c37de370b9cb0f824cfb1b940a66e6ef038f2032a005d2299f77eb2dba666b21'),
    'visual-search/entry-styles-v1.css': (75514, '264dbf2c2e3bffc8a834d0c59bce07c8a618595d822764d8d5de5675d7d2cbd3'),
    'visual-search/public-bootstrap-v1.js': (12045, '7caf5bcc339f9e4df826c0d43ec3a6cb31bd5d327310d5757c03dbbd80f6b2c3'),
    'visual-search/entry-v1.php': (62846, '1c1279afd204f690fa58c1be88c5812777d8a9633ea0953e6845fc4167ca9071'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = (predecessor, predecessor.predecessor, predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor, predecessor.predecessor.predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.predecessor)
    need(BASE == predecessor.RELEASE == 'effff7646ed225316bbeb681299799335e4cb9ce'
         and CONTROL_PARENT == '78f2727a6c2605b781b761056da9734d8673ad80' and PREDECESSOR_RUN == 52797599144
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE != p.SOURCE and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == ('prototype-search/calendar-exact-hotel-v1.js', 'prototype-search/source-receipt-v1.js', 'visual-search/public-url-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/home-form-v1.css', 'visual-search/home-mobile-v1.css', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css', 'visual-search/public-bootstrap-v1.js', 'visual-search/entry-v1.php')
         and len(BEFORE) == 51 and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER}
         and all(row['state'] == 'present' for row in BEFORE.values())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and 'visual-search/entry-v1.php' not in GUARDS and 'home-v1.php' in GUARDS
         and 'visual-search/public-app-v1.js' in GUARDS
         and tuple(EXPECTED) == tuple(AFTER) and set(AFTER) <= set(BEFORE)
         and all(name in GUARDS for name in ('home-v1.php', 'poisk-turov/index.php', 'visual-search/public-app-v1.js', 'visual-search/entry-app-v1.js', 'visual-search/app.js', 'visual-search/public-data-v1.js', 'visual-search/public-build.json', 'visual-search/public-analytics-v1.js', 'analytics-v4.js', 'runtime-v3.js', 'visual-search/result-view-v3.js', 'visual-search/tour-view-v3.js'))
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == BEFORE[k]['mode'] == '0644'
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES and AFTER[k]['sha256'] != BEFORE[k]['sha256']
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
    need(result.get('control_source') == CONTROL_PARENT and result.get('command_comment_id') == 8228257633
         and result.get('snapshot_sha256') == '3fa4bb02cf6bc2d5ad305f9aa65edcb92b0e4178b6f6c88ecf75009284f7d8d9'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18260627404')
    need(meta.get('id') == 18260627404 and meta.get('digest') == 'sha256:3dc034dc301142218ba0230fc9ef24aa49386b87bb9f079744493e67b22d48cb'
         and meta.get('name') == f'search3-public-ui-5785-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 611
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == CONTROL_PARENT, 'predecessor_artifact')
    job = api('/actions/jobs/163426601443')
    need(job.get('id') == 163426601443 and job.get('run_id') == PREDECESSOR_RUN
         and job.get('run_attempt') == 1 and job.get('name') == predecessor.JOB
         and job.get('head_sha') == CONTROL_PARENT and job.get('status') == 'completed'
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
    history = (PREDECESSOR_RUN, predecessor.PREDECESSOR_RUN, predecessor.predecessor.PREDECESSOR_RUN,
               predecessor.predecessor.predecessor.PREDECESSOR_RUN,
               predecessor.predecessor.predecessor.predecessor.PREDECESSOR_RUN,
               predecessor.predecessor.predecessor.predecessor.predecessor.PREDECESSOR_RUN,
               predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.PREDECESSOR_RUN, FAILED_RUN)
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # The prior review also pins its own merge parent. Check the same chain
    # against this merge and require every intervening UI contract below.
    predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    frozen = [c for c in checks if c.get('name') == 'search3-ui-5767-public-contracts' and c.get('head_sha') == reviewed]
    need(frozen and root.green(max(frozen, key=lambda c: c['id'])), 'frozen_checks')
    original_contract = predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.CONTRACT_JOB
    original = [c for c in checks if c.get('name') == original_contract and c.get('head_sha') == reviewed]
    need(original and root.green(max(original, key=lambda c: c['id'])), 'original_contract_checks')
    original_ui = predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.CONTRACT_JOB
    earlier = [c for c in checks if c.get('name') == original_ui and c.get('head_sha') == reviewed]
    need(earlier and root.green(max(earlier, key=lambda c: c['id'])), 'original_ui_checks')
    first_contract = predecessor.predecessor.predecessor.predecessor.predecessor.CONTRACT_JOB
    initial = [c for c in checks if c.get('name') == first_contract and c.get('head_sha') == reviewed]
    need(initial and root.green(max(initial, key=lambda c: c['id'])), 'first_ui_checks')
    first_ui = [c for c in checks if c.get('name') == predecessor.predecessor.predecessor.predecessor.CONTRACT_JOB
                and c.get('head_sha') == reviewed]
    need(first_ui and root.green(max(first_ui, key=lambda c: c['id'])), 'initial_install_checks')
    earliest = [c for c in checks if c.get('name') == predecessor.predecessor.predecessor.CONTRACT_JOB
                and c.get('head_sha') == reviewed]
    need(earliest and root.green(max(earliest, key=lambda c: c['id'])), 'earliest_install_checks')
    first = [c for c in checks if c.get('name') == predecessor.predecessor.CONTRACT_JOB
             and c.get('head_sha') == reviewed]
    need(first and root.green(max(first, key=lambda c: c['id'])), 'first_install_checks')
    installed = [c for c in checks if c.get('name') == predecessor.CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(installed and root.green(max(installed, key=lambda c: c['id'])), 'predecessor_checks')
    named = [c for c in checks if c.get('name') == CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(named and root.green(max(named, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    check_distinct_release()
    pr = api('/pulls/5787')
    need(pr.get('number') == 5787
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5787-{run_id}-1')
    evidence = previous.evidence_from(artifact)
    result = evidence.get('remote', {})
    need(evidence.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('source') == SOURCE and result.get('run_id') == run_id
         and result.get('control_source') == control and result.get('changed') == list(AFTER)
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


MEDIA_PROOF = {'sha256': '60da418b01d45f71f79ae1bbf0779ff4102e4564e0c5cd0ec5411ef6c3d303e8',
               'webp': 2220, 'sets': 555,
               'projection': '397995576ef55e881133676367daae8a0c058f302acb465f0fcaba386a171f83'}
MEDIA_COMMIT = 'e1073d74fb27d30d77f64aeb3d7b61c2f69cbaaa'
MEDIA_BLOB = 'ea6933d71c69c7bf1cf7db4dc9423ce173e7065c'
MEDIA_BYTES = 55708777


def media_archive():
    # The static package is data only. Keep the executable UI artifact separate.
    import urllib.request
    tree = api('/git/trees/' + MEDIA_COMMIT)
    files = tree.get('tree', [])
    need(tree.get('truncated') is False and len(files) == 1
         and files[0]['type'] == 'blob' and files[0]['mode'] == '100644'
         and files[0]['path'] == 'hotel-covers-397995576ef5.zip'
         and files[0]['sha'] == MEDIA_BLOB and files[0]['size'] == MEDIA_BYTES, 'media_source')

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    req = urllib.request.Request(f'https://api.github.com/repos/{root.REPO}/git/blobs/{MEDIA_BLOB}',
                                 headers={'Accept': 'application/vnd.github.raw+json',
                                          'Authorization': 'Bearer ' + os.environ['GH_TOKEN']})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=90) as response:
        data = response.read(MEDIA_BYTES + 1)
    need(len(data) == MEDIA_BYTES and root.sha(data) == MEDIA_PROOF['sha256'], 'media_checksum')
    return data


def remote_command(program):
    # Read exactly the reviewed installation code. The following raw ZIP is
    # read as data only, keeping it outside the Python source and parser.
    size = len(program)
    need(0 < size < 4 * 1024 * 1024, 'remote_size')
    return ("python3 -I -S -B -c 'import sys,hashlib;"
            f"src=sys.stdin.buffer.read({size});"
            f"ok=hashlib.sha256(src).hexdigest()==\"{root.sha(program)}\";"
            "ok or sys.exit(1);exec(compile(src,\"<search3>\",\"exec\"))'")


MEDIA_REMOTE = r'''
def install_media(public,base):
 import io,re,zipfile,sys
 name='hotel-media-v1'
 pin=MEDIA_PROOF['sha256']
 MEDIA_RAW=sys.stdin.buffer.read(55708778)
 require(type(MEDIA_RAW) is bytes and len(MEDIA_RAW)==55708777 and digest(MEDIA_RAW)==pin,'media_archive')
 ps=os.fstat(base.fd)
 require(ps.st_uid==os.getuid() and stat.S_IMODE(ps.st_mode)==0o700 and ps.st_dev==os.fstat(public.fd).st_dev
         and ps.st_ino!=os.fstat(public.fd).st_ino,'media_roots')
 # All names are derived from verified digests. Never extract archive paths.
 with zipfile.ZipFile(io.BytesIO(MEDIA_RAW)) as z:
  entries=z.infolist()
  require(len(entries)==2221 and all(stat.S_ISREG(e.external_attr>>16) and e.flag_bits==0
          and 0<e.file_size<=160000 for e in entries),'media_size')
  projection='hotel-covers-397995576ef5.json'
  mapping=z.read(projection)
  require(digest(mapping)==MEDIA_PROOF['projection'],'map_digest')
  pairs=json.loads(mapping)
  require(type(pairs) is dict and len(pairs)==MEDIA_PROOF['sets']
          and all(re.fullmatch(r'[1-9][0-9]?/[A-Za-z0-9_-][A-Za-z0-9_.-]*',p)
                  and re.fullmatch('[a-f0-9]{32}',key) for p,key in pairs.items()),'media_mapping')
  keys=set(pairs.values())
  require(len(keys)==MEDIA_PROOF['sets'],'media_count')
  pictures={}
  for key in sorted(keys):
   h=hashlib.sha256()
   for width in (64,128,384,768):
    path=key[:2]+'/'+key+'-'+str(width)+'.webp'
    raw=z.read(name+'/'+path)
    require(raw[:4]==b'RIFF' and raw[8:16]==b'WEBPVP8 ' and int.from_bytes(raw[4:8],'little')+8==len(raw),'media_webp')
    pictures[path]=digest(raw);h.update(raw)
   require(h.hexdigest()[:32]==key,'media_digest')
  require({e.filename for e in entries}=={projection}|{name+'/'+p for p in pictures},'media_scope')

  def check(owner,folder,paths,mode):
   # Reject foreign entries, links and mismatched permissions even on reuse.
   dirs={'':set()}
   for path in paths:
    first,sep,last=path.partition('/')
    dirs[''].add(first)
    if sep:dirs.setdefault('/'+first,set()).add(last)
   stamps={}
   for suffix,expected in dirs.items():
    with owner.parent(folder+suffix+'/check') as (fd,_):
     if fd is None and not suffix:return None
     require(fd is not None,'media_missing')
     info=os.fstat(fd);stamps[suffix]=stamp(info)
     require(info.st_uid==os.getuid() and stat.S_IMODE(info.st_mode)==mode,'media_directory')
     handle=os.open('.',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
     try:
      found=set()
      with os.scandir(handle) as items:
       for item in items:
        require(item.name in expected,'media_foreign')
        found.add(item.name)
      require(found==expected,'media_incomplete')
     finally:os.close(handle)
   for path,sha in paths.items():
    row,identity,_=owner.read(folder+'/'+path)
    require(row.get('sha256')==sha and row['mode']==('0644' if mode==0o755 else '0600')
            and identity[6]==os.getuid(),'media_file')
   for suffix,identity in stamps.items():
    with owner.parent(folder+suffix+'/check') as (fd,_):
     require(fd is not None and stamp(os.fstat(fd))==identity,'media_race')
   return stamps[''][:-1]

  target='visual-search/'+projection
  expected={'state':'present','mode':'0644','size':len(mapping),'sha256':MEDIA_PROOF['projection']}
  before,identity,_=public.read(target)
  require(before==ABSENT or (before==expected and identity[6]==os.getuid()),'foreign_projection')
  targets=((public,pictures,0o755),)
  plans=[]
  for owner,paths,mode in targets:
   current=check(owner,name,paths,mode)
   plans.append([owner,paths,mode,current,None])
  for plan in plans:
   owner,paths,mode,current,_=plan
   if current is not None:continue
   stage='stage-media-'+os.urandom(16).hex()
   for folder in [stage]+sorted({stage+'/'+p[:2] for p in paths if '/' in p}):
    with base.parent(folder) as (fd,leaf):
     os.mkdir(leaf,0o700,dir_fd=fd)
     d=os.open(leaf,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
     try:os.fchmod(d,mode);os.fsync(d)
     finally:os.close(d)
     sync(fd)
   for path in paths:
    base.create(stage+'/'+path,z.read(name+'/'+path),0o644 if owner is public else 0o600)
   plan[3:]=[check(base,stage,paths,mode),stage]
   require(plan[3] is not None,'media_stage')
  # Publish complete immutable photos first. Readers switch separately.
  for owner,paths,mode,identity,stage in plans:
   if stage:
    with base.parent(stage) as (src,leaf),owner.parent(name) as (dst,folder_name):
     require(inode(os.stat(leaf,dir_fd=src,follow_symlinks=False))==identity,'media_stage_race')
     move_noreplace(src,leaf,dst,folder_name)
     sync(src);sync(dst)
   require(check(owner,name,paths,mode)==identity,'media_readback')
  if before==ABSENT:
   temp='stage-map-'+os.urandom(16).hex()
   base.create(temp,mapping,0o644)
   require(base.read(temp)[0]==expected,'projection_stage')
   with base.parent(temp) as (src,leaf),public.parent(target) as (dst,new):
    require(dst is not None,'projection_parent')
    move_noreplace(src,leaf,dst,new)
    sync(src);sync(dst)
  info,ident,_=public.read(target)
  require(info==expected and ident[6]==os.getuid(),'projection_readback')
  require(len(pictures)==MEDIA_PROOF['webp'],'media_count')
 return MEDIA_PROOF
'''


def remote_program(ident, candidate, accepted):
    pins = {
        'IDENT': ident, 'MEDIA_PROOF': MEDIA_PROOF, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    marker = "  require(public.inventory(GUARDED)==guards and public.inventory(tuple(AFTER))==baseline,'prewrite_race')"
    need(REMOTE.count(marker) == 1, 'media_order')
    # Publish immutable WebPs after the restore drill and before enabling
    # discovery in the application. Retain them for open tabs on rollback.
    transaction = REMOTE.replace(marker, marker + """
  if ACCEPTED is None:
   result['media']=install_media(public,base)
   require(result['media']==MEDIA_PROOF,'media_receipt')
""" + marker)
    return prefix + file_operations + MEDIA_REMOTE + transaction + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5787'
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

        program = payload.encode()
        command_line = remote_command(program)
        media = b'' if original else media_archive()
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
        output = root.carrier.run(['ssh', *options, user+'@'+host, command_line],
                                  input=program+media, timeout=240)
        need(len(output) < 16384, 'remote_receipt_size')
        result = root._tv_json(output)
        expected = 'restored_verified' if original else 'installed_verified'
        need(all(result.get(k) == v for k, v in ident.items()) and result.get('source') == SOURCE
             and result.get('operation') == (INVERSE if original else OFFER), 'remote_receipt_identity')
        evidence.update(status=result['status'], remote=result)
        changed = list(reversed(AFTER)) if original else list(AFTER)
        complete = ((original or result.get('media') == MEDIA_PROOF)
                    and result['status'] == expected and result.get('changed') == changed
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
