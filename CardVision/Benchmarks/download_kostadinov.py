"""Download Teodor Kostadinov's CC0 real test split (hearts only)."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path

from download_rf100 import fetch

REVISION = "6da007263c51cf5a44a3c06ea840030ff72ce678"
DATA = f"https://raw.githubusercontent.com/TeogopK/Playing-Cards-Object-Detection/{REVISION}/data/real_dataset"
RANKS = ("T", "2", "3", "4", "5", "6", "7", "8", "9", "A", "J", "K", "Q")
TEST_FILES = (
    "0b833f17-20240703_210929", "eb3e3d49-20240703_211304", "ecd4f533-20240703_210248",
    "ed04ca62-20240703_213607", "f174d90e-20240703_213749", "f24e7e9c-20240703_210316",
    "f4180d27-20240703_211412", "f6a0b336-20240703_213546", "f9e51764-20240703_213535",
    "fc1f356c-20240703_213656", "ff7051b4-20240703_210336",
)
OUTPUT = Path(__file__).resolve().parents[1] / ".benchmark-data" / "kostadinov"


def photo(stem):
    filename = f"{stem}.jpg"
    local = OUTPUT / "images" / filename
    if not local.is_file():
        data, _ = fetch(f"{DATA}/test/images/{filename}")
        temporary = local.with_suffix(".partial")
        temporary.write_bytes(data)
        temporary.replace(local)

    raw, _ = fetch(f"{DATA}/test/labels/{stem}.txt")
    identities = {RANKS[int(line.split()[0])] + "h" for line in raw.decode().splitlines() if line.strip()}
    return {"image": f"images/{filename}", "cardIdentities": sorted(identities)}


def main():
    (OUTPUT / "images").mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        photos = list(pool.map(photo, TEST_FILES))
    (OUTPUT / "benchmark.json").write_text(json.dumps(photos) + "\n")
    print(f"Kostadinov: {len(photos)} photos, "
          f"{sum(len(row['cardIdentities']) for row in photos)} distinct card identities across photos")


if __name__ == "__main__":
    main()
