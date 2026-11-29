"""Create separate observation and publisher-review packages from the exact tested assembly.

No deploy, no production paths, no admission. The CLI only reads saved exports;
the publisher candidate is stored separately and is not launched by this code.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

EXPECTED_BUNDLE = "72a58e79fdc4b7bde547a5a5e2f17cd7cda6dbb5f7d42073bea02f82f07b900d"
ROOT = Path(__file__).resolve().parent


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(ops, bundle, out):
    if digest(bundle) != EXPECTED_BUNDLE:
        raise RuntimeError("combined reviewed bundle changed")
    out.mkdir(mode=0o700, parents=False, exist_ok=False)
    core, writer = out/"observation", out/"publisher-review-only"
    core.mkdir(); writer.mkdir()
    for name in ("monitor-price-contract.php", "monitor-price-hook-contract.php",
                 "monitor-price-observation-reader.php", "monitor-price-observation-core.php"):
        shutil.copyfile(ops/name, core/name)
    shutil.copyfile(ops/"monitor-price-expanded-roster-20261111.json.gz", core/"roster.json.gz")
    shutil.copyfile(ROOT/"price-observation-cli-v1.php", core/"price-observation-cli-v1.php")
    shutil.copyfile(bundle, writer/"monitor-price-hook.php")
    files = {p.relative_to(out).as_posix(): digest(p) for p in sorted(out.rglob("*")) if p.is_file()}
    (out/"review-manifest.json").write_text(json.dumps(dict(format="anytour-price-review-release-v1",
        source_carrier="b111df1fb4b2003970142b30a54ae459b750903f", roster_pairs=1000,
        publisher_bundle_sha256=EXPECTED_BUNDLE, files=files,
        production_admission=False, publisher_enabled=False), indent=2)+"\n")
    print("PRICE_REVIEW_RELEASE_BUILT", json.dumps(dict(files=len(files), roster_pairs=1000,
          publisher_bundle_sha256=EXPECTED_BUNDLE, production_admission=False)))


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ops", type=Path, required=True)
    p.add_argument("--bundle", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    a=p.parse_args()
    build(a.ops,a.bundle,a.out)
