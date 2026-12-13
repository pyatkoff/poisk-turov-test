"""One fixed existing preview, with a retained predecessor and atomic exchange."""
import ctypes
import json
import os
from pathlib import Path
import re
import sys
import tempfile

from search3_v17_preview_remote import (DESIGN21_PINS, Preview, Site, digest,
                                        inventory, json_bytes, need, safe_extract)

PROFILE = Preview.DESIGN21
FIRST_RUN = 48902895071
FIRST_DIGEST = '0a88017c4cd2bc091f722f99f8b8f8f3456a3da1f63a8d957342ee4f48d6cd9e'
PAGE = 'poisk-turov/index.php'
ASSETS = {'visual-search/' + name for name in
          ('ui.js', 'ui.css', 'flights.js', 'hotel-details-v1.js', 'offer-list-v1.js')}


def validate(q):
    for k in ('deploy_run', 'previous_run'):
        need(type(q[k]) is int and 0 < q[k] < 10**15, 'bad_run')
    need(q['previous_run'] != q['deploy_run'] and q['attempt'] == 1, 'replay')
    for k in ('target_digest', 'previous_digest', 'archive_sha256'):
        need(re.fullmatch('[a-f0-9]{64}', q[k]), 'bad_digest')
    need(re.fullmatch('[a-f0-9]{40}', q['control']), 'bad_control')
    need(q['target_digest'] != q['previous_digest'], 'no_delta')
    need(q['donor'] == DESIGN21_PINS, 'wrong_donor')
    if q['previous_run'] == FIRST_RUN:
        need(q['previous_digest'] == FIRST_DIGEST, 'wrong_first_version')


def delta(old, new):
    before, after = inventory(old), inventory(new)
    changes = {p for p in before if before[p] != after.get(p)}
    need(before.keys() == after.keys() and len(before) == 42 and
         changes and changes <= ASSETS | {PAGE}, 'unreviewed_delta')
    # Only content versions in the HTML may differ. PHP cannot change.
    html = (old / PAGE).read_bytes()
    for name in ASSETS:
        key = (name + '?v=').encode()
        html = html.replace(key + before[name][:12].encode(), key + after[name][:12].encode())
    need(html == (new / PAGE).read_bytes(), 'page_drift')
    return sorted(changes)


def exchange(a, b):
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    if rename(-100, os.fsencode(a), -100, os.fsencode(b), 2):  # RENAME_EXCHANGE
        err = ctypes.get_errno()
        raise OSError(err, os.strerror(err))


def identity(path):
    stat = path.lstat()
    return dict(device=stat.st_dev, inode=stat.st_ino, digest=digest(json_bytes(inventory(path))))


def read(path):
    need(path.is_file() and not path.is_symlink(), 'missing_record')
    return json.loads(path.read_bytes())


