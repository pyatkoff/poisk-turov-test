"""Single initial LOCAL TV fill from a retained object after a separate owner decision."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re

spec = importlib.util.spec_from_file_location('ananea_photos', Path(__file__).with_name('int_server_executor_local_ananea_photos.py'))
photos = importlib.util.module_from_spec(spec)
spec.loader.exec_module(photos)
common, encoded = photos.common, photos.encoded
SOURCE, MODE, DATABASE = '2cc66950650d649ddf9f5cd503330dd000aabda6', common.MODE, common.DATABASE
OPERATION = 'int-andromeda-local-ananea-retained-20261229-v1'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE,MODE,OPERATION))
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='apply',
               provider_http_calls=0, old_profile_writes=0, local_tv_writes=1, mapping_writes=0, schema_writes=0)
RUNNER, WRITER = 'scripts/catalog/anytour_ananea_retained_run.php', 'scripts/catalog/anytour_ananea_retained.php'
FILES = {k:v for k,v in photos.FILES.items() if k!=photos.RUNNER}
FILES.update({
    RUNNER: 'fc2146df95ed02e1ce9ffcee8d3fcb68401ea8032c9ac227addf315a493142d1',
    WRITER: '6c96e988f6457c0f2074c54346c11848c78fcb3eccf317570869ce7f40fa908c',
    'v2/data/local-tv-catalog-v1.php': 'af8d35dc59fc387c4e3ed6c7ec243339e969fdc766b19d398e0bffb7f43e79a7',
})
# Only private staging receives the new library. Verify the currently installed reader without replacing it.
PROTECTED = photos.PROTECTED
PARENTS = {
    **photos.PARENTS,
    photos.OPERATION+'/photos.json': '9bf8cfa004e5cf79e5f970ad3751d582f33075ccf75e68e2062350d890c02fa3',
    photos.OPERATION+'/result.json': 'e97ec510701897b0e42c736a68d1963c602e429c09dc62f807fddb09ae0a9ee7',
}
EVIDENCE = dict(photos.EVIDENCE)
EVIDENCE.update(photosSha256=PARENTS[photos.OPERATION+'/photos.json'],beforeNextSha256=EVIDENCE.pop('nextSha256'),
                originSha256='f3884bae43457056411a3abdf80c0ded1e1dfd78e223141196610abacddd6c95')


def parse(core, body):
    return common.owner_parse(core,body,BODY,COMMAND,FILES)


def bundle_source(source_root):
    return common.pinned_bundle(source_root,FILES,{RUNNER,WRITER,photos.APPROVED,photos.GUARDS,common.RUNNER})


def validate_retained(data, control):
    def need(ok):
        if not ok:
            raise ValueError('retained_invalid_receipt')
    need(re.fullmatch('[a-f0-9]{40}', control) and type(data['through']) is int
         and type(data['observed']) is int and 1798572100<=data['through']<=data['observed']<data['through']+360)
    proofs={k:data[k] for k in ('nextSha256','backupSha256','contentSha256')}
    need(all(re.fullmatch('[a-f0-9]{64}',v) for v in proofs.values()))
    need(proofs['nextSha256']!=EVIDENCE['beforeNextSha256'])
    expected = dict(EVIDENCE,**proofs,revision=2,tvRevision=3,photos=5,id=151010,ownId=7300,
                    linksChanged=0,profileWrites=0,localTvWrites=1,provenanceWrites=0,writes=1,state='ready',
                    observedAt=1798562452,triggerVisibility=True,unmodifiedImport=True,readback=True,through=data['through'],status='committed_verified',
                    operation=OPERATION,source=SOURCE,control=control,observed=data['observed'],database=DATABASE)
    need(encoded(expected)==encoded(data))


def completed(command, result, control):
    try:
        data, before = result['retained'], result['production_before']
        validate_retained(data,control)
        if (set(before)!={'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1, operation_id=OPERATION, source_sha=SOURCE, mode=MODE,
                        status='complete', database_writes=1, supplier_calls=0, profile_writes=0, local_tv_writes=1,
                        provenance_writes=0,
                        mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        retained=data,retained_sha256=hashlib.sha256(encoded(data)).hexdigest())
        return encoded(command)==encoded(COMMAND) and encoded(result)==encoded(expected)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError,OverflowError):
        return False


def execute_retained(stage):
    protected()
    for name,digest in PARENTS.items():
        raw=sealed_bytes(private/name,65536,'retained_parent')
        if hashlib.sha256(raw).hexdigest()!=digest:
            fail('retained_parent_drift')
        if name.endswith('/photos.json'):
            proof=json.loads(raw)
            if (proof['originSha256']!=EVIDENCE['originSha256']
                    or proof['nextSha256']!=EVIDENCE['beforeNextSha256']
                    or proof['canonicalSha256']!=EVIDENCE['canonicalSha256']
                    or proof['sourceRawSha256']!=EVIDENCE['sourceRawSha256']):
                fail('retained_prior_proof')
    env = {k:os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL') if k in os.environ}
    env['ANANEA_CONTROL'] = CONTROL
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'socket_sendto,mail,exec,shell_exec,system,passthru,popen,proc_open,pcntl_exec')
    result.update(database_writes='unknown',local_tv_writes='unknown')
    try:
        call = subprocess.run(['php','-d','display_errors=0','-d','log_errors=0','-d','allow_url_fopen=0',
                               '-d','disable_functions='+disabled,'-d','serialize_precision=-1',
                               '-d','memory_limit=192M',str(stage / RUNNER)],
                              cwd=project,env=env,capture_output=True,timeout=300)
    except subprocess.TimeoutExpired:
        fail('retained_timeout_unknown_no_replay')
    protected()
    if call.returncode or call.stderr or len(call.stdout)>8192:
        reason = re.fullmatch(rb'ANANEA_RETAINED_FAILED_(scope|evidence|binding|lock|transaction|retained_preflight|already_ready|receipt|source_commit_unknown|post_commit_readback_unknown)\n',
                              call.stderr) if call.returncode==1 and not call.stdout else None
        if reason and reason[1] in (b'scope',b'evidence',b'binding',b'lock',b'retained_preflight',b'already_ready'):
            result.update(status='blocked',database_writes=0,local_tv_writes=0)
        if reason and reason[1] in (b'receipt',b'post_commit_readback_unknown'):
            result.update(database_writes=1,local_tv_writes=1)
        fail('retained_'+(reason[1].decode() if reason else 'php')+'_no_replay')
    if sealed_bytes(op/'retained.json',8192,'retained_file')!=call.stdout:
        fail('retained_file_unknown_no_replay')
    data = json.loads(call.stdout)
    if encoded(data)!=call.stdout or not reservation['reserved_at']<=data['observed']<=int(time.time()):
        fail('retained_time_or_bytes')
    if data['through']!=reservation['reserved_at']:
        fail('retained_time')
    validate_retained(data,CONTROL)
    return data


def activate(core, command):
    admitted = parse(core, os.environ.get('INT_OWNER_COMMAND',''))
    core.need(encoded(admitted)==encoded(command),'retained_shape')
    control = os.environ.get('GITHUB_SHA','')
    core.need(re.fullmatch('[a-f0-9]{40}', control),'retained_control')
    constants = dict(PROTECTED=PROTECTED,DATABASE=DATABASE,SOURCE=SOURCE,MODE=MODE,OPERATION=OPERATION,
                     CONTROL=control,ANANEA_COMMAND=command,ANANEA_FILES=FILES,RUNNER=RUNNER,
                     PARENTS=PARENTS,EVIDENCE=EVIDENCE)
    branch = """    if mode==ANANEA_COMMAND['mode']:
        result.update(supplier_calls=0,mapping_writes=0,schema_writes=0,profile_writes=0,provenance_writes=0,
                      database_writes=0,local_tv_writes=0)
        data=execute_retained(stage)
        result.update(database_writes=1,profile_writes=0,local_tv_writes=1,provenance_writes=0,retained=data,
                      retained_sha256=hashlib.sha256(encoded(data)).hexdigest(),production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
"""
    common.install(core,constants,(validate_retained,execute_retained),branch,bundle_source,completed,command,control)
