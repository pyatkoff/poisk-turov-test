"""Independent, read-only release-tree evidence; no merge or write permission.

Invoke from a separately trusted PRICE revision. Run/job metadata must be
obtained directly from GitHub by that authority, never uploaded by the
candidate. Existing release-priority, full CI, runtime admission and
publisher checks remain mandatory. This only proves PRICE compatibility.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess

spec = importlib.util.spec_from_file_location(
    "price_surface", Path(__file__).with_name("price-publishing-preflight.py"))
surface = importlib.util.module_from_spec(spec)
spec.loader.exec_module(surface)
need, git = surface.need, surface.git

MAX_REPO = "pyatkoff/max-search-bot"
MAX_ID = 1342493152
VERIFIER = "184eb5a0a1d44e3deb5f0d6c2e04a5c4cffda867"
EXTERNAL = "pyatkoff/poisk-turov-test/.github/workflows/price-publishing-preflight.yml@" + VERIFIER
SCOPE = MAX_REPO + "/.github/workflows/ci-change-scope.yml@"
JOB = "price-preflight / Verify PRICE publishing surface"
STEPS = [
    "Require actual MAX pull request identity",
    "Checkout independent PRICE verifier",
    "Checkout exact reviewed PRICE carrier",
    "Build and verify trusted PRICE bundle",
    "Fetch candidate as Git objects and prove its parents",
    "Reject real historical incompatible MAX tree",
    "Require compatibility of the exact PR merge candidate",
]


def verify(repo, bundle, digest, run, page, run_id, pr, base, head, release):
    for sha in (base, head, release):
        surface.exact_commit(repo, sha)
    need(git(repo, "rev-parse", "--is-shallow-repository").strip() == b"false",
         "complete commit graph required")
    need(run["id"] == run_id and run["event"] == "pull_request"
         and run["path"] == ".github/workflows/regression-tests.yml"
         and run["name"] == "Regression tests" and run["head_sha"] == head
         and run["run_attempt"] == 1, "wrong regression run or attempt")
    for field in ("repository", "head_repository"):
        need(run[field]["full_name"] == MAX_REPO and run[field]["id"] == MAX_ID,
             "wrong run repository")
    prs = run["pull_requests"]
    need(len(prs) == 1 and prs[0]["number"] == pr
         and prs[0]["base"]["ref"] == "main" and prs[0]["base"]["sha"] == base
         and prs[0]["head"]["sha"] == head
         and prs[0]["base"]["repo"]["id"] == MAX_ID
         and prs[0]["head"]["repo"]["id"] == MAX_ID, "wrong PR/base/head")
    refs = run["referenced_workflows"]
    matches = [w for w in refs if w["path"].split("@")[0] == EXTERNAL.split("@")[0]]
    need(len(matches) == 1 and matches[0]["path"] == EXTERNAL
         and matches[0]["sha"] == VERIFIER, "trusted PRICE workflow not proved")
    scopes = [w for w in refs if w["path"].startswith(SCOPE)]
    need(len(scopes) == 1, "tested merge identity missing")
    tested = scopes[0]["sha"]
    surface.exact_commit(repo, tested)
    need(scopes[0]["path"] == SCOPE + tested
         and scopes[0]["ref"] == f"refs/pull/{pr}/merge", "wrong tested merge ref")
    need(git(repo, "rev-list", "--parents", "-n", "1", tested).decode().split()
         == [tested, base, head], "tested merge parents changed")
    jobs = page["jobs"]
    need(page["total_count"] == len(jobs) and len({j["id"] for j in jobs}) == len(jobs),
         "incomplete or duplicate job page")
    matches = [j for j in jobs if j["name"] == JOB]
    need(len(matches) == 1, "independent PRICE job missing or ambiguous")
    job = matches[0]
    need(job["run_id"] == run_id and job["run_attempt"] == 1
         and job["head_sha"] == head and job["workflow_name"] == run["name"]
         and job["status"] == "completed" and job["conclusion"] == "success",
         "independent PRICE job not successful")
    names = [s["name"] for s in job["steps"]]
    need(all(names.count(s) == 1 for s in STEPS), "required PRICE step missing or ambiguous")
    need([s["name"] for s in job["steps"] if s["name"] in STEPS] == STEPS
         and all(s["status"] == "completed" and s["conclusion"] == "success"
                 for s in job["steps"] if s["name"] in STEPS), "PRICE step not successful")
    tested_tree = git(repo, "rev-parse", tested + "^{tree}").decode().strip()
    release_tree = git(repo, "rev-parse", release + "^{tree}").decode().strip()
    need(tested_tree == release_tree, "release tree differs from tested tree")
    git(repo, "merge-base", "--is-ancestor", base, release)
    direct = surface.verify(repo, release, bundle, digest)
    need(direct["compatible"] is True and direct["checked"] == 23
         and not direct["mismatches"], "release PRICE dependencies incompatible")
    # Compatibility proof, not a release authorization. In particular a draft
    # or an unfinished/failed aggregate may still have a successful PRICE job.
    return dict(run_id=run_id, job_id=job["id"], pull_request=pr, head_sha=head,
                base_sha=base, tested_merge_sha=tested, release_sha=release,
                tree_sha=release_tree, bundle_sha256=digest, checked=23,
                ancestry_checked=True, compatible=True,
                aggregate_success=run["status"] == "completed" and run["conclusion"] == "success",
                write_admission=False, release_admission=False)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, required=True)
    p.add_argument("--bundle", type=Path, required=True)
    p.add_argument("--digest", required=True)
    p.add_argument("--run-json", type=Path, required=True)
    p.add_argument("--jobs-json", type=Path, required=True)
    p.add_argument("--run-id", type=int, required=True)
    p.add_argument("--pr", type=int, required=True)
    p.add_argument("--base", required=True)
    p.add_argument("--head", required=True)
    p.add_argument("--release", required=True)
    a = p.parse_args()
    try:
        result = verify(a.repo, a.bundle, a.digest, json.loads(a.run_json.read_text()),
                        json.loads(a.jobs_json.read_text()), a.run_id, a.pr,
                        a.base, a.head, a.release)
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.CalledProcessError) as error:
        print(json.dumps(dict(compatible=False, error=str(error), write_admission=False,
                              release_admission=False)))
        return 2
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
