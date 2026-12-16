"""Render local photo evaluation evidence without copying photos into the repo."""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photos", type=Path)
    parser.add_argument("detections", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = json.loads(args.detections.read_text())
    width, height = 540, 390
    sheet = Image.new("RGB", (width * 3, height * ((len(rows) + 2) // 3)), "#101419")
    draw = ImageDraw.Draw(sheet)
    for idx, row in enumerate(rows):
        left, top = idx % 3 * width, idx // 3 * height
        with Image.open(args.photos / row["name"]) as source:
            photo = ImageOps.exif_transpose(source).convert("RGB")
        photo.thumbnail((width - 12, height - 72))
        overlay = ImageDraw.Draw(photo)
        raw = row["raw"]
        threshold = 0.70 if raw["screen"] else 0.72
        for card in sorted(raw["cards"], key=lambda card: card["confidence"]):
            confidence = card["confidence"]
            if not card["card"] or confidence < 0.27:
                continue
            x, y, w, h = (card[k] for k in ("x", "y", "width", "height"))
            x0, y0 = (x - w / 2) * photo.width, (y - h / 2) * photo.height
            x1, y1 = (x + w / 2) * photo.width, (y + h / 2) * photo.height
            color = "#66ff9a" if confidence >= threshold and not card.get("needsConfirmation") else "#ffc866"
            overlay.rectangle((x0, y0, x1, y1), outline=color, width=2)
            label = f"{card['card']} {confidence:.2f}"
            _, _, text_width, text_height = overlay.textbbox((0, 0), label)
            y0 = max(0, y0 - text_height)
            overlay.rectangle((x0, y0, x0 + text_width + 4, y0 + text_height + 2), fill="black")
            overlay.text((x0 + 2, y0), label, fill=color)
        diagnosis = row["diagnosis"]
        sheet.paste(photo, (left + 6, top + 50))
        draw.text((left + 6, top + 5),
                  f"{row['name']} [{diagnosis['path']}]  Recall {diagnosis['recall']}", fill="white")
        draw.text((left + 6, top + 20),
                  "Missed: " + (", ".join(d["code"] for d in diagnosis["notAccepted"]) or "-"), fill="white")
        draw.text((left + 6, top + 35),
                  "Detected but not assigned: " + (", ".join(diagnosis["notAssigned"]) or "-"), fill="white")
    sheet.save(args.output)


if __name__ == "__main__":
    main()
