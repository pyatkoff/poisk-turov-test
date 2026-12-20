"""Check the release bytes and the web SAPI without access to AnyTour."""

import hashlib
import http.client
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.dont_write_bytecode = True
from build import CLI_GATE, HEADER, SOURCE_SHA, package


def main():
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        artifact = package(root)
        data = artifact.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        assert artifact.name == f"price-tv1582-readback-{digest}.php"
        assert data.startswith(HEADER + CLI_GATE)
        assert hashlib.sha256(data.replace(HEADER + CLI_GATE, HEADER, 1)).hexdigest() == SOURCE_SHA
        repo = Path(__file__).resolve().parents[2]
        workflow = (repo / ".github/workflows/collect-anytour-tours.yml").read_text()
        relay = repo / "scripts/deploy/price_publisher_relay.py"
        assert relay.read_text().splitlines().count(f"readback_sha = '{digest}'") == 1
        pin = hashlib.sha256(relay.read_bytes()).hexdigest()
        guard = f"""test "$(sha256sum "$relay" | cut -d' ' -f1)" = {pin}"""
        # Preparation and execution must independently authenticate the same relay.
        worker = relay.with_name("price_publication.sh")
        script = worker.read_text()
        worker_pin = hashlib.sha256(worker.read_bytes()).hexdigest()
        worker_guard = f"""[[ "$(sha256sum "$worker" | cut -d' ' -f1)" == {worker_pin} ]] || exit 65"""
        publication = workflow.split("\n  collect-production:", 1)[1].split("\n  price-calculation:", 1)[0]
        assert publication.count(guard) == script.count(guard) == 1
        assert publication.count(worker_guard) == 1
        assert publication.index(guard) < publication.index('worker="$RUNNER_TEMP/price_publication.sh"')
        assert publication.index('worker="$RUNNER_TEMP/price_publication.sh"') < publication.index(worker_guard)
        assert publication.index(worker_guard) < publication.index('source "$worker"')
        assert script.index(guard) < script.index('python3 -I "$relay"')
        subprocess.run(["php", "-n", "-l", str(artifact)], check=True)
        subprocess.run(["php", str(Path(__file__).with_name("test.php"))], check=True)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        server = subprocess.Popen(["php", "-n", "-S", f"127.0.0.1:{port}", "-t", directory],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for method in ["GET", "POST"]:
                for _ in range(100):
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
                    try:
                        conn.request(method, "/" + artifact.name)
                        response = conn.getresponse()
                        assert (response.status, response.read()) == (404, b"")
                        break
                    except ConnectionRefusedError:
                        if server.poll() is not None:
                            raise
                        time.sleep(0.02)
                    finally:
                        conn.close()
                else:
                    raise RuntimeError("PHP web SAPI did not start")
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("TV1582 reviewed CLI package and HTTP GET/POST isolation passed")


if __name__ == "__main__":
    main()
