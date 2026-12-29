"""Fixed LOCAL reconciliation and receipt-bound gallery application. Uses the prior native receipt, never a supplier client."""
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
OPERATION_CHECK = 'int-andromeda-local-gallery-reconcile-20261229-v1'
OPERATION = 'int-andromeda-local-gallery-plan-commit-20261229-v1'
# Historical #5745 is evidence only. No parser or executor can admit it again.
PREVIOUS = 'int-andromeda-local-cover3-gallery-20261229-v1'
PREVIOUS_SHA = 'e0565f218ff74cbc1d4a205bb2623c906d45a226a80bb22e4c836fcba127a634'
PARENT = 'int-andromeda-local-cover3-native-20261229-v1'
# Compact, sorted private result.json of #5742, run 52565827517 / 1, not its ZIP.
PARENT_SHA = 'e03cb1294f52c08191cc740f41405f42474f4a4c1ca9b809716d45f7a06eba00'
BODY_CHECK = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION_CHECK))
# This prefix alone is never executable. Append the exact SHA-256 of gallery.json.
BODY = '/run-int-server-v1 ' + ' '.join((SOURCE, MODE, OPERATION))
RUNNER = 'scripts/catalog/anytour_cover3_gallery.php'
APPROVED = 'scripts/catalog/anytour-cover3-gallery-approved.json'
FILES = {
    RUNNER: 'a42c8c5511e57befffc298a61553a6117b895df2b25d88327899eeacc46059c1',
    APPROVED: 'e32643357c57fcbc4e51bd29eeaad7ef7e57cf51ec5235659793c7b5e5ddf604',
    'scripts/catalog/anytour_cover3_acquire.php': '97a06b27b56a204a3f7514c6542651400787259942e9197568b4699f5c814d3d',
    'scripts/catalog/anytour_cover3_current_read.php': '6fbe2e17381467a405cfc104305fc70544ea719e18823c2d87aeb1e417f01d79',
    'v2/data/anytour-profile-enrichment-v1.php': '764e4e63e1ab3c9db1fe7ede8d94a84fb8e4f03a72884e995b8b77b5294a8e88',
    'v2/data/anytour-profile-content-sync-v1.php': '6bb8d4220227735d168cdbe7c6b9f63c3b04a481b27fa1b47a4f6d8b4e18e992',
    'v2/data/anytour-profile-official-review-v1.php': '3b74510fa0e488e42e04cb8e4e9e8e4dac7a3638e4cfb4b8127292f1a4187574',
    'v2/data/anytour-canonical-catalog-v1.php': 'c5c4a4865064a350777703746e612d1630379f1bea3e543a12861509263f6d6d',
    'v2/data/hotel-presentation-read-v1.php': 'da34a28ebc20457ce62baa139cdac43540979a33a5c67af02d78adda923cfe31',
    'v2/data/hotel-details-v1.php': '137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
    'v2/data/local-tv-catalog-v1.php': '13e5be2bc1e4cedace0717cbefe2dcf4c507a7583e6c7bd733e1f1bccfba9b92',
}
PROTECTED = {'config.php': '121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
             'data/db-v1.php': 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13'}
DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d'
# Profile fingerprints in the #5739 read receipt, rechecked by #5742.
PROFILE_BEFORE = {
    151784: '630f8ef3e28ea3e309e85d332e80efdab6113ce370bd4e1609482f9ba7283748',
    162300: '046d9850ddbafbba473f32acaa45b5162e69e375beda90807987421940c4fbe0',
}
BEFORE = {
    151784: '066eef7b0cb2de60c67434ca7b552c511eafaa6269fd5e00547ff945202495f1',
    162300: 'db5e9fc3dc6b6956a3076e59baf78ed547d751815e90687044476885905b1ea1',
}
SAVED = {
    151784: '0fe2200fbc467a32e99d1662e3f845a0d53a5b2560c3cfb1c64715eea13df090',
    162300: 'e7bfbac5f13ed6696a3e84f00e92b2cb8b0558637f696768cfaae8d4e1730db7',
}
IMAGE_BASE = 'https://static.tourvisor.ru/hotel_pics/verybig/1/'
# TV id -> AnyTour id, final profile revision, final LOCAL TV revision, raw and reviewed gallery.
TARGETS = {
    151784: (15847, 3, 4, '2ef01fd5a4fa3207375d37be2d53bf91750318a7f8ecf0db704ce826e3688098',
             4, '16707a66196910bcd3954ffb50e689fb088b853d7661a2aa1a61e8eeb55bbad4'),
    162300: (4286, 2, 4, '9993cd1277f8a9e651c10a12696d412a27a3ff2eb2df1644d437492012bf0db4',
             1, '96f672a98f5c1d114642715ead1e35c1e8a2446e5ff5444c9df4f3cf713bf35c'),
}
COMMAND = dict(source_sha=SOURCE, mode=MODE, operation_id=OPERATION, action='apply',
               provider_http_calls=0, old_profile_writes=len(TARGETS), mapping_writes=0, schema_writes=0)


COMMAND_CHECK = dict(COMMAND, operation_id=OPERATION_CHECK, action='read', old_profile_writes=0)


def parse(core, body):
    env = os.environ
    commit = re.fullmatch(re.escape(BODY) + r' ([0-9a-f]{64})', body)
    core.need((body == BODY_CHECK or commit) and body == env.get('INT_OWNER_COMMAND')
              and core.SHA_RE.fullmatch(SOURCE)
              and all(re.fullmatch('[0-9a-f]{64}', d) for d in FILES.values())
              and all(1 <= row[4] <= 10 and re.fullmatch('[0-9a-f]{64}', row[5]) for row in TARGETS.values())
              and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
              and env.get('GITHUB_REF') == 'refs/heads/main'
              and env.get('GITHUB_REPOSITORY') == core.REPO
              and env.get('GITHUB_WORKFLOW_REF') == core.REPO + '/.github/workflows/int-server-executor.yml@refs/heads/main'
              and env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
              and env.get('GITHUB_RUN_ATTEMPT') == '1', 'gallery_owner_dispatch')
    if body == BODY_CHECK:
        return COMMAND_CHECK.copy()
    return dict(COMMAND, review_sha256=commit[1])


def check_approved(raw):
    """Before reserving anything, bind the ordered list of approved photos to the receipt contract."""
    def fields(obj, keys):
        if type(obj) is not dict or set(obj) != set(keys.split()):
            raise ValueError()

    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError()
        return result

    try:
        doc = json.loads(raw, object_pairs_hook=unique)
        fields(doc, 'targets')
        if type(doc['targets']) is not list or len(doc['targets']) != len(TARGETS):
            raise ValueError()
        seen = set()
        for (tv, (own, _, _, parent, count, media)), row in zip(TARGETS.items(), doc['targets']):
            fields(row, 'anytourHotelId localHotelId fields coverReview')
            review = row['coverReview']
            fields(review, 'beforeSha256 savedSha256 photoSha256 replaceRegional nativeGallery')
            gallery = review['nativeGallery']
            fields(gallery, 'rawSha256 observedAt images')
            images = gallery['images']
            if (type(row['localHotelId']) is not int or type(row['anytourHotelId']) is not int
                    or (row['localHotelId'], row['anytourHotelId']) != (tv, own)
                    or row['fields'] != ['images', 'primaryImage'] or review['replaceRegional'] is not (tv == 162300)
                    or review['beforeSha256'] != BEFORE[tv] or review['savedSha256'] != SAVED[tv]
                    or type(gallery['observedAt']) is not int or gallery['observedAt'] != 1798562451
                    or gallery['rawSha256'] != parent or type(images) is not list or not 1 <= len(images) == count <= 10
                    or images[0]['sha256'] != review['photoSha256']):
                raise ValueError()
            urls = []
            for photo in images:
                fields(photo, 'url sha256')
                sha, url = photo['sha256'], photo['url']
                if (not re.fullmatch('[a-f0-9]{64}', sha) or sha in seen or url in seen
                        or not re.fullmatch(re.escape(IMAGE_BASE + str(tv)) + '-[0-9]{1,20}[.]jpg', url)):
                    raise ValueError()
                seen.update((sha, url))
                urls.append(url)
            if hashlib.sha256(json.dumps(urls, separators=(',', ':')).encode()).hexdigest() != media:
                raise ValueError()
    except (ValueError, TypeError, KeyError, IndexError, RecursionError):
        raise ValueError('gallery_approval_mismatch') from None


def bundle_source(source_root):
    """Read only reviewed bytes, including the entire runtime dependency closure of HC-1."""
    release = Path(source_root).absolute()
    if release.resolve() != release or not release.is_dir():
        raise ValueError('gallery_release_path')
    control = Path(__file__).resolve().parents[2]
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode='w:gz') as tar:
        def add(name, raw):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o600
            tar.addfile(info, io.BytesIO(raw))
        for name, digest in FILES.items():
            path = (release if name.startswith('v2/') else control) / name
            if path.resolve() != path or not path.is_file() or not 0 < path.stat().st_size <= 2**21:
                raise ValueError('gallery_source_path')
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError('gallery_source_drift')
            if name == APPROVED:
                check_approved(raw)
            add(name, raw)
        add('manifest.json', json.dumps(dict(schema_version=1, files=FILES)).encode())
    return stream.getvalue(), FILES.copy()


