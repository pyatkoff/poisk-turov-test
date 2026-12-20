#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import zlib

SCRIPT = Path(__file__).resolve().with_name('int_server_executor.py')
spec = importlib.util.spec_from_file_location('int_server_executor_core', SCRIPT)
if spec is None or spec.loader is None:
    raise RuntimeError('executor_import')
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)

MATCH_SCRIPT = SCRIPT.with_name('int_server_executor_match_primary.py')
match_spec = importlib.util.spec_from_file_location('int_server_executor_match_primary', MATCH_SCRIPT)
if match_spec is None or match_spec.loader is None:
    raise RuntimeError('match_registration_import')
match_primary = importlib.util.module_from_spec(match_spec)
match_spec.loader.exec_module(match_primary)
match_primary.register_parser(core)

LOCAL_PLAN_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_plan.py')
local_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_plan', LOCAL_PLAN_SCRIPT)
if local_spec is None or local_spec.loader is None:
    raise RuntimeError('local_profile_plan_registration_import')
local_profile_plan = importlib.util.module_from_spec(local_spec)
local_spec.loader.exec_module(local_profile_plan)
local_profile_plan.register_parser(core)

LOCAL_PHASE3_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_phase3_inspection.py')
local_phase3_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_phase3_inspection', LOCAL_PHASE3_SCRIPT)
if local_phase3_spec is None or local_phase3_spec.loader is None:
    raise RuntimeError('local_phase3_inspection_registration_import')
local_phase3_inspection = importlib.util.module_from_spec(local_phase3_spec)
local_phase3_spec.loader.exec_module(local_phase3_inspection)
local_phase3_inspection.register_parser(core)

LOCAL_RECOVERY_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_recovery_plan.py')
local_recovery_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_recovery_plan', LOCAL_RECOVERY_SCRIPT)
if local_recovery_spec is None or local_recovery_spec.loader is None:
    raise RuntimeError('local_profile_recovery_registration_import')
local_profile_recovery = importlib.util.module_from_spec(local_recovery_spec)
local_recovery_spec.loader.exec_module(local_profile_recovery)
local_profile_recovery.register_parser(core)

LOCAL_APPLY_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_apply.py')
local_apply_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_apply', LOCAL_APPLY_SCRIPT)
if local_apply_spec is None or local_apply_spec.loader is None:
    raise RuntimeError('local_profile_apply_registration_import')
local_profile_apply = importlib.util.module_from_spec(local_apply_spec)
local_apply_spec.loader.exec_module(local_profile_apply)
local_profile_apply.register_parser(core)

LOCAL_ACQUIRE_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_acquire.py')
local_acquire_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_acquire', LOCAL_ACQUIRE_SCRIPT)
if local_acquire_spec is None or local_acquire_spec.loader is None:
    raise RuntimeError('local_profile_acquire_registration_import')
local_profile_acquire = importlib.util.module_from_spec(local_acquire_spec)
local_acquire_spec.loader.exec_module(local_profile_acquire)
local_profile_acquire.register_parser(core)

LOCAL_SOURCE320_APPLY_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_apply_source320.py')
local_source320_apply_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_apply_source320', LOCAL_SOURCE320_APPLY_SCRIPT)
if local_source320_apply_spec is None or local_source320_apply_spec.loader is None:
    raise RuntimeError('local_profile_apply_source320_registration_import')
local_profile_apply_source320 = importlib.util.module_from_spec(local_source320_apply_spec)
local_source320_apply_spec.loader.exec_module(local_profile_apply_source320)
local_profile_apply_source320.register_parser(core)

LOCAL_OFFICIAL11_SCRIPT = SCRIPT.with_name('int_server_executor_local_official11.py')
local_official11_spec = importlib.util.spec_from_file_location('int_server_executor_local_official11', LOCAL_OFFICIAL11_SCRIPT)
if local_official11_spec is None or local_official11_spec.loader is None:
    raise RuntimeError('local_official11_registration_import')
local_official11 = importlib.util.module_from_spec(local_official11_spec)
local_official11_spec.loader.exec_module(local_official11)
local_official11.register_parser(core)

FIRSTPAGE_SCRIPT = SCRIPT.with_name('int_server_executor_firstpage_readback.py')
firstpage_spec = importlib.util.spec_from_file_location('int_server_executor_firstpage_readback', FIRSTPAGE_SCRIPT)
if firstpage_spec is None or firstpage_spec.loader is None:
    raise RuntimeError('firstpage_readback_registration_import')
firstpage_readback = importlib.util.module_from_spec(firstpage_spec)
firstpage_spec.loader.exec_module(firstpage_readback)
firstpage_readback.register_parser(core)

