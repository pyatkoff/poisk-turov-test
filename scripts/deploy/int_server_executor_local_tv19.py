"""Fixed one-use LOCAL facts pass on the existing LOCAL content supplier slot."""
import ast
import hashlib
import inspect
import io
import json
import os
from pathlib import Path
import re
import tarfile

SOURCE = '1a664d9d8e100af79731ce352238cee0931345e9'
OPERATION = 'int-andromeda-local-tv19-neos-20261228-v1'
MODE = 'local-tv-content-v1'
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION))
IDS = (167580, 33516, 126759, 141602, 28257, 4363124, 58634, 4212056, 4235327, 4267844,
       4274384, 4363076, 4363097, 4363394, 4364867, 4364870, 4364891, 4393382, 4394045)
COMMAND = dict(source_sha=SOURCE, operation_id=OPERATION, mode=MODE, action='fill',
               provider_http_calls=19, old_profile_writes=0, mapping_writes=0, schema_writes=0)
REMAINING = 'int-andromeda-local-tv11-remaining-20261228-v1'
REMAINING_IDS = (4235327, 4267844, 4274384, 4363076, 4363097, 4363394, 4364867, 4364870, 4364891, 4393382, 4394045)
REMAINING_COMMAND = dict(COMMAND, operation_id=REMAINING, provider_http_calls=11)
REMAINING_BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, REMAINING))
TAIL = 'int-andromeda-local-tv8-tail-20261228-v1'
TAIL_IDS = (4363076, 4363097, 4363394, 4364867, 4364870, 4364891, 4393382, 4394045)
TAIL_COMMAND = dict(COMMAND, operation_id=TAIL, provider_http_calls=8)
TAIL_BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, TAIL))
COMMANDS = {BODY: COMMAND, REMAINING_BODY: REMAINING_COMMAND, TAIL_BODY: TAIL_COMMAND}
KEYS = {OPERATION: 'tv19', REMAINING: 'tv11', TAIL: 'tv8'}
# Compact private results from 52402352194/a1 and 52409219357/a1 (not the ZIP bytes).
TAIL_PARENT_SHA = '6351e4110cd8523f76090c5aa6bdadb3f0133f1f79887826b199eff4c5dd177a'
PARENT_SHA = 'ce3c83ab2d983527f397727aee07cbafeaa5c70125f93a6c0918fac34d223b08'
NATIVE_IDS = (4307,28257,33516,58634,126759,141602,167580,4212056,4235327,4267844,4274384,4363076,
              4363097,4363124,4363394,4364867,4364870,4364891,4393382,4394045,78106,4334,101812,71045,2074)
RUNNER = 'scripts/catalog/anytour_tv19_acquire.php'
FILES = {
    'scripts/catalog/anytour_tv11_observed.php': '64fb06c66b5d4f12a25c552d5f88faf23f18a5fcec451502b01ffa99ff81c3cf',
    'scripts/catalog/anytour_tv11_native_read.php': '7ec8120bbe59916d53de4c18ae91195092ff29634e56935969a299ffd02996eb',
    RUNNER: '31a4b715751d627894563fde58da376ba6bc4a94cecd1be83127fde89e1ecfc5',
    'scripts/catalog/anytour_tv19_facts.php': '123d709cc3bbc88223d2b9e57c9343393137459b4c3cc83065a2d44b5605be67',
    'scripts/catalog/anytour_tv19_match_evidence.php': 'edf47f667614dd10a30bc2fe982460766e2201fcb2554eea9ed43cda5a0f1eb7',
    'v2/data/tourvisor-client-v1.php': 'f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17',
    'v2/data/local-tv-catalog-v1.php': 'abbed95e0343ce402cdcfb11ef7819da0a12e5bafb7e5bf7f22cbb9260167b11',
    'v2/data/hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13'}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'