def gallery_validate(data, control, operation):
    """The carrier prints results, so publish only exact IDs, counts, hashes and bounded MATCH coordinates."""
    def check(value):
        if not value:
            raise ValueError('gallery_invalid_receipt')

    def fields(obj, keys):
        check(type(obj) is dict and set(obj) == set(keys.split()))

    def digest(value):
        return type(value) is str and re.fullmatch('[0-9a-f]{64}', value)

    check(operation in (OPERATION_CHECK, OPERATION))
    reading = operation == OPERATION_CHECK
    fields(data, 'operation source control database observed writes planSha256 rows matchEvidence '
                 'previousBackup through snapshotSha256')
    geo = data['matchEvidence']
    fields(geo, 'id ownId rawSha256 nativeE7 canonicalE7 importAllowed')
    check(type(geo['id']) is int and geo['id'] == 151010 and type(geo['ownId']) is int and geo['ownId'] == 7300
          and geo['rawSha256'] == '43b94b22ac84bc77450eec2920ca3b400a9bad553c0136e209f8aa77b9d00575'
          and geo['importAllowed'] is False)
    for pair in (geo['nativeE7'], geo['canonicalE7']):
        check(pair is None or (type(pair) is list and len(pair) == 2 and all(type(x) is int for x in pair)
              and 210000000 <= pair[0] <= 330000000 and 240000000 <= pair[1] <= 370000000))
    check(geo['canonicalE7'] in (None, [272567326,338318095]))
    check(data['operation'] == operation and data['source'] == SOURCE and data['database'] == DATABASE
          and data['control'] == control and re.fullmatch('[a-f0-9]{40}', control)
          and type(data['observed']) is int and 1798562452 <= data['observed'] < 2**32
          and type(data['through']) is int and 1798562452 <= data['through'] <= data['observed']
          and type(data['previousBackup']) is bool and digest(data['snapshotSha256'])
          and type(data['writes']) is int and data['writes'] == (0 if reading else len(TARGETS)*3)
          and digest(data['planSha256']) and type(data['rows']) is list and len(data['rows']) == len(TARGETS))
    for (tv, expected), row in zip(TARGETS.items(), data['rows']):
        fields(row, 'id ownId revision tvRevision count rawSha256 profileSha256 mediaSha256 readback')
        check(all(type(row[k]) is int for k in ('id', 'ownId', 'revision', 'tvRevision', 'count')))
        if reading:
            check(row['profileSha256'] == PROFILE_BEFORE[tv])
            expected = (expected[0], expected[1]-1, expected[2]-1, *expected[3:])
        else:
            check(row['profileSha256'] != PROFILE_BEFORE[tv])
        check(row['id'] == tv and row['readback'] is True and digest(row['profileSha256'])
              and 1 <= row['count'] <= 10 and digest(row['rawSha256']) and digest(row['mediaSha256'])
              and (row['ownId'], row['revision'], row['tvRevision'], row['rawSha256'],
                   row['count'], row['mediaSha256']) == expected)


