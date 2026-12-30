"""Install only the pinned UI files from Search3 #5777 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5773 as predecessor
from search3_public_ui_5773 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = 'c1cfc57a101febf865eba3924d7fa597bfe4691b'
TREE = '32124ec2df8d3d4a18d274ecd4f214fce271550f'
RELEASE = 'e44737e86b9327d83b3f5997d9fc1177db09b35d'
BASE = '873c7327135ae4744c5fedc3fbfc58bc7eba7328'
BUILD = 52746714597
BROWSER = 52746714599
ARTIFACT = 18240115956
ARCHIVE = '71bba01b7d999cc763139d25d3bd73648edf91568c11e8839889791d15019ccd'
TAR_SHA256 = '1bb05ab664551504dbfcc01787f04cbbe7a59cf9141807efbe54369ca7ae6243'
PREDECESSOR_RUN = 52650417795
OFFER = 'public-search3-ui-5777-v1'
INVERSE = 'public-search3-ui-5777-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5777'
UNDO_COMMAND = '/rollback-search3-ui-5777'
JOB = 'search3-ui-5777-public-install'
CONTRACT_JOB = 'search3-ui-5777-public-contracts'


CONTROL_PARENT = '7cbdb371ddf3de656285883eb5a0cc854179da65'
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
# Preserve installed V1 and V2 modules for open documents. Both V3 names
# must be absent. Commit the PHP selector last and roll it back first.
BEFORE = {
    **predecessor.BEFORE, **predecessor.AFTER,
    'visual-search/result-view-v3.js': {'state': 'absent'},
    'visual-search/tour-view-v3.js': {'state': 'absent'},
}
AFTER = {
    'visual-search/result-view-v3.js': asset(169364,
        'f4ff8e49edf303fd12814c508d272bae0c57532bdc6a3037837a65d6a74331be'),
    'visual-search/tour-view-v3.js': asset(145343,
        'fd0f6eea603726f69b24f3a148da7f6ae5bbfdb8548fa0448fb77f5b768584ea'),
    'visual-search/styles.css': asset(258724,
        'c6048453e54e5c198429f1c4291ff0e1919f5cbf308ff0c1d27e4e3c4008547b'),
    'visual-search/initial-form-v1.css': asset(25270,
        '88f7b0384debf2cb7dff1f12f393cd3961467f985809e7d9a710deb7ab63b883'),
    'visual-search/home-mobile-v1.css': asset(1137,
        'a2fccd77e44350b0522d7d6a206079dd40feed3482cf7b182d2476406ed78fc2'),
    'visual-search/home-form-v1.css': asset(63595,
        '622c147bc70025348b203cc8506e0ef5b31d1781a8f6b19c6e7f30462a09fe44'),
    'search3-canonical-profiles-v1.js': asset(13648,
        '4543891318125e43ebbea1e029caf3ef9d220a0c387ed206e117254bed3784da'),
    'visual-search/public-config-v1.js': asset(9672,
        '24110d4a9d21703f17cd062322262f312ad97907beef1caaa20d38d889fba25f'),
    'prototype-search/data.js': asset(143156,
        '837b328d39968587a0995e7166fa2b12cd792f2b59b31126affdf7bca058b70f'),
    'visual-search/app.js': asset(383149,
        'ad62dcc0dd4bb5870b451576724591632f63558cb2011f1540851d1a12cb85a4'),
    'visual-search/public-contact-v1.js': asset(551,
        'cc30642eaf79dd156d514575df8acb0bc905a74e717c155496be2ffc57c104c6'),
    'visual-search/home-form-v1.js': asset(94391,
        '4811daa5887c933e7d1a392426c761e63e159872b2e58d498a017e82f5187818'),
    'visual-search/home-data-v1.js': asset(24311,
        '0e2b7eddb93d7985edc48b353180841a3ff08c2cdc63582003de4addae5c7f2b'),
    'visual-search/public-data-v1.js': asset(86650,
        '33792ff7b97ff686cf5a0560b0188a10673c1733d75daa1b8022b99f4811a937'),
    'visual-search/public-app-v1.js': asset(275158,
        'cb750297cc3672549e09558d2e66a227ca5e0a5c0a81e8fdfb9725cdf4bca2bc'),
    'visual-search/result-styles-v1.js': asset(212100,
        'a62b37a7fe2adb05e56c75cd780c2f6c312c6d45f61f98c0ab92f3b305238fa3'),
    'visual-search/entry-styles-v1.css': asset(75860,
        '6bdc9bb671e918af5b76e47163abd91c4e3d9d0a9301b3a64969a30c2aba97f2'),
    'visual-search/entry-app-v1.js': asset(139632,
        'f11cad32a362d0619ba047f98415859bc91740e012e9b54cbb0d06226ffca61f'),
    'home-v1.php': asset(12507,
        '70f187bce3bf631cc80e199c804423543563d2df459c8a89c2c09c203d10c0e1'),
    'visual-search/entry-v1.php': asset(57855,
        '29a78f03d26c51e9e0e30228740a2af936bb97a859160fb940823e7e51f86f0c'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def check_distinct_release():
    predecessor.check_distinct_release()
    installed = predecessor.predecessor
    need(BASE == predecessor.RELEASE == '873c7327135ae4744c5fedc3fbfc58bc7eba7328'
         and CONTROL_PARENT == '7cbdb371ddf3de656285883eb5a0cc854179da65' and PREDECESSOR_RUN == 52650417795
         and SOURCE not in (FAILED_SOURCE, UI_BASE, installed.SOURCE, predecessor.SOURCE, BASE)
         and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE not in (FAILED_TREE, installed.TREE, predecessor.TREE), 'distinct_source')
    need(ARTIFACT not in (FAILED_ARTIFACT, installed.ARTIFACT, predecessor.ARTIFACT)
         and ARCHIVE not in (FAILED_ARCHIVE, installed.ARCHIVE, predecessor.ARCHIVE)
         and TAR_SHA256 not in (FAILED_TAR, installed.TAR_SHA256, predecessor.TAR_SHA256)
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint(
             {FAILED_BUILD, FAILED_BROWSER, installed.BUILD, installed.BROWSER, predecessor.BUILD, predecessor.BROWSER}),
         'distinct_artifact')
    views = ('visual-search/result-view-v3.js', 'visual-search/tour-view-v3.js')
    need(tuple(AFTER)[:2] == views and tuple(AFTER)[-2:] == ('home-v1.php', 'visual-search/entry-v1.php')
         and {name for name, row in BEFORE.items() if row['state'] == 'absent'} == set(views)
         and AFTER['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and all(AFTER[k]['sha256'] != BEFORE[k].get('sha256') for k in AFTER)
         and all(AFTER['visual-search/' + name]['size'] < BEFORE['visual-search/' + name]['size']
                 for name in ('entry-app-v1.js', 'home-form-v1.js', 'public-data-v1.js', 'styles.css')),
         'distinct_assets')
    need(APPLY_COMMAND not in ('/update-search3-ui-5767', installed.APPLY_COMMAND, predecessor.APPLY_COMMAND)
         and UNDO_COMMAND not in ('/rollback-search3-ui-5767', installed.UNDO_COMMAND, predecessor.UNDO_COMMAND)
         and OFFER not in ('public-search3-ui-5767-v1', installed.OFFER, predecessor.OFFER)
         and INVERSE not in ('public-search3-ui-5767-v1-rollback', installed.INVERSE, predecessor.INVERSE),
         'distinct_operation')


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
    history = (PREDECESSOR_RUN, predecessor.PREDECESSOR_RUN, FAILED_RUN)
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # The prior review also pins its own merge parent. Check the same chain
    # against this merge and require every intervening UI contract below.
    predecessor.predecessor.predecessor.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    frozen = [c for c in checks if c.get('name') == 'search3-ui-5767-public-contracts' and c.get('head_sha') == reviewed]
    need(frozen and root.green(max(frozen, key=lambda c: c['id'])), 'frozen_checks')
    first = [c for c in checks if c.get('name') == predecessor.predecessor.CONTRACT_JOB
             and c.get('head_sha') == reviewed]
    need(first and root.green(max(first, key=lambda c: c['id'])), 'first_install_checks')
    installed = [c for c in checks if c.get('name') == predecessor.CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(installed and root.green(max(installed, key=lambda c: c['id'])), 'predecessor_checks')
    named = [c for c in checks if c.get('name') == CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(named and root.green(max(named, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    check_distinct_release()
    pr = api('/pulls/5777')
    need(pr.get('number') == 5777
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5777-{run_id}-1')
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
    work = temp / 'search3-public-ui-5777'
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
            predecessor.original_install(PREDECESSOR_RUN)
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
        changed = list(reversed(AFTER)) if original else list(AFTER)
        complete = (result['status'] == expected and result.get('changed') == changed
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
