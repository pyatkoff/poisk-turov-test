"""One fixed MATCH read for Search3. No provider, install or write mode."""
import ast
import hashlib
import inspect
import io
import json
import os
from pathlib import Path
import re
import tarfile

MODE = 'match-tv20-current-v1'
OPERATION = 'int-andromeda-match-tv20-current-20261228-v1'
SOURCE = 'b1233e078a206d769dbf7ed8c268ae38d2ec6951'
RUNNER = 'scripts/catalog/anytour_tv20_current_read.php'
DB_FILE = 'v2/data/db-v1.php'
FILES = {
    RUNNER: '3aed333a14e992748ba3630eb4b8a40a2e545b36d69cf400783511c0463d0793',
    DB_FILE: 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': FILES[DB_FILE]}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'
TV_IDS = (4307, 28257, 33516, 58634, 126759, 141602, 167580, 4212056, 4235327, 4267844,
          4274384, 4363076, 4363097, 4363124, 4363394, 4364867, 4364870, 4364891,
          4393382, 4394045, 1546, 68955)
CONTROLS = {1546: 736, 68955: 4307}
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION)
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION))
MAX_BYTES = 262144


def parse(core, body):
    # The full #4709 journal is not a new command channel. Only the original
    # workflow_dispatch path, on current main, may request this one reading.
    env = os.environ
    core.need(body == BODY and env.get('INT_OWNER_COMMAND') == BODY, 'tv20_fixed_command')
    core.need(env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'tv20_dispatch')
    return COMMAND.copy()