def gallery_protected():
    for name, sha in PROTECTED.items():
        path = project / name
        if (path.resolve() != path or not safe_file(path, 2097152)
                or hashlib.sha256(path.read_bytes()).hexdigest() != sha):
            fail('gallery_protected_drift')


def gallery_encoded(data):
    return json.dumps(data,sort_keys=True,separators=(',',':')).encode()+b'\n'


def completed(command, result, control):
    """Accept only a complete terminal matching the entire parsed command."""
    try:
        reading = command['operation_id'] == OPERATION_CHECK
        count = 0 if reading else len(TARGETS)
        data = result['gallery']
        gallery_validate(data, control, command['operation_id'])
        before = result['production_before']
        if (set(before) != {'index.php','v2/index.php','v2/api-v2.php','v2/lead-adapter-v2.php'}
                or before['index.php'] is None
                or any(v is not None and not re.fullmatch('[a-f0-9]{64}',v) for v in before.values())
                or hashlib.sha256(gallery_encoded(data)).hexdigest() != result['gallery_sha256']):
            return False
        expected = dict(schema_version=1, operation_id=command['operation_id'], source_sha=SOURCE, mode=MODE,
                        status='complete', database_writes=3*count, supplier_calls=0, profile_writes=count,
                        provenance_writes=count, local_tv_writes=count, mapping_writes=0, schema_writes=0,
                        booking_calls=0, lead_calls=0, gallery=data, gallery_sha256=result['gallery_sha256'],
                        production_before=before, production_after=before, production_unchanged=True)
        wanted = COMMAND_CHECK
        if not reading:
            review = command['review_sha256']
            if not re.fullmatch('[a-f0-9]{64}',review) or review == result['gallery_sha256']:
                return False
            wanted = dict(COMMAND, review_sha256=review)
            expected['review_sha256'] = review
        return (json.dumps(command, sort_keys=True) == json.dumps(wanted, sort_keys=True)
                and json.dumps(result, sort_keys=True) == json.dumps(expected, sort_keys=True))
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return False


