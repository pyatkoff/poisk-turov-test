"""Cross-workspace admission for private SEO work. No scheduler or supplier client."""
import argparse
import base64
import hashlib
import json
import re
import subprocess
import time
from datetime import datetime, timezone

REPO = 'pyatkoff/poisk-turov-test'
STATE = 'seo-ops/private-cycle-state-v1'
LANES = ('development', 'search3', 'price', 'audit')
BUDGET = 360
STALE = 540


class Stop(Exception):
    pass


def api(path, body=None):
    cmd = ['gh', 'api', f'repos/{REPO}/{path}']
    if body is not None:
        cmd.extend(['--method', 'PUT', '--input', '-'])
    result = subprocess.run(cmd, input=json.dumps(body) if body else None, text=True,
                            timeout=25, capture_output=True)
    if result.returncode:
        # Even a timeout can follow a committed write. Never replay a claim.
        raise Stop('unknown: check state before continuing')
    return json.loads(result.stdout)


class Ledger:
    def __init__(self, lane):
        if lane not in LANES:
            raise Stop('invalid lane')
        self.lane = lane
        self.path = f'contents/seo-state/{lane}.json'

    def read(self):
        blob = api(self.path + '?ref=' + STATE)
        doc = json.loads(base64.b64decode(blob['content']))
        if doc['version'] != 1 or doc['lane'] != self.lane:
            raise Stop('invalid state')
        return blob['sha'], doc

    def write(self, sha, doc):
        payload = json.dumps(doc, ensure_ascii=False, sort_keys=True, indent=2) + '\n'
        result = api(self.path, {'branch': STATE, 'sha': sha,
                     'message': f"SEO {self.lane} {doc['last']['status']} [skip ci]",
                     'content': base64.b64encode(payload.encode()).decode()})
        if self.read() != (result['content']['sha'], doc):
            raise Stop('unknown: state changed, no dispatch')


def stamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat(timespec='seconds')


def advance(store, action, run, task, slot, result='', now=None):
    now = int(time.time()) if now is None else now
    sha, doc = store.read()
    last = doc['last']
    active = last and last['status'] == 'running'
    if action == 'status':
        return dict(last=last, stale=bool(active and now-last['started'] >= STALE))
    if not re.fullmatch(r'[A-Za-z0-9_:.\-]{1,140}', run) or not re.fullmatch(
            r'[A-Za-z0-9_:.\-]{1,180}', task):
        raise Stop('invalid id')
    key = hashlib.sha256(f'{store.lane}/{task}'.encode()).hexdigest()
    if action == 'claim':
        if active:
            raise Stop('stale: reconcile original run' if now-last['started'] >= STALE else 'busy')
        if key in doc['seen'] or (last and (last['slot'] >= slot or last['run'] == run)):
            raise Stop('duplicate or blocked')
        if not 0 <= now-slot < STALE:
            raise Stop('not a current scheduler slot')
        doc['last'] = dict(status='running', run=run, task=task, slot=slot, started=now,
                           start_utc=stamp(now), lag_s=now-slot, deadline_utc=stamp(now+BUDGET))
    else:
        if not active or (last['run'], last['task'], last['slot']) != (run, task, slot):
            raise Stop('not owner')
        if action == 'check':
            if now-last['started'] >= BUDGET:
                raise Stop('budget exceeded')
            return last
        if action not in ('done', 'blocked', 'reconciled') or not 1 <= len(result) <= 240:
            raise Stop('need terminal result')
        if action == 'reconciled' and now-last['started'] < STALE:
            raise Stop('not stale')
        # Reconciliation records a terminal original run only. Same key stays consumed.
        last.update(status=action, finish_utc=stamp(now), elapsed_s=now-last['started'],
                    over_budget=now-last['started'] >= BUDGET, result=result)
        doc['seen'].append(key)
        # Git history keeps all receipts. Recent key cache stays bounded below 1 MiB.
        doc['seen'] = doc['seen'][-4096:]
    store.write(sha, doc)
    return doc['last']


def preflight(store):
    """Report inputs for triage. No automatic dispatch or admission on a partial read."""
    head = api('commits/main')['sha']
    refs = api('git/matching-refs/heads/seo-geo/')
    active = api('actions/runs?status=in_progress&per_page=100')
    if active['total_count'] > len(active['workflow_runs']):
        raise Stop('incomplete active jobs')
    pulls = subprocess.run(
        ['gh', 'pr', 'list', '-R', REPO, '--limit', '100', '--search', 'head:seo-geo/',
         '--json', 'number,headRefName,headRefOid,statusCheckRollup,files'],
        capture_output=True, text=True, timeout=30, check=True)
    prs = json.loads(pulls.stdout)
    if len(prs) >= 100:
        raise Stop('incomplete PR inventory')
    return {
        'main': head,
        'state': advance(store, 'status', '', '', 0),
        'branches': {item['ref']: item['object']['sha'] for item in refs},
        'active': [(r['id'], r['name'], r['head_branch']) for r in active['workflow_runs']],
        'pulls': [{'number': p['number'], 'branch': p['headRefName'], 'head': p['headRefOid'],
                   'paths': [f['path'] for f in p['files']],
                   'checks': [c.get('conclusion') or c.get('state') or c.get('status')
                              for c in p['statusCheckRollup']]} for p in prs],
        'journal_updated': {number: api(f'issues/{number}')['updated_at'] for number in (4709, 1720)},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lane', choices=LANES)
    parser.add_argument('action', choices=('preflight', 'status', 'claim', 'check', 'done', 'blocked', 'reconciled'))
    parser.add_argument('--run', default='')
    parser.add_argument('--task', default='')
    parser.add_argument('--slot', type=int, default=0, help='scheduled UTC Unix seconds')
    parser.add_argument('--result', default='')
    args = parser.parse_args()
    try:
        store = Ledger(args.lane)
        if args.action == 'preflight':
            row = preflight(store)
        else:
            row = advance(store, args.action, args.run, args.task, args.slot, args.result)
    except (Stop, subprocess.TimeoutExpired) as exc:
        parser.exit(2, f'STOP: {exc}\n')
    print(json.dumps(row, ensure_ascii=False))


if __name__ == '__main__':
    main()