def bundle_source(source_root):
    root = Path(source_root).resolve()
    control = Path(__file__).resolve().parents[2]
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz', format=tarfile.PAX_FORMAT) as pack:
        for name, digest in FILES.items():
            path = (control if name == RUNNER else root) / name
            if (not path.is_file() or path.is_symlink() or path.resolve() != path
                    or not 0 < path.stat().st_size <= 2097152):
                raise ValueError('tv20_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('tv20_source_drift')
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o600
            pack.addfile(info, io.BytesIO(raw))
        manifest = tv20_json({'schema_version': 1, 'files': FILES})
        info = tarfile.TarInfo('manifest.json')
        info.size, info.mode = len(manifest), 0o600
        pack.addfile(info, io.BytesIO(manifest))
    return buf.getvalue(), FILES.copy()


def tv20_json(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def tv20_validate(data, control):
    """Same closed schema on both sides. A mismatch is evidence, never authority to fix it."""
    def check(ok):
        if not ok:
            raise ValueError('tv20_receipt_contract')

    def fields(obj, names):
        check(type(obj) is dict and set(obj) == set(names.split()))

    def sequence(seq, limit):
        check(type(seq) is list and len(seq) <= limit)
        return seq

    def flag(v):
        return type(v) is bool

    def number(v):
        return type(v) is int and 0 < v < 2**63

    def digest(v):
        return type(v) is str and re.fullmatch('[a-f0-9]{64}', v) is not None

    def optional(f, v):
        return v is None or f(v)

    def raw_info(node):
        check(optional(digest, node['rawSha256']) and optional(number, node['rawId'])
              and optional(flag, node['rawHashOk']))

    fields(data, 'receipt rows')
    rows = sequence(data['rows'], len(TV_IDS))
    check(len(rows) == len(TV_IDS))
    receipt = data['receipt']
    check(type(receipt) is dict and number(receipt.get('observedAt')))
    expected = dict(schemaVersion=1, source='anytour-tv20-current-read-v1', state='completed_read_only',
                    operationId=OPERATION, sourceSha=SOURCE, controlSha=control,
                    observedAt=receipt['observedAt'], databaseSha256Before=DATABASE, databaseSha256After=DATABASE,
                    protectedBefore=PROTECTED, protectedAfter=PROTECTED, supplierCalls=0, databaseWrites=0,
                    profileWrites=0, mappingWrites=0, schemaWrites=0, automaticAccepts=0, importAllowed=False,
                    rowsSha256=hashlib.sha256(tv20_json(rows)).hexdigest())
    check(tv20_json(receipt) == tv20_json(expected))
    for tv, row in zip(TV_IDS, rows):
        fields(row, 'tvId legacyOwnId aliasOwnId reverseOwnIds targets controlOk conflict catalog details local match')
        check(number(row['tvId']) and row['tvId'] == tv and flag(row['conflict']))
        check(flag(row['controlOk']) if tv in CONTROLS else row['controlOk'] is None)
        check(optional(number, row['legacyOwnId']) and optional(number, row['aliasOwnId']))
        reverse = sequence(row['reverseOwnIds'], 8)
        check(all(number(i) for i in reverse) and len(reverse) == len(set(reverse)))
        ids = set(reverse) | {row['legacyOwnId'], row['aliasOwnId'], CONTROLS.get(tv)}
        ids.discard(None)
        targets = sequence(row['targets'], 8)
        check(len(targets) == len(ids))
        for t in targets:
            fields(t, 'ownId active revision profileHashOk sources reverseTvId snapshotHashOk')
            check(number(t['ownId']) and t['ownId'] in ids)
            ids.remove(t['ownId'])
            check(optional(flag, t['active']) and optional(number, t['revision'])
                  and optional(flag, t['profileHashOk']) and optional(number, t['reverseTvId'])
                  and optional(flag, t['snapshotHashOk']))
            for s in sequence(t['sources'], 32):
                fields(s, 'namespace namespaceSha256 keySha256 keyId viaSha256 hashOk aliasOk')
                check(s['namespace'] in ('legacy_catalog', 'anytour_local_id', 'other')
                      and digest(s['namespaceSha256']) and digest(s['keySha256']) and digest(s['viaSha256'])
                      and optional(number, s['keyId']) and flag(s['hashOk']) and optional(flag, s['aliasOk']))
        c, d, loc = row['catalog'], row['details'], row['local']
        if c is not None:
            fields(c, 'active countryId regionId nameSha256 regionCover')
            check(flag(c['active']) and number(c['countryId']) and optional(number, c['regionId'])
                  and digest(c['nameSha256']) and flag(c['regionCover']))
        if d is not None:
            fields(d, 'status rawSha256 rawId rawHashOk description gallery')
            check(d['status'] in ('success', 'not_found', 'failure', 'other')
                  and flag(d['description']) and flag(d['gallery']))
            raw_info(d)
        if loc is not None:
            fields(loc, 'state revision manual discoverySha256 rawSha256 rawId rawHashOk')
            check(loc['state'] in ('pending', 'retry', 'ready', 'generic', 'excluded', 'other')
                  and number(loc['revision']) and flag(loc['manual']) and digest(loc['discoverySha256']))
            raw_info(loc)
        match = row['match']
        fields(match, 'identities manual mappings exclusions')
        for k in ('identities', 'manual'):
            for item in sequence(match[k], 32):
                fields(item, 'keySha256 status' + (' namespaceSha256' if k == 'identities' else ''))
                check(digest(item['keySha256']) and item['status'] in ('accepted', 'rejected', 'other'))
                if k == 'identities':
                    check(digest(item['namespaceSha256']))
        for item in sequence(match['mappings'], 32):
            fields(item, 'keySha256 enabled manualOtherTarget')
            check(digest(item['keySha256']) and flag(item['enabled']) and flag(item['manualOtherTarget']))
        check(all(digest(x) for x in sequence(match['exclusions'], 32)))
        # A partial or contradictory chain is useful evidence only when marked as a conflict.
        if not row['conflict']:
            check(not any(item['manualOtherTarget'] for item in match['mappings']))
            if targets:
                check(len(targets) == 1 and loc is not None and loc['state'] != 'excluded')
                t = targets[0]
                check(row['legacyOwnId'] == row['aliasOwnId'] == t['ownId'] and reverse == [t['ownId']]
                      and t['active'] is True and t['reverseTvId'] == tv and t['revision'] is not None
                      and t['profileHashOk'] is True and t['snapshotHashOk'] is True)
                check(all(s['hashOk'] for s in t['sources']))
                keys = [s for s in t['sources'] if s['namespace'] != 'other']
                check(sorted(s['namespace'] for s in keys) == ['anytour_local_id', 'legacy_catalog'])
                for s in keys:
                    check(s['keyId'] == tv and s['keySha256'] == hashlib.sha256(str(tv).encode()).hexdigest()
                          and s['namespaceSha256'] == hashlib.sha256(s['namespace'].encode()).hexdigest())
                    if s['namespace'] == 'anytour_local_id':
                        check(s['aliasOk'] is True)
        if tv in CONTROLS:
            check(row['controlOk'] == (not row['conflict'] and row['legacyOwnId'] == CONTROLS[tv]))


def tv20_protected():
    for name, digest in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
            fail('tv20_protected_drift')


def tv20_read(stage):
    tv20_protected()
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG', 'LC_ALL') if k in os.environ}
    env.update(ANYTOUR_SITE_ROOT=str(project), ANYTOUR_OPERATION_OUTPUT_DIR=str(op),
               ANYTOUR_OPERATION_CONTROL_SHA=TV20_CONTROL, ANYTOUR_OPERATION_RELEASE_SHA=SOURCE,
               ANYTOUR_OPERATION_ID=OPERATION)
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'exec,shell_exec,system,passthru,popen,proc_open')
    call = subprocess.run(['php', '-d', 'display_errors=0', '-d', 'log_errors=0',
                           '-d', 'allow_url_fopen=0', '-d', 'memory_limit=128M',
                           '-d', 'disable_functions=' + disabled, str(stage / RUNNER)],
                          cwd=project, env=env, capture_output=True, timeout=90)
    tv20_protected()
    if call.returncode or call.stderr or len(call.stdout) > MAX_BYTES:
        failure = re.fullmatch(rb'LOCAL_TV20_CURRENT_READ_FAILED_(SCOPE|TOPOLOGY|CONNECT|IDENTITY|TRANSACTION|SCHEMA|QUERY|OUTPUT)\n', call.stderr)
        if failure and call.returncode == 1 and not call.stdout:
            fail('tv20_php_' + failure[1].decode('ascii').lower() + '_no_replay')
        fail('tv20_php_terminal_no_replay')
    path = op / 'local-tv20-current-read.json'
    if (path.resolve() != path or not safe_file(path, MAX_BYTES)
            or path.stat().st_mode & 0o777 != 0o600 or path.stat().st_nlink != 1):
        fail('tv20_file')
    raw = path.read_bytes()
    try:
        data = json.loads(raw)
        # Exact byte equality also rules out duplicate JSON keys.
        if raw != call.stdout or raw != tv20_json(data) + b'\n':
            fail('tv20_bytes')
        tv20_validate(data, TV20_CONTROL)
        if not reservation['reserved_at'] <= data['receipt']['observedAt'] <= int(time.time()):
            fail('tv20_time')
    except Exception:
        fail('tv20_invalid_receipt')
    return {'data': data, 'fileSha256': hashlib.sha256(raw).hexdigest()}


def completed(command, result, control):
    try:
        if command != COMMAND or not re.fullmatch('[a-f0-9]{40}', control):
            return False
        before = result['production_before']
        if (set(before) != {'index.php', 'v2/index.php', 'v2/api-v2.php', 'v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}', v) for v in before.values())):
            return False
        data = result['tv20']['data']
        tv20_validate(data, control)
        raw = tv20_json(data) + b'\n'
        expected = dict(COMMAND, schema_version=1, status='complete', supplier_calls=0, database_writes=0,
                        profile_writes=0, mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        tv20={'data': data, 'fileSha256': hashlib.sha256(raw).hexdigest()})
        return len(raw) <= MAX_BYTES and tv20_json(result) == tv20_json(expected)
    except (AttributeError, KeyError, TypeError, ValueError, RecursionError):
        return False


