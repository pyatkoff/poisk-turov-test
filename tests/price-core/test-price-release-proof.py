"""Historical replay of a completed MAX PR run; never a fresh release check."""
import argparse
import copy
import importlib.util
import json
from pathlib import Path
import subprocess

spec = importlib.util.spec_from_file_location(
    "price_release_proof", Path(__file__).with_name("price-release-proof.py"))
proof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proof)
p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--repo", type=Path, required=True)
p.add_argument("--bundle", type=Path, required=True)
p.add_argument("--digest", required=True)
p.add_argument("--archive", type=Path, required=True)
a = p.parse_args()
archive = json.loads(a.archive.read_text())
run, jobs = archive["run"], archive["page"]
assert run["status"] == "completed" and run["conclusion"] == "success"
assert jobs["total_count"] == len(jobs["jobs"]) == 19
base = "9f6d77f6f75dbbeedddd0eda70ccadabe65a7f83"
head = "c1b0b2c5f2d8d0e4a63516ae7ce907fa0ff6affc"
tested = "4ed59661c3ead7001e39418a9efca741f80c8813"
checks = 0


def call(r=run, j=jobs, b=base, h=head, release=tested, digest=a.digest):
    return proof.verify(a.repo, a.bundle, digest, r, j, 46304100983, 1806, b, h, release)


def good(label, result):
    global checks
    assert result["compatible"] is True and result["checked"] == 23
    assert result["ancestry_checked"] is True
    assert result["release_admission"] is False and result["write_admission"] is False
    checks += 1
    print("PASS", label, flush=True)


def bad(label, **kwargs):
    global checks
    try:
        call(**kwargs)
    except (ValueError, KeyError, TypeError, IndexError, subprocess.CalledProcessError):
        checks += 1
        print("PASS reject", label, flush=True)
        return
    raise AssertionError("incorrectly accepted " + label)


actual = call()
assert actual["tested_merge_sha"] == tested
assert actual["aggregate_success"] is True
print("PRICE_ARCHIVED_GATE_REPLAY", json.dumps(actual), flush=True)
good("archived GitHub gate metadata and tree", actual)

for label, change in [
    ("fake green without independent workflow", lambda x: x.update(referenced_workflows=[])),
    ("wrong external revision", lambda x: x["referenced_workflows"][0].update(sha="0"*40)),
    ("wrong repository", lambda x: x["repository"].update(id=0)),
    ("wrong head", lambda x: x.update(head_sha=base)),
    ("wrong event", lambda x: x.update(event="workflow_dispatch")),
    ("replayed attempt", lambda x: x.update(run_attempt=2)),
    ("wrong base", lambda x: x["pull_requests"][0]["base"].update(sha=head)),
    ("wrong PR", lambda x: x["pull_requests"][0].update(number=1805)),
]:
    r = copy.deepcopy(run)
    change(r)
    bad(label, r=r)

# Even a successful job with the expected name cannot substitute missing
# provenance. Check both source run and individual required steps.
for label, change in [
    ("truncated job list", lambda x: x.update(total_count=x["total_count"]+1)),
    ("missing gate job", lambda x: (x.update(jobs=[j for j in x["jobs"] if j["name"]!=proof.JOB]),
                                   x.update(total_count=len(x["jobs"])))),
    ("duplicate job", lambda x: (x["jobs"].append(copy.deepcopy(x["jobs"][0])),
                                 x.update(total_count=len(x["jobs"])))),
    ("skipped gate", lambda x: next(j for j in x["jobs"] if j["name"]==proof.JOB).update(conclusion="skipped")),
    ("wrong gate head", lambda x: next(j for j in x["jobs"] if j["name"]==proof.JOB).update(head_sha=base)),
    ("wrong gate attempt", lambda x: next(j for j in x["jobs"] if j["name"]==proof.JOB).update(run_attempt=2)),
    ("required step not run", lambda x: next(s for s in next(j for j in x["jobs"] if j["name"]==proof.JOB)["steps"] if s["name"]==proof.STEPS[-1]).update(conclusion="skipped")),
]:
    j = copy.deepcopy(jobs)
    change(j)
    bad(label, j=j)

bad("different final release tree", release=base)
bad("mutable release reference", release="HEAD")
bad("wrong bundle digest", digest="0"*64)

# An identical tree in a separately created squash commit must be checked
# again at the actual release SHA. This object exists only in CI scratch.
tree = proof.git(a.repo, "rev-parse", tested+"^{tree}").decode().strip()
squash = subprocess.check_output(
    ["git","-C",str(a.repo),"-c","user.name=PRICE fixture",
     "-c","user.email=fixture@example.invalid","commit-tree",tree,"-p",base,
     "-m","fixture-only same-tree squash"], text=True).strip()
assert squash != tested
good("rechecked squash with identical tree", call(release=squash))

r = copy.deepcopy(run)
r.update(status="completed", conclusion="failure")
out = call(r=r)
assert out["aggregate_success"] is False
good("failed aggregate cannot grant release", out)
print(f"PRICE_RELEASE_TREE_PROOF_OK checks={checks} writes=0 release_admission=false", flush=True)
