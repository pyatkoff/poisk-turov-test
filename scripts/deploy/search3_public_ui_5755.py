"""Install only the verified front-end resources and PHP entries from Search3 #5755 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5686 as predecessor
from search3_public_ui_5686 import previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '7fd13ea601ccf16d1de6fb287a847a98ec857bdb'
TREE = '98c9b5d37eb4659ce941d1cb769a7eeae45710a1'
RELEASE = '6d0e17d412e48fc676daba581973c55a1520cc3a'
BASE = '7272934d307b445bb063e3d3659ee3fd3a397b92'
BUILD = 52599349018
BROWSER = 52599349089
ARTIFACT = 18178476175
ARCHIVE = '23545b83f2db8e88a1c98e84ebb75cb05cd01d5cbbad65c0d96ecb5de477a10d'
TAR_SHA256 = '9e278d0f79678edfa32a739276dc27c81a2c2704ed5a6ee858664fc88c4f1a7d'
PREDECESSOR_RUN = 52379981118
OFFER = 'public-search3-ui-5755-v1'
INVERSE = 'public-search3-ui-5755-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5755'
UNDO_COMMAND = '/rollback-search3-ui-5755'
JOB = 'search3-ui-5755-public-install'
CONTRACT_JOB = 'search3-ui-5755-public-contracts'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Pin the previous published set, including the LIVE profile, before touching any file.
BEFORE = {
    **predecessor.BEFORE, **predecessor.AFTER,
    'home-hero-v1-1100.avif': {'state': 'absent'},
    'home-hero-v1-680.avif': {'state': 'absent'},
    'home-hero-v1-680.jpg': {'state': 'absent'},
    'visual-search/assets/inter-form-v1.woff2': {'state': 'absent'},
    'visual-search/assets/inter-home-ru-v1.woff2': {'state': 'absent'},
    'visual-search/assets/inter-home-v1.woff2': {'state': 'absent'},
    'visual-search/entry-app-v1.js': {'state': 'absent'},
    'visual-search/entry-styles-v1.css': {'state': 'absent'},
    'visual-search/home-data-v1.js': {'state': 'absent'},
    'visual-search/home-form-v1.css': {'state': 'absent'},
    'visual-search/home-form-v1.js': {'state': 'absent'},
    'visual-search/home-mobile-v1.css': {'state': 'absent'},
    'visual-search/initial-form-v1.css': {'state': 'absent'},
    'visual-search/public-app-v1.js': {'state': 'absent'},
    'visual-search/public-contact-v1.js': {'state': 'absent'},
    'visual-search/public-data-v1.js': {'state': 'absent'},
    'visual-search/result-styles-v1.js': {'state': 'absent'},
    'visual-search/result-view-v1.js': {'state': 'absent'},
    'visual-search/tour-view-v1.js': {'state': 'absent'},
    'prototype-search/calendar-exact-hotel-v1.js': asset(4758,
        'e21904d726930118bff837ec5783123c5e45e0399751151c92f76a46bd4cb6ab'),
    'prototype-search/hotel-popularity-v1.js': asset(907,
        '68c45e98d8c75e92f787e02f37ff369375576b0843ebccf84083e67448f8df43'),
    'prototype-search/lead.js': asset(12771,
        'b2e7f37125ddf0bc1baa3d21f1183000fcaa5ae5f4c54c8b13e48d2589d43f23'),
    'prototype-search/messenger-flow-v1.js': asset(8359,
        '579e307c0a45f3d9f243082c3ced2facac51e0578cc8e1fc39b278521d2e2401'),
    'prototype-search/source-receipt-v1.js': asset(5866,
        '5c6d42270b09edc99564632926fb772943275911ad741f13d5d11d642f6e4302'),
    'search3-local-db-provider-v1.js': asset(11258,
        '1ce738c44477f4efd371e452cb936267d86c35433bef35e527a57d8c937776d0'),
    'visual-search/lead-runtime-v1.js': asset(6745,
        'e4f18c64f1a04b5ba54fe8dfe7a161cfb794b8b54cad4252c32f2b9b4fc427d7'),
    'visual-search/mobile-controls-v1.css': asset(15615,
        'f3321da94bf770e243be441f302b81707bac5a5c5e3aebfd14f104e12128771a'),
    'visual-search/public-analytics-v1.js': asset(3678,
        '5ff007b52570cc04ef4a80f878731068209d3bc3639b06180c4ac6fa7cfdbcc9'),
    'visual-search/public-bootstrap-v1.js': asset(2399,
        '9772352181baa938da93d5462859bddba05dd08983a9a4a39f7e7222b02c478d'),
    'visual-search/public-config-v1.js': asset(1848,
        '28f2762809add82b16f79f564634d686c63a6e10dd9970b82c53e6732a11f922'),
    'visual-search/public-url-v1.js': asset(4704,
        'fbbf4fa33f822e067984f29c455d81574f50ac30ca17e044bc00a8524d21dcd0'),
    'home-v1.php': asset(8695,
        '86c634204db376421188d33cf26c7cca7283dacc9c0584cb2e1f25118178dad2'),
}

# Add new assets before switching owners and public entries. Invert this order on rollback.
AFTER = {
    'home-hero-v1-1100.avif': asset(68115,
        '8c12cbc0a017feabe28b00101f9e5d258d75b9de5c6d92b1c04fd6e2a8e6668d'),
    'home-hero-v1-680.avif': asset(24840,
        '5b49e53cf8fe463fc14816d1b4a143c49fc5ada87043b3cdbe066606bcdb320b'),
    'home-hero-v1-680.jpg': asset(63442,
        '842743a8423a6ccba74913f658b56491629454221f946b65da50657cf254e7e3'),
    'visual-search/assets/inter-form-v1.woff2': asset(14828,
        '198315cff7e3b05a6e07d1e024509b1617a2e8284231876b891d49d626e6c4fd'),
    'visual-search/assets/inter-home-ru-v1.woff2': asset(14064,
        '4712501d9db7d54d6f12d77da68fec4dfa4ea3590a24f9165387bbcc57d4cde0'),
    'visual-search/assets/inter-home-v1.woff2': asset(20968,
        '39cffe548e832aca05351689c60d7fbd881995736379e591247e30bfd7e98bac'),
    'visual-search/entry-app-v1.js': asset(164187,
        '2a03cf5dc26e6f35e7dae2c3f8299727ba074cbd553a9c65e18d214a9511e422'),
    'visual-search/entry-styles-v1.css': asset(77965,
        '98d807d483dd6d652948ac76b4d14b5f132b7d9da1e445ab10f06da4f149964d'),
    'visual-search/home-data-v1.js': asset(23846,
        'aaa3d3c313591e34b3dd1b4ad4705acc8b6c62fbe40e4a23c9e94d14dab81177'),
    'visual-search/home-form-v1.css': asset(64196,
        'cbc8c1890a75020458343aefd110587e03303facc503d05d5ee882ecc62a13ed'),
    'visual-search/home-form-v1.js': asset(97018,
        'a88ccaded73b98bfd67a88f74486c635e664e6498989741fdc703b19de890162'),
    'visual-search/home-mobile-v1.css': asset(1625,
        '9cb74c1fe41730ee4c3d9d4cbc8e945f0bd1423adb7bb468a1a1e85823fc3cd5'),
    'visual-search/initial-form-v1.css': asset(25395,
        '02c5cf87952a8df18fc9944b52cdf3a51e015bd396c28fbd624f09c67f400a47'),
    'visual-search/public-app-v1.js': asset(273942,
        'ea1f144d4f45ceab95bc6f03288dc8b962de3851f0dc0f74be7adac0a5cebd7c'),
    'visual-search/public-contact-v1.js': asset(551,
        'd7247d6db25e3c1c954925939b71821397e76d837266f32dbef3841e665af402'),
    'visual-search/public-data-v1.js': asset(115645,
        '2cd2004d0fd4223336488e4d005d0ea27d52e9b7df39def34fbe68281ddfc358'),
    'visual-search/result-styles-v1.js': asset(213035,
        'bc9919cade8ef3ecff3ec113c137886bb72d3f77dddd1903e141f4346a9607e6'),
    'visual-search/result-view-v1.js': asset(137923,
        '9ee65e9861ac09473a83c1514fc2460bc2a8a3f2738d0cf5b0ceb0dee8f0e9f4'),
    'visual-search/tour-view-v1.js': asset(114060,
        'd31e85233446da3a13588334777c5cb96dfd22fc17fbb1dc60c77ac659e234af'),
    'prototype-search/calendar-exact-hotel-v1.js': asset(4886,
        'b8dbfdd94e584399c546ab6411dde2aca254545e8085a66840862cd5b311a0f0'),
    'prototype-search/data.js': asset(142344,
        '1baf5756f12e4b8d82148488edeb5b398409c293f45f8aed1de055fd2b8ac646'),
    'prototype-search/hotel-popularity-v1.js': asset(890,
        '874a6d7da0caaa01008eba0a2988e8767f978927086f5ba74f84de1df3d8969f'),
    'prototype-search/lead.js': asset(12659,
        'ac0d00a6f916268626e48518e0a8c4c0053523590affe5cff0af34104ec3c2b3'),
    'prototype-search/messenger-context-v1.js': asset(11501,
        'db0fcfa58f878e950db5f0e4df0b95a2ca073cd1a747a5e6e108be2ccfcb922c'),
    'prototype-search/messenger-flow-v1.js': asset(8327,
        '916d2025161d5cdc494e3d89e3dd1bb4c827f4cec68639625535a93c7dfe6192'),
    'prototype-search/search-lifecycle-v1.js': asset(6474,
        '795613497c9355b134801a56bfa36b25c29c9ea22e557cc88483361ed1cd3007'),
    'prototype-search/source-receipt-v1.js': asset(5866,
        '793234d13adf16f6a909dbfc8c1adc94ff9b96fed7545bcc95a0f7d644eb26c3'),
    'search3-canonical-profiles-v1.js': asset(13622,
        'cfc1b75013679b9d3186109e8cb06d81e32ab43e357a2f27682a6b9ff5983f9f'),
    'search3-local-db-provider-v1.js': asset(11212,
        '2367ef9a3b8563b8b66082fbfb0c11664f8134579e1d04bd9111f8f9213ddef6'),
    'visual-search/filter-panel-v1.js': asset(20900,
        '2b4f54271439aef818cff0310f8a7a27504b21e3ac17b8a4650e1dac78227d1e'),
    'visual-search/flight-picker-ui-v1.js': asset(14901,
        'e5fc309f25f362925934300bb5490b6e5a425990519416cae9482a1d01edb62c'),
    'visual-search/flight-picker-v18.js': asset(5490,
        '9e610cf7b68e55351908a2a1de72ca6481fd9e73ddfa11174a07cd1321f679b3'),
    'visual-search/hotel-details-v1.js': asset(24287,
        '4ac295685fd3334407fce0bd9b7442fb33337f0a93fbd7f0d61c94506456c697'),
    'visual-search/lead-runtime-v1.js': asset(6680,
        'dec11b9b259c03368615d17451e4b755ba1d66536878124efc61103eeff20280'),
    'visual-search/mobile-controls-v1.css': asset(15835,
        '73d12080717fa31a91a7292b9728ab5f9ae60a3fce97286dcc23f93041e43c1d'),
    'visual-search/offer-list-v1.js': asset(14213,
        '2abdf600731605b7f11367e56c63430c967457b6e0a29804a6a1e84d5e2d6f99'),
    'visual-search/styles.css': asset(258937,
        '43f6268fb3f0e2d7eecd40c15ba8b9ad0b5de5dc071a1965e72df95259ce2231'),
    'visual-search/live-bridge.js': asset(2011,
        '3548d9ec3b44bbfd77657046d68fdec9ddc93c2bba5a423aa935e44c5414cfc1'),
    'visual-search/public-analytics-v1.js': asset(4378,
        '289cb4c0199fdfbc4d6a5dd59cbcafb34b62ddd14e3a34f250401f39ca16dd07'),
    'visual-search/public-bootstrap-v1.js': asset(10198,
        '24562722f8032cd6999620bfb042d340415b9e6f199f474b5096f1fe1f86ed47'),
    'visual-search/public-config-v1.js': asset(7927,
        '6b4b72ffec399e6146f15f3f511b7de6f5dcae5e67764a350214dcbb6be769c0'),
    'visual-search/public-url-v1.js': asset(5990,
        '58da7a3a479b724db26984c8023fb2dd18e9c9ff2e3c8e799153697431fbd385'),
    'visual-search/app.js': asset(381534,
        '5ce4755dde896861682720001aabcdd738bf2b6b7c79eef48d3f5f26782eddba'),
    'visual-search/entry-v1.php': asset(47518,
        '9613608ed1d4ff1522ba17b56541cd4ae46c83060ec2447af450001ea340fdd6'),
    'poisk-turov/index.php': asset(2875,
        '6c4ec1466ad5322009071bd33662f205c1c0e96bfd9840ef77dfcc96ba750937'),
    'home-v1.php': asset(12202,
        'ba542bc8fbf646446c9d97828a333aa0de86690bbe3b7e8d6106422f53e7dd21'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE) | {
    'site-header-v2.css', 'analytics-v4.js', 'runtime-v3.js', 'lead-search-context.js',
    'seo-config.php', 'analytics-config.php', 'home-hero-v1.jpg', 'home-v1.css',
    'home-entry-v1.php', 'index.php', 'site-header-v2.php', 'site-footer-v1.php',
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
    pr = api('/pulls/5755')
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
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5755-{run_id}-1')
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


# Keep the gateway's descriptor-relative guards. Existing files are exchanged,
# additions use NOREPLACE and roll back by capturing the exact installed inode.
REMOTE = r'''
ABSENT={'state':'absent'}

def same(current, origin):
 if current[0]!=origin[0]:return False
 if current[0]==ABSENT:return current[1] is None and origin[1] is None
 return current[1] is not None and origin[1] is not None and tuple(current[1][:-1])==tuple(origin[1][:-1])

def checked_pair(public, private, path, stage, current, incoming, moved):
 with private.parent(stage) as (src,name), public.parent(path) as (dst,target):
  require(src is not None and dst is not None,'missing_parent')
  require(public.read(path)[:2]==current and private.read(stage)[:2]==incoming,'exchange_precondition')
  if incoming[0]==ABSENT:
   require(current[0]!=ABSENT,'empty_pair')
   capture_owned(public,private,path,stage,current[0],current[1])
  elif current[0]==ABSENT:
   move_noreplace(src,name,dst,target)
  else:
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
  require(AFTER and set(AFTER)<=set(BEFORE) and not set(AFTER)&set(GUARDED),'payload_scope')
  require(set(BEFORE)-set(AFTER)<=set(GUARDED),'unguarded_path')
  require(set(PAYLOAD)==(set(AFTER) if ACCEPTED is None else set()),'payload_keys')
  public=Files(public_name);base=Files(backup_name)
  ps=os.fstat(base.fd);require(stat.S_IMODE(ps.st_mode)==0o700 and ps.st_uid==os.getuid(),'private_root')
  require(ps.st_dev==os.fstat(public.fd).st_dev,'different_filesystem')
  source=BEFORE if ACCEPTED is None else AFTER
  guards=public.inventory(GUARDED)
  require(all(guards[p][0]==row for p,row in BEFORE.items() if p not in AFTER),'route_predecessor_changed')
  baseline=public.inventory(tuple(AFTER))
  for path,(row,ident) in baseline.items():
   require(row==source[path] and (ident is None if row==ABSENT else ident[6]==os.getuid()),'predecessor_changed')
   require(AFTER[path]['state']=='present' and AFTER[path]['mode']=='0644','candidate_mode')
   with public.parent(path) as (parent,_):
    require(parent is not None and os.fstat(parent).st_dev==ps.st_dev,'public_parent')
  if ACCEPTED is not None:
   installed=Files(backup_name+'/'+OFFER)
   ins=os.fstat(installed.fd);require(stat.S_IMODE(ins.st_mode)==0o700 and ins.st_uid==os.getuid(),'private_root')
   require(installed.read('result.json',True)[2]==canonical(ACCEPTED),'original_receipt')
   manifest=installed.read('snapshot/manifest.json',True)[2]
   require(digest(manifest)==ACCEPTED['snapshot_sha256'],'original_snapshot')
   saved=json.loads(manifest)
   require(all(same(baseline[p],saved['candidate'][p]) for p in AFTER),'installed_inode')
  os.mkdir(operation,0o700,dir_fd=base.fd);reserved=True;sync(base.fd)
  private=Files(backup_name+'/'+operation,('stage','snapshot','drill','conflict'),0o700)
  private.create('reservation.json',canonical({**IDENT,'operation':operation,'source':SOURCE}))
  candidate={};order=tuple(reversed(AFTER)) if ACCEPTED is not None else tuple(AFTER)
  for i,path in enumerate(order):
   stage='stage/'+str(i)
   row,ident,raw=public.read(path,True)
   require((row,ident)==baseline[path],'snapshot_race')
   if row!=ABSENT:
    private.create('snapshot/'+str(i),raw,0o644)
    private.create('drill/'+str(i),private.read('snapshot/'+str(i),True)[2],0o644)
    require(private.read('snapshot/'+str(i))[0]==private.read('drill/'+str(i))[0]==row,'restore_drill')
   if ACCEPTED is None:
    private.create(stage,base64.b64decode(PAYLOAD[path],validate=True),0o644)
    staging=private;wanted=AFTER[path]
   else:
    stage='stage/'+str(tuple(AFTER).index(path));staging=installed;wanted=BEFORE[path]
   candidate[path]=staging.read(stage)[:2]
   require(candidate[path][0]==wanted and (ACCEPTED is None or same(candidate[path],saved['baseline'][path])),'staged_payload')
   if row==ABSENT:
    # Rehearse adding and capturing an actual candidate in private, with
    # absence recorded explicitly in the manifest. Never create a placeholder.
    trial='drill/'+str(i)
    with private.parent(trial,True) as (parent,_): require(parent is not None,'drill_parent')
    checked_pair(private,private,trial,stage,(ABSENT,None),candidate[path],[])
    checked_pair(private,private,trial,stage,private.read(trial)[:2],(ABSENT,None),[])
    require(same(staging.read(stage)[:2],candidate[path]) and private.read(trial)[0]==ABSENT,'restore_absence')
    candidate[path]=staging.read(stage)[:2]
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
      require(new[0]!=ABSENT and old[0]!=ABSENT,'foreign_addition')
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
    work = temp / 'search3-public-ui-5755'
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
