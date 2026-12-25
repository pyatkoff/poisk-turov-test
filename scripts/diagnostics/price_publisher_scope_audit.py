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
import re
import sys
import xml.etree.ElementTree as ET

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
        "schema": "price-publisher-coverage-preflight-v2",
        "scope_comparable": actual_public_scope,
        "public_audit_run": audit["run"],
        "public_audit_job": audit["job"],
        "public_audit_window_utc": audit["window_utc"],
        "later_xml_window_utc": xml["window"],
        "public_audit_source": audit["source"],
        "base_count": len(old), "addon_count": len(add), "legacy_roster_count": len(roster),
        "public_audit_count": len(public), "xml_count": len(xml_ids),
        "audit_only_ids": sorted(public - xml_ids), "xml_only_ids": sorted(xml_ids - public),
        "in_roster_ids": sorted(public & roster),
        "outside_roster_ids": sorted(public - roster),
        "roster_only_ids": sorted(roster - public),
        "in_roster_status": dict(collections.Counter(status[i] for i in public & roster)),
        "outside_roster_status": dict(collections.Counter(status[i] for i in public - roster)),
        "outside_roster_mismatch_ids": sorted(i for i in public - roster if status[i] in BAD),
        "inside_roster_mismatch_ids": sorted(i for i in public & roster if status[i] in BAD),
        "legacy_scope_exact": actual_public_scope and roster == public,
        "composite_scope": None,
        "full_scope_covered": None,
        "canonical_source_delivery": None,
        "writes_authorized": False,
        "limitations": [
            "Scope equality is membership only, not matching revisions or current offer tuples.",
            "Public projection audit is not canonical TOP500 or an original operation ledger.",
            "Outside legacy roster may already belong to a separate Telegram publisher. Do not admit or duplicate it.",
            "Do not repeat edits, release holds or create new posts from this output.",
        ],
    }


TG_URL = re.compile(r"https://t\.me/(?:anytour|any_toour)/[1-9][0-9]*\Z")
EXTRA_GROUPS = {"fastfill279", "step3_227", "wave1_20", "xml12"}
COPY_GROUPS = {"moved", "legacy", "unavailable", "xml"}


def positive_int(x):
    return type(x) is int and x > 0


def parse_manifest(rows, copies=False):
    if not isinstance(rows, list) or not rows:
        raise ValueError("empty Telegram manifest")
    result = {}
    seen = set()
    for row in rows:
        if not isinstance(row, list) or len(row) != 9:
            raise ValueError("invalid Telegram manifest row")
        if copies:
            tv, mid, group, pub, _, _, photo, _, _ = row
            cid, ver = 6, None
            if group not in COPY_GROUPS or not positive_int(pub):
                raise ValueError("invalid copy group or publication")
            hold = group if group in {"unavailable", "xml"} else ("media" if photo is None else None)
        else:
            tv, cid, mid, group, pub, ver, _, _, _ = row
            if group not in EXTRA_GROUPS or (cid == 10) != (group == "fastfill279"):
                raise ValueError("invalid extra group or channel")
            if not ((positive_int(pub) and positive_int(ver)) or (pub is None and ver is None)):
                raise ValueError("incomplete original publication/version pair")
            hold = None
        if not positive_int(tv) or not positive_int(mid) or type(cid) is not int or cid not in {6, 10}:
            raise ValueError("invalid TVID, channel or MID")
        url = f"https://t.me/{'anytour' if cid == 6 else 'any_toour'}/{mid}"
        if tv in result or url in seen:
            raise ValueError("duplicate Telegram manifest target")
        seen.add(url)
        result[tv] = {"url": url, "group": group, "hold": hold,
                      "original_ids_present": positive_int(pub) and positive_int(ver)}
    return result