def parse(core, body):
    env = os.environ
    core.need(body in COMMANDS and body == env.get('INT_OWNER_COMMAND')
              and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'tv19_owner_dispatch')
    return COMMANDS[body].copy()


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
            if (path.resolve() != path or not path.is_file() or not 0 < path.stat().st_size <= 2**21):
                raise ValueError('tv19_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('tv19_source_drift')
            add(name, raw)
        add('manifest.json', json.dumps(dict(schema_version=1, files=FILES)).encode())
    return stream.getvalue(), FILES.copy()


def tv_parent(directory, expected_sha, allowed):
    """Require the sealed private result and no trace of a request for any pending ID."""
    result = directory / 'result.json'
    if (result.resolve() != result or not result.is_file() or result.stat().st_nlink != 1
            or result.stat().st_mode & 0o777 != 0o600 or not 0 < result.stat().st_size <= 131072):
        raise ValueError('tv11_parent_missing')
    raw = result.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha:
        raise ValueError('tv11_parent_drift')
    for tv in allowed:
        for suffix in ('started', 'result', 'response'):
            marker = directory / (str(tv)+'-'+suffix+'.json')
            if marker.exists() or marker.is_symlink():
                raise ValueError('tv11_prior_attempt')
    return json.loads(raw)


def tv11_parent(directory, expected_sha):
    prior = tv_parent(directory, expected_sha, REMAINING_IDS)
    if (prior['operation_id'] != OPERATION or prior['source_sha'] != SOURCE
            or prior['status'] != 'complete' or prior['supplier_calls'] != 8
            or prior['database_writes'] != 3 or prior['tv19']['stop'] != 'three_errors'):
        raise ValueError('tv11_parent_status')
    previous = prior['tv19']['rows']
    if (tuple(r['id'] for r in previous) != IDS
            or tuple(r['id'] for r in previous if r['attempted'] is False
                     and r['outcome'] == 'deferred') != REMAINING_IDS):
        raise ValueError('tv11_parent_scope')


def tv8_parent(directory, expected_sha):
    prior = tv_parent(directory, expected_sha, TAIL_IDS)
    data = prior['tv11']
    if (prior['operation_id'] != REMAINING or prior['source_sha'] != SOURCE
            or prior['status'] != 'complete' or prior['supplier_calls'] != 3
            or prior['database_writes'] != 0 or data['stop'] != 'three_errors'
            or data['parentSha'] != PARENT_SHA or data['operation'] != REMAINING):
        raise ValueError('tv8_parent_status')
    previous = data['rows']
    if (tuple(r['id'] for r in previous) != REMAINING_IDS
            or any(r['attempted'] is not True or r['outcome'] != 'http_404' for r in previous[:3])
            or tuple(r['id'] for r in previous if r['attempted'] is False
                     and r['outcome'] == 'deferred') != TAIL_IDS):
        raise ValueError('tv8_parent_scope')


def tv19_validate(data, control, operation_id=OPERATION):
    def check(value):
        if not value:
            raise ValueError('tv19_receipt')
    def date(v):
        return v is None or type(v) is str and re.fullmatch(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d', v)
    def digest(v):
        return type(v) is str and re.fullmatch('[a-f0-9]{64}', v)
    def safe(v):
        if type(v) is list:
            return len(v) <= 32 and all(safe(i) for i in v)
        return type(v) is bool or type(v) is int and 0 <= v < 2**63 or date(v) or digest(v)
    followup = operation_id == REMAINING
    ids, extra = {
        OPERATION: (IDS, {'pair'}),
        REMAINING: (REMAINING_IDS, {'parentSha', 'native', 'discovery'}),
        TAIL: (TAIL_IDS, {'parentSha'}),
    }[operation_id]
    keys = set('operation source control database observed attempted writes stop rows'.split())
    check(set(data) == keys | extra)
    check(data['control'] == control
          and data['source'] == SOURCE and data['operation'] == operation_id
          and data['database'] == DATABASE and type(data['observed']) is int and data['observed'] > 0)
    if operation_id == TAIL:
        check(data['parentSha'] == TAIL_PARENT_SHA)
    elif followup:
        check(data['parentSha'] == PARENT_SHA and type(data['discovery']) is list)
        check(type(data['native']) is list and len(data['native']) == len(NATIVE_IDS))
        for tv, item in zip(NATIVE_IDS, data['native']):
            check(set(item) == set('id rows keys conflicts otherTvIds available'.split()))
            check(item['id'] == tv and type(item['available']) is bool
                  and all(type(item[k]) is int and 0 <= item[k] <= 64 for k in ('rows','keys','conflicts'))
                  and item['keys']+item['conflicts'] <= item['rows'])
            others = item['otherTvIds']
            check(type(others) is list and len(others) <= 32 and others == sorted(set(others))
                  and all(type(i) is int and 0 < i < 2**32 and i != tv for i in others))
            check((item['available'] or not item['rows']) and (item['keys'] or not others))
    else:
        check(type(data['pair']) is list and len(data['pair']) == 2)
        for tv, item in zip((167580, 78106), data['pair']):
            check(set(item) == set('tvId catalog local fetchedAt legacyOwnId aliasOwnId reverseOwnIds targets identities decisions mappings exclusions conflict'.split()))
            check(item['tvId'] == tv and type(item['conflict']) is bool and all(safe(v) for v in item.values()))
    check(type(data['rows']) is list and len(data['rows']) == len(ids))
    check(data['stop'] in (None, 'deadline', 'provider_stop', 'three_errors'))
    allowed = set('name country region subRegion category rating coordinates address build repair square'.split())
    calls = writes = errors = 0
    stopped = None
    for tv, row in zip(ids, data['rows']):
        check(set(row) == set('id outcome attempted fields revision lastSeen previousFetch rawSha images description readback'.split()))
        result = row['outcome']
        check(row['id'] == tv and date(row['lastSeen']) and date(row['previousFetch']))
        if result == 'deferred' and not stopped:
            stopped = 'deadline'
        check(bool(stopped) == (result == 'deferred'))
        updated = result == 'updated'
        check(type(row['fields']) is list and set(row['fields']) <= allowed
              and len(row['fields']) == len(set(row['fields'])) and row['readback'] is updated)
        check(row['revision'] is None or type(row['revision']) is int and row['revision'] > 0)
        if updated:
            check(row['revision'] == (3 if tv in (126759, 141602, 28257) else 2))
            writes += 1
        else:
            check(not row['fields'])
        if row['rawSha'] is not None:
            check(digest(row['rawSha']) and row['attempted'] is True and type(row['images']) is int
                  and row['images'] >= 0 and type(row['description']) is bool
                  and result in ('updated', 'unchanged', 'changed_hold', 'identity_hold'))
        else:
            check(row['images'] is row['description'] is None and result not in ('updated', 'unchanged'))
        if row['attempted'] is False:
            check(result in ('changed_hold', 'cooldown', 'no_new_observation', 'deferred'))
            continue
        check(row['attempted'] is True and (result in ('updated','unchanged','changed_hold','identity_hold','source_error')
              or re.fullmatch('http_[1-5][0-9]{2}', result)))
        calls += 1
        errors = 0 if result in ('updated', 'unchanged') else errors+1
        if result in ('http_401','http_403','http_429'):
            stopped = 'provider_stop'
        elif errors >= 3:
            stopped = 'three_errors'
    if followup:
        pending = [row['id'] for row in data['rows'] if row['outcome'] in ('http_404','deferred')]
        check([r['id'] for r in data['discovery']] == pending)
        for r in data['discovery']:
            check(set(r) == set('id status name regionId observed proof revision'.split()))
            if r['status'] == 'recovered':
                check(type(r['name']) is str and 0 < len(r['name']) <= 255
                      and r['name'].isprintable() and not any(c in r['name'] for c in '<>@/\\:'))
                check(r['regionId'] is None or type(r['regionId']) is int and 0 < r['regionId'] < 2**32)
                check(r['observed'] and date(r['observed']) and digest(r['proof']) and r['revision'] == 2)
                writes += 1
            else:
                check(r['status'] in ('changed_hold','conflict','unavailable')
                      and all(r[k] is None for k in ('revision','proof','observed','regionId','name')))
    check(data['stop'] == stopped and type(data['attempted']) is type(data['writes']) is int
          and data['attempted'] == calls <= len(ids) and data['writes'] == writes)


def tv19_protected():
    for name, sha in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != sha):
            fail('tv19_protected_drift')


def tv19_execute(stage):
    tv19_protected()
    if operation in (REMAINING, TAIL):
        tv11_parent(private / OPERATION, PARENT_SHA)
    if operation == TAIL:
        tv8_parent(private / REMAINING, TAIL_PARENT_SHA)
    env = {k: os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL') if k in os.environ}
    env.update(LOCAL_TV19_CONTROL=TV19_CONTROL, LOCAL_TV_OPERATION=operation, TOURVISOR_HTTP_MAX_ATTEMPTS='1')
    call = subprocess.run(['php','-d','display_errors=0','-d','log_errors=0','-d','allow_url_fopen=0',
                           '-d','memory_limit=192M',str(stage / RUNNER)], cwd=project, env=env,
                          capture_output=True, timeout=800)
    tv19_protected()
    if call.returncode or call.stderr or len(call.stdout) > 131072:
        reason = re.fullmatch(rb'TV19_FAILED_([a-z]{3,16})\n', call.stderr)
        fail('tv19_' + (reason[1].decode() if reason else 'php') + '_no_replay')
    path = op / (KEYS[operation] + '.json')
    if (path.resolve() != path or not safe_file(path,131072) or path.stat().st_nlink != 1
            or path.stat().st_mode & 0o777 != 0o600 or path.read_bytes() != call.stdout):
        fail('tv19_file')
    try:
        data = json.loads(call.stdout)
        tv19_validate(data, TV19_CONTROL, operation)
        if (json.dumps(data, separators=(',',':'), ensure_ascii=False).encode()+b'\n' != call.stdout
                or not reservation['reserved_at'] <= data['observed'] <= int(time.time())):
            fail('tv19_time_or_bytes')
    except Exception:
        fail('tv19_invalid_receipt_no_replay')
    return data


def completed(command, result, control):
    try:
        op_id = command['operation_id']
        key = KEYS[op_id]
        wanted = COMMANDS['/run-int-server-v1 ' + ' '.join((SOURCE, MODE, op_id))]
        data = result[key]
        tv19_validate(data,control,op_id)
        before = result['production_before']
        if (set(before) != {'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())):
            return False
        expected = dict(schema_version=1,operation_id=op_id,source_sha=SOURCE,mode=MODE,status='complete',
                        database_writes=data['writes'],supplier_calls=data['attempted'],profile_writes=0,
                        mapping_writes=0,schema_writes=0,booking_calls=0,lead_calls=0,
                        production_before=before,production_after=before,production_unchanged=True)
        expected[key] = data
        return (json.dumps(command,sort_keys=True) == json.dumps(wanted,sort_keys=True)
                and json.dumps(result,sort_keys=True) == json.dumps(expected,sort_keys=True))
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError):
        return False


def activate(core, command):
    body = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, str(command.get('operation_id'))))
    core.need(json.dumps(command,sort_keys=True) == json.dumps(parse(core,body),sort_keys=True), 'tv19_shape')
    control = os.environ.get('GITHUB_SHA','')
    core.need(re.fullmatch('[a-f0-9]{40}',control), 'tv19_control')
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'tv19_registration')
        remote = remote.replace(anchor, new, count)

    constants = dict(PROTECTED=PROTECTED,DATABASE=DATABASE,IDS=IDS,SOURCE=SOURCE,OPERATION=OPERATION,
                     REMAINING=REMAINING,REMAINING_IDS=REMAINING_IDS,NATIVE_IDS=NATIVE_IDS,PARENT_SHA=PARENT_SHA,
                     TAIL=TAIL,TAIL_IDS=TAIL_IDS,TAIL_PARENT_SHA=TAIL_PARENT_SHA,KEYS=KEYS,
                     TV19_CONTROL=control,TV19_COMMAND=command,TV19_FILES=FILES,RUNNER=RUNNER)
    handler = ''.join(k+'='+repr(v)+'\n' for k,v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in (tv_parent,tv11_parent,tv8_parent,tv19_validate,tv19_protected,tv19_execute))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if payload != dict(TV19_COMMAND, archive=payload.get('archive'),
            local_tv_content_control_sha=TV19_CONTROL,manifest_sha256=payload.get('manifest_sha256')): fail('tv19_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('tv19_archive')
    if private.resolve()!=private or private.is_symlink(): fail('tv19_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    tv19_reserved=True\n')
    replace("if 'op' in globals() and op.exists():", "if globals().get('tv19_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(TV19_FILES)+1 or {m.name for m in members}!={*TV19_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('tv19_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':TV19_FILES}: fail('tv19_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, """    if mode==TV19_COMMAND['mode']:
        data=tv19_execute(stage)
        result[KEYS[operation]]=data
        result.update(supplier_calls=data['attempted'],database_writes=data['writes'],
                      profile_writes=0,mapping_writes=0,schema_writes=0,production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
""" + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (TV19_COMMAND['mode'],'reconcile',", 2)
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'tv19_failed'",3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle_source
    core.completed_result = lambda cmd, result: completed(cmd,result,control)
