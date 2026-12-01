#!/usr/bin/python3 -I
"""Stage exact PRICE bundles and start the admitted generation. Linux only.

The isolated release installer owns STORE and releases/ under root-owned /var/lib.
The APP deployment gate owns the read-only active.sha256 after signature/schema
admission and updates it under its existing FD9. Stage never activates a bundle.
The collector runs start as its ordinary service account without holding FD9.
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

STORE = Path("/var/lib/anytour-price-publisher")
DIGEST = re.compile(r"[0-9a-f]{64}")
CHUNK = 128 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def store_owner(store, anchor=Path("/"), anchor_uid=0):
    require(store != anchor and store.is_relative_to(anchor) and anchor.is_absolute(),
            "invalid store root")
    # Resolve trust from a fixed, protected parent. The ordinary collector and
    # unrelated local accounts must not be able to substitute the store.
    for directory in store.parents:
        metadata = directory.lstat()
        require(stat.S_ISDIR(metadata.st_mode) and metadata.st_uid == anchor_uid
                and not metadata.st_mode & 0o022, "untrusted directory: " + str(directory))
        if directory == anchor:
            break
    metadata = store.lstat()
    require(stat.S_ISDIR(metadata.st_mode) and not metadata.st_mode & 0o022,
            "untrusted directory: " + str(store))
    owner = metadata.st_uid
    metadata = (store / "releases").lstat()
    require(stat.S_ISDIR(metadata.st_mode) and metadata.st_uid == owner
            and not metadata.st_mode & 0o022, "untrusted releases directory")
    return owner


def trusted_file(path, owner):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    f = os.fdopen(fd, "rb")
    metadata = os.fstat(fd)
    if not (stat.S_ISREG(metadata.st_mode) and metadata.st_uid == owner
            and not metadata.st_mode & 0o222):
        f.close()
        raise ValueError("untrusted release file: " + str(path))
    return f


def verified_package(store, digest, owner):
    require(DIGEST.fullmatch(digest), "invalid publisher digest")
    path = store / "releases" / (digest + ".php")
    with trusted_file(path, owner) as source:
        checksum = hashlib.sha256()
        for chunk in iter(lambda: source.read(CHUNK), b""):
            checksum.update(chunk)
    require(checksum.hexdigest() == digest, "stored publisher differs")
    return path


def sync_directory(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def stage(store, digest, source, anchor=Path("/"), anchor_uid=0):
    require(DIGEST.fullmatch(digest), "invalid publisher digest")
    owner = store_owner(store, anchor, anchor_uid)
    require(os.geteuid() in {0, owner}, "release installer required")
    directory = store / "releases"
    fd, temporary = tempfile.mkstemp(dir=directory, prefix=".upload-")
    try:
        with os.fdopen(fd, "wb") as output:
            checksum = hashlib.sha256()
            for chunk in iter(lambda: source.read(CHUNK), b""):
                output.write(chunk)
                checksum.update(chunk)
            require(output.tell() > 0 and checksum.hexdigest() == digest, "staged publisher differs")
            output.flush()
            if os.geteuid() != owner:
                os.fchown(fd, owner, -1)
            os.fchmod(fd, 0o444)
            os.fsync(fd)
        try:
            os.link(temporary, directory / (digest + ".php"))
        except FileExistsError:
            pass  # Concurrent or repeated stage: validate the incumbent and never overwrite it.
        sync_directory(directory)
        return verified_package(store, digest, owner)
    finally:
        os.unlink(temporary)


def selected_package(store, anchor=Path("/"), anchor_uid=0):
    owner = store_owner(store, anchor, anchor_uid)
    with trusted_file(store / "active.sha256", owner) as selection:
        raw = selection.read(66)
    require(re.fullmatch(b"[a-f0-9]{64}\n", raw), "invalid active publisher selection")
    return verified_package(store, raw[:64].decode("ascii"), owner)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(required=True, dest="action")
    actions.add_parser("stage").add_argument("sha256")
    actions.add_parser("start")
    args = parser.parse_args()
    if args.action == "stage":
        print(stage(STORE, args.sha256, sys.stdin.buffer))
    else:
        require(os.getuid() == os.geteuid() != 0, "ordinary collector account required")
        require(os.geteuid() != store_owner(STORE), "publisher installer cannot execute the collector")
        package = selected_package(STORE)
        # Immutable path survives a subsequent release selection or rollback. The
        # existing monitor acquires and rechecks its own journal lock inside PHP.
        os.execv("/usr/bin/php", ["php", str(package), "--nightly"])


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        raise SystemExit(str(error))
