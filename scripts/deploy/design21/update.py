"""Publish only the tested, retained Design 2.1 UI from an owner command on main."""
import base64
import gzip
import io
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import sys
import tarfile
import time
import zipfile

from search3_preview_publish import Github, prepare_zip, verify_provenance, command, http
from search3_v17_preview import REPO, RELEASE, derive
from search3_v17_preview_remote import DESIGN21_PINS as PINS, digest, json_bytes, inventory, need
from . import build, checks, update_remote
from .update_remote import PROFILE, FIRST_DIGEST, delta, validate

PREFIX = '/update-search3-design-21-preview '
HERE = Path(__file__).resolve().parent


def request(event, env):
    need(env['GITHUB_REPOSITORY'] == event['repository']['full_name'] == REPO
         and event['repository']['id'] == 1345518271 and env['GITHUB_REF'] == 'refs/heads/main',
         'main_only')
    need(env['GITHUB_EVENT_NAME'] == 'issue_comment' and event['action'] == 'created'
         and event['issue']['number'] == 1646 and 'pull_request' not in event['issue']
         and env['GITHUB_RUN_ATTEMPT'] == '1', 'new_command_only')
    comment = event['comment']
    need(env['GITHUB_ACTOR'] == env['GITHUB_TRIGGERING_ACTOR'] == event['sender']['login'] ==
         comment['user']['login'] == 'pyatkoff' and env['GITHUB_ACTOR_ID'] == '226193297'
         and comment['user']['id'] == event['sender']['id'] == 226193297
         and comment['author_association'] == 'OWNER', 'owner_only')
    match = re.fullmatch(PREFIX + r'([a-f0-9]{40}) ([1-9][0-9]{0,14}) ([a-f0-9]{64}) ([a-f0-9]{64})',
                         comment['body'])
    need(match and match[1] == env['GITHUB_SHA'], 'exact_control_and_pins')
    return dict(control=match[1], previous_run=int(match[2]), previous_digest=match[3],
                target_digest=match[4], deploy_run=int(env['GITHUB_RUN_ID']), donor=PINS, attempt=1)


def fresh(api, event, q):
    c = api.get('/issues/comments/' + str(event['comment']['id']))
    need(c['body'] == event['comment']['body'] and c['user']['id'] == 226193297, 'revoked')
    for branch, sha in [('main', q['control']), (RELEASE, PINS['release_sha'])]:
        need(api.get('/git/ref/heads/' + branch)['object']['sha'] == sha, 'branch_changed')


def assemble(blob, root):
    original = root / 'original'
    sha = PINS['source_ZIP_sha256']
    files = prepare_zip(blob, dict(PINS, deploy_run=update_remote.FIRST_RUN, attempt=1), PINS['source_tree'], sha, original)
    src = original / 'release'
    baseline = root / 'baseline'
    derive(src, baseline, dict(PINS, deploy_run=update_remote.FIRST_RUN, attempt=1), sha,
           PROFILE, original_files=files)
    need(digest(json_bytes(inventory(baseline / 'payload'))) == FIRST_DIGEST, 'baseline_changed')
    candidate = root / 'candidate'
    build.build(src / 'payload', candidate, local_candidate=True)
    delta(baseline / 'payload', candidate)
    files = inventory(candidate)
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for name in files:
            path = candidate / name
            info = tarfile.TarInfo('payload/' + name)
            info.size = path.stat().st_size
            info.mode = 0o644
            with path.open('rb') as f:
                tar.addfile(info, f)
    return files, gzip.compress(raw.getvalue(), compresslevel=9, mtime=0)


def retained(api, q, archive):
    aid = os.environ['READY_ARTIFACT_ID']
    need(re.fullmatch('[1-9][0-9]{0,14}', aid), 'artifact_id')
    meta = api.get('/actions/artifacts/' + aid)
    need(not meta['expired'] and meta['workflow_run']['id'] == q['deploy_run']
         and meta['workflow_run']['head_sha'] == q['control']
         and meta['name'] == 'design21-ready-' + str(q['deploy_run']), 'artifact_identity')
    content = api.download(int(aid))
    need(meta['digest'] == 'sha256:' + digest(content), 'retained_digest')
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        need(sorted(z.namelist()) == ['preview.tar.gz', 'request.json']
             and sum(x.file_size for x in z.infolist()) < 16 * 1024 * 1024
             and z.read('preview.tar.gz') == archive and z.read('request.json') == json_bytes(q),
             'retained_drift')


def remote_script():
    # Load the unchanged base as an imported module, never invoke its create CLI.
    base = (HERE.parent / 'search3_v17_preview_remote.py').read_bytes()
    preamble = ("import sys, types\n"
                "base = types.ModuleType('search3_v17_preview_remote')\n"
                "sys.modules[base.__name__] = base\n"
                f"exec({base!r}, base.__dict__)\n")
    return preamble.encode() + (HERE / 'update_remote.py').read_bytes()