LOCAL_METADATA_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_metadata.py')
local_metadata_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_metadata', LOCAL_METADATA_SCRIPT)
if local_metadata_spec is None or local_metadata_spec.loader is None:
    raise RuntimeError('local_metadata_registration_import')
local_profile_metadata = importlib.util.module_from_spec(local_metadata_spec)
local_metadata_spec.loader.exec_module(local_profile_metadata)
local_profile_metadata.register_parser(core)

LOCAL_TV_SCHEMA_SCRIPT = SCRIPT.with_name('int_server_executor_local_tv_schema.py')
local_tv_schema_spec = importlib.util.spec_from_file_location('int_server_executor_local_tv_schema', LOCAL_TV_SCHEMA_SCRIPT)
if local_tv_schema_spec is None or local_tv_schema_spec.loader is None:
    raise RuntimeError('local_tv_schema_registration_import')
local_tv_schema = importlib.util.module_from_spec(local_tv_schema_spec)
local_tv_schema_spec.loader.exec_module(local_tv_schema)
local_tv_schema.register_parser(core)

LOCAL_TV_SEED_SCRIPT = SCRIPT.with_name('int_server_executor_local_tv_seed.py')
local_tv_seed_spec = importlib.util.spec_from_file_location('int_server_executor_local_tv_seed', LOCAL_TV_SEED_SCRIPT)
if local_tv_seed_spec is None or local_tv_seed_spec.loader is None:
    raise RuntimeError('local_tv_seed_registration_import')
local_tv_seed = importlib.util.module_from_spec(local_tv_seed_spec)
local_tv_seed_spec.loader.exec_module(local_tv_seed)
local_tv_seed.register_parser(core)

LOCAL_TV_CONTENT_SCRIPT = SCRIPT.with_name('int_server_executor_local_tv_content.py')
local_tv_content_spec = importlib.util.spec_from_file_location('int_server_executor_local_tv_content', LOCAL_TV_CONTENT_SCRIPT)
if local_tv_content_spec is None or local_tv_content_spec.loader is None:
    raise RuntimeError('local_tv_content_registration_import')
local_tv_content = importlib.util.module_from_spec(local_tv_content_spec)
local_tv_content_spec.loader.exec_module(local_tv_content)
local_tv_content.register_parser(core)

LOCAL_TV_CAPTURE_SCRIPT = SCRIPT.with_name('int_server_executor_local_tv_capture.py')
local_tv_capture_spec = importlib.util.spec_from_file_location('int_server_executor_local_tv_capture', LOCAL_TV_CAPTURE_SCRIPT)
if local_tv_capture_spec is None or local_tv_capture_spec.loader is None:
    raise RuntimeError('local_tv_capture_registration_import')
local_tv_capture = importlib.util.module_from_spec(local_tv_capture_spec)
local_tv_capture_spec.loader.exec_module(local_tv_capture)
local_tv_capture.register_parser(core)

LOCAL_STAY_SCRIPT = SCRIPT.with_name('int_server_executor_local_stay_read.py')
local_stay_spec = importlib.util.spec_from_file_location('int_server_executor_local_stay_read', LOCAL_STAY_SCRIPT)
if local_stay_spec is None or local_stay_spec.loader is None:
    raise RuntimeError('local_stay_registration_import')
local_stay_read = importlib.util.module_from_spec(local_stay_spec)
local_stay_spec.loader.exec_module(local_stay_read)
local_stay_read.register_parser(core)

LOCAL_PROFILE_READ_SCRIPT = SCRIPT.with_name('int_server_executor_local_profile_read.py')
local_profile_read_spec = importlib.util.spec_from_file_location('int_server_executor_local_profile_read', LOCAL_PROFILE_READ_SCRIPT)
if local_profile_read_spec is None or local_profile_read_spec.loader is None:
    raise RuntimeError('local_profile_read_registration_import')
local_profile_read = importlib.util.module_from_spec(local_profile_read_spec)
local_profile_read_spec.loader.exec_module(local_profile_read)
local_profile_read.register_parser(core)

MATCH_RETAINED_SCRIPT = SCRIPT.with_name('int_server_executor_match_retained.py')
match_retained_spec = importlib.util.spec_from_file_location('int_server_executor_match_retained', MATCH_RETAINED_SCRIPT)
if match_retained_spec is None or match_retained_spec.loader is None:
    raise RuntimeError('match_retained_registration_import')
match_retained = importlib.util.module_from_spec(match_retained_spec)
match_retained_spec.loader.exec_module(match_retained)
match_retained.register_parser(core)

