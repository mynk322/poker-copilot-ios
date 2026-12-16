"""Train a whole-card SSDLite detector on RF100 and export the same model twice."""

import argparse
import json
from pathlib import Path

import torch
from PIL import Image
from torch import nn
from torch.utils.data import DataLoader, Dataset
from torchvision.models import MobileNet_V3_Large_Weights
from torchvision.models.detection import ssdlite320_mobilenet_v3_large
from torchvision.models.detection.image_list import ImageList
from torchvision.transforms import ColorJitter, functional as F

from download_rf100 import RF100_LABEL_CORRECTIONS

SIZE = 320
CLASSES = tuple(rank + suit for rank in "23456789TJQKA" for suit in "cdhs")
# The 52-column Core ML NMS pipeline changed predictions even in float32.
COREML_CLASS_COUNT = 80


class TrainPhotos(Dataset):
    def __init__(self, root):
        self.root = root / "train"
        self.rows = json.loads((self.root / "benchmark.json").read_text())
        self.jitter = ColorJitter(brightness=0.20, contrast=0.20, saturation=0.12)

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, index):
        row = self.rows[index]
        with Image.open(self.root / row["image"]) as photo:
            image = self.jitter(photo.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR))
        cards = row["cards"]
        boxes = torch.tensor([
            [card["x"], 1 - card["y"] - card["height"],
             card["x"] + card["width"], 1 - card["y"]]
            for card in cards
        ], dtype=torch.float32).reshape(-1, 4).clamp(0, 1)
        if torch.rand(()) < 0.5:
            image = image.transpose(Image.Transpose.ROTATE_180)
            boxes = 1 - boxes[:, [2, 3, 0, 1]]
        labels = torch.tensor([CLASSES.index(card["code"]) + 1 for card in cards], dtype=torch.int64)
        return F.to_tensor(image), {"boxes": boxes * SIZE, "labels": labels}


def detector(pretrained):
    backbone = MobileNet_V3_Large_Weights.IMAGENET1K_V1 if pretrained else None
    return ssdlite320_mobilenet_v3_large(weights=None, weights_backbone=backbone, num_classes=len(CLASSES) + 1)


def load_legacy_weights(model, checkpoint):
    sources = {RF100_LABEL_CORRECTIONS.get(code, code): code for code in CLASSES if code != "5c"}
    # The old downloader dropped Td; reuse the legacy 5c slot trained on one Jh.
    sources["Td"] = "5c"
    order = [0] + [CLASSES.index(sources[code]) + 1 for code in CLASSES]
    weights = checkpoint["weights"]
    for i, block in enumerate(model.head.classification_head.module_list):
        for name in ("weight", "bias"):
            key = f"head.classification_head.module_list.{i}.{len(block) - 1}.{name}"
            tensor = weights[key]
            by_anchor = tensor.reshape(-1, len(order), *tensor.shape[1:])
            weights[key] = by_anchor[:, order].reshape_as(tensor)
    model.load_state_dict(weights)


def train(args):
    photos = TrainPhotos(args.rf100)
    if len(photos) < args.batch:
        raise SystemExit("Training needs at least one full batch: --batch exceeds the number of training photos.")
    torch.manual_seed(52)
    device = torch.device(args.device)
    legacy = (torch.load(args.init_legacy_checkpoint, map_location="cpu", weights_only=True)
              if args.init_legacy_checkpoint else None)
    pretrained = legacy["pretrained"] if legacy else args.pretrained
    model = detector(pretrained)
    if legacy:
        load_legacy_weights(model, legacy)
    model = model.to(device).train()
    loader = DataLoader(photos, batch_size=args.batch, shuffle=True, drop_last=True,
                        collate_fn=lambda rows: tuple(zip(*rows)))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0005 if pretrained else 0.001)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, args.epochs, eta_min=0.00002)
    for epoch in range(args.epochs):
        total = 0.
        for step, (images, targets) in enumerate(loader, start=1):
            images = [image.to(device) for image in images]
            targets = [{key: value.to(device) for key, value in target.items()} for target in targets]
            loss = sum(model(images, targets).values())
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            total += loss.detach().item()
            if step % 20 == 0:
                print(f"epoch {epoch + 1}/{args.epochs} step {step}/{len(loader)} loss {total / step:.3f}",
                      flush=True)
        schedule.step()
        temporary = args.weights.with_suffix(".partial")
        torch.save({"weights": model.state_dict(), "pretrained": pretrained, "epoch": epoch + 1}, temporary)
        temporary.replace(args.weights)
        print(f"epoch {epoch + 1}/{args.epochs} mean loss {total / len(loader):.3f}", flush=True)


