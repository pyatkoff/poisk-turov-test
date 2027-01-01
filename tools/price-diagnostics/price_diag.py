"""Read-only, offline views of PRICE evidence. No network or write/retry API."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from itertools import groupby
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from xml.etree import ElementTree as ET

MARKERS = {
    "native": b"NATIVE_SLOT_TERMINAL ",
    "publisher": b"MONITOR_POST_FEED_RESULT=",
    "server": b"PRICE_CYCLE_ORIGINAL_STATE ",
    "promoted": b"PRICE_CYCLE_PROMOTED_STATE ",
}
XML = ("telegram", "max", "all")
CODE = re.compile(r"[A-Za-z0-9_.:-]{1,100}")
STAMP = re.compile(rb"^\d{4}-\d\d-\d\dT[\d:.]+Z ")
VERSION = sha256(Path(__file__).read_bytes()).hexdigest()


def dump(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def code(value):
    return value if isinstance(value, str) and CODE.fullmatch(value) else "UNKNOWN"


def tv(value):
    if type(value) is not int or value <= 0:
        raise ValueError("invalid TVID")
    return value


def receipt(path, marker):
    # Stream unrelated lines. Retain at most one matching terminal record.
    digest = sha256()
    matches = 0
    body = None
    with path.open("rb") as source:
        for line in source:
            digest.update(line)
            if line.strip():
                break
        else:
            raise ValueError("empty log")
        if line.lstrip().startswith(b"{"):
            rest = source.read()
            digest.update(rest)
            body = line + rest
            matches = 1
        else:
            while line:
                record = STAMP.sub(b"", line)
                if record.startswith(marker):
                    matches += 1
                    body = record[len(marker):]
                line = source.readline()
                digest.update(line)
    if matches != 1:
        raise ValueError("ambiguous or absent record")
    value = json.loads(body)
    if not isinstance(value, dict):
        raise ValueError("not a receipt")
    return value, digest.hexdigest()


def jobs(data):
    """Validate the complete output of gh api --paginate --slurp .../jobs."""
    pages = json.loads(data)
    if not isinstance(pages, list) or not pages:
        raise ValueError("missing pages")
    total = pages[0]["total_count"]
    ids = [job["id"] for page in pages for job in page["jobs"]]
    if len({j.get("run_id") for page in pages for j in page["jobs"]}) > 1:
        raise ValueError("mixed runs")
    if any(p["total_count"] != total for p in pages) or len(set(ids)) != len(ids) or len(ids) != total:
        raise ValueError("incomplete or overlapping job pages")
    return len(ids)


def xml_rows(data, profile, captions):
    if re.search(rb"<!\s*(DOCTYPE|ENTITY)", data, re.I):
        raise ValueError("unexpected declaration")
    root = ET.fromstring(data.decode("utf-8-sig"))
    entries = {}
    for node in root.findall("shop/offers/offer"):
        key = node.get("id", "")
        match = re.fullmatch(r"(tg|max)_([1-9]\d*)", key)
        if not match or key in entries or profile not in ("all", {"tg": "telegram", "max": "max"}[match[1]]):
            raise ValueError("unexpected or duplicate offer")
        fields = [node.findtext(k) for k in ("price", "currencyId", "url", "description")]
        # Ephemeral only. Never persist raw captions in the index or proof.
        if profile != "all":
            captions[key] = fields[3] or ""
        # Digest includes the destination and terms, never export captions or query strings.
        observed = re.search(r"Цена найдена мониторингом (\d\d\.\d\d\.\d{4}, \d\d:\d\d) МСК", fields[3] or "")
        departure = re.search(r"Вылет из Москвы (\d\d\.\d\d\.\d{4})", fields[3] or "")
        entries[key] = {"observed_msk": observed[1] if observed else None,
                        "departure": departure[1] if departure else None,
                        "price": int(fields[0]) if fields[0] else None,
                        "currency": code(fields[1]) if fields[1] else None,
                        "fields_sha256": sha256(dump(fields).encode()).hexdigest()}
    if len(root.findall("shop/offers")) != 1 or root.tag != "yml_catalog":
        raise ValueError("invalid feed structure")
    if not entries:
        raise ValueError("empty feed")
    return entries


# Current publisher's monitor_price_meals and six-line monitor_hook_draft.
MEALS = {2: "Без питания", 3: "Завтраки", 4: "Завтрак и ужин", 5: "Полный пансион",
         7: "Всё включено", 9: "Ультра всё включено"}
MOSCOW = timezone(timedelta(hours=3))


def receipt_xml_errors(item, row, captions, number):
    """Compare the applicable post receipts with both profiles, even if all XML hashes agree."""
    errors = set()
    for post in item.get("posts", []):
        key = {"telegram": "tg", "max": "max"}.get(post.get("platform"))
        entry = row.get(key)
        if not entry:
            continue  # Missing profiles already mark the hotel UNKNOWN.
        price = post.get("monitor_price", {})
        offer = price.get("offer", {})
        text = captions.get(f"{key}_{number}", "")
        lines = [" ".join(line.split()) for line in text.splitlines() if line.strip()]
        # Hotel prose may use the same bed and meal icons above the actual offer.
        starts = [pos for pos, line in enumerate(lines) if line.startswith("💰 От ")]
        block = lines[starts[0]:starts[0]+6] if len(starts) == 1 else []
        if len(block) != 6:
            errors.add("block")
            continue
        money, flight, occupancy, room_line, meal_line, observed = block
        if not entry["currency"] == price.get("currency") == offer.get("currency") == "RUB":
            errors.add("currency")
        amount = item["price"]
        if entry["price"] != amount:
            errors.add("price")
        if (type(amount) not in (int, float) or not amount > 0
                or (isinstance(amount, float) and not amount.is_integer())
                or money != f"💰 От {int(amount):,} ₽ за двоих".replace(",", " ")):
            errors.add("caption_price")
        day, _, nights = flight.partition(" · ")
        try:
            expected = datetime.strptime(offer["departureDate"], "%Y-%m-%d").strftime("%d.%m.%Y")
        except (KeyError, TypeError, ValueError):
            expected = None
        if not expected or day != f"✈️ Вылет из Москвы {expected}" or entry["departure"] != expected:
            errors.add("departure")
        if not re.fullmatch(r"[1-9]\d* (?:ночь|ночи|ночей)", nights) or nights.split()[0] != str(offer.get("nights")):
            errors.add("nights")
        if (occupancy != "👥 2 взрослых" or offer.get("adults") != 2 or offer.get("childrenCount") != 0):
            errors.add("occupancy")
        room = offer.get("roomType")
        if not isinstance(room, str) or not room.strip() or room_line != "🛏 " + " ".join(room.split()):
            errors.add("room")
        meal = offer.get("mealId")
        if type(meal) is not int or meal not in MEALS or meal_line != "🍽 " + MEALS[meal]:
            errors.add("meal")
        try:
            stamp = datetime.fromisoformat(price["observed_at"].replace("Z", "+00:00"))
            minute = stamp.astimezone(MOSCOW).strftime("%d.%m.%Y, %H:%M") if stamp.tzinfo else None
        except (KeyError, AttributeError, TypeError, ValueError, OverflowError):
            minute = None
        if (not minute or text.count("Цена найдена мониторингом ") != 1
                or entry["observed_msk"] != minute
                or not observed.startswith(f"Цена найдена мониторингом {minute} МСК.")):
            errors.add("observed")
    return sorted(errors)


# Key order in v2_hmp_offer is part of the digest. Age and export TTL are not.
RECORD_FIELDS = (
    "tourvisorHotelId tourId searchId observationId departureId countryId departureDate "
    "nights adults childrenCount mealId roomId roomType operatorId price fuelCharge "
    "currency observedAtRaw source priceKind"
).split()


def offer_digest(offer):
    if not all(field in offer for field in RECORD_FIELDS):
        return None
    data = {field: offer[field] for field in RECORD_FIELDS}
    for key in ("price", "fuelCharge"):
        n = data[key]
        if key == "fuelCharge" and n is None:
            continue
        # Avoid guessing PHP's exponential notation or rounded high-value floats.
        if type(n) not in (int, float) or not (n == 0 or 0.0001 <= abs(n) < 2**53):
            return None
        if n == int(n):
            data[key] = int(n)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    raw = raw.replace("\u2028", r"\u2028").replace("\u2029", r"\u2029")
    return sha256(raw.encode()).hexdigest()


def record_error(item, price, offer):
    ids = (item.get("record_id"), price.get("record_id"), offer.get("recordId"))
    tours = (price.get("tour_id"), offer.get("tourId"))
    digest = offer_digest(offer)
    if not digest or not all(isinstance(v, str) and v for v in ids + tours):
        return "unavailable"
    if not all(v == digest for v in ids) or tours[0] != tours[1]:
        return "mismatch"
    return None


def post_pair(item, i, row, *, prior=False):
    posts = {}
    for post in item.get("posts", []):
        platform = code(post.get("platform"))
        price = post.get("monitor_price", {})
        offer = price.get("offer", {})
        error = record_error(item, price, offer)
        if error:
            key = "prior_receipt_record_" if prior else "receipt_record_"
            row[key + error] = True
        verified = (not error and post.get("state") == "sent" and post.get("existing_message_reused") is True
                    and post.get("body_photo_button_verified") is True and post.get("price_link_verified") is True
                    and price.get("tourvisor_hotel_id") == i == offer.get("tourvisorHotelId")
                    and price.get("price") == item["price"] == offer.get("price"))
        posts[platform] = dict(verified=verified and platform not in posts,
                               observed=code(price.get("observed_at")),
                               departure=code(offer.get("departureDate")), nights=offer.get("nights"),
                               currency=code(price.get("currency")))
    return posts


def verified_pair(posts):
    return (set(posts) == {"telegram", "max"} and all(post["verified"] for post in posts.values())
            and posts["telegram"] == posts["max"])


def prior_completion(item, server, i):
    # The readback projects only the last completion for this TVID.
    # A subsequent edit can supersede it, so never infer a match from the ID alone.
    events = server.get("prior_batch_latest_completion")
    event = events.get(str(i)) if isinstance(events, dict) else None
    if not isinstance(event, dict):
        return None
    for field, digest in (("operation", "post_operation_sha256"), ("feed_operation", "feed_operation_sha256")):
        op = item.get(field)
        if not isinstance(op, str) or not op or sha256(op.encode()).hexdigest() != event.get(digest):
            return None
    try:
        start, at, end = (datetime.fromisoformat(t) for t in (
            server["cycle"]["started_at"], event["at"], server["checked_at"]))
        if all(t.tzinfo for t in (start, at, end)) and max(start, at) <= end:
            return at >= start
    except (KeyError, ValueError, TypeError):
        pass
    return None


def batch_order_matches(name, items):
    match = re.fullmatch(r"commercial-channel-hotel-feeds-[0-9]{8}-update([0-9]+)", name)
    if not match:
        return False
    operations = []
    for item in items:
        number, record = tv(item["tourvisor_hotel_id"]), item.get("record_id")
        if not isinstance(record, str) or not re.fullmatch("[0-9a-f]{64}", record):
            return False
        operation = f"commercial-monitor-price-h{number}-{record}"
        if item.get("operation") != operation:
            return False
        operations.append(operation)
    digest = sha256("\n".join(operations).encode()).hexdigest()
    return str(int(digest[:14], 16)) == match[1]


def check_batch_order(publisher, rows, issues, counts):
    # hook_flush_feed_batch hashes ordered post operation names, not XML or amounts.
    # Match only this receipt format. Keep old exports with stripped IDs separate.
    expected = publisher.get("verified_feed_batches")
    if expected is None:
        return
    checked = unavailable = mismatches = 0
    seen = set()
    for field in ("reconciled_prior_feed_updates", "updates"):
        for name, group in groupby(publisher.get(field, []), key=lambda x: x.get("feed_operation")):
            items = list(group)
            if not isinstance(name, str) or not name.startswith("commercial-channel-hotel-feeds-"):
                unavailable += len(items)
                for item in items:
                    row = rows[tv(item["tourvisor_hotel_id"])]
                    row["unknown"] = row["batch_order_unavailable"] = True
                continue
            ids = [tv(x["tourvisor_hotel_id"]) for x in items]
            valid = (name not in seen and len(set(ids)) == len(ids)
                     and batch_order_matches(name, items))
            seen.add(name)
            if valid:
                checked += 1
            else:
                mismatches += 1
                issues.add("batch_order_mismatch")
                for i in ids:
                    rows[i]["unknown"] = rows[i]["batch_order_mismatch"] = True
    counts.update(batch_order_matches=checked, batch_order_mismatches=mismatches,
                  batch_order_unavailable_rows=unavailable)
    if unavailable:
        issues.add("batch_order_unavailable")
    elif type(expected) is not int or checked + mismatches != expected:
        issues.add("batch_count_mismatch")


def project(files):
    rows = defaultdict(dict)
    issues = set()
    counts = {}
    refs = {}
    parsed = {}
    feeds = {}
    captions = {}
    for key, path in files.items():
        try:
            if key in MARKERS:
                parsed[key], refs[key] = receipt(path, MARKERS[key])
                continue
            data = path.read_bytes()
            refs[key] = sha256(data).hexdigest()
            if key in XML:
                feeds[key] = xml_rows(data, key, captions)
                counts[key + "_rows"] = len(feeds[key])
            elif key == "jobs":
                counts["jobs"] = jobs(data)
            else:
                raise ValueError("unknown role")
        except (OSError, ValueError, KeyError, TypeError, ET.ParseError):
            issues.add(key + "_unreadable_or_incomplete")

    for key in ("native", "publisher", "server", *XML):
        if key not in files:
            issues.add("missing_" + key)
    n, p, s, a = (parsed.get(k, {}) for k in MARKERS)
    server_read = bool(s)
    server_cycle = s["cycle"] if isinstance(s.get("cycle"), dict) else {}
    publisher_cycle = p["nightly_cycle"] if isinstance(p.get("nightly_cycle"), dict) else {}
    exact = a.get("exact", {})
    a = a.get("journal", a)
    status = {k: code(v) for k, v in (
        ("collection", n.get("state")), ("publication", p.get("result_status")),
        ("cycle", server_cycle.get("state")))}
    if n.get("state") != "collected" or n.get("counts", {}).get("failed") != 0:
        issues.add("collection_incomplete")
    if n.get("counts", {}).get("partial"):
        issues.add("collection_partial")
    if "UNKNOWN" in status.values():
        issues.add("missing_status")
    digest = n.get("original_sha256")
    if not digest or digest != p.get("native_receipt", {}).get("receipt_sha256"):
        issues.add("receipt_mismatch")
    if server_read and (not n.get("started_at") or any(
            n.get(k) != s.get("collection", {}).get(k) for k in ("started_at", "finished_at"))):
        issues.add("collection_mismatch")
    if s.get("ok") is not True or s.get("server_writes") != 0 or s.get("provider_calls") != 0:
        issues.add("unconfirmed_server_read")
    for key in ("pending", "batch"):
        if server_read and s.get(key, "UNKNOWN") is not None:
            issues.add(key + "_unresolved")
            value = s.get(key)
            if isinstance(value, dict) and value.get("tourvisor_hotel_id"):
                rows[tv(value["tourvisor_hotel_id"])]["unknown"] = True
    # Retain both sides of an interrupted XML handoff, even if they disagree.
    batches = {}
    for origin, batch in (("server", s.get("batch")), ("publisher", p.get("feed_batch_pending"))):
        if batch is None:
            continue
        issues.add("batch_unresolved")
        ids = batch.get("ids") if isinstance(batch, dict) else None
        phase = code(batch.get("phase")) if isinstance(batch, dict) else "UNKNOWN"
        if not isinstance(ids, list) or not ids:
            issues.add("batch_ids_missing")
            continue
        members = set()
        for number in ids:
            if type(number) is not int or number <= 0 or number in members:
                issues.add("batch_ids_invalid")
                continue
            members.add(number)
            rows[number].setdefault("feed_batch", {})[origin] = phase
            rows[number]["unknown"] = True
        batches[origin] = (members, phase)
    if server_read and batches and batches.get("server") != batches.get("publisher"):
        issues.add("batch_mismatch")
    block = p.get("preflight_block")
    if isinstance(block, dict) and block.get("tourvisor_hotel_id"):
        row = rows[tv(block["tourvisor_hotel_id"])]
        failure = block.get("child_failure") or {}
        check = failure.get("channel_preflight") or {}
        terminal = block.get("terminal") or {}
        row["preflight"] = dict(error=code(failure.get("error")), platform=code(check.get("platform")),
                                reason=code(check.get("reason")), state=code(check.get("state")),
                                terminal=code(terminal.get("state")))
        row["unknown"] = True
        issues.add("preflight_block")
    if server_read:
        starts = []
        for source, cycle in (("server", server_cycle), ("publisher", publisher_cycle)):
            start = cycle.get("started_at")
            if not isinstance(start, str) or not start.strip():
                issues.add(source + "_cycle_start_missing")
            else:
                starts.append(start)
        if len(starts) == 2 and starts[0] != starts[1]:
            issues.add("cycle_mismatch")
    if p.get("ok") is not True:
        issues.add("publisher_not_ok")
    if p.get("error"):
        issues.add(code(p["error"]))
    for key in ("processed", "logical_processed", "observations_written", "failed", "partial"):
        counts[key] = n.get("counts", {}).get(key)
    for key in ("scanned_pairs", "remaining_unscanned_pairs", "held_pairs", "updated_pairs",
                "unchanged_pairs", "verified_feed_batches", "no_fresh_observation_pairs"):
        counts[key] = p.get(key)
    reasons = Counter()
    for item in p.get("deferred", []):
        reason = code(item["reason"])
        reasons[reason] += 1
        row = rows[tv(item["tourvisor_hotel_id"])]
        row.setdefault("skipped", []).append(reason)
        if any(word in reason.lower() for word in ("unknown", "unconfirmed", "unresolved", "readback_unavailable")):
            row["unknown"] = True
    if dict(reasons) != p.get("deferred_counts", {}):
        issues.add("reason_count_mismatch")
    for tag in ("held", "unchanged"):
        if len(set(p.get(tag + "_ids", []))) != counts[tag + "_pairs"]:
            issues.add(tag + "_count_mismatch")
        for number in p.get(tag + "_ids", []):
            rows[tv(number)][tag] = True
    confirmed = s.get("feed_confirmed_since_writer_start", [])
    current_updates = {}
    for item in p.get("updates", []):
        i = tv(item["tourvisor_hotel_id"])
        if i in current_updates:
            issues.add("duplicate_update")
            rows[i]["unknown"] = True
        current_updates[i] = item
        row = rows[i]
        row["updated"] = True
        row["amount"] = item["price"]
        row["posts"] = post_pair(item, i, row)
        if not verified_pair(row["posts"]) or i not in confirmed:
            row["unknown"] = True

    check_batch_order(p, rows, issues, counts)
    recovered, since_start = set(), set()
    applicable = current_updates.copy()
    seen = current_updates.keys()
    for item in p.get("reconciled_prior_feed_updates", []):
        i = tv(item["tourvisor_hotel_id"])
        row = rows[i]
        if i in recovered:
            issues.add("duplicate_prior_feed")
            row["unknown"] = True
            continue
        recovered.add(i)
        applicable.setdefault(i, item)
        when = prior_completion(item, s, i)
        posts = post_pair(item, i, row, prior=True)
        row["prior_feed"] = dict(amount=item["price"], posts=posts, matched=when is not None,
                                 since_start=when)
        if i in seen:
            # This comparison concerns the newer operation only. Preserve UNKNOWN below.
            row["prior_feed"]["latest_matches_current"] = prior_completion(current_updates[i], s, i) is True
        if when is None or not verified_pair(posts) or i in seen:
            issues.add("prior_feed_unconfirmed")
            row["unknown"] = True
        if when:
            since_start.add(i)
    counts["reconciled_prior_feed_pairs"] = len(recovered)
    if p.get("reconciled_prior_feed_pairs", 0) != len(recovered):
        issues.add("prior_feed_count_mismatch")
    expected = seen | since_start
    if len(seen) != counts["updated_pairs"] or (server_read and sorted(expected) != sorted(confirmed)):
        issues.add("pair_set_mismatch")
        for i in set(confirmed) ^ expected:
            rows[tv(i)]["unknown"] = True

    # A missing readback leaves verification UNKNOWN. It cannot contradict the public XML.
    for key in XML:
        if not server_read or key not in refs:
            continue
        if not s.get("feed_sha256", {}).get(key):
            issues.add(key + "_digest_missing")
        elif refs[key] != s["feed_sha256"][key]:
            issues.add(key + "_digest_mismatch")
    combined = {**feeds.get("telegram", {}), **feeds.get("max", {})}
    for key in sorted(combined.keys() | feeds.get("all", {}).keys()):
        platform, number = key.split("_")
        row = rows[tv(int(number))]
        entry = combined.get(key)
        if not entry or entry != feeds.get("all", {}).get(key):
            row["unknown"] = True
        row[platform] = entry
    # A newer edit supersedes the older XML, but does not close the prior operation.
    for i, item in applicable.items():
        if not all(rows[i].get(k) for k in ("tg", "max")):
            rows[i]["unknown"] = True
        errors = receipt_xml_errors(item, rows[i], captions, i)
        if errors:
            rows[i]["receipt_xml_errors"] = errors
            rows[i]["unknown"] = True

    tail = p.get("promoted_posts", {})
    if tail.get("rows") and tail.get("feed_sha256") != refs.get("all"):
        issues.add("promoted_feed_mismatch")
    for item in tail.get("source_held", []) + tail.get("held_targets", []):
        reason = code(item.get("reason", item.get("hold")))
        reasons["promoted." + reason] += 1
        rows[tv(item["hotel_id"])].setdefault("promoted_skip", []).append(reason)
    pending = set()
    for item in tail.get("rows", []):
        result = code(item["result"])
        if result in {"UNKNOWN", "unknown_after_write", "provider_verified_public_pending"}:
            rows[tv(item["hotel"])]["unknown"] = True
            pending.add((item["hotel"], item["publication"]))
        rows[tv(item["hotel"])].setdefault("promoted", []).append(
            [code(item["platform"]), item["publication"], code(item["result"]), code(item.get("reason", "none"))])
    if tail.get("rows") and (a.get("ok") is not True or a.get("server_writes") != 0
                             or a.get("provider_calls") != 0 or "unresolved_in_scope" not in a):
        issues.add("promoted_unconfirmed")
    counts["promoted_rows"] = len(tail.get("rows", []))
    if counts["promoted_rows"] != tail.get("reported_posts", 0):
        issues.add("promoted_count_mismatch")
    unresolved = {(x["hotel_id"], x["publication_id"]) for x in a.get("unresolved_in_scope", [])}
    if not pending <= unresolved:
        issues.add("promoted_pending_mismatch")
    if exact:
        if exact.get("ok") is not True or exact.get("server_writes") != 0:
            issues.add("invalid_promoted_proof")
        for item in exact.get("rows", []):
            i = tv(item["hotel_id"])
            if (i, item["publication_id"]) not in unresolved:
                issues.add("unexpected_promoted_proof")
                continue
            rows[i].setdefault("proof", []).append({
                "publication": item["publication_id"],
                "registry": item.get("registry_receipt_matches") is True,
                "caption": item.get("public_caption_matches_receipt") is True,
                "button": item.get("public_button_matches_registry") is True,
            })
    for item in a.get("unresolved_in_scope", []):
        row = rows[tv(item["hotel_id"])]
        row["unknown"] = True
        row.setdefault("unresolved", []).append([item["publication_id"], code(item["state"])])
    for row in rows.values():
        if row.get("tg") and row.get("max") and any(
                row["tg"][k] != row["max"][k] for k in ("price", "currency", "observed_msk", "departure")):
            row["unknown"] = True
    counts["unknown_hotels"] = sum(bool(row.get("unknown")) for row in rows.values())
    # The cycle counter excludes prior XML completions. The timestamp-based set can include both.
    current_count = server_cycle.get("updated_pairs", len(seen))
    if server_read and (current_count != len(seen) or len(confirmed) != len(expected)):
        issues.add("server_count_mismatch")
    return {"status": status, "counts": counts, "skips": dict(reasons), "issues": sorted(issues),
            "evidence": refs, "started_at": n.get("started_at")}, rows


def fingerprint(files):
    def stat(path):
        try:
            s = path.stat()
            return [str(path), s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns]
        except OSError:
            return [str(path), None]
    return sha256(dump([VERSION, {k: stat(p) for k, p in files.items()}]).encode()).hexdigest()


def index(db, manifest, refresh=False):
    spec = json.loads(manifest.read_bytes())
    if not spec or set(spec) - {*MARKERS, *XML, "jobs"}:
        raise ValueError("unknown input")
    files = {k: (manifest.parent / v).resolve() for k, v in spec.items()}
    key = fingerprint(files)
    hit = db.execute("SELECT info FROM cycle WHERE id=?", (key,)).fetchone()
    if hit and not refresh and fingerprint(files) == key:
        return key, json.loads(hit[0]), True
    info, rows = project(files)
    if fingerprint(files) != key:
        raise ValueError("evidence changed during read")
    with db:
        db.execute("DELETE FROM hotel WHERE cycle=?", (key,))
        db.executemany("INSERT INTO hotel VALUES(?,?,?)",
                       ((key, i, dump(v)) for i, v in rows.items()))
        db.execute("INSERT OR REPLACE INTO cycle VALUES(?,?)", (key, dump(info)))
    return key, info, False


def lookup(db, key, number):
    r = db.execute("SELECT detail FROM hotel WHERE cycle=? AND tv=?", (key, number)).fetchone()
    return json.loads(r[0]) if r else {"state": "UNKNOWN", "reason": "not_in_evidence"}


def reasons(row, *, include_updates=False, complete=False):
    flags = []
    if row.get("batch_order_unavailable"):
        flags.append("batch_order_unavailable")
    if row.get("batch_order_mismatch"):
        flags.append("batch_order_mismatch")
    if row.get("held"):
        flags.append("held")
    if row.get("unknown"):
        flags.append("UNKNOWN")
    for prefix in ("receipt_record_", "prior_receipt_record_"):
        flags.extend(prefix + error for error in ("mismatch", "unavailable") if row.get(prefix + error))
    flags.extend("receipt_xml_" + field for field in row.get("receipt_xml_errors", []))
    flags.extend(row.get("feed_batch", {}).values())
    if row.get("preflight"):
        prefix = "preflight." if complete else ""
        flags.extend(prefix + row["preflight"][k] for k in ("error", "reason", "terminal"))
    flags.extend(r for r in row.get("skipped", []) if complete or r != "no_fresh_observation")
    if complete:
        flags.extend("promoted." + r for r in row.get("promoted_skip", []))
        prior = row.get("prior_feed")
        if prior and (row.get("updated") or not prior["matched"] or not verified_pair(prior["posts"])):
            flags.append("prior_feed_unconfirmed")
    for _, _, result, reason in row.get("promoted", []):
        if result not in ("already_current", "updated", "previous_edit_reconciled"):
            flags.append(result if reason == "none" else reason)
        elif include_updates and result != "already_current":
            flags.append("promoted_" + result)
    return flags


def compact(db, args):
    report = getattr(args, "report", False)

    db.execute("CREATE TABLE IF NOT EXISTS cycle(id TEXT PRIMARY KEY,info TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS hotel(cycle TEXT,tv INTEGER,detail TEXT,PRIMARY KEY(cycle,tv))")
    key, info, cache = index(db, args.manifest, args.refresh)
    prev = None
    if args.previous:
        prev, old, _ = index(db, args.previous, args.refresh)
    out = {"cycle": key[:16], "cached": cache, "issues": info["issues"]}
    if info["issues"] or info["counts"]["unknown_hotels"]:
        out["evidence_status"] = "UNKNOWN"
    if prev and (old["issues"] or old["counts"]["unknown_hotels"]):
        out["previous_evidence_status"] = "UNKNOWN"
    if args.hotel:
        out.update(tv=args.hotel, current=lookup(db, key, args.hotel))
        if out["current"].get("state") == "UNKNOWN":
            out["evidence_status"] = "UNKNOWN"
        if prev:
            out.update(previous=lookup(db, prev, args.hotel), previous_issues=old["issues"])
        return out
    out.update({k: v for k, v in info.items() if k != "evidence"})
    if not report and not prev and cache and not args.proof and not args.full_page and args.page == 1:
        return {"cycle": key[:16], "cached": True, "unchanged": True, "issues": info["issues"],
                "status": info["status"], "unknown_hotels": info["counts"]["unknown_hotels"],
                "evidence_status": out.get("evidence_status", "indexed")}
    if args.proof:
        out["evidence"] = info["evidence"]
    if prev:
        out.update(previous=prev[:16], previous_issues=old["issues"], previous_status=old["status"],
                   differences={k: v - old["counts"][k] for k, v in info["counts"].items()
                                if type(v) is int and type(old["counts"].get(k)) is int
                                and v != old["counts"][k]})
    changes = []
    if report:
        by_reason, previous_by_reason, xml_changes = defaultdict(list), defaultdict(list), {}
    not_scanned = info["status"]["publication"] == "blocked" and info["counts"]["scanned_pairs"] == 0
    # Ignore the routine transition from "updated" to "unchanged" with the same content.
    for number, now, before in db.execute("""
        SELECT ids.tv,n.detail,b.detail FROM
          (SELECT tv FROM hotel WHERE cycle=? UNION SELECT tv FROM hotel WHERE cycle=?) ids
        LEFT JOIN hotel n ON n.cycle=? AND n.tv=ids.tv
        LEFT JOIN hotel b ON b.cycle=? AND b.tv=ids.tv ORDER BY ids.tv
    """, (key, prev, key, prev)):
        row, prior = json.loads(now or "{}"), json.loads(before or "{}")
        if prev:
            flags = [k for k in ("tg", "max", "skipped", "held", "unknown", "unresolved", "promoted",
                                  "promoted_skip", "proof", "feed_batch", "preflight", "prior_feed")
                     if row.get(k) != prior.get(k)]
            if not now or not before:
                flags.append("absent_now" if not now else "new")
            if not_scanned and any(prior.get(k) for k in ("held", "unknown", "skipped", "feed_batch", "preflight")):
                flags.append("not_scanned")
            if prior.get("unknown") and not row.get("unknown"):
                flags.append("previous_UNKNOWN")
        else:
            flags = ["updated"] if row.get("updated") else []
            if row.get("prior_feed"):
                flags.append("prior_feed")
        flags.extend(reasons(row, include_updates=not prev))
        if report:
            if "latest_matches_current" in row.get("prior_feed", {}):
                out.setdefault("prior_overlaps", {})[number] = {
                    "latest_matches_current": row["prior_feed"]["latest_matches_current"],
                    "prior_amount": row["prior_feed"]["amount"], "current_amount": row["amount"],
                    "prior_posts": row["prior_feed"]["posts"], "current_posts": row["posts"]}
            current_reasons = set(reasons(row, complete=True))
            if "not_scanned" in flags:
                current_reasons.add("not_scanned")
            for reason in sorted(current_reasons):
                by_reason[reason].append(number)
            if prev:
                for reason in sorted(set(reasons(prior, complete=True))):
                    previous_by_reason[reason].append(number)
                for field in ("tg", "max"):
                    if field in flags:
                        xml_changes.setdefault(number, {})[field] = {
                            "before": prior.get(field), "after": row.get(field)}
        if flags:
            changes.append([number, sorted(set(flags))])
    if report:
        out.update(hotels=changes, total=len(changes), page=1, next_page=None,
                   by_reason=dict(by_reason), xml_changes=xml_changes)
        if prev:
            out["previous_by_reason"] = dict(previous_by_reason)
        return out
    start = (args.page - 1) * args.limit
    out.update(total=len(changes), page=args.page, next_page=args.page+1 if start+args.limit < len(changes) else None,
               hotels=changes[start:start+args.limit])
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--hotel", type=int)
    parser.add_argument("--page", type=int)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--full-page", action="store_true", help="show page even on cache hits")
    parser.add_argument("--proof", action="store_true")
    parser.add_argument("--report", action="store_true",
                        help="all changes, XML comparisons and reason groups in one pass")
    args = parser.parse_args()
    if args.report and (args.hotel is not None or args.page is not None or args.limit is not None or args.full_page):
        parser.error("--report cannot be combined with --hotel, --page, --limit or --full-page")
    args.page = 1 if args.page is None else args.page
    args.limit = 20 if args.limit is None else args.limit
    if args.page < 1 or args.limit < 1 or (args.hotel is not None and args.hotel < 1):
        parser.error("positive page, limit and TVID required")
    os.umask(0o077)
    try:
        if args.cache:
            # Never open an evidence path for SQLite, even via a hard link.
            for file in [args.manifest, args.previous]:
                if file is None:
                    continue
                for source in [file, *(file.parent / p for p in json.loads(file.read_bytes()).values())]:
                    if args.cache.resolve() == source.resolve() or (
                            args.cache.exists() and source.exists() and args.cache.samefile(source)):
                        raise ValueError("cache aliases input")
        with sqlite3.connect(args.cache or ":memory:") as db:
            result = compact(db, args)
    except (OSError, sqlite3.Error, ValueError, KeyError, TypeError, AttributeError, IndexError):
        print(dump({"evidence_status": "UNKNOWN", "issues": ["invalid_input_or_index"]}))
        return 2
    print(dump(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
