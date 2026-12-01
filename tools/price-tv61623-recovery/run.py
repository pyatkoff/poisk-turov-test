"""Read or recover TV61623 through the installed PRICE editor."""
import base64
from datetime import datetime, timezone
import hashlib
from html import unescape
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.request import Request, urlopen

SOURCE = Path(__file__).parent
NATIVE = '/var/www/anytoour/data/www/anytoour.ru/data/monitor-price-hook.php'
NATIVE_SHA = '2f9311b5206b37bb567dc7df5f258f730e01133bd40cf432d43301b721c947c8'
CARRIER = 'ops/price-hook-reviewed-pass-20261117'


def require(value, error):
    if not value:
        raise RuntimeError(error)


def github(repo, resource):
    return json.loads(subprocess.check_output(
        ['gh', 'api', '--method', 'GET', f'repos/pyatkoff/{repo}/{resource}'], timeout=35
    ))


def admission(apply, execution):
    require(github('poisk-turov-test', f'git/ref/heads/{CARRIER}')['object']['sha'] == os.environ['GITHUB_SHA'],
            'price_carrier_moved')
    original = github('poisk-turov-test', 'actions/runs/45930672851')
    require(original['status'] == 'completed' and original['conclusion'] == 'cancelled', 'original_run_changed')
    if not apply:
        return
    # The common editor's existing release record must be explicitly released.
    slot = github('max-search-bot', 'issues/comments/6818332618')
    require(slot['user']['id'] == 226193297 and slot['updated_at'] == os.environ['PRICE_RELEASE_SLOT_AT']
            and hashlib.sha256(slot['body'].encode()).hexdigest() == os.environ['PRICE_RELEASE_SLOT_SHA256'],
            'shared_editor_release_changed')
    now = datetime.now(timezone.utc)
    # Only repositories readable by this workflow can be used as GitHub
    # admission signals. The three public XML files are guarded below by exact
    # preimage hashes, and the server journal has its own exclusive lock.
    for repo in ('poisk-turov-test', 'max-search-bot'):
        for status in ('in_progress', 'queued', 'waiting', 'pending', 'requested'):
            runs = github(repo, f'actions/runs?status={status}&per_page=100')
            require(runs['total_count'] == len(runs['workflow_runs']), 'github_run_page_incomplete')
            blockers = []
            for run in runs['workflow_runs']:
                if repo == 'poisk-turov-test' and str(run['id']) == execution:
                    continue
                updated = datetime.fromisoformat(run['updated_at'].replace('Z', '+00:00'))
                # GitHub can retain cancelled issue-comment jobs in queued-like
                # states indefinitely. They are not an active editor. Keep the
                # fail-closed guard for every running job and every non-running
                # job updated within the last 24 hours.
                if status != 'in_progress' and (now - updated).total_seconds() >= 86400:
                    print('PRICE_ADMISSION_IGNORED_STALE', json.dumps({
                        'repo': repo, 'status': status, 'id': run['id'],
                        'workflow': run.get('path'), 'updated_at': run['updated_at'],
                    }, sort_keys=True))
                    continue
                blockers.append({
                    'repo': repo, 'status': status, 'id': run['id'],
                    'workflow': run.get('path'), 'updated_at': run['updated_at'],
                })
            if blockers:
                print('PRICE_ADMISSION_BLOCKERS', json.dumps(blockers, sort_keys=True))
            require(not blockers, 'competing_github_run')


