"""Assemble the three reviewed PRICE source extractions in a scratch carrier.

Fixture/review only. Does not change current runtime admission or install anything.
The exact old publisher pins, installed-SHA check, journal and schema guards stay
in the resulting editor/driver. Do not treat this bundle as a production switch.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
CARRIER = "b111df1fb4b2003970142b30a54ae459b750903f"
OPS = "tools/direct_demand/operations/"
PATCHES = [
    ("price-observation-extraction-preview.diff", "749f9dfe29b0749f287e66b1040d332061c536df"),
    ("price-adapter-v1-preview.diff", "3313cce3786dce2333bac7c7e46e831a0e79486c"),
    ("price-editor-write-boundary-preview.diff", "cbc89818ca6800ac1f1734dcba19ab554024f165"),
]


def need(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def assemble(repo):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(repo), *args])
    need(git("rev-parse", "HEAD").decode().strip() == CARRIER, "wrong scratch carrier")
    need(not git("status", "--porcelain", "--untracked-files=all"), "scratch not clean")
    ops = repo / OPS
    builder = ops / "build-monitor-price-hook.py"
    editor = ops / "update-commercial-price-20261104-remaining1.php"
    driver = ops / "monitor-price-after-collection.php"
    originals = {p.name: p.read_bytes() for p in (builder, editor, driver)}
    for name, digest in PATCHES:
        patch = ROOT / name
        need(blob(patch.read_bytes()) == digest, "unexpected patch bytes: " + name)
        # Both reader and editor patch touch adjacent lines in the builder.
        # Apply their non-overlapping PHP hunks, then combine builder anchors.
        git("apply", "--check", "--exclude=" + OPS + builder.name, str(patch))
        git("apply", "--exclude=" + OPS + builder.name, str(patch))
    need(builder.read_bytes() == originals[builder.name], "builder changed before integration")

    def replace_once(s, old, new):
        need(s.count(old) == 1, "unexpected source anchor: " + old[:100])
        return s.replace(old, new, 1)

    s = builder.read_text()
    editor_line = next(l + "\n" for l in s.splitlines() if l.startswith("editor = source("))
    driver_line = next(l + "\n" for l in s.splitlines() if l.startswith("driver = source("))
    s = replace_once(s, editor_line, editor_line + '''
write_marker = "require_once __DIR__.'/monitor-price-editor-write-v1.php';\\n"
assert editor.count(write_marker) == 1
editor = editor.replace(write_marker, source('monitor-price-editor-write-v1.php'), 1)
'''.lstrip("\n"))
    s = replace_once(s, driver_line, driver_line + '''
reader_marker = "require_once __DIR__.'/monitor-price-observation-reader.php';\\n"
reader_header = "require_once __DIR__.'/monitor-price-hook-contract.php';\\n"
reader = source('monitor-price-observation-reader.php')
assert driver.count(reader_marker) == 1 and reader.startswith(reader_header)
driver = driver.replace(reader_marker, reader[len(reader_header):], 1)
'''.lstrip("\n"))
    builder.write_text(s)
    # Preserve source-based assertions after moving their target functions.
    # No reconstruction of executable code or substitution of a fake editor:
    # the existing assertions inspect the real new write module.
    hook_test = ops / "test-monitor-price-hook.php"
    s = hook_test.read_text()
    start = s.index('$progressStart=strpos($editorSource,')
    end = s.index("$pacingSource=str_replace(", start)
    old = s[start:end]
    new = old.replace(
        '$progressStart=strpos($editorSource,',
        "$writeSource=file_get_contents(__DIR__.'/monitor-price-editor-write-v1.php');\n"
        "hook_test_check(is_string($writeSource),'editor_write_module_missing');\n"
        '$progressStart=strpos($writeSource,'
    ).replace('strpos($editorSource,', 'strpos($writeSource,').replace('substr($editorSource,', 'substr($writeSource,')
    old_end = '''strpos($writeSource,"\\n    }\\n    ".'$out[\\'ok\\']=true;',$flushAt)'''
    new_end = '''strpos($writeSource,"\\n    }\\n}",$flushAt)'''
    new = replace_once(new, old_end, new_end)
    hook_test.write_text(replace_once(s, old, new))
    # Verify exact reviewed source hashes, not a dynamically accepted new hash.
    # Historical roster checks keep their SHA guard on the reviewed candidate.
    contract = ops / "monitor-price-hook-contract.php"
    need(hashlib.sha256(contract.read_bytes()).hexdigest() == "770cb3d4a7752d1175ce74811cc14d4ae3fe0dc269586400c0fc5162518a1221",
         "combined contract differs from exact reviewed insertion")
    for name in ("test-monitor-price-expansion877.py", "test-monitor-price-expansion1000.py"):
        source_test = ops / name
        source_test.write_text(replace_once(source_test.read_text(),
            "438966058ce8972104f599400881a21b41ed5e5aba9b739645915ce924ef9018", "770cb3d4a7752d1175ce74811cc14d4ae3fe0dc269586400c0fc5162518a1221"))
    # Existing roster exclusion assertion was silently skipped after an earlier unset.
    # Reload the exact same reviewed roster so every existing row is checked.
    s = hook_test.read_text()
    hook_test.write_text(replace_once(s, "foreach($ads19Roster['rows'] as $row){",
        "$ads19Roster=json_decode(gzdecode(file_get_contents(__DIR__.'/monitor-price-expanded-roster-20261111.json.gz')),true,64,JSON_THROW_ON_ERROR);\n"
        "hook_test_check(count($ads19Roster['rows'])===1000,'price_roster_scope_changed');\n"
        "foreach($ads19Roster['rows'] as $row){"))
    link_test = ops / "test-monitor-price-link.php"
    s = link_test.read_text()
    s = replace_once(s, "// Guard the actual editor wiring, including readback before a successful receipt.\n",
        "// Guard the actual editor wiring, including readback before a successful receipt.\n"
        "$writeSource=file_get_contents(__DIR__.'/monitor-price-editor-write-v1.php');\n"
        "pl_check(is_string($writeSource),'editor write module present');\n")
    s = replace_once(s, " pl_check(str_contains($source,$guard),'editor wires '.$guard);",
        " pl_check(str_contains($source,$guard)||str_contains($writeSource,$guard),'editor wires '.$guard);")
    # Readback/receipt order and completed operation skip remain tested on the
    # executable write module. Provider binding counts remain exact across it.
    s = replace_once(s, '''strpos($source,"'max_final_price_link_not_verified_no_retry'")<strpos($source,"\\$receipt['price_link_verified']=true")''',
        '''strpos($writeSource,"'max_final_price_link_not_verified_no_retry'")<strpos($writeSource,"\\$receipt['price_link_verified']=true")''')
    s = replace_once(s, '''str_contains($source,"if(isset(\\$state['posts'][\\$key]))''',
        '''str_contains($writeSource,"if(isset(\\$state['posts'][\\$key]))''')
    s = replace_once(s, '''pl_check(substr_count($source,'MaxTransport::request(')===1&&substr_count($source,'$response=tg(')===1,'no extra provider write path');''',
        '''pl_check(substr_count($source,'MaxTransport::request(')===1&&substr_count($source,"'tg',")===1
    &&substr_count($source,'monitor_price_editor_write_v1(')===1
    &&substr_count($writeSource,'$response=$telegramWrite(')===1&&substr_count($writeSource,'$response=$maxWrite(')===1
    &&!str_contains($writeSource,'MaxTransport::request(')&&!str_contains($writeSource,'$response=tg('),'no extra provider write path');''')
    link_test.write_text(s)
    # Independent guard preservation assertions on exact source ranges.
    orig_editor = originals[editor.name].decode()
    final_editor = editor.read_text()
    prefix = "try {\n    if(PHP_SAPI!=="
    before_loop = "    $out['preflight_existing_messages']="
    def span(v, a, b):
        i = v.index(a)
        return v[i:v.index(b, i)]
    need(span(orig_editor, prefix, before_loop) == span(final_editor, prefix, before_loop),
         "manifest/schema/source/journal/plan admission changed")
    old_driver = originals[driver.name].decode()
    new_driver = driver.read_text()
    need(span(old_driver, "function hook_runtime():string {", "/** Aggregate elapsed") ==
         span(new_driver, "function hook_runtime():string {", "/** Aggregate elapsed"), "runtime pin gate changed")
    need(span(old_driver, "    $root='/var/www/anytoour/data/www/app.anytoour.ru';", "    $today=new DateTimeImmutable(") ==
         span(new_driver, "    $root='/var/www/anytoour/data/www/app.anytoour.ru';", "    $today=new DateTimeImmutable("),
         "runtime/state lock/pending gate changed")
    status = git("status", "--porcelain", "--untracked-files=all").decode().splitlines()
    need(all(x[3:].startswith(OPS) for x in status), "non-carrier scope changed")
    print("PRICE_COMBINED_REVIEW_ASSEMBLED " + json.dumps(dict(carrier=CARRIER,
          patches=len(PATCHES), files=len(status), original_runtime_admission_preserved=True,
          production_writes=0, write_admission=False)), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scratch-carrier", type=Path, required=True)
    assemble(parser.parse_args().scratch_carrier.resolve())
