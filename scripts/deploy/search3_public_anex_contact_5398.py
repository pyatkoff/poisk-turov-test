"""One approved ANEX contact update of two public Search3 browser assets, with exact rollback."""
import base64
import os
from pathlib import Path
import re
import subprocess

import search3_public_anex_5423 as predecessor
from search3_public_anex_5423 import previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = 'e3b2ccf8cd36815e06c624a985687906c1b07aa1'
TREE = 'df90b38cc77836a5cc5f8fb829c5b1f9672a6292'
RELEASE = '8ec20573bb799a8a13baeb7e67996834cd1b1a01'
BUILD = 47223747320
BROWSER = 47223747422
ARTIFACT = 15783221348
ARCHIVE = 'ffc39ddd680def85b504130ccc79d96a810381a4c27c05eba45f1471b1c7d8ff'
PREDECESSOR_RUN = 47575097442
OFFER = 'public-search3-anex-contact-5398-r3'
INVERSE = 'public-search3-anex-contact-5398-r3-rollback'
APPLY_COMMAND = '/update-search3-anex-contact-5398-r3'
UNDO_COMMAND = '/rollback-search3-anex-contact-5398-r3'
JOB = 'search3-anex-contact-5398-public-install'
CONTRACT_JOB = 'search3-anex-contact-5398-public-contracts'
DATA = 'prototype-search/data.js'
CONTEXT = 'prototype-search/messenger-context-v1.js'
BEFORE = {
    **predecessor.BEFORE, **predecessor.AFTER,
    DATA: {'state': 'present', 'mode': '0644', 'size': 134732,
           'sha256': 'd52436403c6a6adaf5bf05307acd151bb56081b46d10c97ca5269c0dc54149f7'},
    CONTEXT: {'state': 'present', 'mode': '0644', 'size': 11320,
              'sha256': 'b1dfc1bf90acbf46fee5e4a281ad00b812612823de53317cf841e5703c8a112b'},
}
AFTER = {
    DATA: {'state': 'present', 'mode': '0644', 'size': 134760,
           'sha256': '79c43db04e825214e1c8269a88b85332a6ba026b90df0a533ec40e85c870d2dc'},
    CONTEXT: {'state': 'present', 'mode': '0644', 'size': 11427,
              'sha256': 'd6132b778d892676d43e5d499f0cd3a5d92490258c576c47a3485f1ada6bcd2f'},
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(predecessor.AFTER)) - set(AFTER)))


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
    previous.check_reviewed_control(control)
    reviewed = api('/git/commits/' + control)['parents'][1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    named = [c for c in checks if c.get('name') == CONTRACT_JOB and c.get('head_sha') == reviewed]
    need(named and root.green(max(named, key=lambda c: c['id'])), 'charter_control_checks')


def check_candidate():
    pr = api('/pulls/5398')
    need(pr.get('head', {}).get('sha') == SOURCE and pr.get('head', {}).get('repo', {}).get('full_name') == root.REPO
         and pr.get('base', {}).get('ref') == 'release/search3-production-ready-v1'
         and pr.get('merged') is True and pr.get('merge_commit_sha') == RELEASE, 'candidate_pr')
    source = api('/git/commits/' + SOURCE)
    need(source.get('tree', {}).get('sha') == TREE, 'candidate_tree')
    for run_id in (BUILD, BROWSER):
        run = api('/actions/runs/' + str(run_id))
        need(run.get('head_sha') == SOURCE and run.get('run_attempt') == 1
             and run.get('status') == 'completed' and run.get('conclusion') == 'success', 'candidate_checks')
    artifacts = root.pages(f'/actions/runs/{BUILD}/artifacts', 'artifacts')
    matching = [a for a in artifacts if a.get('id') == ARTIFACT]
    need(len(matching) == 1 and matching[0].get('expired') is False
         and matching[0].get('digest') == 'sha256:' + ARCHIVE
         and matching[0].get('name') == f'search3-site-preview-{SOURCE}-{BUILD}-1', 'candidate_artifact')
    raw = root.download(ARTIFACT, ARCHIVE)
    with root.zip_files(raw) as archive:
        need(len(raw) == matching[0]['size_in_bytes']
             and archive.namelist().count('search3-whole-site-preview.tar.gz') == 1, 'candidate_archive')


def original_install(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'original_control')
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-anex-contact-5398-{run_id}-1')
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


def checked_payload(temp):
    payload = {}
    for path, pin in AFTER.items():
        data = (temp / 'search3-public-anex-contact-5398-build' / 'payload' / Path(path).name).read_bytes()
        need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
        payload[path] = base64.b64encode(data).decode('ascii')
    return payload


def remote_program(ident, candidate, accepted):
    pins = {
        'IDENT': ident, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + file_operations + previous.REMOTE + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-anex-contact-5398'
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
            check_candidate()
            predecessor.original_install(PREDECESSOR_RUN)
            payload = remote_program(ident, checked_payload(temp), None)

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
    except (RuntimeError, KeyError, ValueError, OSError, subprocess.SubprocessError) as error:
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