def gallery_bytes(path, size, error):
    if (path.resolve() != path or not safe_file(path, size) or path.stat().st_nlink != 1
            or path.stat().st_mode & 0o777 != 0o600):
        fail(error)
    return path.read_bytes()


def gallery_review(review):
    # Before any write-capable PHP invocation, verify the evidence from a separate,
    # completed read. Re-encoding each file in its original format rejects duplicate keys.
    directory = private / OPERATION_CHECK
    receipt = gallery_bytes(directory/'gallery.json', 32768, 'gallery_review_file')
    terminal = gallery_bytes(directory/'result.json', 65536, 'gallery_review_terminal')
    if hashlib.sha256(receipt).hexdigest() != review:
        fail('gallery_review_sha')
    try:
        checked = json.loads(receipt)
        outer = json.loads(terminal)
        valid = (gallery_encoded(checked) == receipt
                 and json.dumps(outer,sort_keys=True,separators=(',',':')).encode() == terminal
                 and completed(COMMAND_CHECK,outer,GALLERY_CONTROL)
                 and outer['gallery_sha256'] == review
                 and outer['production_after'] == before
                 and json.dumps(checked,sort_keys=True) == json.dumps(outer['gallery'],sort_keys=True))
    except (ValueError, TypeError, KeyError, RecursionError):
        valid = False
    if not valid:
        fail('gallery_review_mismatch')
    now = int(time.time())
    if not 0 <= now-checked['observed'] < 3600 or not 0 <= now-checked['through'] < 3600:
        fail('gallery_review_stale')
    return checked