def read_telegram():
    url = 'https://t.me/any_toour/871?embed=1&mode=tme'
    request = Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
    with urlopen(request, timeout=20) as response:
        require(response.status == 200 and response.url == url, 'telegram_public_read_unconfirmed')
        body = response.read(1000001)
    require(len(body) <= 1000000, 'telegram_public_response_too_large')
    document = body.decode('utf-8')
    ids = re.findall(r'data-post="([^"]+)"', document)
    captions = re.findall(r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', document, re.S)
    require(ids == ['any_toour/871'] and len(captions) == 1, 'telegram_public_identity_changed')
    caption = unescape(re.sub(r'<[^>]+>', ' ', captions[0]))
    return {
        'id': ids[0],
        'caption_sha': hashlib.sha256(' '.join(caption.split()).encode()).hexdigest(),
        'one_photo': document.count('class="tgme_widget_message_photo_wrap ') == 1,
    }


def assemble_verified_hook(native, recovery):
    require(hashlib.sha256(native).hexdigest() == NATIVE_SHA, 'native_hook_changed')
    source = native.decode('utf-8')
    prefix, marker, _ = source.rpartition('\n$inspect=')
    require(marker and prefix.startswith('<?php\n'), 'native_entrypoint_changed')
    editor_encoded = re.search(r'^const HOOK_EDITOR_B64="([A-Za-z0-9+/=]+)";$', prefix, re.M)
    require(editor_encoded, 'native_editor_missing')
    editor = base64.b64decode(editor_encoded[1], validate=True).decode('utf-8')
    start = editor.index('function monitorEditorPriceLinkVerified(')
    end = editor.index('// END MONITOR_PRICE_LINK_V1', start)
    require(recovery.startswith('<?php\ndeclare(strict_types=1);\n'), 'recovery_source_header_changed')
    return prefix + '\n' + editor[start:end] + recovery.split('\n', 2)[2]


REMOTE = '''
import base64, hashlib, json, pathlib, re, subprocess, sys
path = pathlib.Path(sys.argv[1])
expected = sys.argv[2]
assert path.resolve(strict=True) == path
native = path.read_bytes()
assert hashlib.sha256(native).hexdigest() == expected
runner = json.load(sys.stdin)
assert runner['native_sha'] == expected
source = base64.b64decode(runner['php'], validate=True)
proc = subprocess.run(['php', '-d', 'display_errors=0', '-d', 'log_errors=0'], input=source)
raise SystemExit(proc.returncode)
'''


def main():
    mode = sys.argv[1]
    require(mode in ('inspect', 'apply'), 'recovery_mode_invalid')
    apply = mode == 'apply'
    execution = os.environ['GITHUB_RUN_ID']
    require(re.fullmatch(r'[1-9][0-9]+', execution), 'invalid_run_id')
    runtime = os.environ['PRICE_RUNTIME_SHA']
    require(re.fullmatch(r'[a-f0-9]{40}', runtime), 'invalid_expected_runtime')
    admission(apply, execution)
    proof = read_telegram()
    recovery = (SOURCE / 'recover.php').read_text()
    combined = assemble_verified_hook(Path(os.environ['RUNNER_TEMP'], 'native-price.php').read_bytes(), recovery)
    evidence = base64.b64encode(json.dumps(proof).encode()).decode()
    combined += f"\n$result = recoveryMain({str(apply).lower()}, '{execution}', '{runtime}', json_decode(base64_decode('{evidence}', true), true, 64, JSON_THROW_ON_ERROR));\n"
    combined += "echo 'PRICE_RECOVERY_RESULT ', json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL; exit($result['ok'] ? 0 : 2);\n"

    host = os.environ['DEPLOY_HOST']
    user = os.environ['DEPLOY_USER']
    temp = Path(os.environ['RUNNER_TEMP'])
    require(re.fullmatch(r'[A-Za-z0-9_.:-]+', host) and not host.startswith('-') and re.fullmatch(r'[A-Za-z0-9_-]+', user),
            'invalid_ssh_target')
    options = [
        '-i', str(temp / 'channel_key'), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
        '-o', 'StrictHostKeyChecking=yes', '-o', 'GlobalKnownHostsFile=/dev/null',
        '-o', f'UserKnownHostsFile={temp / "channel_known_hosts"}', '-o', 'ConnectTimeout=15',
        '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=4',
    ]
    from shlex import join

    request = json.dumps({'native_sha': NATIVE_SHA, 'php': base64.b64encode(combined.encode()).decode()})
    proc = subprocess.run(['ssh', *options, user+'@'+host, join(['python3', '-c', REMOTE, NATIVE, NATIVE_SHA])],
                          input=request.encode())
    raise SystemExit(proc.returncode)


if __name__ == '__main__':
    main()
