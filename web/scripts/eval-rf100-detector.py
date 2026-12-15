"""Measure the detector alone on a pinned RF100 manifest (no table-role heuristics)."""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

GRID, SIZE = 48, 384
RANKS, SUITS = "AKQJT98765432", "shcd"


def sigmoid(x):
    return 1 / (1 + np.exp(-x))


def predict(session, pixels):
    rgb = cv2.cvtColor(pixels, cv2.COLOR_BGR2RGB)
    scale = SIZE / max(rgb.shape[:2])
    w, h = (round(v * scale) for v in rgb.shape[1::-1])
    canvas = np.full((SIZE, SIZE, 3), 36, np.uint8)
    canvas[:h, :w] = cv2.resize(rgb, (w, h))
    [raw] = session.run(["cards"], {"pixels": canvas.transpose(2, 0, 1)[None].astype(np.float32) / 255})
    logits = raw[0]
    result = []
    for row, col in np.argwhere(sigmoid(logits[0]) >= .32):
        obj, dx, dy, bw, bh = logits[:5, row, col]
        rank, suit = logits[5:18, row, col], logits[18:22, row, col]
        code = RANKS[rank.argmax()] + SUITS[suit.argmax()]
        score = float(np.cbrt(sigmoid(obj) / np.exp(rank-rank.max()).sum() / np.exp(suit-suit.max()).sum()))
        if score < .27:
            continue
        cx, cy = (col + sigmoid(dx))*8/w, (row + sigmoid(dy))*8/h
        width, height = np.exp(min(bw, 4))*8/w, np.exp(min(bh, 4))*8/h
        if cx <= 1 and cy <= 1 and .017 <= width <= .48 and .025 <= height <= .55:
            result.append((score, code, cx, cy, width, height))
    keep = []
    for read in sorted(result, reverse=True):
        _, _, x, y, w, h = read
        if not any(abs(x-x2) < .48*min(w,w2) and abs(y-y2) < .45*min(h,h2) for _,_,x2,y2,w2,h2 in keep):
            keep.append(read)
        if len(keep) == 28:
            break
    return keep


def overlap(a, b):
    _, _, cx, cy, w, h = a
    x, y = cx-w/2, cy-h/2
    bx, by, bw, bh = b["x"], 1-b["y"]-b["height"], b["width"], b["height"]
    intersection = max(0, min(x+w,bx+bw)-max(x,bx)) * max(0, min(y+h,by+bh)-max(y,by))
    return intersection / (w*h + bw*bh - intersection)


def evaluate(records, threshold):
    truth = sum(len(labels) for _, labels in records)
    predicted = correct = localized = exact = 0
    for candidates, labels in records:
        cards = [c for c in candidates if c[0] >= threshold]
        predicted += len(cards)
        used, boxes = set(), set()
        for card in cards:
            hits = sorted(((overlap(card, label), j) for j, label in enumerate(labels)), reverse=True)
            for iou, j in hits:
                if iou >= .5 and j not in boxes:
                    boxes.add(j)
                    break
            for iou, j in hits:
                if iou >= .5 and labels[j]["code"] == card[1] and j not in used:
                    used.add(j)
                    break
        correct += len(used)
        localized += len(boxes)
        exact += int(len(cards) == len(used) == len(labels))
    print(f"threshold={threshold:.2f}: precision={correct}/{predicted}, recall={correct}/{truth}, "
          f"localization={localized}/{truth}, exact={exact}/{len(records)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("threshold", nargs="+", type=float, help="use one fixed threshold for held-out test")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    config = ort.SessionOptions()
    config.intra_op_num_threads = 2
    session = ort.InferenceSession(str(args.model), config, providers=["CPUExecutionProvider"])
    records = [
        (predict(session, cv2.imread(str(args.manifest.parent / item["image"]))), item["cards"])
        for item in json.loads(args.manifest.read_text())
    ]
    for threshold in args.threshold:
        evaluate(records, threshold)


if __name__ == "__main__":
    main()
