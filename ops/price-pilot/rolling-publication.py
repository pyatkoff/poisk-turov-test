#!/usr/bin/env python3
"""Read verified PRICE snapshots over the existing SSH key and publish changed dates."""
import argparse
import datetime as dt
import fcntl
import json
import os
import pathlib
import pwd
import re
import resource
import stat
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from threading import Thread

UTC = dt.timezone.utc
PACKAGE = pathlib.Path(__file__).resolve().parent
VPS = "45.67.128.147"
DIGEST = re.compile(r"[0-9a-f]{64}")
MAX_ARCHIVE = 256 * 1024 * 1024
DIAGNOSTIC_PREFIX = "PRICE_ROLLING_DIAG "


@contextmanager
def phase(enabled, day, dataset, name, **counts):
    if not enabled:
        yield
        return
    started = time.monotonic()

    def emit(event):
        record = {"date": day, "dataset": dataset, "phase": name, "event": event,
                  "elapsed_ms": round((time.monotonic() - started) * 1000, 3), **counts}
        print(DIAGNOSTIC_PREFIX + json.dumps(record, separators=(",", ":")), file=sys.stderr, flush=True)

    emit("start")
    try:
        yield
    except subprocess.TimeoutExpired:
        emit("timeout")
        raise
    except Exception:
        emit("error")
        raise
    emit("finish")


def run_php(command, diagnostics, timeout=240):
    if not diagnostics:
        return subprocess.run(command, check=True, text=True, capture_output=True, timeout=timeout)

    # Keep stdout separate and forward phase records as PHP emits them. A timeout
    # in the child or its caller must not discard a preceding phase boundary.
    with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as stdout:
        with subprocess.Popen(command, stdout=stdout, stderr=subprocess.PIPE, text=True, encoding="utf-8") as child:
            failures = []

            def read_stderr():
                for line in child.stderr:
                    if line.startswith(DIAGNOSTIC_PREFIX):
                        print(line, end="", file=sys.stderr, flush=True)
                    elif re.fullmatch(r"PRICE_ROLLING_APPLY_FAILED [A-Z0-9_]+\n", line):
                        failures[:] = [line]

            reader = Thread(target=read_stderr, daemon=True)
            reader.start()
            try:
                status = child.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
                raise
            finally:
                reader.join()
            stdout.seek(0)
            result = subprocess.CompletedProcess(command, status, stdout.read(), "".join(failures))
            result.check_returncode()
            return result


def private_file(path):
    mode = path.lstat()
    return (stat.S_ISREG(mode.st_mode) and mode.st_uid == os.getuid()
            and stat.S_IMODE(mode.st_mode) == 0o600)