def composite(base, extra, audit, xml, additional, copies, route_map, conflict_ids, feeds):
    """Classify exact destinations, including existing separate paths; never authorize edits."""
    legacy_rows = base["rows"] + extra["rows"]
    legacy = {row["tourvisor_hotel_id"]: row["posts"]["telegram"] for row in legacy_rows}
    unique_ids(legacy, "legacy")
    if len(legacy) != len(legacy_rows):
        raise ValueError("legacy duplicate TVID")
    x = parse_manifest(additional)
    y = parse_manifest(copies, copies=True)
    conflict = unique_ids(conflict_ids, "conflict")
    ids = unique_ids(route_map, "route map")
    routes = {int(k): v for k, v in route_map.items()}
    if not all(isinstance(v, str) and TG_URL.fullmatch(v) for v in routes.values()):
        raise ValueError("invalid Telegram route URL")
    if set(x) & set(legacy) or set(x) & set(y) or not set(y) <= set(legacy):
        raise ValueError("overlapping or orphan Telegram manifests")
    if conflict & (set(legacy) | set(x) | set(y)) or not conflict <= ids:
        raise ValueError("conflict overlaps a reviewed route")
    targets = [routes[i] for i in ids - conflict]
    if len(targets) != len(set(targets)):
        raise ValueError("duplicate non-conflict public destination")
    if not (set(legacy) | set(x) | conflict) <= ids:
        raise ValueError("manifest TVID outside route map")
    for tv, row in {**x, **y}.items():
        if row["url"] != routes[tv]:
            raise ValueError(f"reviewed Telegram target differs for TVID {tv}")
    for tv, old_url in legacy.items():
        if not isinstance(old_url, str) or not TG_URL.fullmatch(old_url):
            raise ValueError(f"invalid legacy Telegram URL for TVID {tv}")
        if (old_url != routes[tv]) != (tv in y):
            raise ValueError(f"copy/original classification mismatch for TVID {tv}")
    tg, mx, merged = feeds["telegram"], feeds["max"], feeds["all"]
    expected_all = {("tg", i):v for i,v in tg.items()} | {("max", i):v for i,v in mx.items()}
    if merged != expected_all or not set(mx) <= set(tg):
        raise ValueError("MAX/TG/ALL route scope or destination differs")
    if set(tg) != unique_ids(xml["rows"], "saved XML"):
        raise ValueError("raw XML TVID scope differs from saved index")
    unclassified = ids - set(legacy) - set(x) - conflict
    public = unique_ids(audit["mapped"], "audit")
    route_diff = sorted(i for i in set(tg)|ids if tg.get(i) != routes.get(i))
    comparable = not route_diff and public == ids
    primary_direct = set(legacy) - set(y)
    def statuses(items):
        return dict(collections.Counter(audit["mapped"][str(i)]["status"] for i in items & public))
    return {
        "route_map_count": len(ids),
        "legacy_direct_ids": sorted(primary_direct),
        "legacy_copy_ids": sorted(y),
        "additional_ids": sorted(x),
        "conflict_ids": sorted(conflict),
        "unclassified_ids": sorted(unclassified),
        "route_diff_ids": route_diff,
        "classification_complete": comparable and not unclassified,
        "full_scope_covered": comparable and not unclassified and not conflict,
        "copy_held": {str(i):row["hold"] for i,row in y.items() if row["hold"] is not None},
        "additional_without_original_ids": sorted(i for i,row in x.items() if not row["original_ids_present"]),
        "additional_by_group": dict(collections.Counter(row["group"] for row in x.values())),
        "public_status_by_class": {k:statuses(v) for k,v in [
            ("legacy_direct",primary_direct), ("legacy_copy",set(y)),
            ("additional",set(x)), ("conflict",conflict), ("unclassified",unclassified)]},
        "max_outside_legacy_ids": sorted(set(mx)-set(legacy)),
        "max_outside_legacy_additional_ids": sorted(set(mx)&set(x)),
        "max_outside_legacy_conflict_ids": sorted(set(mx)&conflict),
        "runtime_authority_proven": False,
        "canonical_source_delivery": None,
        "writes_authorized": False,
    }


