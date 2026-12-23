"""Single PRICE relay. Called only after the receipt, APP and queue checks."""
import json, os, re, subprocess, sys, time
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
                # Preserve the last permit and every standing FEED55 / Telegram grant.
                # The publisher rejects malformed or duplicate grant lines.
                lines = value['body'].split('\n')
                permit_prefix = 'PRICE_NATIVE_POLICY ' if standing else 'PRICE_NATIVE_WINDOW '
                permit = next((line for line in reversed(lines)
                               if line.startswith(permit_prefix)), '')
                grants = [line for line in lines if line.startswith(('PRICE_NATIVE_FEED55 ', 'PRICE_NATIVE_TELEGRAM '))] if standing else []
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

def minima_command(hook, receipt, head, revision, current, previous, expiry, stage, prepared):
    # No server process can choose its own stage or extend a receipt deadline.
    common = (f"""test "$(date -u +%s)" -lt '{expiry}' && installed_bundle=$(sha256sum {hook} | cut -d' ' -f1) """)
    php = f'env -u ANYTOUR_MONITOR_COLLECTION_STARTED_AT -u ANYTOUR_MONITOR_COLLECTOR_RUN_ID /usr/bin/php {hook}'
    if stage == 'price-minima':
        if prepared:
            raise SystemExit(64)
        # Both reviewed bundles require a snapshot. The writer must still match
        # the exact calculator bundle, even if a deployment happens between jobs.
        return (common + f"""&& {{ test "$installed_bundle" = '{current}' || test "$installed_bundle" = '{previous}'; }} """
                f"&& {php} --prepare-minima '{receipt}' '{head}' '{revision}'")
    if stage != 'collect-production':
        raise SystemExit(64)
    match = re.fullmatch(r'(prior-snapshot[.])?([a-f0-9]{64})', prepared)
    if not match:
        raise SystemExit(64)
    required = previous if match[1] else current
    return (common + f"""&& test "$installed_bundle" = '{required}' """
            f"&& {php} --native-receipt '{receipt}' '{head}' '{revision}' '{match[2]}'")


def checked_minima(line, receipt, head, revision, current, previous):
    def unique(pairs):
        if len(pairs) != len(dict(pairs)):
            raise ValueError('duplicate key')
        return dict(pairs)
    prefix = 'PRICE_MINIMA_READY '
    if not line.startswith(prefix) or len(line) > 2048 or line.count('\n') != 1 or not line.endswith('\n'):
        raise ValueError('missing calculation')
    row = json.loads(line[len(prefix):], object_pairs_hook=unique)
    identity = dict(receipt_sha256=receipt, workflow_sha=head, policy_sha256=revision)
    if not isinstance(row, dict) or row.get('bundle_sha256') not in (current, previous):
        raise ValueError('unbound calculator')
    counts = ('records', 'offers', 'unread', 'calculation_ms')
    if not (set(row) == set(identity) | set(counts) | {'bundle_sha256', 'snapshot_sha256'}
            and all(row[k] == v for k,v in identity.items())
            and all(type(row[k]) is int and row[k] >= 0 for k in counts)
            and row['records'] in (1000, 1043) and row['offers'] + row['unread'] <= row['records']
            and row['unread'] < row['records'] and row['calculation_ms'] < 600000
            and isinstance(row['snapshot_sha256'], str) and re.fullmatch('[a-f0-9]{64}', row['snapshot_sha256'])):
        raise ValueError('unbound calculation')
    return ('prior-snapshot.' if row['bundle_sha256'] == previous else '') + row['snapshot_sha256']


current = 'f8e7dd7b2adc4032e35f5247bddb93fb64642076bab89520567d7d58c6c806eb'
previous = '9215fd2f79643e425e81c5101917c811ba6ee1f5518ede4b970c6dd95cbad8ff'

def publication():
    env = os.environ
    if len(sys.argv) != 4:
        raise SystemExit(64)
    expiry, revision, bundle = sys.argv[1:]
    receipt = env.get('RECEIPT_SHA256', '')
    head = env.get('GITHUB_SHA', '')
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
    elif not re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', revision):
        raise SystemExit(64)
    hook = '/var/www/anytoour/data/www/anytoour.ru/data/monitor-price-hook.php'
    if standing:
        return minima_command(hook, receipt, head, revision, current, previous, expiry,
                              env.get('GITHUB_JOB'), env.get('PRICE_MINIMA_SHA', ''))
    guard = ' || '.join(f"""test "$installed_bundle" = '{sha}'""" for sha in allowed)
    return (f"""test "$(date -u +%s)" -lt '{expiry}' && installed_bundle=$(sha256sum {hook} | cut -d' ' -f1) """
            f"&& {{ {guard}; }} && env -u ANYTOUR_MONITOR_COLLECTION_STARTED_AT -u ANYTOUR_MONITOR_COLLECTOR_RUN_ID "
            f"/usr/bin/php {hook} --native-receipt '{receipt}' '{head}' '{revision}'")

