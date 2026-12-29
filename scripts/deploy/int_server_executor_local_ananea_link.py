"""Exact one-link approval for ANANEA. No content write, acquisition, migration or retry."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re

spec = importlib.util.spec_from_file_location('ananea_common', Path(__file__).with_name('int_server_executor_local_ananea.py'))
common = importlib.util.module_from_spec(spec)
spec.loader.exec_module(common)
encoded = common.encoded
SOURCE, MODE, DATABASE = common.SOURCE, common.MODE, common.DATABASE
OPERATION = 'int-andromeda-local-ananea-link-20261229-v1'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE,MODE,OPERATION))
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='apply',
               provider_http_calls=0, old_profile_writes=0, mapping_writes=1, schema_writes=0)
RUNNER = 'scripts/catalog/anytour_ananea_link_run.php'
WRITER = 'scripts/catalog/anytour_ananea_link.php'
GUARDS = 'scripts/catalog/anytour_ananea_guards.php'
FILES = {
    **common.FILES,
    GUARDS: '7a569f92ff1e6142b7908e81b0fd478aad9d15567d7e32ff814046e834886cf6',
    'v2/data/anytour-canonical-catalog-v1.php': 'c5c4a4865064a350777703746e612d1630379f1bea3e543a12861509263f6d6d',
    'v2/data/hotel-presentation-read-v1.php': 'da34a28ebc20457ce62baa139cdac43540979a33a5c67af02d78adda923cfe31',
    RUNNER: '649a107a96e18892cce774e638f75ed7d949fd4dc4934c2d5bff3fec0d5e5348',
    WRITER: '71149e1b628905c782a8117390b042c89e8f5f509206b6183bb84dd6a94010ea',
    'v2/data/local-tv-catalog-v1.php': '13e5be2bc1e4cedace0717cbefe2dcf4c507a7583e6c7bd733e1f1bccfba9b92',
    'v2/data/hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
}
PROTECTED = {**common.PROTECTED,'data/local-tv-catalog-v1.php':FILES['v2/data/local-tv-catalog-v1.php']}
PARENTS = {
    'int-andromeda-local-cover3-native-20261229-v1/result.json': 'e03cb1294f52c08191cc740f41405f42474f4a4c1ca9b809716d45f7a06eba00',
    'int-andromeda-local-gallery-reconcile-20261229-v1/gallery.json': common.GEO_SHA,
    common.OPERATION+'/result.json': 'c2e6c27d18ed0bc35502e475aa5658d085da147e5aeb3ea208dda5f1a8ca8a86',
    common.OPERATION+'/ananea.json': 'bc765523b01d7d7fd8d2671c20a5c2f1934f1560db343f7501b3b07cc3d30180',
}
EVIDENCE = dict(registry='d162c7209bdb516cca723b5d3fb11c7f1bc67ec29c5f69e6fc7b27ffe3616804',
                native='43b94b22ac84bc77450eec2920ca3b400a9bad553c0136e209f8aa77b9d00575',
                proposal='df3f9b2a8e395ff0e0c7628ec48c7bff989d55d23ccf7fbf0b8e9d55377ad213')


def parse(core, body):
    return common.owner_parse(core,body,BODY,COMMAND,FILES)


def bundle_source(source_root):
    return common.pinned_bundle(source_root,FILES,{RUNNER,WRITER,GUARDS,common.RUNNER})


def validate_link(data, control):
    import datetime
    def need(ok):
        if not ok:
            raise ValueError('link_invalid_receipt')
    history, migrated = data['historySha256'], data['migratedAt']
    need(re.fullmatch('[a-f0-9]{64}', history) and re.fullmatch('[a-f0-9]{40}', control))
    stamp = datetime.datetime.strptime(migrated,'%Y-%m-%d %H:%M:%S').replace(tzinfo=datetime.timezone.utc)
    need(type(data['observed']) is int and 1798568796 < stamp.timestamp() <= data['observed'] < stamp.timestamp()+300)
    body = dict(oldLocalId=7300,tvId=151010,policy='local_ananea_single_link_v1',evidence=EVIDENCE,
                historySha256=history,migratedAt=migrated,forward=True,reverse=True,resolver=True,profilesUnchanged=True)
    expected = dict(body,receiptSha256=hashlib.sha256(encoded(body)[:-1]).hexdigest(),status='committed_verified',
                    linkWrites=1,supplierCalls=0,importAllowed=False,operation=OPERATION,source=SOURCE,
                    control=control,observed=data['observed'],database=DATABASE)
    need(encoded(expected)==encoded(data))


def completed(command, result, control):
    try:
        data, before = result['link'], result['production_before']
        validate_link(data,control)
        if (set(before)!={'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1, operation_id=OPERATION, source_sha=SOURCE, mode=MODE,
                        status='complete', database_writes=1, supplier_calls=0, profile_writes=0,
                        mapping_writes=1, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        link=data,link_sha256=hashlib.sha256(encoded(data)).hexdigest())
        return encoded(command)==encoded(COMMAND) and encoded(result)==encoded(expected)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError,OverflowError):
        return False


def execute_link(stage):
    protected()
    for name,digest in PARENTS.items():
        if hashlib.sha256(sealed_bytes(private/name,65536,'link_parent')).hexdigest()!=digest:
            fail('link_parent_drift')
    env = {k:os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL') if k in os.environ}
    env['ANANEA_CONTROL'] = CONTROL
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'socket_sendto,mail,exec,shell_exec,system,passthru,popen,proc_open,pcntl_exec')
    try:
        call = subprocess.run(['php','-d','display_errors=0','-d','log_errors=0','-d','allow_url_fopen=0',
                               '-d','disable_functions='+disabled,'-d','serialize_precision=-1',
                               '-d','memory_limit=192M',str(stage / RUNNER)],
                              cwd=project,env=env,capture_output=True,timeout=140)
    except subprocess.TimeoutExpired:
        fail('link_timeout_unknown_no_replay')
    protected()
    if call.returncode or call.stderr or len(call.stdout)>8192:
        reason = re.fullmatch(rb'ANANEA_LINK_FAILED_(scope|evidence|binding|transaction|receipt)\n',
                              call.stderr) if call.returncode==1 and not call.stdout else None
        fail('link_'+(reason[1].decode() if reason else 'php')+'_no_replay')
    if sealed_bytes(op/'link.json',8192,'link_file')!=call.stdout:
        fail('link_file_unknown_no_replay')
    data = json.loads(call.stdout)
    if encoded(data)!=call.stdout or not reservation['reserved_at']<=data['observed']<=int(time.time()):
        fail('link_time_or_bytes')
    status = data.get('status')
    if status in ('rejected_before_write','rolled_back') and data.get('linkWrites')==0:
        result.update(database_writes=0,mapping_writes=0)
        fail('link_'+status+'_no_replay')
    if status=='post_commit_readback_unknown':
        partial=dict(operation=OPERATION,source=SOURCE,control=CONTROL,database=DATABASE,observed=data['observed'],
                     status=status,linkWrites=1,supplierCalls=0,importAllowed=False)
        if type(data['observed']) is int and encoded(data)==encoded(partial):
            result.update(database_writes=1,mapping_writes=1)
        fail('link_post_commit_readback_unknown_no_replay')
    if status in ('commit_unknown','rollback_unknown'):
        fail('link_'+status+'_no_replay')
    validate_link(data,CONTROL)
    return data


def activate(core, command):
    admitted = parse(core, os.environ.get('INT_OWNER_COMMAND',''))
    core.need(encoded(admitted)==encoded(command),'link_shape')
    control = os.environ.get('GITHUB_SHA','')
    core.need(re.fullmatch('[a-f0-9]{40}', control),'link_control')
    constants = dict(PROTECTED=PROTECTED,DATABASE=DATABASE,SOURCE=SOURCE,MODE=MODE,OPERATION=OPERATION,
                     CONTROL=control,ANANEA_COMMAND=command,ANANEA_FILES=FILES,RUNNER=RUNNER,
                     PARENTS=PARENTS,EVIDENCE=EVIDENCE)
    branch = """    if mode==ANANEA_COMMAND['mode']:
        result.update(supplier_calls=0,mapping_writes='unknown',schema_writes=0,profile_writes=0)
        data=execute_link(stage)
        result.update(mapping_writes=1,database_writes=1,link=data,
                      link_sha256=hashlib.sha256(encoded(data)).hexdigest(),production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
"""
    common.install(core,constants,(validate_link,execute_link),branch,bundle_source,completed,command,control)
