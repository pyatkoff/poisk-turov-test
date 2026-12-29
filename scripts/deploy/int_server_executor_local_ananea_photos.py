"""Exactly five retained ANANEA photographs on an independently verified link."""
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
SOURCE, MODE, DATABASE = '7272934d307b445bb063e3d3659ee3fd3a397b92', common.MODE, common.DATABASE
OPERATION = 'int-andromeda-local-ananea-photos-20261229-v1'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE,MODE,OPERATION))
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='apply',
               provider_http_calls=0, old_profile_writes=1, mapping_writes=0, schema_writes=0)
RUNNER = 'scripts/catalog/anytour_ananea_photos.php'
APPROVED = 'scripts/catalog/anytour-ananea-approved.json'
GUARDS = 'scripts/catalog/anytour_ananea_guards.php'
FILES = {
    **common.FILES,
    RUNNER: '430d5e64516d746ad65735fb6ac20d9316b826b472b8164e2189973277218cbe',
    APPROVED: '13bbc6cc8891df28d452dc84898a3e31ceeeda709542f1cfd3bdc93a682c225f',
    GUARDS: '7a569f92ff1e6142b7908e81b0fd478aad9d15567d7e32ff814046e834886cf6',
    'v2/data/anytour-profile-enrichment-v1.php': '9df977f4522e73ea2c2fe70d1be7b2ed3dafed75f9e0840ad2ccd5ef3e777c91',
    'v2/data/anytour-profile-content-sync-v1.php': '6bb8d4220227735d168cdbe7c6b9f63c3b04a481b27fa1b47a4f6d8b4e18e992',
    'v2/data/anytour-profile-official-review-v1.php': '3b74510fa0e488e42e04cb8e4e9e8e4dac7a3638e4cfb4b8127292f1a4187574',
    'v2/data/anytour-canonical-catalog-v1.php': 'c5c4a4865064a350777703746e612d1630379f1bea3e543a12861509263f6d6d',
    'v2/data/hotel-presentation-read-v1.php': 'da34a28ebc20457ce62baa139cdac43540979a33a5c67af02d78adda923cfe31',
    'v2/data/hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
    'v2/data/local-tv-catalog-v1.php': '13e5be2bc1e4cedace0717cbefe2dcf4c507a7583e6c7bd733e1f1bccfba9b92',
}
PROTECTED = {**common.PROTECTED,'data/local-tv-catalog-v1.php':FILES['v2/data/local-tv-catalog-v1.php']}
PARENTS = {
    'int-andromeda-local-cover3-native-20261229-v1/result.json': 'e03cb1294f52c08191cc740f41405f42474f4a4c1ca9b809716d45f7a06eba00',
    'int-andromeda-local-gallery-reconcile-20261229-v1/gallery.json': common.GEO_SHA,
    common.OPERATION+'/result.json': 'c2e6c27d18ed0bc35502e475aa5658d085da147e5aeb3ea208dda5f1a8ca8a86',
    common.OPERATION+'/ananea.json': 'bc765523b01d7d7fd8d2671c20a5c2f1934f1560db343f7501b3b07cc3d30180',
    'int-andromeda-local-ananea-link-20261229-v1/link.json': '32a0559eb63709d6e09420c9ff50e80ca66147d1a14b55f0c547127071b15834',
    'int-andromeda-local-ananea-link-20261229-v1/result.json': '1adc075f0efa1556f86e1ddba4d9dff09dfb28fc78a4f76a466cf5b06b3bc928',
}
EVIDENCE = dict(linkReceiptSha256='ca8d53ee95dc675a9dc88c540a0985e3a7f80a3894a9503c428ebda5de6407bd',selectionSha256=FILES[APPROVED],
                sourceRawSha256='43b94b22ac84bc77450eec2920ca3b400a9bad553c0136e209f8aa77b9d00575',
                canonicalSha256='33f27731da6124d073cce099b0940407104d2e29bb1d611c12912c71e8795100',
                nextSha256='5422b7e90695f4309734b8fb4f51e9e1130e8f47aa19ee5bc326b951d139197f')


def parse(core, body):
    return common.owner_parse(core,body,BODY,COMMAND,FILES)


def bundle_source(source_root):
    return common.pinned_bundle(source_root,FILES,{RUNNER,APPROVED,GUARDS,common.RUNNER})