def cycle_metrics(row, digest):
    """Report only receipt-bound measurements. No prior-cycle or MAX post credit."""
    from datetime import datetime
    def require(ok):
        if not ok:
            raise ValueError('inconsistent PRICE evidence')

    def at(value):
        stamp = datetime.fromisoformat(value)
        require(stamp.tzinfo is not None)
        return stamp

    def count(value):
        require(type(value) is int and value >= 0)
        return value

    native = row['native_receipt']
    cycle = row['nightly_cycle']
    key = native['collector_run_id']
    require(re.fullmatch('native-top500:[0-9a-f]{64}', key) and re.fullmatch('[0-9a-f]{64}', digest))
    require(native['receipt_sha256'] == cycle['native_receipt_sha256'] == digest
            and key == cycle['collector_run_id']
            and native['collection_started_at'] == cycle['collection_started_at'])
    finish, start, end = map(at, (native['finished_at'], cycle['started_at'], row['completed_at']))
    require(at(native['collection_started_at']) <= finish <= start <= end)
    wait = (start - finish).total_seconds()
    delivery = row['channel_delivery']
    require(count(delivery['max']['post_writes']) == 0)
    files = ('hotel-posts-telegram.xml', 'hotel-posts-max.xml', 'hotel-posts-all.xml')
    # A batch receipt records the joint verification time, not each file's first read.
    batches = []
    observed = {name: [] for name in ('telegram', *files)}
    for tv, value in delivery.get('telegram', {}).get('verified_at', {}).items():
        require(int(tv) in delivery['telegram']['confirmed'])
        instant = at(value)
        require(start <= instant <= end)
        observed['telegram'].append((instant - finish).total_seconds())
    for batch in delivery.get('xml', {}).get('batches', []):
        require(set(batch['files']) == set(files)
                and all(re.fullmatch('[0-9a-f]{64}', v) for v in batch['files'].values()))
        when = at(batch['at'])
        require(start <= when <= end)
        if batch.get('receipt_sha256') == digest:
            require(set(batch['verified_at']) == set(files))
            for name, value in batch['verified_at'].items():
                instant = at(value)
                require(start <= instant <= when)
                observed[name].append((instant - finish).total_seconds())
        if batch.get('receipt_sha256', digest) == digest:
            batches.append((when - finish).total_seconds())
    reasons = row['deferred_counts'] or {}
    skips = dict(hold=count(row['held_pairs']), no_fresh=count(reasons.get('no_fresh_observation', 0)),
                 expired=0, budget=0)
    if cycle['state'] == 'budget_exhausted':
        skips['budget'] = count(row['remaining_unscanned_pairs'])
    for reason, n in reasons.items():
        if 'expired' in reason:
            skips['expired'] += count(n)
    # TVIDs held by a channel are a separate set, never add them to pair totals.
    expired = set()
    for channel in ('telegram', 'xml'):
        for tv, reason in (delivery.get(channel, {}).get('held') or {}).items():
            if 'expired' in reason:
                expired.add(tv)
    # The checkpoint lookup and replay of the unprepared suffix are distinct calls.
    timings = row['timings_ms']
    if row.get('journal_preparation') == 'miss':
        require('journal_read' in timings)
    parts = [count(timings[k]) for k in ('journal_prepared_read', 'journal_read') if k in timings]
    metrics = dict(cycle=key, receipt=digest, start_s=wait, start_ok=wait < 600,
                   journal_ms=sum(parts) if parts else None,
                   source_records=count(delivery['source_records']), skips=skips,
                   expired_channel_tv=len(expired), xml_batch_last_s=max(batches, default=None),
                   last_verified_s={k: max(v, default=None) for k,v in observed.items()},
                   admitted=None, confirmed=None, fraction=None)
    # Only a complete, separately verified destination ledger can supply this denominator.
    times = dict.fromkeys(('telegram', 'max2', *files))
    ledger = delivery.get('verified_destinations')
    if ledger is not None:
        require(ledger['receipt_sha256'] == digest and ledger['collector_run_id'] == key)
        ids = ledger['admitted']
        require(isinstance(ids, list) and all(type(i) is int and i > 0 for i in ids)
                and len(ids) == len(set(ids)) <= metrics['source_records'])
        admitted = set(ids)
        done = set(admitted)
        require(set(ledger['channels']) == set(times))
        for channel, events in ledger['channels'].items():
            checked = {}
            for event in events:
                tv = event['tv']
                require(type(tv) is int and tv in admitted and tv not in checked
                        and event['terms_verified'] is True and event['destination_verified'] is True
                        and (channel != 'max2' or event['display_verified'] is True))
                stamp = at(event['at'])
                require(start <= stamp <= end)
                checked[tv] = (stamp - finish).total_seconds()
            done.intersection_update(checked)
            if checked and checked.keys() == admitted:
                times[channel] = max(checked.values())
        metrics.update(admitted=len(ids), confirmed=len(done), fraction=len(done)/len(ids) if ids else None)
    metrics['delivery_s'] = times
    metrics['delivery_ok'] = {k: v < 1800 if v is not None else None for k, v in times.items()}
    return metrics


