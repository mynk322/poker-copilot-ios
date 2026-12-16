"""Download pinned CC BY 4.0 RF100 images and produce CardVision/Create ML manifests."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import urlopen

HOST = "https://huggingface.co"
REPO = "LibreYOLO/poker-cards-cxcvz"
REVISION = "34c99d732c18ce7e8dc68fb25e306d1e8c52984e"
SPLITS = {"train": 964, "valid": 193, "test": 128}
SUITS = {"Diamonds": "d", "Hearts": "h", "Spades": "s", "Trefoils": "c"}
# Corrections to class names in the pinned export; see Benchmarks/README.md.
RF100_LABEL_CORRECTIONS = {
    "2c": "3d", "2d": "2h", "2h": "2s", "2s": "2c",
    "3c": "4d", "3d": "3h", "3h": "3s", "3s": "3c",
    "4c": "5d", "4d": "4h", "4h": "4s", "4s": "4c",
    "5c": "Jh", "5d": "5h", "5h": "5s", "5s": "5c",
    "Td": "Th", "Th": "Ts", "Ts": "Tc", "Tc": "2d", "59": "Td",
}


def card_classes(text):
    upstream = []
    for name in re.findall(r"^- (.+)$", text, re.M):
        if name == "'59'":
            upstream.append("59")
        else:
            rank, suit = name.split()
            upstream.append(("T" if rank == "10" else rank) + SUITS[suit])
    classes = [RF100_LABEL_CORRECTIONS.get(code, code) for code in upstream]
    if len(classes) != 53 or set(classes) != {r + s for r in "23456789TJQKA" for s in "cdhs"}:
        raise ValueError("unexpected RF100 classes")
    return classes


def fetch(url):
    for attempt in range(5):
        try:
            with urlopen(url, timeout=45) as response:
                return response.read(), response.headers.get("Link", "")
        except (HTTPError, URLError, TimeoutError) as error:
            if (isinstance(error, HTTPError) and error.code not in (429, 500, 502, 503, 504)) \
                    or attempt == 4:
                raise
            time.sleep(2 ** attempt)


def paths(folder):
    url = f"{HOST}/api/datasets/{REPO}/tree/{REVISION}/{folder}?limit=1000"
    while url:
        raw, link = fetch(url)
        yield from (entry["path"] for entry in json.loads(raw) if entry["type"] == "file")
        match = re.search(r'<([^>]+)>; rel="next"', link)
        url = match.group(1) if match else None


def download(path, root):
    local = root / path
    if not local.is_file():
        data, _ = fetch(f"{HOST}/datasets/{REPO}/resolve/{REVISION}/{quote(path)}")
        temporary = local.with_suffix(local.suffix + ".partial")
        temporary.write_bytes(data)
        temporary.replace(local)
    return local


def labels(path, classes):
    for line in path.read_text().splitlines():
        label, *coords = line.split()
        code = classes[int(label)]
        x, y, width, height = map(float, coords)
        yield code, x, y, width, height


def prepare(root, split, pool, classes):
    (root / split / "images").mkdir(parents=True, exist_ok=True)
    (root / split / "labels").mkdir(parents=True, exist_ok=True)
    images = sorted(paths(f"{split}/images"))
    annotations = sorted(paths(f"{split}/labels"))
    if len(images) != SPLITS[split] or len(annotations) != SPLITS[split]:
        raise ValueError(f"{split}: expected {SPLITS[split]} photo/label pairs")
    if {Path(path).stem for path in images} != {Path(path).stem for path in annotations}:
        raise ValueError(f"{split}: photo and label names differ")
    list(pool.map(lambda path: download(path, root), images + annotations))

    benchmark, training = [], []
    for path in images:
        filename = Path(path).name
        label_path = root / split / "labels" / (Path(path).stem + ".txt")
        cards, objects = [], []
        for code, x, y, width, height in labels(label_path, classes):
            cards.append({"code": code, "x": x - width / 2, "y": 1 - y - height / 2,
                          "width": width, "height": height})
            objects.append({"label": code, "coordinates": {
                "x": x * 640, "y": y * 640, "width": width * 640, "height": height * 640,
            }})
        benchmark.append({"image": f"images/{filename}", "cards": cards})
        training.append({"image": filename, "annotations": objects})
    (root / split / "benchmark.json").write_text(json.dumps(benchmark) + "\n")
    if split != "test":
        (root / split / "objects.json").write_text(json.dumps(training) + "\n")
    print(f"{split}: {len(benchmark)} photos, {sum(len(row['cards']) for row in benchmark)} cards", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("splits", nargs="+", choices=SPLITS)
    parser.add_argument("--output", type=Path,
                        default=Path(__file__).resolve().parents[1] / ".benchmark-data" / "rf100")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    text = download("data.yaml", args.output).read_text()
    classes = card_classes(text)
    with ThreadPoolExecutor(max_workers=10) as pool:
        for split in args.splits:
            prepare(args.output, split, pool, classes)


if __name__ == "__main__":
    main()