def safe_json(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as stream:
        temporary = pathlib.Path(stream.name)
        try:
            json.dump(value, stream, separators=(",", ":"), sort_keys=True)
            stream.flush()
            os.fsync(stream.fileno())
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def digest_stats(dataset):
    digest = dataset["sha256"]
    groups, observations = dataset["groups"], dataset["observations"]
    if (not isinstance(digest, str) or not DIGEST.fullmatch(digest)
            or type(groups) is not int or type(observations) is not int
            or not 0 <= groups <= observations):
        raise RuntimeError("Unexpected aggregate digest")
    return {"sha256": digest, "groups": groups, "observations": observations}


def snapshot_identity(manifest):
    return {name: digest_stats(data) for name, data in
            (("exact", manifest), ("coarse", manifest["coarse"]))}


def read_manifest(wire, day):
    if not 0 < len(wire) <= 16384:
        raise RuntimeError("Unexpected PRICE manifest size")
    data = json.loads(wire)
    if data.get("contract") != 1 or data.get("date") != day or data.get("source", {}).get("date") != day:
        raise RuntimeError("Unexpected PRICE manifest contract")
    generated = dt.datetime.fromisoformat(data["generated_at"])
    if generated.tzinfo is None:
        raise RuntimeError("Manifest requires an absolute generation time")
    snapshot_identity(data)
    return data


def limit_output(size):
    def restrict():
        resource.setrlimit(resource.RLIMIT_FSIZE, (size, size))
    return restrict


class Transfer:
    def __init__(self, key, hosts, diagnostics=False):
        self.diagnostics = diagnostics
        self.ssh = [
            "ssh", "-4", "-n", "-T", "-F", "/dev/null", "-i", str(key),
            "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "ConnectTimeout=8",
            "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2",
            "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "StrictHostKeyChecking=yes",
            "-o", f"UserKnownHostsFile={hosts}", "-o", "GlobalKnownHostsFile=/dev/null",
            f"fastuser@{VPS}",
        ]

    def manifest(self, day):
        with phase(self.diagnostics, day, "both", "fetch_manifest"):
            wire = subprocess.run(
                self.ssh + [f"manifest {day}"], capture_output=True, check=True, timeout=18
            ).stdout
            return read_manifest(wire, day)

    def archive(self, day, dataset, target):
        digest, size = dataset["sha256"], dataset["bytes"]
        if not DIGEST.fullmatch(digest) or type(size) is not int or not 0 < size <= MAX_ARCHIVE:
            raise RuntimeError("Unexpected aggregate archive size")
        with target.open("xb") as file:
            subprocess.run(self.ssh + [f"snapshot {day} {digest}"], stdout=file,
                           check=True, timeout=100, preexec_fn=limit_output(size))
        if target.stat().st_size != size:
            raise RuntimeError("Incomplete PRICE archive")


def compare_reference(config, day, manifest):
    data = subprocess.run(
        ["php", str(PACKAGE / "rolling-digest.php"), str(config), day],
        check=True, capture_output=True, timeout=35,
    ).stdout
    reference = json.loads(data)
    if reference.get("date") != day or snapshot_identity(reference) != snapshot_identity(manifest):
        raise RuntimeError(f"PRICE aggregates differ for {day}")


def run_transfer(transfer, config, directory, manifest, mode, diagnostics=False):
    day = manifest["date"]
    targets = {name: directory / f"{name}.jsonl.gz" for name in ("exact", "coarse")}
    for kind, dataset in (("exact", manifest), ("coarse", manifest["coarse"])):
        with phase(diagnostics, day, kind, "fetch_packed_snapshot",
                   candidate_groups=dataset["groups"], archive_bytes=dataset["bytes"]):
            transfer.archive(day, dataset, targets[kind])
    manifest_file = directory / "manifest.json"
    with phase(diagnostics, day, "both", "pack_local_manifest"):
        safe_json(manifest_file, manifest)
    command = ["php", str(PACKAGE / "apply-rolling-result.php"), str(config), str(manifest_file),
               str(targets["exact"]), str(targets["coarse"]), mode]
    if diagnostics:
        command.append("--diagnostics")
    with phase(diagnostics, day, "both", "php_" + mode.removeprefix("--")):
        result = run_php(command, diagnostics)
    prefix = "PRICE_ROLLING_APPLIED " if mode == "--apply" else "PRICE_ROLLING_REHEARSED "
    if not result.stdout.startswith(prefix):
        raise RuntimeError("PRICE publication receipt is absent")
    receipt = json.loads(result.stdout.removeprefix(prefix))
    if receipt.get("date") != manifest["date"] or receipt.get("source") != manifest["source"]:
        raise RuntimeError("PRICE publication receipt does not match the snapshot")
    print(result.stdout.strip(), flush=True)
    return receipt


def resolve_window(today, day):
    if day:
        target = dt.date.fromisoformat(day)
        if str(target) != day or not today - dt.timedelta(days=30) <= target <= today:
            raise RuntimeError("Requested day is outside the PRICE window")
        return [day]
    return [str(today - dt.timedelta(days=offset)) for offset in range(30, -1, -1)]


def fresh_today(manifest, now):
    generated = dt.datetime.fromisoformat(manifest["generated_at"])
    if not dt.timedelta() <= now - generated < dt.timedelta(hours=2):
        raise RuntimeError("Today's PRICE candidate is stale")


def retained_baseline(path, today, current, transfer, config, directory):
    if not private_file(path):
        raise RuntimeError("Unexpected PRICE baseline file permissions")
    with path.open("rb") as stream:
        baseline = read_manifest(stream.read(16385), today)
    if dt.datetime.fromisoformat(baseline["generated_at"]) > dt.datetime.fromisoformat(current["generated_at"]):
        raise RuntimeError("PRICE baseline is newer than the current manifest")
    for source in (baseline["source"], current["source"]):
        upper_id, observations = source["upper_id"], source["observations"]
        if (not isinstance(upper_id, str) or not re.fullmatch(r"0|[1-9][0-9]{0,17}", upper_id)
                or type(observations) is not int or observations < 0):
            raise RuntimeError("Unexpected PRICE source watermark")
    if (int(baseline["source"]["upper_id"]) > int(current["source"]["upper_id"])
            or baseline["source"]["observations"] > current["source"]["observations"]):
        raise RuntimeError("PRICE baseline exceeds the current source watermark")

    with tempfile.TemporaryDirectory(prefix="baseline-", dir=directory) as baseline_dir:
        receipt = run_transfer(transfer, config, pathlib.Path(baseline_dir), baseline, "--rehearse")
    expected = {kind: {"old_only": 0, "changed": 0} for kind in ("exact", "coarse")}
    if receipt.get("datasets") != expected:
        raise RuntimeError("PRICE baseline differs from production")
    with tempfile.TemporaryDirectory(prefix="current-", dir=directory) as current_dir:
        receipt = run_transfer(transfer, config, pathlib.Path(current_dir), current, "--rehearse")
    datasets = receipt.get("datasets", {})
    if any(datasets.get(kind, {}).get("old_only") != 0 for kind in expected):
        raise RuntimeError("PRICE current rehearsal did not preserve history")
    return baseline


def verify_active(state, journal, config):
    marker = state / "active-release"
    pending = state / "publication-pending"
    if os.path.lexists(pending):
        raise RuntimeError("An uncertain PRICE publication requires reconciliation")
    if not marker.is_file() or not journal.is_file() or not private_file(marker) or not private_file(journal):
        raise RuntimeError("The active PRICE state is unavailable")
    release = marker.read_text().strip()
    if not re.fullmatch(r"[0-9a-f]{40}", release):
        raise RuntimeError("Unrecognized active PRICE release")
    now = dt.datetime.now(UTC)
    dates = resolve_window(now.date(), None)
    record = json.loads(journal.read_text())
    results = record.get("dates")
    if record.get("version") != 1 or not isinstance(results, dict) or set(results) != set(dates):
        raise RuntimeError("The published PRICE journal does not cover the current 31 dates")
    for day in dates:
        digest_stats(results[day]["exact"])
        digest_stats(results[day]["coarse"])
    today = dates[-1]
    signature = results[today]
    compare_reference(config, today, {"date": today, **signature["exact"], "coarse": signature["coarse"]})
    if dt.datetime.now(UTC).date() != now.date():
        raise RuntimeError("PRICE window changed during readback")
    print(f"PRICE_RUNTIME_REFERENCE_OK release={release} dates=31 checked={today}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("rehearse", "verify-baseline", "initialize", "apply", "verify-active"))
    parser.add_argument("--day")
    parser.add_argument("--baseline-manifest", type=pathlib.Path)
    parser.add_argument("--resume-initialize", action="store_true")
    parser.add_argument("--diagnostics", action="store_true",
                        help="report dated phase timings on stderr for rehearsal or apply")
    args = parser.parse_args()
    if args.diagnostics and args.mode not in ("rehearse", "apply"):
        parser.error("--diagnostics requires rehearsal or apply")
    if bool(args.day) != (args.mode == "rehearse"):
        parser.error("--day is required for rehearsal only")
    if args.baseline_manifest and args.mode not in ("verify-baseline", "initialize"):
        parser.error("--baseline-manifest is only supported by verify-baseline and initialize")
    if args.mode == "verify-baseline" and not args.baseline_manifest:
        parser.error("verify-baseline requires --baseline-manifest")
    if args.resume_initialize and (args.mode != "initialize" or not args.baseline_manifest):
        parser.error("--resume-initialize requires initialization from a retained baseline")
    started = time.monotonic()
    os.umask(0o077)
    account = pwd.getpwuid(os.getuid())
    home = pathlib.Path(account.pw_dir).resolve()
    if account.pw_name != "anytoour" or home != pathlib.Path.home().resolve():
        raise RuntimeError("Unexpected production account")
    config = home / "www/anytoour.ru/data/db-v1.php"
    state = home / ".anytour-price-result"
    identity = state / "return_ed25519"
    if state.is_symlink() or state.stat().st_uid != os.getuid() or not private_file(identity):
        raise RuntimeError("The existing PRICE reader identity is unavailable")
    host_key = (PACKAGE / "return-vps-host-key.pub").read_text().strip()
    if not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/=]+", host_key):
        raise RuntimeError("Invalid VPS host key")
    journal = state / "publication.json"
    lock = state / "publication.lock"
    if lock.is_symlink() or journal.is_symlink():
        raise RuntimeError("Unexpected PRICE publication state")
    with lock.open("r" if args.mode == "verify-active" else "a") as lock_handle:
        fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if journal.exists() and not private_file(journal):
            raise RuntimeError("Unexpected PRICE publication journal permissions")
        if args.mode == "verify-active":
            verify_active(state, journal, config)
            return
        with tempfile.TemporaryDirectory(prefix="price-transfer-", dir=state) as temp:
            directory = pathlib.Path(temp)
            hosts = directory / "known_hosts"
            hosts.write_text(f"{VPS} {host_key}\n")
            transfer = Transfer(identity, hosts, args.diagnostics)
            now = dt.datetime.now(UTC)
            dates = resolve_window(now.date(), args.day)
            try:
                manifests = {day: transfer.manifest(day) for day in dates}
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
                if args.mode != "apply":
                    raise
                # The dispatcher may clear its marker on this acknowledgement.
                # All manifest reads finish before the first publication write.
                reason = f"exit={error.returncode}" if isinstance(error, subprocess.CalledProcessError) else "timeout"
                print(f"PRICE_PUBLICATION_MANIFEST_READ_FAILED {reason}", file=sys.stderr, flush=True)
                raise SystemExit(76) from None
            if str(now.date()) in manifests:
                fresh_today(manifests[str(now.date())], dt.datetime.now(UTC))
            if args.mode == "rehearse":
                run_transfer(transfer, config, directory, manifests[dates[0]], "--rehearse", args.diagnostics)
                return
            if args.mode in ("verify-baseline", "initialize"):
                if args.mode == "initialize" and journal.exists() and not args.resume_initialize:
                    raise RuntimeError("An existing PRICE journal requires reconciliation")
                if args.baseline_manifest:
                    today = str(now.date())
                    manifests[today] = retained_baseline(
                        args.baseline_manifest, today, manifests[today], transfer, config, directory,
                    )
                for day in dates:
                    compare_reference(config, day, manifests[day])
                if dt.datetime.now(UTC).date() != now.date():
                    raise RuntimeError("PRICE window changed during initialization")
                if args.mode == "verify-baseline":
                    print(f"PRICE_PUBLICATION_BASELINE_VERIFIED dates={len(dates)}", flush=True)
                    return
                results = {day: snapshot_identity(manifests[day]) for day in dates}
                baseline = {"version": 1, "dates": results}
                if journal.exists():
                    if json.loads(journal.read_text()) != baseline:
                        raise RuntimeError("The existing PRICE journal differs from the verified baseline")
                else:
                    safe_json(journal, baseline)
                print(f"PRICE_PUBLICATION_INITIALIZED dates={len(results)}", flush=True)
                return
            if not journal.exists():
                raise RuntimeError("PRICE publication has not passed production parity")
            record = json.loads(journal.read_text())
            if record.get("version") != 1 or not isinstance(record.get("dates"), dict):
                raise RuntimeError("Unrecognized PRICE publication journal")
            results = record["dates"]
            applied = 0
            for day in dates:
                manifest = manifests[day]
                signature = snapshot_identity(manifest)
                if results.get(day) == signature:
                    continue
                with tempfile.TemporaryDirectory(prefix="day-", dir=directory) as subdirectory:
                    run_transfer(transfer, config, pathlib.Path(subdirectory), manifest, "--apply", args.diagnostics)
                results[day] = signature
                safe_json(journal, record)
                applied += 1
            record["dates"] = {day: results[day] for day in dates}
            safe_json(journal, record)
            print(f"PRICE_PUBLICATION_OK days={len(dates)} changed={applied} elapsed_seconds={time.monotonic()-started:.1f}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        # Reuse the checked PHP failure token without printing SQL, paths or keys.
        detail = error.stderr or ""
        if isinstance(detail, bytes):
            detail = detail.decode(errors="replace")
        code = re.search(r"PRICE_ROLLING_APPLY_FAILED [A-Z0-9_]+", detail)
        raise SystemExit(code[0] if code else f"PRICE publication dependency failed (exit {error.returncode})")
    except (BlockingIOError, RuntimeError, subprocess.TimeoutExpired) as error:
        raise SystemExit(str(error))