def activate(core, command):
    core.need(command == parse(core, BODY), 'tv20_shape')
    control = os.environ.get('GITHUB_SHA', '')
    core.need(re.fullmatch('[a-f0-9]{40}', control), 'tv20_control')
    # Use the stock executor's locks, reservation, staging, file integrity checks,
    # SSH path and terminal receipt. Specialize only this immutable operation.
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'tv20_registration_drift')
        remote = remote.replace(anchor, new, count)

    constants = dict(PROTECTED=PROTECTED, DATABASE=DATABASE, TV_IDS=TV_IDS, CONTROLS=CONTROLS,
                     OPERATION=OPERATION, SOURCE=SOURCE, RUNNER=RUNNER, MAX_BYTES=MAX_BYTES,
                     TV20_COMMAND=COMMAND, TV20_FILES=FILES, TV20_CONTROL=control)
    handler = ''.join(k + '=' + repr(v) + '\n' for k, v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in
                         (tv20_json, tv20_validate, tv20_protected, tv20_read))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if payload != dict(TV20_COMMAND, archive=payload.get('archive'),
                       manifest_sha256=payload.get('manifest_sha256')): fail('tv20_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('tv20_archive')
    if private.resolve()!=private or private.is_symlink(): fail('tv20_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    tv20_reserved=True\n')
    replace("if 'op' in globals() and op.exists():",
            "if globals().get('tv20_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(TV20_FILES)+1 or {m.name for m in members}!={*TV20_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('tv20_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':TV20_FILES}: fail('tv20_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, """    if mode==TV20_COMMAND['mode']:
        result.update(supplier_calls=0,database_writes=0,profile_writes=0,mapping_writes=0,schema_writes=0)
        result['tv20']=tv20_read(stage)
        result['production_after']=fingerprints()
        if result['production_after']!=before: fail('production_drift')
        result.update(production_unchanged=True,status='complete')
""" + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (TV20_COMMAND['mode'],'reconcile',", 2)
    # Only emit known failure codes, never a path, data, or subprocess diagnostics.
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'tv20_failed'", 3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle_source
    core.completed_result = lambda cmd, result: completed(cmd, result, control)
