"""Synthetic adversarial include graph; no APP PHP execution."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile

spec = importlib.util.spec_from_file_location(
    "audit", Path(__file__).with_name("price-dependency-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
checks = 0


def check(ok, label):
    global checks
    assert ok, label
    checks += 1
    print("PASS", label)


source = b"""<?php
// require __DIR__.'/comment.php';
$example = "require_once __DIR__.'/string.php';";
require_once __DIR__.'/real.php';
include(dirname(__DIR__).'/unresolved_form.php');
require dirname(__DIR__).'/parent.php';
require $dynamic;
include __DIR__.'/../../outside.php';
"""
edges = audit.tokens(source)
check(len(edges) == 5, "ignore comment and string")
check(audit.resolve("services/root.php", edges[0]) == "services/real.php",
      "resolve literal include")
check(audit.resolve("services/root.php", edges[2]) == "parent.php",
      "resolve explicit parent")
check(edges[3]["base"] is None, "dynamic expression stays unresolved")
check(audit.resolve("services/root.php", edges[4]) is None, "reject path escape")
check(audit.resolve("root.php", edges[2]) is None, "reject root parent")

with tempfile.TemporaryDirectory() as temp:
    repo = Path(temp)
    def git(*args):
        return subprocess.check_output(["git","-C",str(repo),*args]).decode().strip()
    git("init","-q")
    git("config","user.name","Fixture")
    git("config","user.email","fixture@example.invalid")
    (repo/"services").mkdir()
    (repo/"services/root.php").write_text(
        "<?php\nrequire __DIR__.'/leaf.php';\nrequire __DIR__.'/alias.php';\n"
        "require __DIR__.'/missing.php';\nrequire $unknown;\n"
        "throw new RuntimeException('must never execute');\n")
    (repo/"services/leaf.php").write_text("<?php require __DIR__.'/root.php';")
    (repo/"services/alias.php").symlink_to("leaf.php")
    git("add","-A")
    git("commit","-qm","fixture")
    head=git("rev-parse","HEAD")
    pins={"services/root.php":git("rev-parse","HEAD:services/root.php")}
    result=audit.audit(repo,head,pins)
    check(result["pinned_php"]==["services/root.php"] and
          result["additional_php"]==["services/leaf.php"],"cycle terminates and transitive file found")
    check(result["missing_or_nonregular"]==["config.php","services/alias.php","services/missing.php"],
          "missing, external config and symlink retained as findings")
    check(len(result["unresolved_edges"])==1, "dynamic include retained")
    check(result["files"]["services/alias.php"]["entry"]["mode"]=="120000",
          "symlink not traversed")
    check(result["complete_executed_closure"] is False and result["write_admission"] is False,
          "audit cannot grant write admission")
    try:
        audit.audit(repo,head,pins,limit=1)
    except ValueError:
        check(True,"inventory bound fails closed")
    else:
        raise AssertionError("inventory bound ignored")

print(f"PRICE_DEPENDENCY_AUDIT_TESTS_OK checks={checks} writes=0")
