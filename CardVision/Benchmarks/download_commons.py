"""Fetch the original, attributed photos for the poker-table smoke benchmark."""

import hashlib
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

BENCHMARKS = Path(__file__).resolve().parent
OUTPUT = BENCHMARKS.parent / ".benchmark-data" / "commons"


def main():
    photos = json.loads((BENCHMARKS / "commons.json").read_text())
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for photo in photos:
        filename = photo["image"]
        local = OUTPUT / filename
        if local.is_file():
            continue
        basename = filename.replace(" ", "_")
        path = hashlib.md5(basename.encode()).hexdigest()
        url = f"https://upload.wikimedia.org/wikipedia/commons/{path[0]}/{path[:2]}/{quote(basename)}"
        request = Request(url, headers={
            "User-Agent": "CardVision public benchmark (https://github.com/mynk322/poker-copilot-ios)"
        })
        with urlopen(request, timeout=30) as response:
            data = response.read()
        temporary = local.with_suffix(".partial")
        temporary.write_bytes(data)
        temporary.replace(local)
    (OUTPUT / "benchmark.json").write_text(json.dumps(photos) + "\n")
    print(f"Wikimedia Commons: {len(photos)} photos")


if __name__ == "__main__":
    main()
