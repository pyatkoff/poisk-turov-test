"""Single PRICE relay. Called only after the receipt, APP and queue checks."""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

records = {
    'main': ('poisk-turov-test/git/ref/heads/main', ('object',)),
    'content': ('max-search-bot/issues/1566', ('updated_at',)),
    'feed': ('max-search-bot/issues/comments/7029866773', ('body',)),
    'handoff': ('max-search-bot/issues/comments/7336465222', ('user', 'updated_at', 'body')),
}
standing = bool(os.environ.get('PRICE_STANDING_SHA256'))
independent_records = ('main', 'feed') if standing else ('main', 'content', 'feed')
cache = {}

def read_record(name):
    path, keys = records[name]
    headers = {'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
               'Accept': 'application/vnd.github+json', 'Cache-Control': 'no-cache'}
    if name in cache and cache[name][0]:
        headers['If-None-Match'] = cache[name][0]
    request = Request('https://api.github.com/repos/pyatkoff/' + path, headers=headers)
    try:
        with build_opener(RejectRedirect()).open(request, timeout=6) as response:
            limit = 1048576 if name == 'handoff' else 262144
            raw = response.read(limit + 1)
            if len(raw) > limit:
                raise ValueError('PRICE authority response exceeds its size limit')
            data = json.loads(raw)
            value = {key: data[key] for key in keys}
            if name == 'handoff':
                # Preserve the last permit and every standing FEED55 grant.
                # The publisher rejects malformed or duplicate grant lines.
                lines = value['body'].split('\n')
                permit_prefix = 'PRICE_NATIVE_POLICY ' if standing else 'PRICE_NATIVE_WINDOW '
                permit = next((line for line in reversed(lines)
                               if line.startswith(permit_prefix)), '')
                grants = [line for line in lines if line.startswith('PRICE_NATIVE_FEED55 ')] if standing else []
                value['body'] = '\n'.join([permit, *grants])
            cache[name] = response.headers.get('ETag'), value
            return value
    except HTTPError as error:
        if error.code == 304 and name in cache:
            return cache[name][1]
        raise

def needs_original_readback(line):
    prefix = 'MONITOR_POST_FEED_RESULT='
    if not line.startswith(prefix) or not line.endswith('\n'):
        return False
    try:
        row = json.loads(line[len(prefix):])
    except ValueError:
        return False
    if not isinstance(row, dict) or not isinstance(row.get('native_receipt'), dict):
        return False
    pending = 'hook_pending_operation_requires_reconciliation'
    counters = ('new_posts', 'supplier_calls', 'site_writes', 'updated_pairs', 'scanned_pairs')
    return (row.get('ok') is False and row.get('nightly_cycle_completed') is False
            and row.get('mode') == 'existing_monitor_post_feed_hook' and row.get('result_status') == 'blocked'
            and row.get('run_policy') == 'native_timer_saved_monitor'
            and row['native_receipt'].get('receipt_sha256') == os.environ['RECEIPT_SHA256']
            and all(type(row.get(key)) is int and row[key] == 0 for key in counters)
            and ((row.get('error') == pending and row.get('skipped') == pending)
                 or (row.get('error') == 'tv1582_latest_minimum_changed_stop' and 'skipped' not in row)))

def read_original_operation(target, ssh_options, digest):
    # Execute only the previously released, named, read-only CLI. It verifies
    # the original journal, both native bindings and all three public feeds.
    command = f"""
        cli="$HOME/www/anytoour.ru/data/price-tv1582-readback-{digest}.php"
        test -f "$cli" && test ! -L "$cli" && test "$(realpath "$cli")" = "$cli" &&
          printf '%s  %s\n' '{digest}' "$cli" | sha256sum --check --status || exit 2
        set -o pipefail
        timeout --kill-after=2s 95s /usr/bin/php -d display_errors=0 -d log_errors=0 "$cli" 2>/dev/null | head -c 65537
    """
    try:
        result = subprocess.run(['ssh', *ssh_options, target, command], stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=105)
        prefix = b'PRICE_TV1582_READBACK '
        raw = result.stdout
        if len(raw) > 65536 or not raw.startswith(prefix) or raw.count(b'\n') != 1 or not raw.endswith(b'\n'):
            return 2
        row = json.loads(raw[len(prefix):])
        if not isinstance(row, dict) or row.get('run_id') != '46557339098':
            return 2
        if result.returncode == 2:
            if not isinstance(row.get('error'), str) or not re.fullmatch(r'[a-z_]{1,64}', row['error']):
                return 2
            row = {'run_id': row['run_id'], 'error': row['error']}
        elif (result.returncode not in (0, 3) or type(row.get('hotel_id')) is not int or row['hotel_id'] != 1582
              or row.get('read_status') != ('observed' if result.returncode == 0 else 'partial')
              or row.get('operation') != 'commercial-monitor-price-h1582-090be3192ced4be979d94452c63d3243001b8f871e49b24dc7704d79ccd6d943'):
            return 2
        print(prefix.decode() + json.dumps(row, separators=(',', ':')), flush=True)
        return result.returncode
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return 2

