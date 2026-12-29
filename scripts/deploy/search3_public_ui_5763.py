"""Install only the verified PHP entry from Search3 #5763 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5760 as predecessor
from search3_public_ui_5760 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = 'a43bdd5abfb70e181a70fabfa3f4e9352abedd1d'
TREE = '5550b9d26b62d82bc2c38278f5f58c77430f090f'
RELEASE = '8bdf067cf27f24d864497f611bbb99b8a2ca2fcc'
BASE = 'a6d383d0cfa786e9e6944f6ffa41881e155027a6'
BUILD = 52612709347
BROWSER = 52612709308
ARTIFACT = 18184645703
ARCHIVE = 'c55bea1111b91311f39d8cddaeb3cc77c736ae413e699eabf6192d999dc2609f'
TAR_SHA256 = '0fc335762ad03cccc82ae4641f248dc7a9d66d0454717088f8d3d49338780166'
PREDECESSOR_RUN = 52610755775
OFFER = 'public-search3-ui-5763-v1'
INVERSE = 'public-search3-ui-5763-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5763'
UNDO_COMMAND = '/rollback-search3-ui-5763'
JOB = 'search3-ui-5763-public-install'
CONTRACT_JOB = 'search3-ui-5763-public-contracts'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Only the per-render asset digest cache changes. Keep the entire installed graph pinned.
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER}
AFTER = {
    'visual-search/entry-v1.php': asset(49065,
        'f4949d96a0094398a41b204f27df5ae10ffcfda1dff494f323e6ed4c9ff75489'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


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
    need(run not in (PREDECESSOR_RUN, original) and original != PREDECESSOR_RUN, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    predecessor.check_reviewed_control(control)
    reviewed = api('/git/commits/' + control)['parents'][1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    named = [c for c in checks if c.get('name') == CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(named and root.green(max(named, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    pr = api('/pulls/5763')
    need(pr.get('head', {}).get('sha') == SOURCE and pr.get('head', {}).get('repo', {}).get('full_name') == root.REPO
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5763-{run_id}-1')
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
    work = temp / 'search3-public-ui-5763'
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
