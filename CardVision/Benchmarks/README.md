# Detector experiments

Run from `CardVision/`. These scripts have no effect on the app's Swift package
dependencies. All downloads, checkpoints and exported models stay in
`.benchmark-data/`, outside git. Run the pinned RF100 downloader first:

```sh
python3 Benchmarks/download_rf100.py train valid
python3.12 -m venv .benchmark-data/model-venv
. .benchmark-data/model-venv/bin/activate
python -m pip install torch==2.9.1 torchvision==0.24.1 pillow==12.0.0 \
  coremltools==9.0 onnx==1.20.0
```

The downloader writes the exact image membership, card codes and full-card boxes
per split in `.benchmark-data/rf100/{train,valid,test}/benchmark.json`. Keep the
test split out of training and threshold selection. Download it only when the
selected model and threshold are fixed.

## Create ML ObjectPrint

Add one 180° rotation and randomized brightness variant per training photo.
Neither validation nor test is augmented. This makes local derivatives of the
CC BY 4.0 [RF100 Poker Cards dataset](https://huggingface.co/datasets/LibreYOLO/poker-cards-cxcvz).

```sh
python Benchmarks/augment_rf100_train.py .benchmark-data/rf100 .benchmark-data/rf100-augmented
nohup xcrun swift Benchmarks/train_detector.swift .benchmark-data/rf100-augmented \
  .benchmark-data/rf100-augmented/CardDetector.mlmodel 2500 </dev/null \
  >"$HOME/cardvision-train-augmented.log" 2>&1 &
```

## Torchvision SSDLite

[Torchvision code is BSD-3-Clause](https://github.com/pytorch/vision/blob/v0.24.1/LICENSE).
The `--pretrained` experiment initializes its MobileNetV3 backbone from
torchvision's `IMAGENET1K_V1` weights; the torchvision code license
[does not establish rights to redistribute pretrained weights](https://docs.pytorch.org/vision/0.24/models.html).
Omit `--pretrained` to train from scratch and avoid that initialization. No
Ultralytics code or weights are used in this pipeline.

Training requires `--batch` of at least 2 and at least one full batch of
training photos. The incomplete final batch is dropped.

```sh
PYTORCH_ENABLE_MPS_FALLBACK=1 nohup python -u Benchmarks/ssdlite_rf100.py train \
  .benchmark-data/rf100 .benchmark-data/ssdlite-rf100.pt --pretrained </dev/null \
  >"$HOME/cardvision-ssdlite-train.log" 2>&1 &
# After training completes:
python Benchmarks/ssdlite_rf100.py export .benchmark-data/ssdlite-rf100.pt \
  .benchmark-data/ssdlite-rf100.mlpackage --format coreml
python Benchmarks/ssdlite_rf100.py export .benchmark-data/ssdlite-rf100.pt \
  .benchmark-data/ssdlite-rf100.onnx --format onnx
swift run -c release CardVisionEval .benchmark-data/rf100/valid/benchmark.json \
  .benchmark-data/ssdlite-rf100.mlpackage 0.50
```

Both exports resize without letterboxing to 320×320. ONNX takes RGB float32
`[1, 3, 320, 320]` in `[0, 1]`. It returns `confidence` (3,234 anchors ×
52 class scores, background removed) and `coordinates` (3,234 × 4 normalized
center-x, center-y, width and height in top-left coordinates). Label order is
ranks `23456789TJQKA`, each with suits `cdhs`. In a browser, take the best class
per anchor and apply class-agnostic NMS (IoU 0.45) and the calibrated confidence
threshold. Core ML receives an RGB image and includes class-agnostic NMS. Its
confidence tensor pads the 52 card classes to 80 columns with zeroes; the
52-column NMS pipeline gave incorrect predictions in a parity check. The ONNX
contract is unchanged.

### Bundled checkpoint

The app ships epoch **12** of the 35-epoch ImageNet-initialized run above
(seed 52, default batch 12, RF100 train only). The learning-rate schedule was
configured for all 35 epochs; capture the checkpoint after the epoch 12 log
line rather than setting `--epochs 12`. Validation selected acceptance
threshold **0.80**. Core ML NMS keeps proposals at scores of at least 0.10;
proposals below 0.80 are returned as uncertain, not accepted cards.

- Core ML: `Sources/CardVision/Resources/CardDetector.mlpackage` (18 MB).
- PyTorch checkpoint: `.benchmark-data/ssdlite-candidate-b.pt` (local,
  SHA-256 `a9b2556313208ed4e962e88c3f3b4dab4eb8ce3a192d103258edc1fa26fc4ee7`).
  The exporter expects the locally trained checkpoint's state dict and
  primitive metadata, loaded with `torch.load(..., weights_only=True)`.
  Use trusted checkpoints only; do not disable restricted loading for
  third-party files.
- Browser export: `.benchmark-data/ssdlite-candidate-b.onnx` (local,
  SHA-256 `afcfbdbb50750359fc658b3e81001686164d35a29998b159a6a1b7aea85c62e4`).
  Use the same NMS and 0.80 acceptance threshold as a starting point. The
  browser must validate its own preprocessing and postprocessing; ONNX was
  checked for format validity, not evaluated in a browser.

The project owner approved the ImageNet initialization for this personal
app. Third parties should verify the upstream weight terms before reuse;
the BSD-3-Clause code license alone does not establish those rights. RF100
photos and labels are CC BY 4.0, with source and revision above. The
redistributed regression fixture `Tests/CardVisionTests/Fixtures/RF100-four-cards.jpg`
is the unmodified
[RF100 validation image IMG_20220316_135543](https://huggingface.co/datasets/LibreYOLO/poker-cards-cxcvz/blob/34c99d732c18ce7e8dc68fb25e306d1e8c52984e/valid/images/IMG_20220316_135543_jpg.rf.363a14ebd8e7351a42cf08f8dc4ccd56.jpg),
credited to the RF100 poker-cards-cxcvz dataset contributors via LibreYOLO,
licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Pretrained Ultralytics comparisons (evaluation only)

The historical comparison used pinned [YOLO11n](https://huggingface.co/shrimantasatpati/yolov11_playing_cards_detection/tree/7b8e6a71f0392544624dfc0b67730e679ece19ee)
and [YOLOv8n](https://huggingface.co/qcxiong/playing-cards-yolov8/tree/6e1c24611af7a30516046b91e549766b6026f1a4)
uploads tagged MIT by their uploaders. Ultralytics distributes its software/models under
[AGPL-3.0 or an Enterprise license](https://www.ultralytics.com/license).
Do not assume the MIT upload tags clear upstream obligations. Neither model
is a shipping candidate. Do not pass these third-party PyTorch checkpoints
to the Ultralytics exporter: it can deserialize pickled Python objects.
For evaluation, use a trusted Core ML export without loading those checkpoints.
