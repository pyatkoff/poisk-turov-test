"""Install only the pinned UI files from Search3 #5785 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5783 as predecessor
from search3_public_ui_5783 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '82e967d70a8d3662684aaa25d4acbd1e6f662042'
TREE = '4e63dd050eec4810502556eef0c4826a778ca8d6'
RELEASE = 'effff7646ed225316bbeb681299799335e4cb9ce'
BASE = '63f57235aab2c75ba4536a39b453650164e9b1a1'
BUILD = 52791977358
BROWSER = 52791977271
ARTIFACT = 18257368599
ARCHIVE = 'afd46ec107f98d594a4e14e142cad56453b92d703d97190ae166ba17dde56890'
TAR_SHA256 = '204b8f1da37c8428e521248cc9cc1e34f9c90ef9a6ea7d982a3af303a6b057c3'
PREDECESSOR_RUN = 52785890465
OFFER = 'public-search3-ui-5785-v1'
INVERSE = 'public-search3-ui-5785-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5785'
UNDO_COMMAND = '/rollback-search3-ui-5785'
JOB = 'search3-ui-5785-public-install'
CONTRACT_JOB = 'search3-ui-5785-public-contracts'


CONTROL_PARENT = 'b52f13f5e40bacc6013fc9e3f8e419eb11d83bf7'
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
# Keep the full controller and previous view generations available.
# Publish the PHP selector last and restore it first on rollback.
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER}
AFTER = {
    'visual-search/home-data-v1.js': asset(24311,
        '7354fbe7e0c839cc3185d1c8e1c8eb46638a900bf2224816c9bcaba7136d38b7'),
    'visual-search/home-form-v1.js': asset(92856,
        '6b9c8ae40c7282093ddc811a9c4dabe7181e5543dd0ff530ac5acfa5149f424d'),
    'visual-search/result-styles-v1.js': asset(103834,
        '0189c1f02a0b156c2dc2c7d9f5ce12a9802f5698cabb6b87d2becc43819951d8'),
    'visual-search/entry-styles-v1.css': asset(75860,
        'cd5afe13fa381d8f20aef1a31af6f7bedda33f89fb5d2e50c232b9ac41bdb498'),
    'visual-search/entry-app-v1.js': asset(139827,
        'a037fc2edc3f82bab803fec8c482976387cbf4d7ab59b8600733c73c9e36d2db'),
    'visual-search/public-bootstrap-v1.js': asset(10968,
        '14b51f945463aee2e468ea701551d370166e92d788aa4ad9e9db554ce51dc4f1'),
    'visual-search/entry-v1.php': asset(62218,
        'c315e845189129f082b3077403d414b757171fd84b930837c09ec8eeed0aa3ef'),
}
EXPECTED = {
    'visual-search/home-data-v1.js': (24311, '7354fbe7e0c839cc3185d1c8e1c8eb46638a900bf2224816c9bcaba7136d38b7'),
    'visual-search/home-form-v1.js': (92856, '6b9c8ae40c7282093ddc811a9c4dabe7181e5543dd0ff530ac5acfa5149f424d'),
    'visual-search/result-styles-v1.js': (103834, '0189c1f02a0b156c2dc2c7d9f5ce12a9802f5698cabb6b87d2becc43819951d8'),
    'visual-search/entry-styles-v1.css': (75860, 'cd5afe13fa381d8f20aef1a31af6f7bedda33f89fb5d2e50c232b9ac41bdb498'),
    'visual-search/entry-app-v1.js': (139827, 'a037fc2edc3f82bab803fec8c482976387cbf4d7ab59b8600733c73c9e36d2db'),
    'visual-search/public-bootstrap-v1.js': (10968, '14b51f945463aee2e468ea701551d370166e92d788aa4ad9e9db554ce51dc4f1'),
    'visual-search/entry-v1.php': (62218, 'c315e845189129f082b3077403d414b757171fd84b930837c09ec8eeed0aa3ef'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = (predecessor, predecessor.predecessor, predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor, predecessor.predecessor.predecessor.predecessor.predecessor,
               predecessor.predecessor.predecessor.predecessor.predecessor.predecessor)
    need(BASE == predecessor.RELEASE == '63f57235aab2c75ba4536a39b453650164e9b1a1'
         and CONTROL_PARENT == 'b52f13f5e40bacc6013fc9e3f8e419eb11d83bf7' and PREDECESSOR_RUN == 52785890465
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE != p.SOURCE and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == ('visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/result-styles-v1.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-app-v1.js', 'visual-search/public-bootstrap-v1.js', 'visual-search/entry-v1.php')
         and len(BEFORE) == 51 and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER}
         and all(row['state'] == 'present' for row in BEFORE.values())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and 'visual-search/entry-v1.php' not in GUARDS and 'home-v1.php' in GUARDS
         and 'visual-search/public-app-v1.js' in GUARDS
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
    need(result.get('control_source') == CONTROL_PARENT and result.get('command_comment_id') == 8226472863
         and result.get('snapshot_sha256') == '775b314cccdf3c39acf3497178dcc49fbe6a2b807198a3cbce4c4f4e3083ebe1'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18254768383')
    need(meta.get('id') == 18254768383 and meta.get('digest') == 'sha256:17025d34bff1590e5126e728152039620352a4d288eb8a05a4840918fcae96d6'
         and meta.get('name') == f'search3-public-ui-5783-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 584
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == CONTROL_PARENT, 'predecessor_artifact')
    job = api('/actions/jobs/163386389016')
    need(job.get('id') == 163386389016 and job.get('run_id') == PREDECESSOR_RUN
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
               predecessor.predecessor.predecessor.predecessor.predecessor.PREDECESSOR_RUN, FAILED_RUN)
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # The prior review also pins its own merge parent. Check the same chain
    # against this merge and require every intervening UI contract below.
    predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.predecessor.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    frozen = [c for c in checks if c.get('name') == 'search3-ui-5767-public-contracts' and c.get('head_sha') == reviewed]
    need(frozen and root.green(max(frozen, key=lambda c: c['id'])), 'frozen_checks')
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
    pr = api('/pulls/5785')
    need(pr.get('number') == 5785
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5785-{run_id}-1')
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
    work = temp / 'search3-public-ui-5785'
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
