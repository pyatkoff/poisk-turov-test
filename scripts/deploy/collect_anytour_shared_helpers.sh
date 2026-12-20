#!/usr/bin/env bash
# Sourced by the ordinary tour collector on the Actions runner.
deliver_shared_helpers() {
  python3 - "$@" <<'PY' | ssh "${opts[@]}" "$remote" 'python3 -'
import base64, hashlib, os, pathlib, stat, sys
LIMIT = 65536
FIELDS = ('st_dev', 'st_ino', 'st_mode', 'st_nlink', 'st_size',
          'st_mtime_ns', 'st_ctime_ns', 'st_uid', 'st_gid')
ALLOWED = ('v2/data/db-v1.php', 'v2/data/price-segment-v1.php',
           'v2/data/price-confidence-v1.php', 'v2/data/price-intelligence-v1.php',
         'v2/data/hotel-monitor-prices-v1.php', 'v2/data/hotel-monitor-prices-read-v1.php')
paths = tuple(sys.argv[1:])
if paths not in (ALLOWED, ALLOWED[:1]):
    raise SystemExit('shared_helper_source_scope')
payload = []
for relative in paths:
    path = pathlib.Path(relative)
    if path.resolve() != pathlib.Path.cwd() / relative:
        raise SystemExit('shared_helper_source_path')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(fd)
        if not (stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and before.st_uid == os.geteuid() and stat.S_IMODE(before.st_mode) == 0o644
                and 0 < before.st_size <= LIMIT):
            raise SystemExit('shared_helper_source_metadata')
        chunks = []
        while True:
            chunk = os.read(fd, LIMIT + 1)
            if not chunk:
                break
            chunks.append(chunk)
            if sum(map(len, chunks)) > LIMIT:
                raise SystemExit('shared_helper_source_limit')
        body = b''.join(chunks)
        stamp = tuple(getattr(before, key) for key in FIELDS)
        if (tuple(getattr(os.fstat(fd), key) for key in FIELDS) != stamp
                or tuple(getattr(path.lstat(), key) for key in FIELDS) != stamp
                or len(body) != before.st_size):
            raise SystemExit('shared_helper_source_changed')
    finally:
        os.close(fd)
    payload.append((path.name, len(body), hashlib.sha256(body).hexdigest(),
                    base64.b64encode(body).decode('ascii')))
REMOTE = r'''
import base64, ctypes, hashlib, json, os, pathlib, stat, sys
LIMIT = 65536
FIELDS = ('st_dev', 'st_ino', 'st_mode', 'st_nlink', 'st_size',
          'st_mtime_ns', 'st_ctime_ns', 'st_uid', 'st_gid')
NAMES = ('db-v1.php', 'price-segment-v1.php', 'price-confidence-v1.php', 'price-intelligence-v1.php',
         'hotel-monitor-prices-v1.php', 'hotel-monitor-prices-read-v1.php')
LIBC = ctypes.CDLL(None, use_errno=True)
RENAME = getattr(LIBC, 'renameat2', None)
def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)
def stamp(value):
    return tuple(getattr(value, key) for key in FIELDS)
def directory_id(value):
    return (value.st_dev, value.st_ino, value.st_mode, value.st_nlink, value.st_uid, value.st_gid)
def rename_fixed(directory, left, right, flag):
    require(RENAME is not None, 'shared_helper_unsupported_platform')
    RENAME.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    RENAME.restype = ctypes.c_int
    if RENAME(directory, left.encode(), directory, right.encode(), flag) != 0:
        raise OSError(ctypes.get_errno(), 'shared_helper_rename_failed')
def same_renamed(actual, expected):
    return (actual is not None and expected is not None and actual[0] == expected[0]
            and all(actual[1][i] == expected[1][i] for i, key in enumerate(FIELDS)
                    if key != 'st_ctime_ns'))
def read_target(directory, name):
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return None
    try:
        before = os.fstat(fd)
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and before.st_uid == os.geteuid() and stat.S_IMODE(before.st_mode) == 0o644
                and before.st_size <= LIMIT, 'shared_helper_target_metadata')
        chunks = []
        while True:
            chunk = os.read(fd, LIMIT + 1)
            if not chunk:
                break
            chunks.append(chunk)
            require(sum(map(len, chunks)) <= LIMIT, 'shared_helper_target_limit')
        body = b''.join(chunks)
        require(stamp(os.fstat(fd)) == stamp(before)
                and stamp(os.stat(name, dir_fd=directory, follow_symlinks=False)) == stamp(before)
                and len(body) == before.st_size, 'shared_helper_target_changed')
        return body, stamp(before)
    finally:
        os.close(fd)
def restore_displaced(directory, name, displaced, owned):
    # Capture first; no other writer's replacement is overwritten or deleted.
    captured = '.anytour-shared-' + os.urandom(12).hex() + '.capture'
    rename_fixed(directory, name, captured, 1)
    try:
        require(same_renamed(read_target(directory, captured), owned),
                'shared_helper_recovery_conflict')
    except Exception:
        rename_fixed(directory, captured, name, 1)
        raise
    rename_fixed(directory, displaced, name, 1)
    current = read_target(directory, captured)
    require(same_renamed(current, owned), 'shared_helper_recovery_conflict')
    os.unlink(captured, dir_fd=directory)
    os.fsync(directory)
def deliver(payload):
    opened = []
    temporary = None
    temporary_identity = None
    installed = []
    unchanged = []
    try:
        names = tuple(row[0] for row in payload)
        require(names in (NAMES, NAMES[:1]), 'shared_helper_payload_scope')
        require(RENAME is not None, 'shared_helper_unsupported_platform')
        wanted = {}
        for name, size, digest, encoded in payload:
            require(type(size) is int and 0 < size <= LIMIT, 'shared_helper_payload_size')
            body = base64.b64decode(encoded, validate=True)
            require(len(body) == size and hashlib.sha256(body).hexdigest() == digest,
                    'shared_helper_payload_hash')
            wanted[name] = body
        home = pathlib.Path.home()
        require(home.is_absolute() and home.resolve() == home, 'shared_helper_home_path')
        parent = None
        chain = []
        for name in (str(home), 'www', 'anytoour.ru', 'data'):
            fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            opened.append(fd)
            value = os.fstat(fd)
            require(stat.S_ISDIR(value.st_mode) and value.st_uid == os.geteuid()
                    and not (stat.S_IMODE(value.st_mode) & 0o022), 'shared_helper_parent_metadata')
            chain.append((parent, name, directory_id(value)))
            parent = fd
        directory = parent
        def parents_stable():
            for parent_fd, name, expected in chain:
                require(directory_id(os.stat(name, dir_fd=parent_fd, follow_symlinks=False)) == expected,
                        'shared_helper_parent_changed')
        before = {name: read_target(directory, name) for name in names}
        parents_stable()
        require({name: read_target(directory, name) for name in names} == before,
                'shared_helper_inventory_changed')
        # A calculation can verify the PRICE reader but must never switch it.
        reader = 'hotel-monitor-prices-v1.php'
        if reader in names:
            require(before[reader] is not None and before[reader][0] == wanted[reader],
                    'price_reader_release_required')
        after = {}
        for name in names:
            parents_stable()
            require(read_target(directory, name) == before[name], 'shared_helper_before_write_changed')
            if before[name] is not None and before[name][0] == wanted[name]:
                unchanged.append(name)
                after[name] = before[name]
                continue
            candidate = '.anytour-shared-' + os.urandom(12).hex() + '.tmp'
            fd = os.open(candidate, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         0o644, dir_fd=directory)
            temporary = candidate
            created = os.fstat(fd)
            temporary_identity = (created.st_dev, created.st_ino)
            try:
                os.fchmod(fd, 0o644)
                body = wanted[name]
                offset = 0
                while offset < len(body):
                    count = os.write(fd, body[offset:])
                    require(count > 0, 'shared_helper_short_write')
                    offset += count
                os.fsync(fd)
            finally:
                os.close(fd)
            staged = read_target(directory, temporary)
            require(staged is not None and staged[0] == wanted[name], 'shared_helper_stage_hash')
            parents_stable()
            require(read_target(directory, name) == before[name], 'shared_helper_commit_changed')
            if before[name] is None:
                rename_fixed(directory, temporary, name, 1)
                installed.append(name)
                temporary = None
            else:
                rename_fixed(directory, temporary, name, 2)
                installed.append(name)
                try:
                    original = read_target(directory, temporary)
                    original_matches = same_renamed(original, before[name])
                except Exception:
                    original_matches = False
                if not original_matches:
                    restore_displaced(directory, name, temporary, staged)
                    temporary = None
                    raise RuntimeError('shared_helper_exchange_conflict')
            after[name] = read_target(directory, name)
            require(same_renamed(after[name], staged), 'shared_helper_readback_identity')
            if temporary is not None:
                require(read_target(directory, temporary) == original, 'shared_helper_displaced_changed')
                os.unlink(temporary, dir_fd=directory)
                temporary = None
            os.fsync(directory)
        parents_stable()
        require({name: read_target(directory, name) for name in names} == after,
                'shared_helper_final_inventory_changed')
        print('ANYTOUR_SHARED_HELPERS ' + json.dumps(
            {'status': 'delivered', 'unchanged': unchanged, 'written': installed}, sort_keys=True))
    except Exception as error:
        reason = str(error) if isinstance(error, RuntimeError) else 'shared_helper_filesystem_error'
        print('ANYTOUR_SHARED_HELPERS ' + json.dumps(
            {'status': 'failed', 'reason': reason, 'unchanged': unchanged, 'written': installed}, sort_keys=True))
        raise SystemExit(1)
    finally:
        # After exchange this name may hold a displaced foreign file. Never unlink it.
        if temporary is not None:
            try:
                value = os.stat(temporary, dir_fd=opened[-1], follow_symlinks=False)
                if (value.st_dev, value.st_ino) == temporary_identity:
                    os.unlink(temporary, dir_fd=opened[-1])
            except OSError:
                pass
        for fd in reversed(opened):
            os.close(fd)
'''
print(REMOTE)
print('deliver(' + repr(payload) + ')')
PY
}