SEARCH3_SIGNING_SCRIPT = SCRIPT.with_name('int_server_executor_search3_signing.py')
search3_signing_spec = importlib.util.spec_from_file_location('int_server_executor_search3_signing', SEARCH3_SIGNING_SCRIPT)
if search3_signing_spec is None or search3_signing_spec.loader is None:
    raise RuntimeError('search3_signing_registration_import')
search3_signing = importlib.util.module_from_spec(search3_signing_spec)
search3_signing_spec.loader.exec_module(search3_signing)
search3_signing.register_parser(core)

DIRECT_ANEX_MODES = frozenset({'anex-demand', 'anex-range'})
SUPPLIER_SLOT_MODES = frozenset({
    'anex-range', 'match-tv942', 'match-samo942', 'match-tv234-secondary',
    'match-common4-acquire', 'match-common4-continuation-acquire', 'match-retained-acquire',
    'match-common4-continuation-resume-day', 'match-common4-continuation-remainder',
    'program-fuel-probe', 'andromeda-scope', 'andromeda-external-group',
    'andromeda-operator-scope',
})
_REMOTE_ENV_LINE = "env={k:v for k,v in os.environ.items() if k not in ('ANEX_API_TOKEN','ANEX_B2B_TOKEN')}"
_REMOTE_SECRET_BLOCK = r"""env={k:v for k,v in os.environ.items() if k not in ('ANEX_API_TOKEN','ANEX_B2B_TOKEN')}
        if mode in ('anex-demand','anex-range'):
            api_encoded=payload.pop('_anex_api_token_b64',None)
            b2b_encoded=payload.pop('_anex_b2b_token_b64',None)
            try:
                api_token=base64.b64decode(api_encoded,validate=True).decode('utf-8')
                b2b_token=base64.b64decode(b2b_encoded,validate=True).decode('utf-8')
            except Exception:
                fail('anex_secret_transport_decode')
            if (not api_token.strip() or len(api_token)>16384 or '\x00' in api_token):
                fail('anex_api_secret_transport')
            if (not b2b_token or len(b2b_token)>16384 or b2b_token.lower().startswith('bearer ')
                    or re.search(r'[\x00-\x20\x7f]',b2b_token)):
                fail('anex_b2b_secret_transport')
            env['ANEX_API_TOKEN']=api_token
            env['ANEX_B2B_TOKEN']=b2b_token"""


def need(value: bool, reason: str) -> None:
    if not value:
        raise ValueError(reason)


def validated_anex_secret_payload() -> dict[str, str]:
    api = os.environ.get('ANEX_API_TOKEN', '')
    b2b = os.environ.get('ANEX_B2B_TOKEN', '')
    need(bool(api.strip()) and len(api) <= 16384 and '\x00' not in api,
         'anex_api_secret_missing_or_invalid')
    need(bool(b2b) and len(b2b) <= 16384 and not b2b.lower().startswith('bearer ')
         and re.search(r'[\x00-\x20\x7f]', b2b) is None,
         'anex_b2b_secret_missing_or_invalid')
    return {
        '_anex_api_token_b64': base64.b64encode(api.encode()).decode(),
        '_anex_b2b_token_b64': base64.b64encode(b2b.encode()).decode(),
    }


def patched_remote() -> str:
    need(core.REMOTE.count(_REMOTE_ENV_LINE) == 1, 'remote_secret_transport_anchor')
    value = core.REMOTE.replace(_REMOTE_ENV_LINE, _REMOTE_SECRET_BLOCK, 1)
    need(value.count("payload.pop('_anex_api_token_b64',None)") == 1,
         'remote_api_secret_transport')
    need(value.count("payload.pop('_anex_b2b_token_b64',None)") == 1,
         'remote_b2b_secret_transport')
    return value


