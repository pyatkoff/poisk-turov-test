"""One owner-dispatched acquisition of Tourvisor evidence. No database or link writer."""
import ast
import hashlib
import inspect
import io
import json
import os
from pathlib import Path
import re
import tarfile

SOURCE = '1e5f19caf4364e1fa2d75e04be7a2fa8c63acf65'
MODE = 'local-tv-content-v1'
OPERATION = 'int-andromeda-local-cover3-native-20261229-v1'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION))
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='fill',
               provider_http_calls=3, old_profile_writes=0, mapping_writes=0, schema_writes=0)
RUNNER = 'scripts/catalog/anytour_cover3_acquire.php'
FILES = {
    RUNNER: '97a06b27b56a204a3f7514c6542651400787259942e9197568b4699f5c814d3d',
    'scripts/catalog/anytour_cover3_native.php': '9513ccffea161a077ffe49cb9623c7f40f332cd202d750877363d04f270c04f7',
    'scripts/catalog/anytour_cover3_current_read.php': '6fbe2e17381467a405cfc104305fc70544ea719e18823c2d87aeb1e417f01d79',
    'v2/data/tourvisor-client-v1.php': 'f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17',
    'v2/data/hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13'}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'
IDENTITY = {
    151784: (11, '2b251d47e560a121e3df9e93957e086835ebfb612adff1f7cbd1be9a49da9678'),
    162300: (6, '07a22e324e6944b8048918191a9b8279eca1fab16cc87bf376d8e89144c7434b'),
    151010: (5, '128c1bc26eb3f45d1ea8a2bfa4f66adf7792fe05ddd668c21f17808d3cf7751c'),
}


def parse(core, body):
    env = os.environ
    core.need(body == BODY == env.get('INT_OWNER_COMMAND')
              and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'cover3_owner_dispatch')
    return COMMAND.copy()


def bundle_source(source_root):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode='w:gz') as tar:
        def add(name, raw):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o600
            tar.addfile(info, io.BytesIO(raw))
        for name, digest in FILES.items():
            root = Path(source_root).resolve() if name.startswith('v2/') else Path(__file__).resolve().parents[2]
            path = root / name
            if path.resolve() != path or not path.is_file() or not 0 < path.stat().st_size <= 2**21:
                raise ValueError('cover3_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('cover3_source_drift')
            add(name, raw)
        add('manifest.json', json.dumps(dict(schema_version=1, files=FILES)).encode())
    return stream.getvalue(), FILES.copy()


def cover3_validate(data, control):
    """The executor prints its result. Only IDs, aggregate evidence and public CDN paths may cross."""
    def check(ok):
        if not ok:
            raise ValueError('cover3_invalid_receipt')

    def fields(row, names):
        check(type(row) is dict and set(row) == set(names.split()))

    def digest(value):
        return type(value) is str and re.fullmatch('[a-f0-9]{64}', value)

    def number(value):
        return type(value) is int and 0 < value < 2**32

    fields(data, 'operation source control database observed writes importAllowed scope native runtimeBefore runtimeAfter')
    for key in ('runtimeBefore', 'runtimeAfter'):
        fields(data[key], 'price-observer-v1.php local-tv-catalog-v1.php migrate-hotel-media-v1.php')
        check(all(digest(v) for v in data[key].values()))
    check(data['operation'] == OPERATION and data['source'] == SOURCE and data['control'] == control
          and data['database'] == DATABASE and number(data['observed']) and data['importAllowed'] is False
          and type(data['writes']) is int and data['writes'] == 0)
    check(type(data['scope']) is list and len(data['scope']) == len(IDENTITY))
    eligible = []
    for tv, item in zip(IDENTITY, data['scope']):
        fields(item, 'id state stable')
        check(number(item['id']) and item['id'] == tv and type(item['stable']) is bool
              and item['state'] in ('eligible', 'cooldown', 'changed_hold', 'manual_hold'))
        if item['state'] == 'eligible':
            eligible.append(tv)
    native = data['native']
    fields(native, 'rows stop attempted')
    check(type(native['rows']) is list and len(native['rows']) == len(eligible))
    calls = errors = 0
    stopped = None
    for tv, row in zip(eligible, native['rows']):
        fields(row, 'id outcome attempted observedAt rawSha256 nameSha256 countryId regionId photos')
        outcome, photos = row['outcome'], row['photos']
        check(number(row['id']) and row['id'] == tv and type(outcome) is str)
        check(type(photos) is list and len(photos) <= 10 and all(type(url) is str and re.fullmatch(
            rf'https://static\.tourvisor\.ru/hotel_pics/(?:main400/{tv}\.jpg|(?:verybig|big|medium|small)/1/[A-Za-z0-9_-]{{1,200}}\.(?:jpg|jpeg|png|webp))',
            url) for url in photos) and len(photos) == len(set(photos)))
        if tv == 151784:
            check(not any(re.search(r'/(?:shores-)?fantazia-[0-9]+[.]', url, re.I) for url in photos))
        if tv == 162300:
            check(not any('/queen-sharm-resort-view-' in url.lower() for url in photos))
        check(bool(photos) == (outcome == 'verified'))
        raw, name, country, region = (row[k] for k in ('rawSha256', 'nameSha256', 'countryId', 'regionId'))
        if outcome in ('verified', 'no_media'):
            check(digest(raw) and number(country) and country == 1 and number(region) and (region, name) == IDENTITY[tv])
        elif outcome == 'identity_hold' and raw is not None:
            check(digest(raw) and (name is None or digest(name))
                  and all(v is None or number(v) for v in (country, region)))
        else:
            check(raw is name is country is region is None)
        if outcome == 'deferred':
            check(row['attempted'] is False and row['observedAt'] is None)
            stopped = stopped or 'deadline'
            continue
        check(not stopped and row['attempted'] is True and number(row['observedAt'])
              and row['observedAt'] <= data['observed'])
        check(outcome in ('verified', 'no_media', 'identity_hold', 'source_error')
              or re.fullmatch('http_[1345][0-9]{2}', outcome))
        calls += 1
        errors = 0 if outcome in ('verified', 'no_media') else errors + 1
        if outcome in ('http_401', 'http_403', 'http_429'):
            stopped = 'provider_stop'
        elif errors >= 3:
            stopped = 'three_errors'
    check(native['stop'] == stopped and type(native['attempted']) is int and calls == native['attempted'] <= 3)


def cover3_protected():
    for name, sha in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != sha):
            fail('cover3_protected_drift')


