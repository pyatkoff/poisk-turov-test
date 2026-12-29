"""Fixed LOCAL/MATCH readback for three Search3 covers. Never mutates the catalogue."""
import ast
import hashlib
import inspect
import io
import json
import os
from pathlib import Path
import re
import tarfile

MODE = 'match-cover3-current-v1'
OPERATION = 'int-andromeda-match-cover3-current-20261229-v1'
SOURCE = 'b1233e078a206d769dbf7ed8c268ae38d2ec6951'
RUNNER = 'scripts/catalog/anytour_cover3_current_read.php'
DB_FILE = 'v2/data/db-v1.php'
FILES = {
    RUNNER: '6fbe2e17381467a405cfc104305fc70544ea719e18823c2d87aeb1e417f01d79',
    DB_FILE: 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': FILES[DB_FILE]}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'
PAIRS = ((151010, 7300), (151784, 15847), (162300, 4286))
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION)
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION))
MAX_BYTES = 262144


def parse(core, body):
    # The full #4709 journal is not a new command channel. Only the original
    # workflow_dispatch path, on current main, may request this one reading.
    env = os.environ
    core.need(body == BODY and env.get('INT_OWNER_COMMAND') == BODY, 'cover3_fixed_command')
    core.need(env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'cover3_dispatch')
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
                raise ValueError('cover3_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('cover3_source_drift')
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o600
            pack.addfile(info, io.BytesIO(raw))
        manifest = cover3_json({'schema_version': 1, 'files': FILES})
        info = tarfile.TarInfo('manifest.json')
        info.size, info.mode = len(manifest), 0o600
        pack.addfile(info, io.BytesIO(manifest))
    return buf.getvalue(), FILES.copy()


def cover3_json(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def cover3_validate(data, control):
    """Allow only typed, bounded evidence. Even a consistent snapshot grants no write."""
    def check(ok):
        if not ok:
            raise ValueError('cover3_receipt_contract')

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

    def flags(node, names):
        check(all(flag(node[key]) for key in names.split()))

    fields(data, 'receipt rows')
    rows = sequence(data['rows'], len(PAIRS))
    check(len(rows) == len(PAIRS))
    receipt = data['receipt']
    check(type(receipt) is dict and number(receipt.get('observedAt')))
    files = receipt.get('runtimeBefore')
    fields(files, 'local-tv-catalog-v1.php price-observer-v1.php migrate-hotel-media-v1.php')
    check(all(optional(digest, value) for value in files.values()))
    expected = dict(schemaVersion=1, source='anytour-cover3-current-read-v1', state='completed_read_only',
                    operationId=OPERATION, sourceSha=SOURCE, controlSha=control,
                    observedAt=receipt['observedAt'], databaseSha256Before=DATABASE, databaseSha256After=DATABASE,
                    protectedBefore=PROTECTED, protectedAfter=PROTECTED, runtimeBefore=files, runtimeAfter=files,
                    supplierCalls=0, databaseWrites=0, profileWrites=0, mappingWrites=0, schemaWrites=0,
                    automaticAccepts=0, importAllowed=False, rowsSha256=hashlib.sha256(cover3_json(rows)).hexdigest())
    check(cover3_json(receipt) == cover3_json(expected))
    for (tv, own), row in zip(PAIRS, rows):
        fields(row, 'tvId ownId legacyOwnId aliasOwnId reverseOwnIds reverseTvId snapshotHashOk resolverOwnId '
                    'resolvedTvId conflict catalog details local profile sources match')
        check(number(row['tvId']) and row['tvId'] == tv and number(row['ownId']) and row['ownId'] == own)
        check(flag(row['conflict']) and optional(flag, row['snapshotHashOk']))
        for key in ('legacyOwnId', 'aliasOwnId', 'reverseTvId', 'resolverOwnId', 'resolvedTvId'):
            check(optional(number, row[key]))
        reverse = sequence(row['reverseOwnIds'], 8)
        check(all(number(i) for i in reverse) and reverse == sorted(set(reverse)))
        check(row['resolvedTvId'] in (None, row['reverseTvId']))
        check(row['resolverOwnId'] in (None, row['legacyOwnId']))
        c, d, loc, profile = row['catalog'], row['details'], row['local'], row['profile']
        if c is not None:
            fields(c, 'active countryId regionId nameSha256 regionCover main400 region6 imageStamp detailsStamp observedMain400')
            flags(c, 'active regionCover main400 region6 imageStamp detailsStamp observedMain400')
            check(number(c['countryId']) and optional(number, c['regionId']) and digest(c['nameSha256']))
        if profile is not None:
            fields(profile, 'active revision profileHashOk profileSha256 beforeSha256 nameSha256 main400 region6 emptyMedia')
            flags(profile, 'active profileHashOk main400 region6 emptyMedia')
            check(number(profile['revision']) and digest(profile['profileSha256'])
                  and optional(digest, profile['beforeSha256']) and optional(digest, profile['nameSha256']))
        for s in sequence(row['sources'], 32):
            fields(s, 'namespace namespaceSha256 keyId keySha256 viaSha256 hashOk aliasOk sourceSha256 '
                      'seedRegion6 revision2 revision2Ok')
            ns = s['namespace']
            check(ns in ('legacy_catalog', 'anytour_local_id', 'other')
                  and all(digest(s[k]) for k in ('namespaceSha256', 'keySha256', 'viaSha256', 'sourceSha256'))
                  and optional(number, s['keyId']) and flag(s['hashOk']) and flag(s['revision2']))
            if ns != 'other':
                check(s['namespaceSha256'] == hashlib.sha256(ns.encode()).hexdigest())
            check(flag(s['aliasOk']) if ns == 'anytour_local_id' else s['aliasOk'] is None)
            check(flag(s['seedRegion6']) if ns == 'legacy_catalog' else s['seedRegion6'] is None)
            check(flag(s['revision2Ok']) if s['revision2'] else s['revision2Ok'] is None)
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

        if not row['conflict']:
            check(row['resolverOwnId'] == row['legacyOwnId'] == row['aliasOwnId'] == own
                  and row['resolvedTvId'] == row['reverseTvId'] == tv and reverse == [own]
                  and row['snapshotHashOk'] is True and loc is not None and loc['state'] != 'excluded'
                  and c is not None and c['active'] and profile is not None and profile['active']
                  and profile['profileHashOk'] and profile['beforeSha256'] is not None
                  and profile['revision'] in (1, 2))
            check(sum(s['revision2'] for s in row['sources']) == profile['revision'] - 1
                  and all(s['revision2Ok'] is not False for s in row['sources']))
            check(not any(item['manualOtherTarget'] for item in match['mappings']))
            keys = [s for s in row['sources'] if s['namespace'] != 'other']
            check(sorted(s['namespace'] for s in keys) == ['anytour_local_id', 'legacy_catalog'])
            check(all(s['hashOk'] and s['aliasOk'] is not False for s in row['sources']))
            check(all(s['keyId'] == tv and s['keySha256'] == hashlib.sha256(str(tv).encode()).hexdigest()
                      for s in keys))


def cover3_protected():
    for name, digest in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
            fail('cover3_protected_drift')


def cover3_read(stage):
    cover3_protected()
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG', 'LC_ALL') if k in os.environ}
    env.update(ANYTOUR_SITE_ROOT=str(project), ANYTOUR_OPERATION_OUTPUT_DIR=str(op),
               ANYTOUR_OPERATION_CONTROL_SHA=COVER3_CONTROL, ANYTOUR_OPERATION_RELEASE_SHA=SOURCE,
               ANYTOUR_OPERATION_ID=OPERATION)
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'exec,shell_exec,system,passthru,popen,proc_open')
    call = subprocess.run(['php', '-d', 'display_errors=0', '-d', 'log_errors=0',
                           '-d', 'allow_url_fopen=0', '-d', 'memory_limit=128M',
                           '-d', 'disable_functions=' + disabled, str(stage / RUNNER)],
                          cwd=project, env=env, capture_output=True, timeout=90)
    cover3_protected()
    if call.returncode or call.stderr or len(call.stdout) > MAX_BYTES:
        failure = re.fullmatch(rb'LOCAL_COVER3_CURRENT_READ_FAILED_(SCOPE|TOPOLOGY|CONNECT|IDENTITY|TRANSACTION|SCHEMA|QUERY|OUTPUT)\n', call.stderr)
        if failure and call.returncode == 1 and not call.stdout:
            fail('cover3_php_' + failure[1].decode('ascii').lower() + '_no_replay')
        fail('cover3_php_terminal_no_replay')
    path = op / 'local-cover3-current-read.json'
    if (path.resolve() != path or not safe_file(path, MAX_BYTES)
            or path.stat().st_mode & 0o777 != 0o600 or path.stat().st_nlink != 1):
        fail('cover3_file')
    raw = path.read_bytes()
    try:
        data = json.loads(raw)
        # Exact byte equality also rules out duplicate JSON keys.
        if raw != call.stdout or raw != cover3_json(data) + b'\n':
            fail('cover3_bytes')
        cover3_validate(data, COVER3_CONTROL)
        if not reservation['reserved_at'] <= data['receipt']['observedAt'] <= int(time.time()):
            fail('cover3_time')
    except Exception:
        fail('cover3_invalid_receipt')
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
        data = result['cover3']['data']
        cover3_validate(data, control)
        raw = cover3_json(data) + b'\n'
        expected = dict(COMMAND, schema_version=1, status='complete', supplier_calls=0, database_writes=0,
                        profile_writes=0, mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0,
                        production_before=before, production_after=before, production_unchanged=True,
                        cover3={'data': data, 'fileSha256': hashlib.sha256(raw).hexdigest()})
        return len(raw) <= MAX_BYTES and cover3_json(result) == cover3_json(expected)
    except (AttributeError, KeyError, TypeError, ValueError, RecursionError):
        return False


def activate(core, command):
    core.need(command == parse(core, BODY), 'cover3_shape')
    control = os.environ.get('GITHUB_SHA', '')
    core.need(re.fullmatch('[a-f0-9]{40}', control), 'cover3_control')
    # Use the stock executor's locks, reservation, staging, file integrity checks,
    # SSH path and terminal receipt. Specialize only this immutable operation.
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'cover3_registration_drift')
        remote = remote.replace(anchor, new, count)

    constants = dict(PROTECTED=PROTECTED, DATABASE=DATABASE, PAIRS=PAIRS,
                     OPERATION=OPERATION, SOURCE=SOURCE, RUNNER=RUNNER, MAX_BYTES=MAX_BYTES,
                     COVER3_COMMAND=COMMAND, COVER3_FILES=FILES, COVER3_CONTROL=control)
    handler = ''.join(k + '=' + repr(v) + '\n' for k, v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in
                         (cover3_json, cover3_validate, cover3_protected, cover3_read))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if payload != dict(COVER3_COMMAND, archive=payload.get('archive'),
                       manifest_sha256=payload.get('manifest_sha256')): fail('cover3_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('cover3_archive')
    if private.resolve()!=private or private.is_symlink(): fail('cover3_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    cover3_reserved=True\n')
    replace("if 'op' in globals() and op.exists():",
            "if globals().get('cover3_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(COVER3_FILES)+1 or {m.name for m in members}!={*COVER3_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('cover3_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':COVER3_FILES}: fail('cover3_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, """    if mode==COVER3_COMMAND['mode']:
        result.update(supplier_calls=0,database_writes=0,profile_writes=0,mapping_writes=0,schema_writes=0)
        result['cover3']=cover3_read(stage)
        result['production_after']=fingerprints()
        if result['production_after']!=before: fail('production_drift')
        result.update(production_unchanged=True,status='complete')
""" + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (COVER3_COMMAND['mode'],'reconcile',", 2)
    # Only emit known failure codes, never a path, data, or subprocess diagnostics.
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'cover3_failed'", 3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle_source
    core.completed_result = lambda cmd, result: completed(cmd, result, control)