def execute_direct_anex(command: dict, source_root: Path) -> dict:
    host, user, raw_key = (
        os.environ.get(name, '').strip()
        for name in ('INT_SSH_HOST', 'INT_SSH_USER', 'INT_SSH_KEY')
    )
    core.need(bool(host and user and raw_key), 'ssh_config')
    core.need(not host.startswith('-') and not user.startswith('-')
              and not any(c.isspace() for c in host + user), 'ssh_identity')
    core.need(command.get('mode') in DIRECT_ANEX_MODES, 'direct_anex_mode')

    bundle, manifest = core.bundle_source(source_root)
    output = Path(os.environ['RUNNER_TEMP']) / 'int-server-executor'
    output.mkdir(mode=0o700, exist_ok=True)
    key, known, archive = output / 'key', output / 'known_hosts', output / 'source.tar.gz'
    key.write_text(raw_key.rstrip() + '\n')
    key.chmod(0o600)
    subprocess.run(['ssh-keygen', '-y', '-f', str(key)], stdout=subprocess.DEVNULL,
                   stderr=subprocess.PIPE, check=True, timeout=10)
    scan = subprocess.run(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host],
                          capture_output=True, check=True, timeout=20).stdout
    core.need(bool(scan), 'ssh_hostkey')
    known.write_bytes(scan)
    known.chmod(0o600)
    archive.write_bytes(bundle)
    archive.chmod(0o600)
    options = core.ssh_options(key, known)
    remote_archive = (
        '/tmp/' + command['operation_id'] + '-' + hashlib.sha256(bundle).hexdigest()[:16] + '.tar.gz'
    )
    subprocess.run(['scp', *options, str(archive), user + '@' + host + ':' + remote_archive],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60)

    payload = dict(command)
    payload['archive'] = remote_archive
    payload['manifest_sha256'] = hashlib.sha256(
        json.dumps(manifest, sort_keys=True, separators=(',', ':')).encode()
    ).hexdigest()
    payload.update(validated_anex_secret_payload())

    try:
        remote = core.remote_with_owned_receipt(patched_remote())
        encoded = base64.b64encode(zlib.compress(remote.encode(), 9)).decode()
        remote_command = (
            "python3 -c 'import base64,zlib;exec(zlib.decompress(base64.b64decode(\"" + encoded + "\")))'"
        )
        core.need(len(remote_command.encode()) <= 65536, 'remote_command_size')
        run = subprocess.run(
            ['ssh', *options, '-l', user, host, remote_command],
            input=json.dumps(payload, separators=(',', ':')), text=True,
            capture_output=True, timeout=1000,
        )
        core.need(run.returncode == 0, 'ssh_remote_exit')
        result = json.loads(run.stdout.strip())
        core.need(isinstance(result, dict)
                  and result.get('operation_id') == command['operation_id']
                  and result.get('source_sha') == command['source_sha'],
                  'remote_receipt')
        (output / 'result.json').write_text(json.dumps(result, sort_keys=True, indent=2) + '\n')
        return result
    finally:
        subprocess.run(
            ['ssh', *options, '-l', user, host, 'rm -f -- ' + shlex.quote(remote_archive)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30,
        )
        key.unlink(missing_ok=True)
        known.unlink(missing_ok=True)


def activate_local_plan(command: dict) -> None:
    if command.get('mode') == local_profile_metadata.MODE and command.get('operation_id') == local_profile_metadata.OPERATION:
        local_profile_metadata.activate(core, command, local_profile_plan)
    elif command.get('mode') == local_profile_recovery.MODE and command.get('operation_id') == local_profile_recovery.OPERATION:
        local_profile_recovery.activate(core, command, local_profile_plan)
    elif command.get('mode') == local_phase3_inspection.MODE and command.get('operation_id') == local_phase3_inspection.OPERATION:
        local_phase3_inspection.activate(core, command, local_profile_plan)
    else:
        local_profile_plan.activate(core, command)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--parse-only', action='store_true')
    parser.add_argument('--source-root', default='source')
    args = parser.parse_args()
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    token = os.environ.get('GH_TOKEN', '')
    core.need(bool(token), 'gh_token')
    command = core.checked_event(token, event, os.environ['GITHUB_SHA'])
    if args.parse_only:
        for key, value in command.items():
            print(f'{key}={value}')
        return
    match_primary.activate(core, command)
    activate_local_plan(command)
    local_profile_apply.activate(core, command)
    local_profile_acquire.activate(core, command)
    local_profile_apply_source320.activate(core, command)
    local_official11.activate(core, command)
    firstpage_readback.activate(core, command)
    local_tv_schema.activate(core, command)
    local_tv_seed.activate(core, command)
    local_tv_content.activate(core, command)
    local_tv_capture.activate(core, command)
    local_stay_read.activate(core, command)
    local_profile_read.activate(core, command)
    match_retained.activate(core, command)
    search3_signing.activate(core, command)
    if command['mode'] in SUPPLIER_SLOT_MODES or (command['mode']=='local-tv-content-v1' and command['action']=='fill'):
        core.ensure_supplier_slot(token)
    if command['mode'] in DIRECT_ANEX_MODES:
        result = execute_direct_anex(command, Path(args.source_root))
    else:
        result = core.execute(command, Path(args.source_root))
    print(json.dumps(result, sort_keys=True))
    if not core.completed_result(command, result):
        raise SystemExit(1)


if __name__ == '__main__':
    main()

