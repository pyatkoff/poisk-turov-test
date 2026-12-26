"""Pure PRICE reconciliation decisions. No filesystem, SQL, SSH or provider effects.
Legacy global pending markers require full exact receipt reconciliation first.
Future per-day intents may be closed only from simultaneous readback of both
aggregate digests, under the same runtime release and lock owner.
"""
from datetime import datetime, timezone
import re

HEX = re.compile(r"[0-9a-f]{64}\Z")
KINDS = ("exact", "coarse")


def identity(value):
    if not isinstance(value, dict) or set(value) != set(KINDS):
        return None
    clean = {}
    for kind in KINDS:
        row = value[kind]
        if not isinstance(row, dict) or not HEX.fullmatch(str(row.get("sha256", ""))):
            return None
        groups, obs = row.get("groups"), row.get("observations")
        if type(groups) is not int or type(obs) is not int or not 0 <= groups <= obs:
            return None
        clean[kind] = (row["sha256"], groups, obs)
    return clean


def reconcile_day(intent, readback, *, lock_held=False, original_id=None):
    """Never retry a mutation here; return a decision for the existing owner.
    Caller must provide readback of BOTH datasets from one consistent snapshot.
    A legacy/global pending object has no baseline/candidate day intent and is
    explicitly not eligible for auto close by this helper.
    """
    if lock_held is not True or not isinstance(intent, dict) or not isinstance(readback, dict):
        return "hold_missing_proof"
    if intent.get("version") != 2 or not original_id or intent.get("operation_id") != original_id:
        return "hold_legacy_or_identity"
    if not isinstance(intent.get("day"), str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", intent["day"]) or intent.get("day") != readback.get("day"):
        return "hold_scope_mismatch"
    if readback.get("consistent_snapshot") is not True or not isinstance(intent.get("runtime_release"), str) or not intent["runtime_release"] or readback.get("runtime_release") != intent.get("runtime_release"):
        return "hold_scope_mismatch"
    before, after, actual = map(identity, (intent.get("baseline"), intent.get("candidate"), readback.get("datasets")))
    if not before or not after or not actual:
        return "hold_missing_digests"
    # The dispatcher records the intent only after candidate verification.
    old_only = intent.get("old_only")
    if not isinstance(old_only, dict) or set(old_only) != set(KINDS) or any(type(old_only[k]) is not int or old_only[k] != 0 for k in KINDS) or intent.get("source_verified") is not True:
        return "hold_unverified_candidate"
    # The two aggregates commit atomically. An unchanged candidate equals both
    # baseline and candidate; journal can then safely record no-op completion.
    if actual == after:
        return "close_committed_no_replay"
    if actual == before:
        return "close_not_applied_no_replay"
    return "quarantine_day_inconsistent"


def preparation_result(*, stage, write_started, source_verified=False):
    """Failure before any transaction is not an unknown production mutation.
    Only the same per-day scope is quarantined after uncertain apply; never infer
    safety after a start simply because an exception/transport failure occurred.
    """
    if write_started is False and stage in {"manifest", "archive", "source_parity", "rehearsal"}:
        return "defer_before_write"
    if stage == "ready" and write_started is False and source_verified is True:
        return "prepare_exact_day_intent"
    return "quarantine_day_requires_readback"


def fresh_manifest(manifest, now):
    """A freshly generated manifest does not prove a current quote."""
    try:
        if not isinstance(now, datetime) or now.tzinfo is None:
            return False
        ts = datetime.fromisoformat(manifest["generated_at"].replace("Z", "+00:00"))
        age = (now.astimezone(timezone.utc) - ts.astimezone(timezone.utc)).total_seconds()
        return ts.tzinfo is not None and 0 <= age < 7200
    except (TypeError, ValueError, KeyError, AttributeError):
        return False
