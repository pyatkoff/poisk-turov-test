"""Record real timer deliveries locally. Never dispatch or synthesize a Codex run."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import time

from cycle import BUDGET, STALE, Stop, stamp

# UTC anchors of the four existing timers. Reject schedule changes until reviewed.
TIMERS = {
    'development': ('2026-12-11T23:59:00Z', 600),
    'search3': ('2026-12-12T09:44:00Z', 3600),
    'price': ('2026-12-12T00:03:00Z', 3600),
    'audit': ('2026-12-12T00:05:00Z', 86400),
}
DB = Path('/workspace/work/seo-timer/receipts.sqlite3')
# Dispatch may precede the anchor. Never overlap the preceding admission window.
EARLY_SECONDS = 30
# Hourly Price Sync can arrive nearly two minutes early. Reserve at least half the budget.
PRICE_EARLY_SECONDS = 180


def unix(value):
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if dt.tzinfo is None:
        raise Stop('missing UTC offset')
    return dt.timestamp()


def identify(lane, started, upcoming, native, scheduled, now):
    """Resolve scheduler evidence only. Admission still requires the transaction."""
    anchor, period = TIMERS[lane]
    origin = int(unix(anchor))
    seen = unix(started)
    slot = origin + int((seen-origin)//period)*period
    early = min(PRICE_EARLY_SECONDS, BUDGET // 2) if lane == 'price' else EARLY_SECONDS
    if period - early > STALE and slot+period-seen <= early:
        slot += period
    # peek may still report this slot as next while dispatching it.
    if slot < origin or unix(upcoming) not in (slot, slot+period):
        raise Stop('schedule mismatch')
    if not seen <= now < slot+STALE or now-seen >= BUDGET:
        raise Stop('stale or future delivery')
    if bool(native) != bool(scheduled) or (scheduled and unix(scheduled) != slot):
        raise Stop('inconsistent native receipt')
    digest = hashlib.sha256(f'{lane}/{slot}/{seen:.6f}'.encode()).hexdigest()[:32]
    return dict(lane=lane, slot=slot, scheduled_utc=stamp(slot), observed_start=started,
                lag_ms=round((seen-slot)*1000), native_run_id=native or None,
                run=native or 'worker-'+digest, slot_source='native' if native else 'calendar',
                deadline_utc=stamp(int(seen)+BUDGET))


def ledger(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.execute('CREATE TABLE IF NOT EXISTS ticks (lane TEXT, slot INTEGER, run TEXT UNIQUE, '
               'receipt TEXT, PRIMARY KEY(lane,slot))')
    return db


def transact(db, lane, action, run=None, result=None, started=None, upcoming=None,
             native=None, scheduled=None, now=None):
    # Never sleep with a write lock. Revalidate time and ownership after waking.
    if action == 'begin' and now is None and started and upcoming:
        start = time.time()
        target = identify(lane, started, upcoming, native, scheduled, start)['slot']
        if target > start:
            time.sleep(target-start)
    with db:
        db.execute('BEGIN IMMEDIATE')
        now = time.time() if now is None else now
        rows = [json.loads(x[0]) for x in db.execute(
            'SELECT receipt FROM ticks WHERE lane=? ORDER BY slot DESC LIMIT 3', (lane,))]
        last = rows[0] if rows else None
        active = last and last['status'] == 'running'
        if action == 'history':
            period = TIMERS[lane][1]
            return dict(recent=rows, stale=bool(active and now-last['slot'] >= STALE),
                        consecutive=len(rows)==3 and all(r['status'] in ('done','idle')
                        and not r['over_budget'] for r in rows)
                        and all(a['slot']-b['slot']==period for a,b in zip(rows, rows[1:])))
        if action == 'begin':
            if active:
                raise Stop('unresolved previous execution')
            if not started or not upcoming:
                raise Stop('missing scheduler evidence')
            row = identify(lane, started, upcoming, native, scheduled, now)
            if now < row['slot']:
                raise Stop('slot not due')
            if last and last['slot'] >= row['slot']:
                raise Stop('replayed or older slot')
            row.update(status='running', admitted_utc=stamp(int(now)))
            db.execute('INSERT INTO ticks VALUES (?,?,?,?)',
                       (lane, row['slot'], row['run'], json.dumps(row)))
            return row
        if not active or not run or last['run'] != run:
            raise Stop('not local owner')
        elapsed = now-unix(last['observed_start'])
        if action == 'check':
            if not 0 <= elapsed < BUDGET:
                raise Stop('local budget exceeded')
            return last
        if action not in ('done','idle','blocked') or not result or len(result)>240:
            raise Stop('invalid result')
        last.update(status=action, finish_utc=datetime.fromtimestamp(now, timezone.utc).isoformat(),
                    elapsed_ms=round(elapsed*1000), result=result, over_budget=elapsed>=BUDGET)
        db.execute('UPDATE ticks SET receipt=? WHERE lane=? AND slot=?',
                   (json.dumps(last), lane, last['slot']))
        return last


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lane', choices=TIMERS)
    parser.add_argument('action', choices=('begin','history','check','done','idle','blocked'))
    for field in ('started','upcoming','native','scheduled','run','result'):
        parser.add_argument('--'+field)
    args = parser.parse_args()
    try:
        row = transact(ledger(DB), **vars(args))
    except (Stop, ValueError, sqlite3.Error) as exc:
        parser.exit(2, f'STOP: {exc}\n')
    print(json.dumps(row, ensure_ascii=False))


if __name__ == '__main__':
    main()