def save(path, data):
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '-', dir=str(path.parent))
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(json_bytes(data))
            f.flush()
            os.fsync(f.fileno())
        os.replace(temporary, path)
        directory = os.open(str(path.parent), os.O_DIRECTORY | os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.lexists(temporary):
            os.unlink(temporary)



class Update(Site):
    def __init__(self, root):
        super().__init__(root, PROFILE)
        self.pending = self.parent / '.search3-design-21-updating'

    def check_previous(self, q):
        validate(q)
        need(not os.path.lexists(self.pending), 'unfinished_update')
        run = q['previous_run']
        receipt = self.receipt({'deploy_run': run})
        need(receipt.is_dir() and not receipt.is_symlink(), 'missing_predecessor')
        request = read(receipt / 'request.json')
        result = read(receipt / 'result.json')
        source = DESIGN21_PINS['source_sha'] if run == FIRST_RUN else request['control']
        need(request['deploy_run'] == run and result['status'] == 'published'
             and result['route'] == PROFILE.route and result['source_sha'] == source, 'wrong_receipt')
        record = self.recorded_activation(request)
        need(record['digest'] == q['previous_digest'], 'wrong_previous_digest')
        before = self.snapshot()
        need(before['target'] == q['previous_digest'] and before['owner'] == dict(
            run=run, status='published', source=source, digest=before['target']), 'wrong_owner_or_files')
        return before

    def owner_record(self, q, status):
        return dict(run=q['deploy_run'], source=q['control'], digest=q['target_digest'], status=status)

    def activate(self, q):
        validate(q)
        archive = Path(q['archive'])
        need(re.fullmatch(r'/tmp/search3-design-21-update\.[A-Za-z0-9_-]+\.tar\.gz', str(archive))
             and archive.is_file() and not archive.is_symlink()
             and digest(archive.read_bytes()) == q['archive_sha256'], 'bad_upload')
        with self.lock():
            need(self.check_previous(q) == q['before'], 'predecessor_changed')
            receipt = self.receipt(q)
            receipt.mkdir(mode=0o700)
            save(receipt / 'request.json', q)
            stage = receipt / 'slot'
            try:
                safe_extract(archive, stage)
            finally:
                archive.unlink()
            slot = stage / 'payload'
            changes = delta(self.target, slot)
            prior, current = identity(self.target), identity(slot)
            need(current['digest'] == q['target_digest'] and prior['digest'] == q['previous_digest'], 'tree_drift')
            save(receipt / 'previous.json', prior)
            save(receipt / 'activation.json', current)
            need(self.check_previous(q) == q['before'], 'changed_during_staging')
            self.pending.mkdir(mode=0o700)
            save(self.pending / 'run.json', q['deploy_run'])
            exchange(self.target, slot)
            save(self.owner, self.owner_record(q, 'activated'))
            need(identity(self.target) == current and identity(slot) == prior and
                 self.protected() == q['before']['protected'], 'activation_readback')
            return {'changed': changes, 'status': 'activated'}

    def finish(self, q, rollback):
        validate(q)
        with self.lock():
            receipt = self.receipt(q)
            need(receipt.is_dir() and not receipt.is_symlink() and
                 read(receipt / 'request.json') == q and not os.path.lexists(receipt / 'result.json'),
                 'unknown_or_finished')
            need(self.pending.is_dir() and not self.pending.is_symlink()
                 and read(self.pending / 'run.json') == q['deploy_run'], 'not_pending')
            slot = receipt / 'slot' / 'payload'
            need(not slot.parent.is_symlink(), 'slot_link')
            old, new = read(receipt / 'previous.json'), read(receipt / 'activation.json')
            need(old['digest'] == q['previous_digest'] and new['digest'] == q['target_digest'], 'receipt_drift')
            owner = read(self.owner)
            active = self.owner_record(q, 'activated')
            pair = identity(self.target), identity(slot)
            if not rollback:
                need(owner == active and pair == (new, old), 'foreign_target_or_owner')
                # A known protection failure is recoverable under this lock.
                # A lost response after publishing must never trigger a second command.
                rollback = self.protected() != q['before']['protected']
            if rollback:
                need(owner in (active, q['before']['owner']), 'foreign_owner')
                if pair == (new, old):
                    exchange(self.target, slot)
                else:
                    need(pair == (old, new), 'foreign_target')
                if owner != q['before']['owner']:
                    save(self.owner, q['before']['owner'])
                need(identity(self.target) == old and read(self.owner) == q['before']['owner'], 'restore_failed')
                result = dict(status='rolled_back', digest=old['digest'],
                              protected_unchanged=self.protected() == q['before']['protected'])
            else:
                save(self.owner, self.owner_record(q, 'published'))
                result = dict(status='published', route=PROFILE.route, source_sha=q['control'],
                              digest=new['digest'], run=q['deploy_run'], predecessor=q['previous_run'])
            save(receipt / 'result.json', result)
            (self.pending / 'run.json').unlink()
            self.pending.rmdir()
            return result


def main():
    need(len(sys.argv) == 3 and len(sys.argv[2]) < 131072, 'usage')
    action, q = sys.argv[1], json.loads(sys.argv[2])
    site = Update(Path.home() / 'www/anytoour.ru')
    if action == 'preflight':
        with site.lock():
            result = site.check_previous(q)
    elif action in ('bind', 'unbind'):
        result = site.binding(q, action == 'unbind')
    elif action == 'upload':
        fd, name = tempfile.mkstemp(prefix='search3-design-21-update.', suffix='.tar.gz', dir='/tmp')
        os.close(fd)
        result = {'archive': name}
    elif action == 'activate':
        result = site.activate(q)
    elif action in ('complete', 'rollback'):
        result = site.finish(q, action == 'rollback')
    else:
        raise ValueError('unknown_action')
    print(json.dumps(result))


if __name__ == '__main__':
    main()
