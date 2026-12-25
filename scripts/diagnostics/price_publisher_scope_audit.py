#!/usr/bin/env python3
"""Offline PRICE publisher coverage preflight.

The input roster blobs are the existing publisher's pinned source, NOT new
publication permission. An audit map is a saved public Telegram projection
comparison, NOT a saved TOP500 minimum or source/readback receipt. This tool
never creates routes, clears holds, calls a provider, writes a queue or
suggests repeating a prior operation. It emits exact TVID gaps for the
existing owner to verify against original accepted bindings.
"""
import argparse
import collections
import gzip
import hashlib
import json
import pathlib
import sys

STATUSES = frozenset({
    "conflict", "full_match", "same_amount_only", "same_trip_other_notice",
    "no_fresh_blank", "no_fresh_but_price_shown", "price_differs",
    "priced_but_missing", "not_verified", "ambiguous", "unparsed_price",
    "source_changed",
})
BAD = frozenset({"price_differs", "priced_but_missing"})


def unique_ids(values, label):
    result = set()
    for value in values:
        if type(value) is int:
            tv = value
        elif type(value) is str and value.isascii() and value.isdecimal():
            tv = int(value)
            if str(tv) != value:
                raise ValueError(f"{label}: noncanonical TVID {value!r}")
        else:
            raise ValueError(f"{label}: invalid TVID {value!r}")
        if tv <= 0 or tv in result:
            raise ValueError(f"{label}: nonpositive or duplicate TVID {tv}")
        result.add(tv)
    return result


def roster_ids(doc, label):
    rows = doc["rows"]
    if not isinstance(rows, list) or not rows:
        raise ValueError(f"{label}: no roster")
    return unique_ids((r["tourvisor_hotel_id"] for r in rows), label)


def collect(base, extra, audit, xml):
    old = roster_ids(base, "base")
    add = roster_ids(extra, "addon")
    if old & add:
        raise ValueError("base/addon overlaps; scope invalid")
    roster = old | add
    mapped = audit["mapped"]
    public = unique_ids(mapped, "public audit")
    xml_ids = unique_ids(xml["rows"], "public XML")
    if not public or not xml_ids:
        raise ValueError("empty public scope")
    # Same TVIDs do not establish equality of revisions, timestamps or price
    # tuples. Compare membership only, retain both windows.
    if type(xml.get("unique")) is not int or xml["unique"] != len(xml_ids):
        raise ValueError("XML unique count disagrees with ID scope")
    status = {}
    for key, entry in mapped.items():
        state = entry["status"]
        if state not in STATUSES:
            raise ValueError(f"unknown audit classification for TVID {key}")
        status[int(key)] = state
    counts = dict(collections.Counter(status.values()))
    if counts != {k:v for k,v in audit["stable_counts"].items() if v != 0}:
        raise ValueError("public audit row index disagrees with closing counts")
    actual_public_scope = public == xml_ids
    return {
        "schema": "price-publisher-coverage-preflight-v1",
        "scope_comparable": actual_public_scope,
        "public_audit_run": audit["run"],
        "public_audit_job": audit["job"],
        "public_audit_window_utc": audit["window_utc"],
        "later_xml_window_utc": xml["window"],
        "public_audit_source": audit["source"],
        "base_count": len(old), "addon_count": len(add), "publisher_roster_count": len(roster),
        "public_audit_count": len(public), "xml_count": len(xml_ids),
        "audit_only_ids": sorted(public - xml_ids), "xml_only_ids": sorted(xml_ids - public),
        "in_roster_ids": sorted(public & roster),
        "outside_roster_ids": sorted(public - roster),
        "roster_only_ids": sorted(roster - public),
        "in_roster_status": dict(collections.Counter(status[i] for i in public & roster)),
        "outside_roster_status": dict(collections.Counter(status[i] for i in public - roster)),
        "outside_roster_mismatch_ids": sorted(i for i in public - roster if status[i] in BAD),
        "inside_roster_mismatch_ids": sorted(i for i in public & roster if status[i] in BAD),
        "outside_roster_candidate_rows": [
            {"tourvisor_hotel_id": tv, "public_projection_status": status[tv],
             "original_binding_proven": False, "admit": False}
            for tv in sorted(public-roster)
        ],
        "full_scope_covered": actual_public_scope and roster == public,
        "canonical_source_delivery": None,
        "writes_authorized": False,
        "limitations": [
            "Scope equality is membership only, not matching revisions or current offer tuples.",
            "Public projection audit is not canonical TOP500 or an original operation ledger.",
            "Outside roster is an admission evidence gap; public routes do not establish edit authority.",
            "Do not repeat edits, release holds or create new posts from this output.",
        ],
    }


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def verify_pin(info, expected, label):
    if expected is not None and info["git_blob_sha1"] != expected:
        raise ValueError(f"{label}: pinned Git blob mismatch")


def read_doc(path, packed=False):
    data = pathlib.Path(path).read_bytes()
    blob = hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
    info = {"sha256": hashlib.sha256(data).hexdigest(), "git_blob_sha1": blob}
    return json.loads(gzip.decompress(data) if packed else data, object_pairs_hook=strict_object), info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="existing pinned base gzip JSON")
    parser.add_argument("--addon", required=True, help="existing pinned approved extension JSON")
    parser.add_argument("--audit", required=True, help="saved public TG audit with exact mapped TVIDs")
    parser.add_argument("--xml", required=True, help="saved local XML comparison with rows and unique count")
    parser.add_argument("--expected-base-blob", help="Git blob SHA-1 for base from independently verified source")
    parser.add_argument("--expected-addon-blob", help="Git blob SHA-1 for addon from independently verified source")
    parser.add_argument("--require-full-roster", action="store_true", help="exit 2 unless exact complete public roster")
    ns = parser.parse_args()
    pairs = [read_doc(ns.base, True), read_doc(ns.addon), read_doc(ns.audit), read_doc(ns.xml)]
    if (ns.expected_base_blob is None) != (ns.expected_addon_blob is None):
        parser.error("supply both expected roster blob pins or neither")
    verify_pin(pairs[0][1], ns.expected_base_blob, "base")
    verify_pin(pairs[1][1], ns.expected_addon_blob, "addon")
    result = collect(*(p[0] for p in pairs))
    result["roster_pins_checked"] = ns.expected_base_blob is not None
    result["input_digests"] = dict(zip(("base", "addon", "audit", "xml"), (p[1] for p in pairs)))
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    return 2 if ns.require_full_roster and not result["full_scope_covered"] else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print(f"scope audit invalid: {exc}", file=sys.stderr)
        sys.exit(1)