def transaction(remote, upload, recheck, q, files, evidence):
    before = remote('preflight', q)
    binding = dict(name=f"{PROFILE.stem}-bind-{q['deploy_run']}-{secrets.token_hex(12)}.txt",
                   nonce=secrets.token_hex(32))
    remote('bind', binding)
    try:
        need(http('/_preview/' + binding['name']) == (200, binding['nonce']), 'SSH_HTTPS_binding')
    finally:
        remote('unbind', binding)
    need(remote('preflight', q) == before, 'predecessor_changed')
    recheck()
    path = remote('upload', {})['archive']
    need(re.fullmatch(r'/tmp/search3-design-21-update\.[A-Za-z0-9_-]+\.tar\.gz', path), 'bad_upload')
    upload(path)
    recheck()
    activation = dict(q, archive=path, before=before)
    try:
        evidence['activation'] = remote('activate', activation)
        deadline = time.monotonic() + 240

        def bounded_get(path, binary=False):
            need(time.monotonic() < deadline, 'readback_timeout')
            return http(path, binary=binary)

        evidence['https'] = checks.online(bounded_get, files, PROFILE.route)
    except Exception:
        evidence['status'] = 'unknown_stop_no_replay'
        evidence['rollback'] = remote('rollback', activation)
        evidence['status'] = evidence['rollback']['status']
        raise
    # A lost completion response may already be committed. Never undo or replay it.
    evidence['status'] = 'unknown_stop_no_replay'
    result = remote('complete', activation)
    if result.get('status') == 'rolled_back':
        evidence.update(status='rolled_back', rollback=result)
        raise ValueError('protected_changed_before_completion')
    need(result.get('status') == 'published' and result['digest'] == q['target_digest']
         and result['source_sha'] == q['control'] and result['route'] == PROFILE.route
         and result['run'] == q['deploy_run'], 'bad_receipt')
    evidence.update(status='published', completion=result)


def publish(work, api, event, q, files, archive):
    retained(api, q, archive)
    path = work / 'preview.tar.gz'
    path.write_bytes(archive)
    evidence = dict(request=q, status='not_activated')
    host, user = os.environ['PREVIEW_HOST'], os.environ['PREVIEW_USER']
    need(re.fullmatch('[A-Za-z0-9][A-Za-z0-9.-]*', host) and
         re.fullmatch('[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'SSH_identity')
    key, known = work / 'key', work / 'known_hosts'
    raw = os.environ.pop('PREVIEW_KEY').replace('\r', '')
    if 'PRIVATE KEY' not in raw:
        raw = base64.b64decode(raw, validate=True).decode()
    try:
        key.write_text(raw.rstrip() + '\n')
        key.chmod(0o600)
        command(['ssh-keygen', '-y', '-f', str(key)])
        known.write_bytes(command(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host]))
        fingerprints = command(['ssh-keygen', '-lf', str(known), '-E', 'sha256']).decode().splitlines()
        need(len({x.split()[1] for x in fingerprints}) == 1, 'SSH_fingerprint_count')
        opts = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']
        script = remote_script()

        def remote(action, body):
            shell = 'python3 - ' + shlex.quote(action) + ' ' + shlex.quote(json_bytes(body).decode().strip())
            return json.loads(command(['ssh', *opts, user + '@' + host, shell], script, 180))

        def upload(target):
            command(['scp', *opts, str(path), user + '@' + host + ':' + target])

        transaction(remote, upload, lambda: fresh(api, event, q), q, files, evidence)
    finally:
        key.unlink(missing_ok=True)
        known.unlink(missing_ok=True)
        (work / 'evidence.json').write_bytes(json_bytes(evidence))
        print(json.dumps(evidence))


def main(mode):
    env = os.environ
    work = Path(env['RUNNER_TEMP']) / ('design21-' + mode)
    work.mkdir(mode=0o700)
    api = Github(env['GH_TOKEN'])
    if mode != 'test':
        event = json.loads(Path(env['GITHUB_EVENT_PATH']).read_bytes())
        q = request(event, env)
        fresh(api, event, q)
        need(verify_provenance(api, PINS, q['control']) ==
             (PINS['source_tree'], PINS['source_ZIP_sha256']), 'donor_identity')
    blob = api.download(PINS['artifact_id'])
    files, archive = assemble(blob, work)
    target = digest(json_bytes(files))
    print('Design 2.1 inventory', target)
    if mode != 'publish':
        checks.offline(work / 'candidate', PROFILE.route)
        (work / 'donor.zip').write_bytes(blob)
    if mode == 'test':
        return
    need(target == q['target_digest'], 'unexpected_candidate')
    q.update(archive_sha256=digest(archive))
    validate(q)
    if mode == 'prepare':
        ready = work / 'ready'
        ready.mkdir()
        (ready / 'preview.tar.gz').write_bytes(archive)
        (ready / 'request.json').write_bytes(json_bytes(q))
    else:
        publish(work, api, event, q, files, archive)


if __name__ == '__main__':
    need(len(sys.argv) == 2 and sys.argv[1] in ('test', 'prepare', 'publish'), 'usage')
    main(sys.argv[1])
