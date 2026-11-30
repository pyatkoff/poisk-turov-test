"""One frozen Search3 #5381 operation in the production root-gateway publisher."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess

import search3_public_install as root
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX,
    AGE_RECOVERY_RELEASE, AGE_RECOVERY_SOURCE, AGE_RECOVERY_TREE, readiness_event,
)

OFFER = 'public-search3-age-recovery-5381-v1'
INVERSE = 'public-search3-age-recovery-5381-rollback-v1'
APPLY_COMMAND = '/update-search3-age-recovery'
UNDO_COMMAND = '/rollback-search3-age-recovery'
PRECHECK_CONTROL = 'c13c267070bbb25a191d315be6f85ef7d690b212'
PRECHECK_RUN = 46387979728
PRECHECK_COMMENT = 7273827181
PRECHECK_ARTIFACT = 15361521676
PRECHECK_ZIP = '6e47fd09d78ad6bc09c9538d5b807f63dca0f314d80f695237b0338f0de39042'
BEFORE = {
    'visual-search/app.js': {
        'state': 'present', 'mode': '0644', 'size': 312104,
        'sha256': 'e1c5735e41affcac3cf2853bacb110e4a0ce7924118801bc1d542ef20d623fb7',
    },
    'visual-search/styles.css': {
        'state': 'present', 'mode': '0644', 'size': 268471,
        'sha256': '8d137710f2e52c6666096b533c62e88d75e185e096067189e9235be06fe0cfea',
    },
    'poisk-turov/index.php': {
        'state': 'present', 'mode': '0644', 'size': 1981,
        'sha256': '4df2762bffe464b2e28a4a577f11089c4958e750d6eb63224a18909ed6552616',
    },
    'visual-search/entry-v1.php': {
        'state': 'present', 'mode': '0644', 'size': 13704,
        'sha256': 'a5f685876b0b7b66dc89732984f4bcebf0a13d1a1a2e6fbb34a024a0922e0fa8',
    },
    'visual-search/public-build.json': {
        'state': 'present', 'mode': '0644', 'size': 57,
        'sha256': 'ca9efcdf994614b80fc176c650718737ccfefcf28e7c689bc621dfb0a5dd16e1',
    },
    'visual-search/live-bridge.js': {
        'state': 'present', 'mode': '0644', 'size': 1981,
        'sha256': '1856023781cb881ab885ba8261d6508c017db2240f124f16d5575975e22b5039',
    },
}
AFTER = {
    'visual-search/styles.css': {'state': 'present', 'mode': '0644', 'size': 268601,
                                 'sha256': '0955f6b634332014e20e968a95846a6a08b4a6495204fcb4cd99d248856c13cf'},
    'visual-search/app.js': {'state': 'present', 'mode': '0644', 'size': 313255,
                             'sha256': 'd6f8396340d6aa098f7808062e928f92ac3014e3f0e02871aeacc467d6509ccb'},
}
JOB = 'search3-age-recovery-public-install'
CONTRACT_JOB = 'search3-age-recovery-public-contracts'
PUBLIC_GUARDS = tuple(sorted((set(BEFORE) | set(root.PROTECTED) |
    {'index.php', 'visual-search/index.html', 'visual-search/mobile-controls-v1.css',
     'visual-search/public-config-v1.js', 'prototype-search/data.js'}) -
    set(AFTER)))
# The old publisher's private backend configuration is outside this transaction.
PUBLIC_GUARDS = tuple(p for p in PUBLIC_GUARDS if p not in set(root.INSTALL_OPAQUE_PRESENCE) | {
    root.PRIVATE_CONFIG, '_preview/search3-local-candidate/config.php',
    '_preview/search3-next-candidate/config.php',
})
api = root.api
need = root.need


def owner(comment, text):
    need(comment.get('body') == text and comment.get('user', {}).get('id') == 226193297
         and comment.get('author_association') == 'OWNER' and isinstance(comment.get('created_at'), str)
         and comment['created_at'] == comment.get('updated_at'), 'owner_command')


def identity(event, env):
    control = env.get('GITHUB_SHA', '')
    comment = event.get('comment', {})
    command = comment.get('body', '')
    if command == f'{APPLY_COMMAND} {control} {OFFER}':
        original = None
    else:
        match = re.fullmatch(re.escape(UNDO_COMMAND + ' ' + control + ' ') +
                             r'([1-9][0-9]{0,19}) ' + re.escape(INVERSE), command)
        need(match is not None, 'command')
        original = int(match[1])
    owner(comment, command)
    synthetic = {**event, 'comment': {**comment, 'body': f'{AGE_RECOVERY_PREFIX} {control} {AGE_RECOVERY_OPERATION}'}}
    _, ident = readiness_event(synthetic, env, age_recovery=True)
    run = int(env['GITHUB_RUN_ID'])
    need(run not in (PRECHECK_RUN, original) and ident != PRECHECK_COMMENT, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': ident}, original, command


def check_heads(control):
    need(api('/git/ref/heads/main')['object']['sha'] == control, 'main_moved')
    need(api('/git/ref/heads/release/search3-production-ready-v1')['object']['sha'] == AGE_RECOVERY_RELEASE,
         'release_moved')
    source = api('/git/commits/' + AGE_RECOVERY_SOURCE)
    pr = api('/pulls/5381')
    need(source.get('tree', {}).get('sha') == AGE_RECOVERY_TREE and pr.get('merged') is True
         and pr.get('merge_commit_sha') == AGE_RECOVERY_RELEASE and pr.get('head', {}).get('sha') == AGE_RECOVERY_SOURCE,
         'approved_source')


def check_reviewed_control(control):
    commit = api('/git/commits/' + control)
    parents = commit.get('parents', [])
    need(len(parents) == 2, 'control_normal_merge')
    reviewed = api('/git/commits/' + parents[1]['sha'])
    relation = api(f'/compare/{PRECHECK_CONTROL}...{parents[0]["sha"]}')
    need(reviewed['tree']['sha'] == commit['tree']['sha']
         and relation.get('status') in ('identical', 'ahead') and relation.get('behind_by') == 0,
         'reviewed_control_tree')
    checks = root.pages('/commits/' + reviewed['sha'] + '/check-runs', 'check_runs')
    for name in ('public-install-contracts', CONTRACT_JOB, 'production-readiness-contracts', 'guard'):
        candidates = [c for c in checks if c.get('name') == name and c.get('head_sha') == reviewed['sha']]
        need(candidates and root.green(max(candidates, key=lambda c: c['id'])), 'control_checks')


def check_journal(ident, text):
    issue = api(f'/issues/{AGE_RECOVERY_ISSUE}')
    need(issue.get('state') == 'open' and not issue.get('pull_request'), 'journal')
    commands = root.pages(f'/issues/{AGE_RECOVERY_ISSUE}/comments')
    prefix = text.split()[0]
    matching = [c for c in commands if c.get('body', '').strip().split()[:1] == [prefix]]
    need(len(matching) == 1 and matching[0]['id'] == ident['command_comment_id'], 'operation_reserved_no_replay')
    owner(matching[0], text)


def native_receipt(run_id, control, job, name):
    run = api(f'/actions/runs/{run_id}')
    need(run.get('id') == run_id and run.get('path') == root.WORKFLOW and run.get('head_sha') == control
         and run.get('head_branch') == 'main' and run.get('event') == 'issue_comment' and run.get('run_attempt') == 1
         and run.get('status') == 'completed' and run.get('conclusion') == 'success'
         and run.get('actor', {}).get('id') == run.get('triggering_actor', {}).get('id') == 226193297,
         'native_run')
    jobs = root.pages(f'/actions/runs/{run_id}/attempts/1/jobs', 'jobs')
    named = [j for j in jobs if j.get('name') == job]
    need(len(named) == 1 and named[0].get('conclusion') == 'success', 'native_job')
    artifacts = root.pages(f'/actions/runs/{run_id}/artifacts', 'artifacts')
    rows = [a for a in artifacts if a.get('name') == name]
    need(len(rows) == 1 and rows[0].get('expired') is False and type(rows[0].get('id')) is int
         and isinstance(rows[0].get('digest'), str) and re.fullmatch(r'sha256:[a-f0-9]{64}', rows[0]['digest']),
         'native_artifact')
    return rows[0]


def evidence_from(meta):
    raw = root.download(meta['id'], meta['digest'][7:])
    need(len(raw) == meta['size_in_bytes'], 'receipt_size')
    with root.zip_files(raw) as archive:
        need(archive.namelist() == ['evidence.json'], 'receipt_archive')
        return root._tv_json(archive.read('evidence.json'))


def confirmed_predecessor():
    command = api(f'/issues/comments/{PRECHECK_COMMENT}')
    owner(command, f'{AGE_RECOVERY_PREFIX} {PRECHECK_CONTROL} {AGE_RECOVERY_OPERATION}')
    need(command.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}',
         'precheck_journal')
    artifact = native_receipt(PRECHECK_RUN, PRECHECK_CONTROL, 'readiness-inspect',
                              f'search3-production-readiness-{PRECHECK_RUN}-1')
    need(artifact['id'] == PRECHECK_ARTIFACT and artifact['digest'] == 'sha256:' + PRECHECK_ZIP,
         'precheck_artifact')
    want = {'schema_version': 1, 'operation': AGE_RECOVERY_OPERATION, 'phase': 'readback', 'read_only': True,
            'status': 'predecessor_matched', 'server_writes': 0, 'supplier_calls': 0, 'real_leads': 0,
            'control_source': PRECHECK_CONTROL, 'command_comment_id': PRECHECK_COMMENT, 'run_id': PRECHECK_RUN,
            'run_attempt': 1, 'release': AGE_RECOVERY_RELEASE, 'source': AGE_RECOVERY_SOURCE, 'tree': AGE_RECOVERY_TREE,
            'inventory': [{'path': p, **row} for p, row in BEFORE.items()]}
    need(evidence_from(artifact) == want, 'precheck_receipt')


def installed_receipt(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'previous_control')
    artifact = native_receipt(run_id, control, JOB, f'search3-public-age-recovery-{run_id}-1')
    value = evidence_from(artifact)
    result = value.get('remote', {})
    need(value.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('run_id') == run_id
         and result.get('control_source') == control and result.get('changed') == list(AFTER)
         and result.get('snapshot_verified') is result.get('restore_drill_verified') is True,
         'previous_install')
    command = api('/issues/comments/' + str(result['command_comment_id']))
    owner(command, f'{APPLY_COMMAND} {control} {OFFER}')
    need(command.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}',
         'original_journal')
    return result


REMOTE = r'''
def same(current, origin):
 return current[0] == origin[0] and current[1] is not None and origin[1] is not None and tuple(current[1][:-1]) == tuple(origin[1][:-1])

def checked_pair(public, private, path, stage, current, incoming, moved):
 with private.parent(stage) as (src,name), public.parent(path) as (dst,target):
  require(public.read(path)[:2]==current and private.read(stage)[:2]==incoming,'exchange_precondition')
  exchange(src,name,dst,target)
  moved.append(path)
  sync(src);sync(dst)
 require(same(public.read(path)[:2],incoming) and same(private.read(stage)[:2],current),'exchange_readback')

def transaction(public_name, backup_name):
 operation=INVERSE if ACCEPTED is not None else OFFER
 result={**IDENT,'operation':operation,'source':SOURCE,'status':'blocked_no_replay','changed':[],
         'restored':[],'snapshot_verified':False,'restore_drill_verified':False,'supplier_calls':0,'real_leads':0}
 public=base=private=installed=None
 reserved=False;moved=[];pairs={};guards=None
 try:
  public=Files(public_name);base=Files(backup_name)
  ps=os.fstat(base.fd);require(stat.S_IMODE(ps.st_mode)==0o700 and ps.st_uid==os.getuid(),'private_root')
  require(ps.st_dev==os.fstat(public.fd).st_dev,'different_filesystem')
  source=BEFORE if ACCEPTED is None else AFTER
  guards=public.inventory(GUARDED)
  require(all(guards[p][0]==row for p,row in BEFORE.items() if p not in AFTER),'route_predecessor_changed')
  baseline=public.inventory(tuple(AFTER))
  require(all(row==source[p] and ident[6]==os.getuid() for p,(row,ident) in baseline.items()),'predecessor_changed')
  if ACCEPTED is not None:
   installed=Files(backup_name+'/'+OFFER)
   ins=os.fstat(installed.fd);require(stat.S_IMODE(ins.st_mode)==0o700 and ins.st_uid==os.getuid(),'private_root')
   require(installed.read('result.json',True)[2]==canonical(ACCEPTED),'original_receipt')
   manifest=installed.read('snapshot/manifest.json',True)[2]
   require(digest(manifest)==ACCEPTED['snapshot_sha256'],'original_snapshot')
   saved=json.loads(manifest)
   require(all(same(baseline[p], saved['candidate'][p]) for p in AFTER),'installed_inode')
  os.mkdir(operation,0o700,dir_fd=base.fd);reserved=True;sync(base.fd)
  private=Files(backup_name+'/'+operation,('stage','snapshot','drill','conflict'),0o700)
  private.create('reservation.json',canonical({**IDENT,'operation':operation,'source':SOURCE}))
  candidate={};order=tuple(reversed(AFTER)) if ACCEPTED is not None else tuple(AFTER)
  for i,path in enumerate(order):
   stage='stage/'+str(i)
   row,ident,raw=public.read(path,True)
   require((row,ident)==baseline[path],'snapshot_race')
   private.create('snapshot/'+str(i),raw,0o644)
   private.create('drill/'+str(i),private.read('snapshot/'+str(i),True)[2],0o644)
   require(private.read('snapshot/'+str(i))[0]==private.read('drill/'+str(i))[0]==row,'restore_drill')
   if ACCEPTED is None:
    private.create(stage,base64.b64decode(PAYLOAD[path],validate=True),0o644)
    staging=private
    wanted=AFTER[path]
   else:
    stage='stage/'+str(tuple(AFTER).index(path));staging=installed;wanted=BEFORE[path]
   candidate[path]=staging.read(stage)[:2]
   require(candidate[path][0]==wanted and (ACCEPTED is None or same(candidate[path],saved['baseline'][path])),'staged_payload')
   pairs[path]=(staging,stage,baseline[path],candidate[path])
  proof=canonical({'baseline':baseline,'candidate':candidate,'guard_sha256':digest(canonical(guards))})
  private.create('snapshot/manifest.json',proof)
  require(private.read('snapshot/manifest.json',True)[2]==proof,'snapshot_readback')
  result.update(snapshot_sha256=digest(proof),snapshot_verified=True,restore_drill_verified=True)
  require(public.inventory(GUARDED)==guards and public.inventory(tuple(AFTER))==baseline,'prewrite_race')
  for path in order:
   staging,stage,old,new=pairs[path]
   checked_pair(public,staging,path,stage,old,new,moved)
  require(public.inventory(GUARDED)==guards,'guard_changed')
  require(all(same(public.read(p)[:2],candidate[p]) for p in order),'installed_readback')
  result['changed']=list(moved)
  result['status']='restored_verified' if ACCEPTED is not None else 'installed_verified'
  private.create('result.json',canonical(result))
  require(private.read('result.json',True)[2]==canonical(result),'receipt_readback')
 except Exception:
  if reserved:
   result.update(status='unknown_no_replay',changed=list(moved))
   restored_all=True
   for path in reversed(moved):
    try:
     staging,stage,old,new=pairs[path]
     now=public.read(path)[:2]
     require(same(now,new),'rollback_current')
     staged=staging.read(stage)[:2]
     if not same(staged,old):
      capture_owned(public,private,path,'conflict/'+str(tuple(AFTER).index(path)),now[0],now[1])
      restore_capture(public,staging,path,stage)
      raise RuntimeError('foreign_predecessor')
     checked_pair(public,staging,path,stage,now,staged,[])
     result['restored'].append(path)
    except Exception:
     restored_all=False
   try:
    require(restored_all,'rollback_conflict')
    require(public.inventory(GUARDED)==guards and all(same(public.read(p)[:2],baseline[p]) for p in AFTER),'rollback_readback')
    result['status']='automatically_restored_no_replay'
   except Exception:
    pass
   if private is not None:
    try: private.create('failure.json',canonical(result))
    except Exception: result['status']='unknown_no_replay'
 finally:
  for store in (private,installed,base,public):
   if store is not None:store.close()
 return result
'''


def remote_program(ident, candidate, accepted):
    payload = {p: base64.b64encode(data).decode('ascii') for p, data in candidate.items()}
    args = {'IDENT': ident, 'SOURCE': AGE_RECOVERY_SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': PUBLIC_GUARDS,
            'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': payload, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES}
    prefix = ''.join(f'{key}={value!r}\n' for key, value in args.items())
    remote_files = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + remote_files + REMOTE + '''
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
'''


def checked_payload(work):
    result = {}
    for path, pin in AFTER.items():
        data = (work / 'payload' / Path(path).name).read_bytes()
        need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
        result[path] = data
    return result


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-age-recovery'
    work.mkdir(mode=0o700)
    key, known = work / 'key', work / 'known'
    evidence = {'status': 'blocked_no_replay', 'ssh_requested': False}
    complete = False
    try:
        event = root._tv_json(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
        ident, original, command = identity(event, os.environ)
        evidence.update(ident, precheck_artifact=PRECHECK_ARTIFACT)
        control = ident['control_source']
        check_heads(control);check_reviewed_control(control);check_journal(ident, command)
        confirmed_predecessor()
        accepted = installed_receipt(original) if original else None
        candidate = {} if original else checked_payload(temp / 'search3-public-age-recovery-build')
        payload = remote_program(ident, candidate, accepted)
        host, user = os.environ['PREVIEW_HOST'], os.environ['PREVIEW_USER']
        need(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}', host)
             and re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'ssh_identity')
        raw = os.environ['PREVIEW_KEY'].replace('\r', '')
        need(0 < len(raw) <= 32768, 'ssh_key')
        if 'PRIVATE KEY' not in raw:
            raw = base64.b64decode(raw, validate=True).decode()
        with key.open('x') as out:
            out.write(raw.rstrip() + '\n')
        key.chmod(0o600)
        scan = root.carrier.run(['ssh-keyscan','-T','15','-t','ed25519',host])
        need(0 < len(scan) <= 8192, 'host_key')
        known.write_bytes(scan);known.chmod(0o600)
        options = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                   '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                   '-o', 'ConnectTimeout=15']
        check_journal(ident, command);check_heads(control)
        evidence.update(status='unknown_no_replay', ssh_requested=True)
        root.home_finish_checkpoint(work, evidence)
        output = root.carrier.run(['ssh', *options, user+'@'+host, 'python3 -I -S -B -'],
                                  input=payload.encode(), timeout=180)
        need(len(output) < 16384, 'remote_receipt_size')
        result = root._tv_json(output)
        expected = 'restored_verified' if original else 'installed_verified'
        order = list(reversed(AFTER)) if original else list(AFTER)
        need(all(result.get(k) == v for k, v in ident.items()) and result.get('source') == AGE_RECOVERY_SOURCE
             and result.get('operation') == (INVERSE if original else OFFER), 'remote_receipt_identity')
        evidence.update(status=result['status'],remote=result)
        complete = (result['status'] == expected and result.get('changed') == order
                    and result.get('restored') == [] and result.get('snapshot_verified') is True
                    and result.get('restore_drill_verified') is True and result.get('supplier_calls') == 0
                    and result.get('real_leads') == 0)
    except (RuntimeError, KeyError, ValueError, OSError, subprocess.SubprocessError) as error:
        evidence['error_type'] = type(error).__name__
    finally:
        key.unlink(missing_ok=True);known.unlink(missing_ok=True)
        root.home_finish_checkpoint(work, evidence)
    print(json.dumps(evidence, sort_keys=True))
    need(complete, 'operation_not_verified_no_replay')


if __name__ == '__main__':
    run()