def gallery_execute(stage):
    gallery_protected()
    for prior, sha, reason in ((PARENT,PARENT_SHA,'gallery_parent_drift'),
                               (PREVIOUS,PREVIOUS_SHA,'gallery_previous_drift')):
        if hashlib.sha256(gallery_bytes(private/prior/'result.json',65536,reason)).hexdigest() != sha:
            fail(reason)
    review = GALLERY_COMMAND.get('review_sha256','')
    plan = gallery_review(review) if operation == OPERATION else None
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG', 'LC_ALL') if k in os.environ}
    env.update(LOCAL_GALLERY_CONTROL=GALLERY_CONTROL, LOCAL_GALLERY_SOURCE=SOURCE,
               LOCAL_GALLERY_OPERATION=operation, LOCAL_GALLERY_REVIEW=review)
    disabled = ('curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect,'
                'socket_sendto,mail,exec,shell_exec,system,passthru,popen,proc_open,pcntl_exec')
    try:
        call = subprocess.run(['php', '-d', 'display_errors=0', '-d', 'log_errors=0', '-d', 'allow_url_fopen=0',
                               '-d', 'disable_functions='+disabled, '-d', 'serialize_precision=-1',
                               '-d', 'memory_limit=256M', str(stage / RUNNER)],
                              cwd=project, env=env, capture_output=True, timeout=300)
    except subprocess.TimeoutExpired:
        fail('gallery_timeout_no_replay')
    gallery_protected()
    if call.returncode or call.stderr or len(call.stdout) > 32768:
        reason = re.fullmatch(
            rb'GALLERY_FAILED_(SCOPE|EVIDENCE|CONNECT|LOCK|SNAPSHOT|PLAN|BACKUP|APPLY|NEXT|READBACK|RECEIPT|'
            rb'READONLY|RECONCILE|APPROVAL|TIME|HC1_(?:ORIGIN|TIME|DRIFT|MANUAL|SCHEMA|PAIR|PROFILE|ALIAS|OTHER))\n',
            call.stderr) if call.returncode == 1 and not call.stdout else None
        fail('gallery_' + (reason[1].decode().lower() if reason else 'php') + '_no_replay')
    if gallery_bytes(op/'gallery.json',32768,'gallery_file_no_replay') != call.stdout:
        fail('gallery_file_no_replay')
    try:
        data = json.loads(call.stdout)
        gallery_validate(data, GALLERY_CONTROL, operation)
        if (gallery_encoded(data) != call.stdout
                or not reservation['reserved_at'] <= data['observed'] <= int(time.time())
                or (plan is None and data['through'] < reservation['reserved_at'])
                or (plan is not None and any(data[k] != plan[k] for k in
                    ('planSha256','snapshotSha256','previousBackup','through','matchEvidence')))):
            fail('gallery_time_or_bytes')
    except Exception:
        fail('gallery_invalid_receipt_no_replay')
    return data, hashlib.sha256(call.stdout).hexdigest()