def report_cycle(line):
    # Observability must never change the publisher's status or trigger a retry.
    try:
        metrics = cycle_metrics(json.loads(line.removeprefix('MONITOR_POST_FEED_RESULT=')),
                                os.environ['RECEIPT_SHA256'])
        print('PRICE_SLA_V1 ' + json.dumps(metrics, allow_nan=False, separators=(',', ':')), flush=True)
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as out:
                print('### PRICE · ' + metrics['receipt'][:12], file=out)
                print('| Этап | Секунды | Цель |\n|---|---:|---|', file=out)
                for name, value in {'Старт': metrics['start_s'], **metrics['delivery_s']}.items():
                    target = 600 if name == 'Старт' else 1800
                    result = 'нет данных' if value is None else ('в срок' if value < target else 'просрочено')
                    print(f'| {name} | {value if value is not None else "—"} | {result} |', file=out)
                print('\nПоследняя подтверждённая проверка в секундах от сбора (частичное покрытие)\n',file=out)
                for k,v in metrics['last_verified_s'].items():
                    print(f"- {k} — {v if v is not None else 'нет данных'}",file=out)
                print(f"\nTVID с просрочкой в каналах — {metrics['expired_channel_tv']}",file=out)
                ratio = 'нет данных' if metrics['fraction'] is None else f"{metrics['confirmed']}/{metrics['admitted']}"
                print(f"\nПодтверждено / допущено — {ratio}\n", file=out)
                print(' · '.join(f'{k} {v}' for k, v in metrics['skips'].items()), file=out)
    except Exception:
        print('PRICE_SLA_UNAVAILABLE', file=sys.stderr)


preparing = os.environ.get('GITHUB_JOB') == 'price-minima'
if preparing and not standing:
    # A one-shot permit remains bound to its exact publisher and does not
    # grant authority to build a standalone snapshot.
    raise SystemExit(0)
remote = publication()
target = os.environ['DEPLOY_USER'] + '@' + os.environ['DEPLOY_HOST']
temp = os.environ['RUNNER_TEMP']
ssh_options = ['-i', temp + '/channel_key', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
               '-o', 'UserKnownHostsFile=' + temp + '/channel_known_hosts', '-o', 'ConnectTimeout=15',
               '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3']
readback_sha = '81b7973d5d53f31a7c34fcc4105433eff7077082094c0d8bea0a5f54b4428ca1'
result_line = None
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
            if preparing:
                result_line = line
                continue
            if output_lines == 1 and len(line.encode()) <= 1048576:
                if line.startswith("MONITOR_POST_FEED_RESULT="):
                    result_line = line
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
if preparing:
    try:
        if status != 0 or output_lines != 1:
            raise ValueError('no unique successful result')
        snapshot = checked_minima(result_line, os.environ['RECEIPT_SHA256'], os.environ['GITHUB_SHA'],
                                  sys.argv[2], current, previous)
        if int(time.time()) >= int(sys.argv[1]):
            raise ValueError('admission expired during calculation')
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
            print('snapshot=' + snapshot, file=out)
        print(result_line, end='', flush=True)
    except (ValueError, KeyError, TypeError):
        raise SystemExit('PRICE_MINIMA_UNVERIFIED')
    raise SystemExit(0)
if output_lines == 1 and result_line is not None:
    report_cycle(result_line)
    # Pass a terminal identity, never a publisher permission, to the reader.
    if status == 0 and standing and os.environ.get('GITHUB_JOB') == 'collect-production':
        row = json.loads(result_line.split('=', 1)[1])
        cycle = row.get('nightly_cycle') or {}
        # The writer was pinned by minima_command to exactly this snapshot's publisher.
        verified_bundle = previous if os.environ['PRICE_MINIMA_SHA'].startswith('prior-snapshot.') else current
        if (row.get('ok') is True and cycle.get('separate_verification') is True
                and cycle.get('verify_bundle') == verified_bundle
                and cycle.get('state') in ('completed', 'budget_exhausted')
                and cycle.get('native_receipt_sha256') == os.environ['RECEIPT_SHA256']
                and (row.get('native_receipt') or {}).get('receipt_sha256') == os.environ['RECEIPT_SHA256']
                and re.fullmatch('[a-f0-9]{64}', os.environ['RECEIPT_SHA256'])):
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
                print('verify_receipt=' + os.environ['RECEIPT_SHA256'], file=out)
                print('verify_bundle=' + verified_bundle, file=out)
if status == 2 and output_lines == 1 and needs_readback:
    print('PRICE_TV1582_DIAGNOSTIC_EXIT=' + str(read_original_operation(target, ssh_options, readback_sha)),
          flush=True)
raise SystemExit(status)
