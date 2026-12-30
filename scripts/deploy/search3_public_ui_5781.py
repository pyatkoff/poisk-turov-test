"""Install only the pinned UI files from Search3 #5781 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5779 as predecessor
from search3_public_ui_5779 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '7abe0c660a28f4ce62777aca42dfa9f34ca2100f'
TREE = '42ee3bba609939fc00a3d3ad5e7b8b16067f0b6e'
RELEASE = '441aee0bb5541a55c00877685f17bd0756523814'
BASE = '7b6d4752205b1d0d10a26b868ad90da3cb39cc66'
BUILD = 52775251145
BROWSER = 52775251288
ARTIFACT = 18251127444
ARCHIVE = 'b08042554aef323c44aac8792751ae504f8723d04ce1a6f30bf68b649ce2d0cc'
TAR_SHA256 = '6347aad0d13975beb35e5e200a684771feec19ce5f918cbb88e2652142fd45d4'
PREDECESSOR_RUN = 52769412078
OFFER = 'public-search3-ui-5781-v1'
INVERSE = 'public-search3-ui-5781-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5781'
UNDO_COMMAND = '/rollback-search3-ui-5781'
JOB = 'search3-ui-5781-public-install'
CONTRACT_JOB = 'search3-ui-5781-public-contracts'


CONTROL_PARENT = '16aa7fad7cf8cf356cd735e89597e29683fe1efd'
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
# The home pair and the result CSS dependency chain switch first.
# Keep both fallback paths in place. Switch the PHP selector last.
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER}
AFTER = {
    'visual-search/home-data-v1.js': asset(24311,
        '4d10aa700d69598724d078c1575561b389d7c35d0bec636146fb85ccbffa836a'),
    'visual-search/home-form-v1.js': asset(94441,
        'bc52eff7be7a6e3fe324fe3db47881931e0d87f12003c8a0334ee56b6a53586e'),
    'visual-search/result-styles-v1.js': asset(103834,
        'c93086051f530d2d382372668db64fe1cced275ab5548d281a176d9ae5896037'),
    'visual-search/entry-styles-v1.css': asset(75860,
        '662509f8cba10f6d6d4633650376cc57157b646b496461ebca193d3fd54ab768'),
    'visual-search/entry-app-v1.js': asset(139664,
        'd18300eaa912e9261125f74f2252b60d24f75aa153d754f2c2ec2a75d4f735dd'),
    'visual-search/entry-v1.php': asset(59879,
        '70250eddb4ac7c72c94e4d2aedea12c6b4895d0a22d6bc9c3fe1e9333e390789'),
}
EXPECTED = {
    'visual-search/home-data-v1.js': (24311, '4d10aa700d69598724d078c1575561b389d7c35d0bec636146fb85ccbffa836a'),
    'visual-search/home-form-v1.js': (94441, 'bc52eff7be7a6e3fe324fe3db47881931e0d87f12003c8a0334ee56b6a53586e'),
    'visual-search/result-styles-v1.js': (103834, 'c93086051f530d2d382372668db64fe1cced275ab5548d281a176d9ae5896037'),
    'visual-search/entry-styles-v1.css': (75860, '662509f8cba10f6d6d4633650376cc57157b646b496461ebca193d3fd54ab768'),
    'visual-search/entry-app-v1.js': (139664, 'd18300eaa912e9261125f74f2252b60d24f75aa153d754f2c2ec2a75d4f735dd'),
    'visual-search/entry-v1.php': (59879, '70250eddb4ac7c72c94e4d2aedea12c6b4895d0a22d6bc9c3fe1e9333e390789'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = (predecessor, predecessor.predecessor, predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor)
    need(BASE == predecessor.RELEASE == '7b6d4752205b1d0d10a26b868ad90da3cb39cc66'
         and CONTROL_PARENT == '16aa7fad7cf8cf356cd735e89597e29683fe1efd' and PREDECESSOR_RUN == 52769412078
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE != p.SOURCE and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == ('visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-app-v1.js', 'visual-search/entry-v1.php')
         and len(BEFORE) == 51 and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER}
         and all(row['state'] == 'present' for row in BEFORE.values())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and 'visual-search/entry-v1.php' not in GUARDS and 'home-v1.php' in GUARDS
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == BEFORE[k]['mode'] == '0644'
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES and AFTER[k]['sha256'] != BEFORE[k]['sha256']
                 for k in AFTER)
         and all((AFTER[k]['size'], AFTER[k]['sha256']) == EXPECTED[k] for k in AFTER)
         and all(AFTER[k]['size'] == BEFORE[k]['size'] for k in
                 ('visual-search/home-data-v1.js', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css'))
         and GUARDS == tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER))), 'distinct_assets')
    need(APPLY_COMMAND != '/update-search3-ui-5767' and UNDO_COMMAND != '/rollback-search3-ui-5767'
         and OFFER != 'public-search3-ui-5767-v1' and INVERSE != 'public-search3-ui-5767-v1-rollback'
         and all(APPLY_COMMAND != p.APPLY_COMMAND and UNDO_COMMAND != p.UNDO_COMMAND
                 and OFFER != p.OFFER and INVERSE != p.INVERSE for p in earlier), 'distinct_operation')


def check_predecessor():
    # Keep the native journal and receipt checks, including the immutable
    # run, owner, job, operation, ordered write set and restore proof.
    result = predecessor.original_install(PREDECESSOR_RUN)
    need(result.get('control_source') == CONTROL_PARENT and result.get('command_comment_id') == 8223908431
         and result.get('snapshot_sha256') == '99b667e8f651d62ea8914354191274399b8eb36acfdfebb5735081ba9e845a87'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18248214547')
    need(meta.get('id') == 18248214547 and meta.get('digest') == 'sha256:ae405af9ad38986611011f8a528b18586e4aff14c9e3177cd2924f30546aefb3'
         and meta.get('name') == f'search3-public-ui-5779-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 579
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == CONTROL_PARENT, 'predecessor_artifact')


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
               predecessor.predecessor.predecessor.PREDECESSOR_RUN, FAILED_RUN)
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # The prior review also pins its own merge parent. Check the same chain
    # against this merge and require every intervening UI contract below.
    predecessor.predecessor.predecessor.predecessor.predecessor.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    frozen = [c for c in checks if c.get('name') == 'search3-ui-5767-public-contracts' and c.get('head_sha') == reviewed]
    need(frozen and root.green(max(frozen, key=lambda c: c['id'])), 'frozen_checks')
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
    pr = api('/pulls/5781')
    need(pr.get('number') == 5781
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5781-{run_id}-1')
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
    work = temp / 'search3-public-ui-5781'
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