def cover3_execute(stage):
    cover3_protected()
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG', 'LC_ALL') if k in os.environ}
    env.update(LOCAL_COVER3_CONTROL=COVER3_CONTROL, TOURVISOR_HTTP_MAX_ATTEMPTS='1')
    disabled = 'curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,exec,shell_exec,system,passthru,popen,proc_open'
    call = subprocess.run(['php', '-d', 'display_errors=0', '-d', 'log_errors=0', '-d', 'allow_url_fopen=0',
                           '-d', 'disable_functions='+disabled, '-d', 'memory_limit=192M', str(stage / RUNNER)],
                          cwd=project, env=env, capture_output=True, timeout=300)
    cover3_protected()
    if call.returncode or call.stderr or len(call.stdout) > 32768:
        reason = re.fullmatch(rb'COVER3_FAILED_([a-z]{3,16})\n', call.stderr)
        fail('cover3_' + (reason[1].decode() if reason else 'php') + '_no_replay')
    path = op / 'cover3.json'
    if (path.resolve() != path or not safe_file(path, 32768) or path.stat().st_nlink != 1
            or path.stat().st_mode & 0o777 != 0o600 or path.read_bytes() != call.stdout):
        fail('cover3_file')
    try:
        data = json.loads(call.stdout)
        cover3_validate(data, COVER3_CONTROL)
        if (json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode()+b'\n' != call.stdout
                or not reservation['reserved_at'] <= data['observed'] <= int(time.time())
                or any(r['attempted'] and r['observedAt'] < reservation['reserved_at'] for r in data['native']['rows'])):
            fail('cover3_time_or_bytes')
    except Exception:
        fail('cover3_invalid_receipt_no_replay')
    return data


def completed(command, result, control):
    try:
        data = result['cover3_native']
        cover3_validate(data, control)
        before = result['production_before']
        if (set(before) != {'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1, operation_id=OPERATION, source_sha=SOURCE, mode=MODE, status='complete',
                        database_writes=0, supplier_calls=data['native']['attempted'], profile_writes=0,
                        mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0, cover3_native=data,
                        production_before=before, production_after=before, production_unchanged=True)
        return (json.dumps(command, sort_keys=True) == json.dumps(COMMAND, sort_keys=True)
                and json.dumps(result, sort_keys=True) == json.dumps(expected, sort_keys=True))
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return False


def activate(core, command):
    core.need(json.dumps(command, sort_keys=True) == json.dumps(parse(core, BODY), sort_keys=True), 'cover3_shape')
    control = os.environ.get('GITHUB_SHA', '')
    core.need(re.fullmatch('[a-f0-9]{40}', control), 'cover3_control')
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'cover3_registration')
        remote = remote.replace(anchor, new, count)

    constants = dict(PROTECTED=PROTECTED, DATABASE=DATABASE, IDENTITY=IDENTITY, SOURCE=SOURCE, OPERATION=OPERATION,
                     COVER3_CONTROL=control, COVER3_COMMAND=command, COVER3_FILES=FILES, RUNNER=RUNNER)
    handler = ''.join(k+'='+repr(v)+'\n' for k,v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in (cover3_validate, cover3_protected, cover3_execute))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if payload != dict(COVER3_COMMAND, archive=payload.get('archive'),
            local_tv_content_control_sha=COVER3_CONTROL,manifest_sha256=payload.get('manifest_sha256')): fail('cover3_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('cover3_archive')
    if private.resolve()!=private or private.is_symlink(): fail('cover3_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    cover3_reserved=True\n')
    replace("if 'op' in globals() and op.exists():", "if globals().get('cover3_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(COVER3_FILES)+1 or {m.name for m in members}!={*COVER3_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('cover3_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':COVER3_FILES}: fail('cover3_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, """    if mode==COVER3_COMMAND['mode']:
        data=cover3_execute(stage)
        result['cover3_native']=data
        result.update(supplier_calls=data['native']['attempted'],database_writes=0,
                      profile_writes=0,mapping_writes=0,schema_writes=0,production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
""" + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (COVER3_COMMAND['mode'],'reconcile',", 2)
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'cover3_failed'",3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle_source
    core.completed_result = lambda cmd, result: completed(cmd,result,control)