def activate(core, command):
    admitted = parse(core, os.environ.get('INT_OWNER_COMMAND',''))
    core.need(json.dumps(command, sort_keys=True) == json.dumps(admitted, sort_keys=True), 'gallery_shape')
    control = os.environ.get('GITHUB_SHA', '')
    core.need(re.fullmatch('[a-f0-9]{40}', control), 'gallery_control')
    remote = core.REMOTE

    def replace(anchor, new, count=1):
        nonlocal remote
        core.need(remote.count(anchor) == count, 'gallery_registration')
        remote = remote.replace(anchor, new, count)

    constants = dict(PROTECTED=PROTECTED, DATABASE=DATABASE, TARGETS=TARGETS, SOURCE=SOURCE, OPERATION=OPERATION,
                     PARENT=PARENT, PARENT_SHA=PARENT_SHA, PREVIOUS=PREVIOUS, PREVIOUS_SHA=PREVIOUS_SHA,
                     OPERATION_CHECK=OPERATION_CHECK, PROFILE_BEFORE=PROFILE_BEFORE, MODE=MODE,
                     COMMAND=COMMAND, COMMAND_CHECK=COMMAND_CHECK, GALLERY_CONTROL=control, GALLERY_COMMAND=command,
                     GALLERY_FILES=FILES, RUNNER=RUNNER)
    handler = ''.join(k+'='+repr(v)+'\n' for k,v in constants.items())
    handler += '\n'.join(inspect.getsource(fn) for fn in (
        gallery_validate, gallery_protected, gallery_encoded, completed, gallery_bytes, gallery_review, gallery_execute))
    anchor = 'def run_match942(stage, mode, offset, limit):\n'
    replace(anchor, handler + '\n' + anchor)
    reserve = '    private.mkdir(mode=0o700,exist_ok=True)\n'
    replace(reserve, """    if json.dumps(payload,sort_keys=True) != json.dumps(dict(GALLERY_COMMAND, archive=payload.get('archive'),
            local_tv_content_control_sha=GALLERY_CONTROL,manifest_sha256=payload.get('manifest_sha256')),sort_keys=True): fail('gallery_payload')
    if not re.fullmatch('/tmp/'+operation+'-[0-9a-f]{16}[.]tar[.]gz',payload['archive']): fail('gallery_archive')
    if private.resolve()!=private or private.is_symlink(): fail('gallery_private')
""" + reserve)
    mkdir = '    op.mkdir(mode=0o700)\n'
    replace(mkdir, mkdir + '    gallery_reserved=True\n')
    replace("if 'op' in globals() and op.exists():", "if globals().get('gallery_reserved') is True and op.exists():")
    members = '        members=package.getmembers()\n'
    replace(members, members + """        if (len(members)!=len(GALLERY_FILES)+1 or {m.name for m in members}!={*GALLERY_FILES,'manifest.json'}
                or any(not 0<m.size<=2097152 for m in members)): fail('gallery_members')
""")
    replace("    if not isinstance(files,dict) or len(files)<20: fail('manifest')",
            "    if manifest!={'schema_version':1,'files':GALLERY_FILES}: fail('gallery_manifest')")
    dispatch = "    if mode=='match-tv942-write':\n"
    replace(dispatch, """    if mode==GALLERY_COMMAND['mode']:
        result.update(supplier_calls=0,mapping_writes=0,schema_writes=0)
        data,receipt_sha=gallery_execute(stage)
        count=0 if operation==OPERATION_CHECK else len(TARGETS)
        if operation==OPERATION: result['review_sha256']=GALLERY_COMMAND['review_sha256']
        result.update(gallery=data,gallery_sha256=receipt_sha,database_writes=data['writes'],profile_writes=count,
                      provenance_writes=count,local_tv_writes=count,production_after=fingerprints())
        if result['production_after']!=before: fail('production_drift')
        result.update(status='complete',production_unchanged=True)
""" + dispatch)
    replace("    if mode not in ('reconcile',", "    if mode not in (GALLERY_COMMAND['mode'],'reconcile',", 2)
    replace("result['reason']=str(exc)", "result['reason']=str(exc) if re.fullmatch('[a-z0-9_]{1,80}',str(exc)) else 'gallery_failed'", 3)
    ast.parse(remote)
    core.REMOTE = remote
    core.bundle_source = bundle_source
    core.completed_result = lambda cmd, result: completed(cmd,result,control)