class ExportDetector(nn.Module):
    def __init__(self, model, coreml):
        super().__init__()
        self.backbone = model.backbone
        self.head = model.head
        self.box_coder = model.box_coder
        self.coreml = coreml
        blank = torch.zeros(1, 3, SIZE, SIZE)
        with torch.no_grad():
            features = list(self.backbone(blank).values())
            anchors = model.anchor_generator(ImageList(blank, [(SIZE, SIZE)]), features)[0]
        self.register_buffer("anchors", anchors)

    def forward(self, image):
        if not self.coreml:
            image = image * 2 - 1
        features = list(self.backbone(image).values())
        raw = self.head(features)
        corners = self.box_coder.decode_single(raw["bbox_regression"][0], self.anchors).clamp(0, SIZE) / SIZE
        start, end = corners[:, :2], corners[:, 2:]
        scores = raw["cls_logits"][0].softmax(dim=-1)[:, 1:]
        if self.coreml:
            scores = nn.functional.pad(scores, (0, COREML_CLASS_COUNT - len(CLASSES)))
        return scores, torch.cat(((start + end) / 2, end - start), dim=1)


def export_coreml(traced, sample, output):
    import coremltools as ct
    import numpy as np

    base = ct.convert(traced, convert_to="mlprogram", minimum_deployment_target=ct.target.iOS17,
                      compute_precision=ct.precision.FLOAT32,
                      inputs=[ct.ImageType(name="image", shape=sample.shape, scale=2 / 255, bias=[-1, -1, -1])],
                      outputs=[ct.TensorType(name="raw_confidence", dtype=np.float32),
                               ct.TensorType(name="raw_coordinates", dtype=np.float32)])
    base_spec = base.get_spec()
    nms = ct.proto.Model_pb2.Model()
    nms.specificationVersion = base_spec.specificationVersion
    for feature, name in zip(base_spec.description.output, ("confidence", "coordinates")):
        nms.description.input.add().CopyFrom(feature)
        result = nms.description.output.add()
        result.CopyFrom(feature)
        result.name = name
        array = result.type.multiArrayType
        columns = array.shape[-1]
        del array.shape[:]
        array.shapeRange.sizeRanges.add(lowerBound=0, upperBound=-1)
        array.shapeRange.sizeRanges.add(lowerBound=columns, upperBound=columns)
    config = nms.nonMaximumSuppression
    config.confidenceInputFeatureName = "raw_confidence"
    config.coordinatesInputFeatureName = "raw_coordinates"
    config.confidenceOutputFeatureName = "confidence"
    config.coordinatesOutputFeatureName = "coordinates"
    config.confidenceThreshold = 0.10
    config.iouThreshold = 0.45
    config.pickTop.perClass = False
    config.stringClassLabels.vector.extend((*CLASSES, *[f"unused-{i}" for i in range(len(CLASSES), COREML_CLASS_COUNT)]))
    pipeline = ct.proto.Model_pb2.Model(specificationVersion=base_spec.specificationVersion)
    pipeline.description.input.add().CopyFrom(base_spec.description.input[0])
    pipeline.description.output.extend(nms.description.output)
    pipeline.pipeline.models.extend([base_spec, nms])
    ct.models.MLModel(pipeline, weights_dir=base.weights_dir).save(str(output))


def export(args):
    checkpoint = torch.load(args.weights, map_location="cpu", weights_only=True)
    model = detector(checkpoint["pretrained"])
    model.load_state_dict(checkpoint["weights"])
    wrapper = ExportDetector(model.eval(), coreml=args.format == "coreml").eval()
    sample = torch.zeros(1, 3, SIZE, SIZE)
    with torch.no_grad():
        traced = torch.jit.trace(wrapper, sample)
    if args.format == "coreml":
        export_coreml(traced, sample, args.output)
    else:
        torch.onnx.export(wrapper, (sample,), str(args.output), input_names=["image"],
                          output_names=["confidence", "coordinates"], opset_version=17, dynamo=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    training = commands.add_parser("train")
    training.add_argument("rf100", type=Path)
    training.add_argument("weights", type=Path)
    training.add_argument("--epochs", type=int, default=35)
    training.add_argument("--batch", type=int, default=12)
    training.add_argument("--device", choices=("mps", "cpu"), default="mps")
    initialization = training.add_mutually_exclusive_group()
    initialization.add_argument("--pretrained", action="store_true")
    initialization.add_argument("--init-legacy-checkpoint", type=Path,
                                help="warm-start from a trusted pre-relabeling RF100 checkpoint")
    exporting = commands.add_parser("export")
    exporting.add_argument("weights", type=Path)
    exporting.add_argument("output", type=Path)
    exporting.add_argument("--format", choices=("coreml", "onnx"), required=True)
    args = parser.parse_args()
    if args.command == "train" and args.batch < 2:
        training.error("--batch must be at least 2 for BatchNorm")
    (train if args.command == "train" else export)(args)


if __name__ == "__main__":
    main()