def validate_photos(data, control):
    def need(ok):
        if not ok:
            raise ValueError('photos_invalid_receipt')
    need(re.fullmatch('[a-f0-9]{40}', control) and type(data['through']) is int
         and type(data['observed']) is int and 1798571008<=data['through']<=data['observed']<data['through']+360)
    proofs={k:data[k] for k in ('originSha256','backupSha256','planSha256')}
    need(all(re.fullmatch('[a-f0-9]{64}',v) for v in proofs.values()))
    expected = dict(EVIDENCE,**proofs,revision=2,tvRevision=2,photos=5,id=151010,ownId=7300,
                    linksChanged=0,profileWrites=1,localTvWrites=1,provenanceWrites=1,repeatSelected=0,
                    observedAt=1798562452,triggerVisibility=True,unmodifiedImport=True,readback=True,through=data['through'],status='committed_verified',
                    operation=OPERATION,source=SOURCE,control=control,observed=data['observed'],database=DATABASE)
    need(encoded(expected)==encoded(data))


def completed(command, result, control):
    try:
        data, before = result['photos'], result['production_before']
        validate_photos(data,control)
        if (set(before)!={'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1, operation_id=OPERATION, source_sha=SOURCE, mode=MODE,
                        status='complete', database_writes=3, supplier_calls=0, profile_writes=1, local_tv_writes=1,
                        provenance_writes=1,
                        mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        photos=data,photos_sha256=hashlib.sha256(encoded(data)).hexdigest())
        return encoded(command)==encoded(COMMAND) and encoded(result)==encoded(expected)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError,OverflowError):
        return False


def execute_photos(stage):
    protected()
    for name,digest in PARENTS.items():
        if hashlib.sha256(sealed_bytes(private/name,65536,'photos_parent')).hexdigest()!=digest:
            fail('photos_parent_drift')
    env = {k:os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL') if k in os.environ}
    env['ANANEA_CONTROL'] = CONTROL
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'socket_sendto,mail,exec,shell_exec,system,passthru,popen,proc_open,pcntl_exec')
    try:
        call = subprocess.run(['php','-d','display_errors=0','-d','log_errors=0','-d','allow_url_fopen=0',
                               '-d','disable_functions='+disabled,'-d','serialize_precision=-1',
                               '-d','memory_limit=192M',str(stage / RUNNER)],
                              cwd=project,env=env,capture_output=True,timeout=300)
    except subprocess.TimeoutExpired:
        fail('photos_timeout_unknown_no_replay')
    protected()
    if call.returncode or call.stderr or len(call.stdout)>8192:
        reason = re.fullmatch(rb'ANANEA_PHOTOS_FAILED_(scope|evidence|binding|transaction|receipt|original_import|trigger_visibility|occupancy|plan|backup|apply|readback)\n',
                              call.stderr) if call.returncode==1 and not call.stdout else None
        fail('photos_'+(reason[1].decode() if reason else 'php')+'_no_replay')
    if sealed_bytes(op/'photos.json',8192,'photos_file')!=call.stdout:
        fail('photos_file_unknown_no_replay')
    data = json.loads(call.stdout)
    if encoded(data)!=call.stdout or not reservation['reserved_at']<=data['observed']<=int(time.time()):
        fail('photos_time_or_bytes')
    if data['through']!=reservation['reserved_at']:
        fail('photos_time')
    validate_photos(data,CONTROL)
    return data


def activate(core, command):
    admitted = parse(core, os.environ.get('INT_OWNER_COMMAND',''))
    core.need(encoded(admitted)==encoded(command),'photos_shape')
    control = os.environ.get('GITHUB_SHA','')
    core.need(re.fullmatch('[a-f0-9]{40}', control),'photos_control')
    constants = dict(PROTECTED=PROTECTED,DATABASE=DATABASE,SOURCE=SOURCE,MODE=MODE,OPERATION=OPERATION,
                     CONTROL=control,ANANEA_COMMAND=command,ANANEA_FILES=FILES,RUNNER=RUNNER,
                     PARENTS=PARENTS,EVIDENCE=EVIDENCE)
    branch = """    if mode==ANANEA_COMMAND['mode']:
        result.update(supplier_calls=0,mapping_writes=0,schema_writes=0,profile_writes='unknown')
        data=execute_photos(stage)
        result.update(database_writes=3,profile_writes=1,local_tv_writes=1,provenance_writes=1,photos=data,
                      photos_sha256=hashlib.sha256(encoded(data)).hexdigest(),production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
"""
    common.install(core,constants,(validate_photos,execute_photos),branch,bundle_source,completed,command,control)
