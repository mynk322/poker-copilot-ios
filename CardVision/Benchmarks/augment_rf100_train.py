"""Prepare train-only rotations and lighting augmentation for Create ML."""

import argparse
import json
from pathlib import Path
import random

from PIL import Image, ImageEnhance


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    source = args.source.resolve()
    output = args.output.resolve()
    if output.exists():
        parser.error("output must be a new directory")

    (output / "train" / "images").mkdir(parents=True)
    (output / "valid").symlink_to(source / "valid", target_is_directory=True)
    annotations = json.loads((source / "train" / "objects.json").read_text())
    augmented = []
    rng = random.Random(52)
    for item in annotations:
        name = item["image"]
        image = source / "train" / "images" / name
        original = output / "train" / "images" / name
        original.symlink_to(image)
        rotated = original.with_name("rotated-" + name)
        with Image.open(image) as photo:
            width, height = photo.size
            variant = ImageEnhance.Brightness(photo.transpose(Image.Transpose.ROTATE_180))
            variant.enhance(rng.uniform(0.75, 1.20)).save(rotated, quality=90)
        objects = [
            {"label": obj["label"], "coordinates": {
                **obj["coordinates"], "x": width - obj["coordinates"]["x"],
                "y": height - obj["coordinates"]["y"],
            }}
            for obj in item["annotations"]
        ]
        augmented.append({"image": rotated.name, "annotations": objects})
    (output / "train" / "objects.json").write_text(json.dumps(annotations + augmented) + "\n")
    print(f"Prepared {len(annotations)} original and {len(augmented)} augmented training photos")


if __name__ == "__main__":
    main()
