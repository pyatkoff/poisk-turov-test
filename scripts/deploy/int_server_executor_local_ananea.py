"""One read-only LOCAL receipt for the outstanding MATCH review of ANANEA."""
import ast
import hashlib
import inspect
import io
import json
import os
from pathlib import Path
import re
import tarfile

SOURCE = '06cc9811ad2039821b4fb61c20e4de426273742a'
MODE = 'local-tv-content-v1'
OPERATION = 'int-andromeda-local-ananea-identity-20261229-v1'
GEO_SHA = '9be14950cf38aeef59617437b134147a1aefb43a08135d1b9156fb8eab1e1060'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE,MODE,OPERATION))
RUNNER = 'scripts/catalog/anytour_ananea_identity_read.php'
FILES = {
    RUNNER: '272ac98f59397634e222c769481dfe9dc5d356459cf97142c48b541c905cbbfb',
    'app/integrations/anex-search-mapping-registry.php': 'ba06d082ac66d671efc01569a7d11e9d8b5abd73cabde8ea72ecc154b3e67814',
    'v2/data/anytour-provider-identity-bridge-v1.php': '641e92a97c91a40166a4271662044ac54ba68aaa6ab74628315e20eca6f076ad',
    'scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php': '9a57a0e1a605b843ff9d2a07027a79de67e6e91af60e3f79a8a1f454fe8f8633',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13'}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='read',
               provider_http_calls=0, old_profile_writes=0, mapping_writes=0, schema_writes=0)


def parse(core, body):
    return owner_parse(core,body,BODY,COMMAND,FILES)


def owner_parse(core, body, exact, admitted, files):
    env = os.environ
    core.need(body == exact and body == env.get('INT_OWNER_COMMAND')
              and core.SHA_RE.fullmatch(admitted['source_sha'])
              and all(re.fullmatch('[0-9a-f]{64}', d) for d in files.values())
              and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'ananea_owner_dispatch')
    return admitted.copy()


def bundle_source(source_root):
    """Read only reviewed bytes, including the existing MATCH resolvers."""
    return pinned_bundle(source_root, FILES, {RUNNER})


def pinned_bundle(source_root, files, local):
    release = Path(source_root).absolute()
    if release.resolve() != release or not release.is_dir():
        raise ValueError('ananea_release_path')
    control = Path(__file__).resolve().parents[2]
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode='w:gz') as tar:
        def add(name, raw):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o600
            tar.addfile(info, io.BytesIO(raw))
        for name, digest in files.items():
            path = (control if name in local else release) / name
            if path.resolve() != path or not path.is_file() or not 0 < path.stat().st_size <= 2**21:
                raise ValueError('ananea_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('ananea_source_drift')
            add(name, raw)
        add('manifest.json', json.dumps(dict(schema_version=1, files=files)).encode())
    return stream.getvalue(), files.copy()


def protected():
    for name, sha in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != sha):
            fail('ananea_protected_drift')


def encoded(data):
    return json.dumps(data,sort_keys=True,separators=(',',':')).encode()+b'\n'


def sealed_bytes(path, size, error):
    if (path.resolve() != path or not safe_file(path, size) or path.stat().st_nlink != 1
            or path.stat().st_mode & 0o777 != 0o600):
        fail(error)
    return path.read_bytes()


def validate(data, control):
    """Allowlist the proof, not a decision. A negative lookup is still reportable."""
    def need(ok):
        if not ok:
            raise ValueError('ananea_invalid_receipt')

    def fields(r, keys):
        need(type(r) is dict and set(r) == set(keys.split()))

    def digest(v):
        return type(v) is str and re.fullmatch('[a-f0-9]{64}', v)

    def number(v):
        return type(v) is int and 0 < v < 2**63

    def ids(values):
        need(type(values) is list and len(values) <= 32 and all(number(x) for x in values))
        need(values == sorted(set(values)))

    fields(data, 'operation source control observed database importAllowed writes calls snapshot snapshotSha256')
    s = data['snapshot']
    need(data['operation']==OPERATION and data['source']==SOURCE and data['control']==control
         and re.fullmatch('[a-f0-9]{40}', control) and number(data['observed']) and data['database']==DATABASE
         and data['importAllowed'] is False and all(type(data[k]) is int and data[k]==0 for k in ('writes','calls'))
         and data['snapshotSha256']==hashlib.sha256(encoded(s)[:-1]).hexdigest())
    fields(s, 'legacy alias toTv toOld pins active revision profileHash valid catalogActive nameHash country region '
              'pending tvRevision manual nativeAbsent discoveryHash identities anex')
    need(all(s[k] is None or number(s[k]) for k in ('legacy','alias')))
    need(all(type(s[k]) is bool for k in ('active','valid','catalogActive','pending','manual','nativeAbsent')))
    need(all(number(s[k]) for k in ('revision','tvRevision','country','region')))
    need(all(digest(s[k]) for k in ('profileHash','nameHash','discoveryHash')))
    ids(s['toTv'])
    ids(s['toOld'])
    for k, cap in (('pins',32),('identities',64),('anex',32)):
        need(type(s[k]) is list and len(s[k])<=cap)
    for pin in s['pins']:
        fields(pin,'kind keyHash own viaHash sourceHash valid')
        need(pin['kind'] in ('legacy_catalog','anytour_local_id','provider_ref_digest:andromeda','other')
             and number(pin['own']) and type(pin['valid']) is bool
             and all(digest(pin[k]) for k in ('keyHash','viaHash','sourceHash')))
    states = ('accepted','rejected','other','none')
    for row in s['identities']:
        fields(row,'namespaceHash keyHash refHash operator5 status target protected direct allows')
        need(all(digest(row[k]) for k in ('namespaceHash','keyHash','refHash'))
             and row['operator5'] is (row['namespaceHash']==hashlib.sha256(b'operator_5').hexdigest())
             and row['status'] in states and type(row['protected']) is bool and type(row['allows']) is bool
             and all(row[k] is None or number(row[k]) for k in ('target','direct')))
    for row in s['anex']:
        fields(row,'keyHash mapping enabled decision manual exclusions resolved reverse')
        need(digest(row['keyHash']) and row['decision'] in states and type(row['enabled']) is bool
             and all(row[k] is None or number(row[k]) for k in ('mapping','manual','resolved'))
             and row['reverse'] is (row['resolved']==151010))
        ids(row['exclusions'])
    need({r['keyHash'] for r in s['identities'] if r['operator5']} == {r['keyHash'] for r in s['anex']})
    need(len(s['anex'])==len({r['keyHash'] for r in s['anex']}))


