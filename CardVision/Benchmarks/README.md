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

## Pretrained Ultralytics comparisons (evaluation only)

The pinned uploads below are tagged MIT by their uploaders, but use Ultralytics
YOLO weights and code. Ultralytics distributes its software/models under
[AGPL-3.0 or an Enterprise license](https://www.ultralytics.com/license).
Do not assume the MIT upload tags clear upstream obligations. Neither model
is a shipping candidate.

```sh
python -m pip install ultralytics==8.3.229
curl -fL -o .benchmark-data/yolo11n-cards.pt \
  https://huggingface.co/shrimantasatpati/yolov11_playing_cards_detection/resolve/7b8e6a71f0392544624dfc0b67730e679ece19ee/detect/yolo11n_playing_cards/weights/best.pt
curl -fL -o .benchmark-data/yolov8n-cards.pt \
  https://huggingface.co/qcxiong/playing-cards-yolov8/resolve/6e1c24611af7a30516046b91e549766b6026f1a4/playing_cards_model_0_playing-cards-colab.pt
for model in yolo11n-cards yolov8n-cards; do
  yolo export model=".benchmark-data/$model.pt" format=coreml nms=True imgsz=640 conf=0.10 iou=0.50 device=cpu
  swift run -c release CardVisionEval .benchmark-data/rf100/valid/benchmark.json \
    ".benchmark-data/$model.mlpackage" 0.50
done
```
