"""Conservative static include inventory, not an executable closure or admission.

Read only Git objects of an exact APP revision. Inspect every currently pinned
PHP file, even if it is not reached on ordinary PRICE runs. Also seed the
installation's config.php, which may be supplied outside the Git checkout.
A dynamic include, a missing file, or an unpinned edge is an audit finding,
never grounds for removing an existing pin. Do not load any APP PHP.
"""
import argparse
import importlib.util
import json
import posixpath
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("surface", ROOT/"price-publishing-preflight.py")
surface = importlib.util.module_from_spec(spec)
spec.loader.exec_module(surface)
PATH = re.compile(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*\.php\Z")


def path_ok(p):
    return bool(PATH.fullmatch(p)) and all(x not in (".", "..") for x in p.split("/"))


def tokens(source):
    out = subprocess.check_output(["php", str(ROOT/"tokenize-price-includes.php")],
                                  input=source, timeout=15)
    return json.loads(out)


def resolve(path, edge):
    if edge["base"] not in ("dir", "parent"):
        return None
    directory = posixpath.dirname(path)
    if edge["base"] == "parent":
        if not directory:
            return None  # dirname of the checkout root is outside the tree
        directory = posixpath.dirname(directory)
    # __DIR__ is already absolute. Normalize relative to repository root.
    target = posixpath.normpath(posixpath.join(directory, edge["suffix"].lstrip("/")))
    return target if path_ok(target) else None


def tree_entry(repo, sha, path):
    surface.need(path_ok(path), "invalid audit path")
    raw = surface.git(repo, "ls-tree", "-z", sha, "--", path)
    rows = raw.split(b"\0")
    if len(rows) == 1:
        return None
    surface.need(len(rows) == 2 and not rows[-1], "ambiguous tree path")
    header, name = rows[0].split(b"\t", 1)
    mode, kind, oid = header.decode().split()
    surface.need(name.decode() == path, "tree path changed")
    if kind != "blob" or mode not in ("100644", "100755"):
        return {"mode": mode, "kind": kind, "oid": oid, "regular": False}
    return {"mode": mode, "kind": kind, "oid": oid, "regular": True}


def audit(repo, sha, pins, extra_roots=("config.php",), limit=200):
    surface.exact_commit(repo, sha)
    pending = sorted({p for p in pins if p.endswith(".php")} | set(extra_roots))
    roots = list(pending)
    visited, edges = {}, []
    while pending:
        path = pending.pop(0)
        if path in visited:
            continue
        surface.need(len(visited) < limit, "dependency inventory exceeds bound")
        entry = tree_entry(repo, sha, path)
        visited[path] = {"pinned": path in pins, "entry": entry}
        if not entry or not entry["regular"]:
            continue
        raw = surface.git(repo, "cat-file", "blob", entry["oid"])
        surface.need(len(raw) <= 4000000, "oversized PHP dependency")
        for edge in tokens(raw):
            target = resolve(path, edge)
            edges.append({"from": path, "line": edge["line"], "kind": edge["kind"],
                          "to": target, "resolution": "literal" if target else "unresolved"})
            if target and target not in visited:
                pending.append(target)
    tracked = {p for p, v in visited.items() if v["entry"] and v["entry"]["regular"]}
    return dict(candidate_sha=sha, existing_pins=len(pins), roots=roots,
                tracked_php=len(tracked),
                pinned_php=sorted(tracked & pins.keys()),
                additional_php=sorted(tracked - pins.keys()),
                missing_or_nonregular=sorted(set(visited)-tracked),
                unresolved_edges=[e for e in edges if e["to"] is None],
                files=visited, edges=edges, audit_only=True,
                complete_executed_closure=False, write_admission=False)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, required=True)
    p.add_argument("--candidate", required=True)
    p.add_argument("--bundle", type=Path, required=True)
    p.add_argument("--digest", required=True)
    p.add_argument("--report", type=Path, required=True)
    a = p.parse_args()
    pins, _ = surface.bundle_manifest(a.bundle, a.digest)
    result = surface.verify(a.repo, a.candidate, a.bundle, a.digest)
    surface.need(result["compatible"] is True and result["checked"] == 23,
                 "original PRICE pins must remain compatible")
    report = audit(a.repo, a.candidate, pins)
    known = {"integrations/ChannelPostIncomingAdapter.php",
             "services/DiagnosticLogger.php", "services/LegacyActionClassifier.php",
             "services/TourSearchHandoffService.php", "services/ChildAgeValueContract.php"}
    surface.need(known <= set(report["additional_php"]), "known transitive edges lost")
    surface.need("config.php" in report["missing_or_nonregular"],
                 "external config boundary changed; review explicitly")
    a.report.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n")
    summary = {k: v for k, v in report.items() if k not in ("files", "edges")}
    summary["literal_edges"] = sum(e["to"] is not None for e in report["edges"])
    print(json.dumps(summary, ensure_ascii=False), flush=True)
    print("PRICE_DEPENDENCY_AUDIT_OK writes=0 complete_executed_closure=false", flush=True)


if __name__ == "__main__":
    main()