def publication():
    import time
    env = os.environ
    if len(sys.argv) != 4:
        raise SystemExit(64)
    expiry, revision, bundle = sys.argv[1:]
    receipt = env.get('RECEIPT_SHA256', '')
    head = env.get('GITHUB_SHA', '')
    current = '5c4b82ef2f9913ffff2b3c84b0fa4df3c9d8f06d00fe04971b591c264353dd51'
    previous = '7e33199388c6b4ce0ea15c841238f98e66da7cdff7707f371543f6790613f6f9'
    now = int(time.time())
    if not (env.get('GITHUB_RUN_ATTEMPT') == '1'
            and env.get('GITHUB_REPOSITORY') == 'pyatkoff/poisk-turov-test'
            and env.get('GITHUB_REF') == 'refs/heads/main' and env.get('GITHUB_ACTOR') == 'pyatkoff'
            and re.fullmatch('[a-f0-9]{64}', receipt) and re.fullmatch('[a-f0-9]{40}', head)
            and re.fullmatch('[1-9][0-9]{9}', expiry) and now < int(expiry) <= now + 600
            and bundle in (current, previous)):
        raise SystemExit(64)
    allowed = [bundle]
    if standing:
        cutoff = env.get('PRICE_STANDING_CUTOFF', '')
        if not (env.get('GITHUB_EVENT_NAME') == 'workflow_run' and bundle == current
                and re.fullmatch('[a-f0-9]{64}', revision) and revision == env['PRICE_STANDING_SHA256']
                and re.fullmatch('[1-9][0-9]{9}', cutoff) and int(expiry) <= int(cutoff)):
            raise SystemExit(64)
        # Reconciliation must never run the fallback publisher.
    elif not re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', revision):
        raise SystemExit(64)
    hook = '/var/www/anytoour/data/www/anytoour.ru/data/monitor-price-hook.php'
    mode = '--reconcile-tv1649' if standing else '--native-receipt'
    guard = ' || '.join(f"""test "$installed_bundle" = '{sha}'""" for sha in allowed)
    return (f"""test "$(date -u +%s)" -lt '{expiry}' && installed_bundle=$(sha256sum {hook} | cut -d' ' -f1) """
            f"&& {{ {guard}; }} && env -u ANYTOUR_MONITOR_COLLECTION_STARTED_AT -u ANYTOUR_MONITOR_COLLECTOR_RUN_ID "
            f"/usr/bin/php {hook} {mode} '{receipt}' '{head}' '{revision}'")

remote = publication()
target = os.environ['DEPLOY_USER'] + '@' + os.environ['DEPLOY_HOST']
temp = os.environ['RUNNER_TEMP']
ssh_options = ['-i', temp + '/channel_key', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
               '-o', 'UserKnownHostsFile=' + temp + '/channel_known_hosts', '-o', 'ConnectTimeout=15',
               '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3']
readback_sha = '81b7973d5d53f31a7c34fcc4105433eff7077082094c0d8bea0a5f54b4428ca1'
output_lines = 0
needs_readback = False
prefix = 'PRICE_AUTHORITY_REQUEST '
with ThreadPoolExecutor(max_workers=len(independent_records)) as pool, subprocess.Popen(
        ['ssh', *ssh_options, target, remote], text=True, stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, bufsize=1) as child:
    window_records = {}
    for line in child.stdout:
        if not line.startswith(prefix):
            output_lines += 1
            if output_lines == 1 and len(line.encode()) <= 1048576:
                needs_readback = needs_original_readback(line)
            print(line, end='', flush=True)
            continue
        try:
            name = line.removeprefix(prefix).strip()
            if name == 'main':
                window_records = dict(zip(independent_records, pool.map(read_record, independent_records)))
            if name == 'handoff':
                # This remains a new conditional read after the other three.
                window_records.clear()
            value = window_records.pop(name) if name in window_records else read_record(name)
            child.stdin.write(json.dumps(value, separators=(',', ':')) + '\n')
            child.stdin.flush()
        except (URLError, OSError, ValueError, KeyError, TypeError, AttributeError):
            print('PRICE_AUTHORITY_RELAY_STOP', flush=True)
            try:
                child.stdin.close()
            except BrokenPipeError:
                pass
            # The server may finish with a receipt larger than the SSH pipe.
            # Drain it before waiting so a refused relay cannot hold the queue.
            for tail_line in child.stdout:
                if not tail_line.startswith(prefix):
                    print(tail_line, end='', flush=True)
            child.wait()
            raise SystemExit(1)
    child.stdin.close()
    status = child.wait()
if status == 2 and output_lines == 1 and needs_readback:
    print('PRICE_TV1582_DIAGNOSTIC_EXIT=' + str(read_original_operation(target, ssh_options, readback_sha)),
          flush=True)
raise SystemExit(status)
