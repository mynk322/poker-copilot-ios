"""Compare the shared CardVision checkpoint, ONNX CPU and browser detections."""

import argparse
import json
import runpy
from collections import Counter
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from rf100_labels import corrected_truth

CLASSES = [rank + suit for rank in "23456789TJQKA" for suit in "cdhs"]
ACCEPT = 0.72


def iou(a, b):
    x, y, w, h = a
    u, v, s, t = b
    area = (max(0, min(x + w / 2, u + s / 2) - max(x - w / 2, u - s / 2))
            * max(0, min(y + h / 2, v + t / 2) - max(y - h / 2, v - t / 2)))
    return area / (w * h + s * t - area)


def accepted(scores, boxes, threshold):
    keep = []
    labels = scores.argmax(axis=1)
    best = scores[np.arange(len(scores)), labels]
    for idx in np.argsort(-best, kind="stable"):
        if best[idx] < threshold:
            break
        box = boxes[idx].tolist()
        if min(box[2:]) > 0 and all(iou(box, other) <= 0.45 for _, other in keep):
            keep.append((CLASSES[labels[idx]], box))
    return keep


def match(predictions, truth):
    owners = {}

    def augment(i, visited):
        code, box = predictions[i]
        for j, (label, region) in enumerate(truth):
            if j in visited or code != label or iou(box, region) < 0.5:
                continue
            visited.add(j)
            if j not in owners or augment(owners[j], visited):
                owners[j] = i
                return True
        return False

    return sum(augment(i, set()) for i in range(len(predictions)))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifest", type=Path)
    p.add_argument("model", type=Path)
    p.add_argument("browser", type=Path)
    p.add_argument("--torch-source", type=Path, required=True)
    p.add_argument("--checkpoint", type=Path, required=True)
    p.add_argument("--threshold", type=float, default=ACCEPT)
    args = p.parse_args()
    import torch

    torch.set_num_threads(2)
    source = runpy.run_path(str(args.torch_source))
    state = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    model = source["detector"](state["pretrained"])
    model.load_state_dict(state["weights"])
    checkpoint = source["ExportDetector"](model.eval(), coreml=False).eval()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(args.model), options, providers=["CPUExecutionProvider"])
    browser = json.loads(args.browser.read_text())
    rows = json.loads(args.manifest.read_text())
    stats = {name: Counter() for name in ("browser", "ONNX CPU", "PyTorch")}
    differences = Counter()
    for row in rows:
        name = row["image"]
        with Image.open(args.manifest.parent / name) as photo:
            rgb = ImageOps.exif_transpose(photo).convert("RGB").resize((320, 320), Image.Resampling.BILINEAR)
            pixels = np.asarray(rgb).transpose(2, 0, 1)[None].astype(np.float32) / 255
        with torch.inference_mode():
            native = [x.numpy() for x in checkpoint(torch.from_numpy(pixels))]
        reference = session.run(["confidence", "coordinates"], {"image": pixels})
        for key, a, b in zip(("scores", "boxes"), native, reference):
            differences[key] = max(differences[key], float(np.max(np.abs(a - b))))
        predictions = {
            "browser": [(d["card"], [d["x"], d["y"], d["width"], d["height"]])
                        for d in browser[name] if d["confidence"] >= args.threshold],
            "ONNX CPU": accepted(*reference, args.threshold),
            "PyTorch": accepted(*native, args.threshold),
        }
        truth = corrected_truth(args.manifest.parent / "labels" / (Path(name).stem + ".txt"))
        reference_predictions = predictions["ONNX CPU"]
        for key, reads in predictions.items():
            matched = match(reads, truth)
            stats[key].update(matched=matched, expected=len(truth), emitted=len(reads),
                              exact=int(matched == len(truth) == len(reads)),
                              agreement=int(match(reads, reference_predictions) == len(reads) == len(reference_predictions)))
    for key, s in stats.items():
        recall = 100 * s["matched"] / s["expected"]
        precision = 100 * s["matched"] / max(1, s["emitted"])
        print(f"{key}: recall {s['matched']}/{s['expected']} ({recall:.1f}%), "
              f"precision {s['matched']}/{s['emitted']} ({precision:.1f}%), "
              f"exact {s['exact']}/{len(rows)}, agreement with ONNX CPU {s['agreement']}/{len(rows)}")
    print(f"PyTorch vs ONNX CPU max absolute differences: scores {differences['scores']:.3g}, boxes {differences['boxes']:.3g}")


if __name__ == "__main__":
    main()
