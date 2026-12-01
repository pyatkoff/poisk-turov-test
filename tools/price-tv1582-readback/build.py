"""Package the reviewed #5388 CLI as a named collector release artifact."""

import hashlib
import sys
from pathlib import Path


SOURCE_SHA = "ad30fb6742b77bee48bfeb8c3101c3146f4988e62bcb2a23ac1aa7725e26e2bb"
HEADER = b"<?php\ndeclare(strict_types=1);\n"
CLI_GATE = b"if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }\n"


def package(output):
    source = Path(__file__).with_name("diagnose.php").read_bytes()
    if hashlib.sha256(source).hexdigest() != SOURCE_SHA or not source.startswith(HEADER):
        raise ValueError("reviewed TV1582 source changed")
    data = HEADER + CLI_GATE + source[len(HEADER):]
    digest = hashlib.sha256(data).hexdigest()
    artifact = output / f"price-tv1582-readback-{digest}.php"
    artifact.write_bytes(data)
    return artifact


if __name__ == "__main__":
    print(package(Path(sys.argv[1])))
