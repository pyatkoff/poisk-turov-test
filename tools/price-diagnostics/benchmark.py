"""Local, repeatable before/after measurements. Prints sizes only."""
import json
from pathlib import Path
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter


def benchmark(previous, current, cache):
    cli = Path(__file__).with_name("price_diag.py")

    def run(*args):
        start = perf_counter()
        output = subprocess.check_output([sys.executable, "-B", cli, current, "--cache", cache, *args])
        return output, 1000 * (perf_counter() - start)

    def measure(name, *args):
        samples = [run(*args) for _ in range(7)]
        print(name, len(samples[-1][0]), round(median(ms for _, ms in samples), 2))

    publisher = current.parent / json.loads(current.read_bytes())["publisher"]
    print("publisher_input_bytes", publisher.stat().st_size)
    print("mode output_bytes median_ms")
    summary, _ = run("--refresh")
    print("first_page", len(summary), "-")
    measure("repeat")
    number = str(json.loads(summary)["hotels"][0][0]) if json.loads(summary)["hotels"] else "1"
    measure("hotel_index", "--hotel", number)
    measure("hotel_rebuild", "--hotel", number, "--refresh")
    seen = set()
    page = 1
    size = 0
    while page:
        output, _ = run("--previous", previous, "--page", str(page))
        data = json.loads(output)
        size += len(output)
        for i, _ in data["hotels"]:
            if i in seen:
                raise RuntimeError("duplicate TVID")
            seen.add(i)
        page = data["next_page"]
    if len(seen) != data["total"]:
        raise RuntimeError("incomplete traversal")
    print("comparison_all_pages", size, "-")
    print("unique_reported_hotels", len(seen))
    print("index_bytes", cache.stat().st_size)


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        benchmark(Path(sys.argv[1]), Path(sys.argv[2]), Path(folder) / "benchmark.db")
