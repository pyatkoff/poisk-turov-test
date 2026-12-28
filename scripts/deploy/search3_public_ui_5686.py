"""Install only the ten verified browser files from Search3 #5686 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_anex_contact_5398 as predecessor
from search3_public_anex_contact_5398 import previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '94e86c5dc2b78771fa77b3ab5f0f5a334e5e2449'
TREE = 'da31fc7861daf78e01ea55f51ab06771653f8431'
RELEASE = '1a664d9d8e100af79731ce352238cee0931345e9'
BASE = 'a50851a535b9e2ebc35bd590616f88bef3690e89'
BUILD = 52347088352
BROWSER = 52347087800
ARTIFACT = 18073065594
ARCHIVE = 'c7f43c1089e8273d56a8a18c2ca112a2fc7c93b12c6f62794945910a14394ab9'
TAR_SHA256 = '8c11a07b3671119afc0378d6f23f7d89509edc6f525662f3ec17c66d6547a2ec'
PREDECESSOR_RUN = 47583601020
OFFER = 'public-search3-ui-5686-v1'
INVERSE = 'public-search3-ui-5686-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5686'
UNDO_COMMAND = '/rollback-search3-ui-5686'
JOB = 'search3-ui-5686-public-install'
CONTRACT_JOB = 'search3-ui-5686-public-contracts'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Keep the installed route, delivery context and the most recent public fixes pinned.
BEFORE = {
    **predecessor.BEFORE, **predecessor.AFTER,
    'prototype-search/search-lifecycle-v1.js': asset(6293,
        'b2e51ee9908491f60616686d937b9080c515e5bad32a3bfbe61c96c73ab13cf9'),
    'search3-canonical-profiles-v1.js': asset(11773,
        '3e1cc4b9cd985bad0bec86e7ed1c85ebbd57f511870ead69161dc1fcf30dc915'),
    'visual-search/filter-panel-v1.js': asset(20966,
        '086ce71adcb76547d80419479698a0d741f18d6c5d6fa1e980b272cd3bfc6b73'),
    'visual-search/flight-picker-ui-v1.js': asset(12347,
        '34644f0c518a5db14b8bd5903c18494ac873fc2f32482111cc17643fe82cf704'),
    'visual-search/flight-picker-v18.js': asset(4292,
        '01757fbb0eea7ee0bf0add63425ab304c9403d86f8aa5b15a79b6356c1dda172'),
    'visual-search/hotel-details-v1.js': asset(21501,
        '4e9e14ed052a0a3b2d4a0baa05657585d3efb0c9e0a127dd23698ddcea4fbf19'),
    'visual-search/offer-list-v1.js': asset(10523,
        'd2fda746f777a43826db7c5ccec1015439b04f63279ef3a738f509cf155091e4'),
}
# Switch the entry script last, after its styles and dependencies. Restore in reverse.
AFTER = {
    'prototype-search/data.js': asset(139894,
        '128a142a72a8c2059061afbfeb69b4e66fd00c328930c7773b85e320a5af7e51'),
    'prototype-search/search-lifecycle-v1.js': asset(6417,
        'cd0cf5a14a1bffe6772a8c6e1ec081beefc2abff334a6f4afed15ab956de7d50'),
    'search3-canonical-profiles-v1.js': asset(13762,
        '27f492fddabf11e836a14ab3e120c29264209a414ba04fd2df3f8a72eb21201b'),
    'visual-search/filter-panel-v1.js': asset(21057,
        '5348c1d7def08ab3e9a6a83764f0c1227de37424ca9fedff716d034d836b4101'),
    'visual-search/flight-picker-ui-v1.js': asset(14938,
        'dbba61a370eaae151aa21c5ce141e67717879afc1ebdb2437580241c77a6ff41'),
    'visual-search/flight-picker-v18.js': asset(5792,
        'ad188a65e6d834496f58b168cf37a6295f3584db9d560503954740c9c6e8aea2'),
    'visual-search/hotel-details-v1.js': asset(24363,
        '5138bf34802e1101d4243fd3f8a5acbd072159baa1d0851ec8eefa84819c83a9'),
    'visual-search/offer-list-v1.js': asset(14253,
        '2d6995852ef2313e30dd92f346baf49de153747444f16624bf7918b06781fdf9'),
    'visual-search/styles.css': asset(308797,
        '44eca84c06f67a2f1fed814057d8cc8c4fb14798ffa55a30ba9bb533f5696836'),
    'visual-search/app.js': asset(388192,
        '9e7de869d1bfbe8e1a7b3371442cb8af3d89c62258bdb9537fe56a2f9a16eaa5'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE) | {
    'prototype-search/lead.js', 'prototype-search/messenger-flow-v1.js', 'visual-search/public-bootstrap-v1.js',
    'visual-search/lead-runtime-v1.js', 'visual-search/public-analytics-v1.js', 'site-header-v2.css',
}) - set(AFTER)))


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
    need(named and root.green(max(named, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    pr = api('/pulls/5686')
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5686-{run_id}-1')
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
    return prefix + file_operations + previous.REMOTE + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5686'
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
