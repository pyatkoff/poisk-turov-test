"""Read-only PRICE publishing surface check. Candidate Git objects are data.

Run this script and select the trusted bundle SHA-256 from the independently
reviewed PRICE revision, never from a MAX candidate. A matching surface is
not write admission. The production hook still checks installed bytes, state,
schema, mutex, receipts and pending operations.
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess
from pathlib import Path

SHA = re.compile(r"[0-9a-f]{40}\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")
PATH = re.compile(r"(?:services|integrations)/[A-Za-z0-9_]+\.php|migrations/[A-Za-z0-9_]+\.sql")
EDITOR = "tools/direct_demand/operations/update-commercial-price-20261104-remaining1.php"


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def git(repo, *args):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(repo), *args],
        stderr=subprocess.PIPE,
    )


def unique(pairs):
    out = {}
    for key, value in pairs:
        need(key not in out, "duplicate manifest key")
        out[key] = value
    return out


def validate_pins(pins):
    need(isinstance(pins, dict) and len(pins) == 23 and all(
        PATH.fullmatch(p) and isinstance(h, str) and SHA.fullmatch(h)
        for p, h in pins.items()), "invalid 23-file publishing surface")
    return pins


def bundle_manifest(bundle, digest):
    need(DIGEST.fullmatch(digest) is not None, "invalid trusted bundle digest")
    raw = bundle.read_bytes()
    need(hashlib.sha256(raw).hexdigest() == digest, "PRICE bundle digest mismatch")
    pins = re.findall(rb"^const HOOK_RUNTIME_PINS_B64=\"([A-Za-z0-9+/=]+)\";$", raw, re.M)
    base = re.findall(rb"^const HOOK_ACCEPTED_BASE=\"([0-9a-f]{40})\";$", raw, re.M)
    need(len(pins) == len(base) == 1, "invalid runtime pin manifest")
    return validate_pins(json.loads(base64.b64decode(pins[0], validate=True),
                                    object_pairs_hook=unique)), base[0].decode()


def exact_commit(repo, candidate):
    need(SHA.fullmatch(candidate) is not None, "exact candidate SHA required")
    need(git(repo, "rev-parse", "--verify", candidate + "^{commit}").decode().strip()
         == candidate, "candidate identity mismatch")


def compare_surface(repo, candidate, pins):
    exact_commit(repo, candidate)
    validate_pins(pins)
    entries = {}
    for row in git(repo, "ls-tree", "-r", "-z", candidate, "--", *pins).split(b"\0"):
        if not row:
            continue
        header, name = row.split(b"\t", 1)
        mode, kind, oid = header.decode().split()
        path = name.decode()
        need(path in pins and path not in entries, "ambiguous candidate tree")
        entries[path] = oid if mode in ("100644", "100755") and kind == "blob" else None
    return [{"path": p, "expected": expected, "actual": entries.get(p)}
            for p, expected in pins.items() if entries.get(p) != expected]


def verify(repo, candidate, bundle, digest):
    pins, base = bundle_manifest(bundle, digest)
    exact_commit(repo, candidate)
    # A shallow or incomplete graph must fail closed, not certify ancestry.
    git(repo, "merge-base", "--is-ancestor", base, candidate)
    mismatches = compare_surface(repo, candidate, pins)
    return dict(candidate_sha=candidate, bundle_sha256=digest, accepted_base=base,
                ancestry_checked=True, checked=23, mismatches=mismatches,
                compatible=not mismatches, write_admission=False)


def historical_pins(repo, source):
    # This is the archived builder's extraction rule. Only use independently
    # recorded exact PRICE source commits, not the candidate's editor.
    exact_commit(repo, source)
    source_text = git(repo, "show", source + ":" + EDITOR).decode()
    text = source_text.split("$accepted=[", 1)[1].split("foreach($accepted as", 1)[0]
    return validate_pins(dict(re.findall(
        r"""["']([^"']+\.php|migrations/[^"']+\.sql)["']\s*=>\s*["']([a-f0-9]{40})["']""", text)))


def historical_regression(repo, bundle, digest):
    current, _ = bundle_manifest(bundle, digest)
    cases = [
        ("5153_before_1649", "dc84691743def1d0e6e1390c9f90999b6ccbbbdf",
         "1c37cc3adf3c35668083c6b557ff5b804bcd725c",
         {"integrations/ChannelPostApiTransport.php", "services/ChannelPostAutomationService.php",
          "services/ChannelPostButtonTransport.php", "services/ChannelPostEntryService.php",
          "services/ChannelPostRegistryService.php"}),
        ("5370_before_1797", "07722fa5b6972cab57033cee3afcc686aab72ff0",
         "4434e628bb3c5d636f7440beb1a16cdcb90a5f48",
         {"services/ChannelPostAutomationService.php", "services/ChannelPostButtonTransport.php",
          "services/ChannelPostRegistryService.php", "services/ChannelPostReconciliationService.php",
          "services/MaxTransport.php"}),
        ("current_price_source_vs_app", None, "9f6d77f6f75dbbeedddd0eda70ccadabe65a7f83", set()),
    ]
    for name, source, candidate, expected in cases:
        pins = current if source is None else historical_pins(repo, source)
        rows = compare_surface(repo, candidate, pins)
        actual = {r["path"] for r in rows}
        print(json.dumps(dict(case=name, candidate_sha=candidate, checked=23,
                              mismatches=rows, compatible=not rows, ancestry_checked=False,
                              write_admission=False)), flush=True)
        need(actual == expected, "historical surface mismatch: " + name)
    print("PRICE_HISTORICAL_SURFACE_OK cases=3 supplier_calls=0 writes=0 ancestry_checked=false")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--digest", required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--candidate")
    mode.add_argument("--historical-regression", action="store_true")
    args = parser.parse_args()
    try:
        if args.historical_regression:
            historical_regression(args.repo, args.bundle, args.digest)
            return 0
        result = verify(args.repo, args.candidate, args.bundle, args.digest)
        print(json.dumps(result))
        return 0 if result["compatible"] else 1
    except (OSError, ValueError, TypeError, KeyError, IndexError, subprocess.CalledProcessError) as error:
        print(json.dumps(dict(compatible=False, error=str(error), write_admission=False)))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