def read_feeds(paths, hashes):
    results = {}
    for kind, path in paths.items():
        raw = pathlib.Path(path).read_bytes()
        if len(raw) > 4_000_001 or re.search(br"<!\s*(?:DOCTYPE|ENTITY)\b", raw, re.I):
            raise ValueError("unsafe or oversized XML")
        if hashlib.sha256(raw).hexdigest() != hashes[kind]:
            raise ValueError(f"saved {kind} hash mismatch")
        rows = {}
        root = ET.fromstring(raw)
        for offer in root.iter("offer"):
            match = re.fullmatch(r"(tg|max)_([1-9][0-9]*)", offer.get("id",""))
            urls = offer.findall("url")
            if not match or len(urls) != 1 or not urls[0].text:
                raise ValueError("invalid feed offer/URL")
            platform, tv = match.group(1), int(match.group(2))
            if kind != "all" and platform != ("tg" if kind == "telegram" else "max"):
                raise ValueError("wrong feed platform")
            key = (platform,tv) if kind == "all" else tv
            if key in rows:
                raise ValueError("duplicate feed route")
            rows[key] = urls[0].text
        results[kind] = rows
    return results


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
    for key in ("tg-additional", "tg-copies", "tg-routes", "tg-xml", "max-xml", "all-xml"):
        parser.add_argument("--"+key)
    for key in ("tg-additional", "tg-copies", "tg-routes"):
        parser.add_argument("--expected-"+key+"-blob")
    parser.add_argument("--conflict", type=int, action="append", default=[])
    parser.add_argument("--require-full-roster", action="store_true", help="exit 2 unless all exact routes are classified without conflict")
    parser.add_argument("--require-classified-scope", action="store_true", help="exit 2 unless all routes are classified, including explicit conflicts")
    ns = parser.parse_args()
    pairs = [read_doc(ns.base, True), read_doc(ns.addon), read_doc(ns.audit), read_doc(ns.xml)]
    if (ns.expected_base_blob is None) != (ns.expected_addon_blob is None):
        parser.error("supply both expected roster blob pins or neither")
    verify_pin(pairs[0][1], ns.expected_base_blob, "base")
    verify_pin(pairs[1][1], ns.expected_addon_blob, "addon")
    result = collect(*(p[0] for p in pairs))
    result["roster_pins_checked"] = ns.expected_base_blob is not None
    result["input_digests"] = dict(zip(("base", "addon", "audit", "xml"), (p[1] for p in pairs)))
    paths = (ns.tg_additional, ns.tg_copies, ns.tg_routes, ns.tg_xml, ns.max_xml, ns.all_xml)
    pins = (ns.expected_tg_additional_blob, ns.expected_tg_copies_blob, ns.expected_tg_routes_blob)
    if any(paths) or any(pins) or ns.conflict:
        if not all(paths) or not all(pins) or not ns.expected_base_blob:
            parser.error("composite scope requires all three manifest pins, both legacy pins, and all three saved XMLs")
        docs = [read_doc(p) for p in paths[:3]]
        for (doc, info), pin, label in zip(docs, pins, ("additional","copies","routes")):
            verify_pin(info, pin, label)
            result["input_digests"][label] = info
        feeds = read_feeds(dict(zip(("telegram","max","all"),paths[3:])), pairs[3][0]["hashes"])
        result["composite_scope"] = composite(*(p[0] for p in pairs), *(d[0] for d in docs), ns.conflict, feeds)
        result["full_scope_covered"] = result["composite_scope"]["full_scope_covered"]
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    if ns.require_classified_scope and not (result["composite_scope"] or {}).get("classification_complete"):
        return 2
    return 2 if ns.require_full_roster and not result["full_scope_covered"] else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, ET.ParseError) as exc:
        print(f"scope audit invalid: {exc}", file=sys.stderr)
        sys.exit(1)