def completed(command, result, control):
    try:
        data = result['ananea']
        validate(data,control)
        before = result['production_before']
        if (set(before) != {'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1, operation_id=OPERATION, source_sha=SOURCE, mode=MODE,
                        status='complete', database_writes=0, supplier_calls=0, profile_writes=0,
                        mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        ananea=data,ananea_sha256=hashlib.sha256(encoded(data)).hexdigest())
        return encoded(command)==encoded(COMMAND) and encoded(result)==encoded(expected)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError):
        return False


def execute_read(stage):
    protected()
    parent = private / 'int-andromeda-local-gallery-reconcile-20261229-v1'
    raw = sealed_bytes(parent/'gallery.json', 32768, 'ananea_parent')
    if hashlib.sha256(raw).hexdigest()!=GEO_SHA:
        fail('ananea_geo_drift')
    env = {k:os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL') if k in os.environ}
    env['ANANEA_CONTROL'] = CONTROL
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'socket_sendto,mail,exec,shell_exec,system,passthru,popen,proc_open,pcntl_exec')
    call = subprocess.run(['php','-d','display_errors=0','-d','log_errors=0','-d','allow_url_fopen=0',
                           '-d','disable_functions='+disabled,'-d','memory_limit=128M',str(stage / RUNNER)],
                          cwd=project,env=env,capture_output=True,timeout=100)
    protected()
    if call.returncode or call.stderr or len(call.stdout)>65536:
        reason = re.fullmatch(rb'ANANEA_FAILED_(SCOPE|CONNECT|BINDING|TRANSACTION|SCHEMA|SOURCES|PROVIDERS|OUTPUT)\n',
                              call.stderr) if call.returncode==1 and not call.stdout else None
        fail('ananea_'+(reason[1].decode().lower() if reason else 'php')+'_no_replay')
    if sealed_bytes(op/'ananea.json',65536,'ananea_file')!=call.stdout:
        fail('ananea_file_drift')
    try:
        data = json.loads(call.stdout)
        validate(data,CONTROL)
        if encoded(data)!=call.stdout or not reservation['reserved_at']<=data['observed']<=int(time.time()):
            fail('ananea_time_or_bytes')
    except Exception:
        fail('ananea_invalid_receipt_no_replay')
    return data


def activate(core, command):
    admitted = parse(core, os.environ.get('INT_OWNER_COMMAND',''))
    core.need(json.dumps(command, sort_keys=True) == json.dumps(admitted, sort_keys=True), 'ananea_shape')
    control = os.environ.get('GITHUB_SHA', '')
    core.need(re.fullmatch('[a-f0-9]{40}', control), 'ananea_control')
    constants = dict(PROTECTED=PROTECTED,DATABASE=DATABASE,SOURCE=SOURCE,MODE=MODE,OPERATION=OPERATION,
                     CONTROL=control,ANANEA_COMMAND=command,ANANEA_FILES=FILES,RUNNER=RUNNER,GEO_SHA=GEO_SHA)
    branch = """    if mode==ANANEA_COMMAND['mode']:
        data=execute_read(stage)
        result.update(supplier_calls=0,mapping_writes=0,schema_writes=0,database_writes=0,profile_writes=0,
                      ananea=data,ananea_sha256=hashlib.sha256(encoded(data)).hexdigest(),production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
"""
    install(core,constants,(validate,execute_read),branch,bundle_source,completed,command,control)


def install(core, constants, functions, branch, bundle, check, command, control):
    """Reuse the existing transport, reservation and payload checks for finite owner operations."""
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'ananea_registration')
        remote = remote.replace(anchor, new, count)

    handler = ''.join(k+'='+repr(v)+'\n' for k,v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in (protected,encoded,sealed_bytes,*functions))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if json.dumps(payload,sort_keys=True) != json.dumps(dict(ANANEA_COMMAND, archive=payload.get('archive'),
            local_tv_content_control_sha=CONTROL,manifest_sha256=payload.get('manifest_sha256')),sort_keys=True): fail('ananea_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('ananea_archive')
    if private.resolve()!=private or private.is_symlink(): fail('ananea_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    ananea_reserved=True\n')
    replace("if 'op' in globals() and op.exists():", "if globals().get('ananea_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(ANANEA_FILES)+1 or {m.name for m in members}!={*ANANEA_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('ananea_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':ANANEA_FILES}: fail('ananea_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, branch + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (ANANEA_COMMAND['mode'],'reconcile',", 2)
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'ananea_failed'", 3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle
    core.completed_result = lambda cmd, result: check(cmd,result,control)
