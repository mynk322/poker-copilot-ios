# CardVision

CardVision is a local Swift package for iOS 17 and macOS 14. It scans a poker-table photo on-device with Vision, Core Image, and Core Text. It does not upload or store photos.

## Integrate with the app

Add the local `CardVision/` package to the Xcode project and link its `CardVision` product. For a SwiftPM app target use `.package(path: "CardVision")` and `.product(name: "CardVision", package: "CardVision")`.

```swift
import CardVision

let result = try await TableScanner().scan(data: photoData)
let holeCodes = result.holeCards.map { $0.issue == nil ? $0.card?.code : nil }
let boardCodes = result.board.map { $0.issue == nil ? $0.card?.code : nil }
```

Use the codes (e.g. `As`, `Td`) to bridge to the poker engine. Keep manual edits available and confirm the scan before applying it or requesting betting advice. A detection's `card` is only a suggestion when it has an `issue`; duplicate identities, conflicting corners and unreadable positions should not be auto-filled. Show `unassignedCards` as suggestions to place manually. Unreadable detections can also appear in a row, so preserve their slots instead of shifting later cards. Bounding boxes are unit rectangles with a **bottom-left** origin in the orientation-corrected image. Confidence scores are heuristic, not calibrated probabilities.

Use `scan(data:)` for encoded JPEG/HEIC/PNG (honors embedded orientation), `scan(image:orientation:)` for a CGImage, or `scan(image:)` for a UIImage on iOS. Scans run off the main actor, cap the input's long edge at 1600 pixels, and support task cancellation between Vision operations.

On iOS, `TablePhotoPicker(onResult:label:)` wraps the system picker and returns a scan result. For camera capture, present `TableCameraCapture(onResult:onCancel:)` in a full-screen cover only if `TableCameraCapture.isAvailable`, then dismiss on either callback. The host app must supply `NSCameraUsageDescription` and handle camera permission; use the photo picker or manual entry when access is unavailable. The system photo picker does not require photo-library-wide permissions.

## Capture guidance and limits

- Use a landscape/level shot from the hero's seat, with the two private cards at the bottom and the community cards in a separate row above. Keep the cards face up, in focus, and separated. The scanner recognizes standard corner ranks and suit symbols; glare, overlap, tiny or nonstandard indices and other rectangular objects can cause misses or uncertain detections.
- The three-to-five-card board row and lower hole pair are position guesses, not evidence of ownership. A partial or ambiguous layout is not filled by guessing card identities.
- Player count is a **visible people estimate**, from face and upper-body detections. Frame everyone you want counted; the photographer, hidden players and off-frame seats cannot be inferred, and spectators can be counted. No estimate is returned without a detected person. Always let the user confirm the actual number playing.

Run the synthetic photo and unit tests with `swift test --package-path CardVision` from the repository root. These do not establish accuracy on real photos.

## Real-photo benchmarks

The default Vision scanner is **not reliable enough to fill in a poker hand automatically**. On these held-out photos, it missed most cards and sometimes accepted an identity not present in the annotations. Use photo results as suggestions and keep manual entry available.

| Held-out photo set | Photos | Card precision / recall | Localization recall | False-card rate | Exact photo | Scan p50 / p95 |
| --- | ---: | --- | --- | --- | --- | --- |
| RF100 poker cards | 128 | 64.7% (22/34) / 4.0% (22/545) | 35.6% (194/545) | 35.3% (12/34) | 0/128 | 1,263 / 3,365 ms |
| Kostadinov (hearts only; identity-only scoring) | 11 | n/a (no accepted predictions) / 0/13 | n/a | n/a | 1/11 (empty annotation) | 833 / 1,522 ms |
| Wikimedia Commons poker tables | 14 | n/a | n/a | n/a | n/a | 3,291 / 5,793 ms |

The Commons smoke set has sparse labels: exact hole pair **0/1**, exact board **0/1**, and exact visible-player count **1/5** (all five counts estimated; mean absolute error 1.20 people). The earlier, three-label subset scored **0/3** with mean absolute error 1.67 people; the scanner did not change between these measurements. The two newly labeled photos are a historic poker party and a posed publicity shot, so the set does not credibly measure the actual number playing. None of these latency measurements are from an iPhone; they are macOS 26.6.2 VM timings including image decode, recognition and layout, excluding disk reads and model loading. Concurrent workloads can affect them. Glare, occlusion, steep angles, small cards and people outside the frame remain limitations.

The RF100 row shows the pre-corroboration baseline. Adding glyph corroboration for low-confidence OCR left all RF100 accuracy counts unchanged; its rerun p50/p95 was 2,361/5,323 ms while training was active. The Kostadinov row uses the corrected identity-only scoring and the updated scanner.

Precision and recall count one-to-one matches with the same identity and box IoU of at least 0.5, excluding detections flagged uncertain. Localization recall also counts uncertain detections without requiring an identity. The false-card rate is the share of accepted predictions whose identity is absent from the photo's labels; a prediction on the wrong box is still a precision error even if that identity appears elsewhere in the photo. Exact photo requires all annotated cards and no extra accepted predictions. Hole cards are compared unordered, the board left to right.

From `CardVision/` on macOS (Python 3 and Xcode Swift), download and run:

```sh
python3 Benchmarks/download_rf100.py test
python3 Benchmarks/download_kostadinov.py
python3 Benchmarks/download_commons.py
swift run -c release CardVisionEval .benchmark-data/rf100/test/benchmark.json
swift run -c release CardVisionEval .benchmark-data/kostadinov/benchmark.json
swift run -c release CardVisionEval .benchmark-data/commons/benchmark.json
```

- [LibreYOLO RF100 poker-cards-cxcvz](https://huggingface.co/datasets/LibreYOLO/poker-cards-cxcvz/tree/34c99d732c18ce7e8dc68fb25e306d1e8c52984e), CC BY 4.0: the pinned export has 964 train, 193 validation and 128 test photos. The downloader converts YOLO boxes and omits the extraneous class `59`. The test split had no byte-identical images in train or validation; this does not establish source/session independence.
- [Teodor Kostadinov's playing-card detector dataset](https://github.com/TeogopK/Playing-Cards-Object-Detection/tree/6da007263c51cf5a44a3c06ea840030ff72ce678), CC0: use only its pinned real test split; its labels cover hearts, not all 52 cards. The annotations box card corners, not whole cards. This benchmark therefore compares distinct identities per photo, without IoU. It does not measure how many physical copies of an identity were detected.
- [Wikimedia Commons smoke set](Benchmarks/commons.json): credits, licenses and file pages are listed per image; manually supplied layout and player counts cover only the labeled photos.

Downloads and local models are ignored by Git. To experiment with a Create ML detector, download only train/validation for fitting and threshold selection; keep the test images for the final evaluation:

```sh
python3 Benchmarks/download_rf100.py train valid
swift Benchmarks/train_detector.swift .benchmark-data/rf100 .benchmark-data/rf100/CardDetector.mlmodel 1500
swift run -c release CardVisionEval .benchmark-data/rf100/valid/benchmark.json \
  .benchmark-data/rf100/CardDetector.mlmodel 0.65
```

The threshold shown is an example, not a recommendation. After choosing it on validation, run the same evaluator with the test manifest and the fixed threshold. The optional detector is benchmark-only; no model is bundled and no model-backed improvement has been established on the held-out test.

### Detector experiments

| RF100 validation (193 photos, 822 labels) | Card precision | Card recall | Localization recall | False-card rate | Scan p50 / p95 |
| --- | --- | --- | --- | --- | --- |
| Vision baseline | 46.3% (25/54) | 3.0% (25/822) | 37.7% (310/822) | 53.7% (29/54) | 1,885 / 3,767 ms |
| Pretrained YOLO11n, threshold 0.50 | 0/254 | 0/822 | 0/822 | 66.5% (169/254) | 49 / 406 ms |
| Pretrained YOLOv8n, threshold 0.50 | 0/225 | 0/822 | 0/822 | 74.2% (167/225) | 49 / 401 ms |
| SSDLite epoch 7, threshold 0.50 | 94.9% (651/686) | 79.2% (651/822) | 99.0% (814/822) | 3.8% (26/686) | 41 / 379 ms |
| SSDLite epoch 7, threshold 0.75 | 97.5% (634/650) | 77.1% (634/822) | 99.0% (814/822) | 2.0% (13/650) | 53 / 466 ms |
| SSDLite epoch 7, threshold 0.90 | 98.8% (569/576) | 69.2% (569/822) | 99.0% (814/822) | 0.9% (5/576) | 45 / 378 ms |

Inspecting a validation image showed that the pretrained YOLO models produce corner boxes, not the full-card boxes used in RF100. A manual spot check also found apparent RF100 suit-label errors: several photographed spades are annotated as hearts. Neither exported YOLO model qualified for the held-out test.

The interim SSDLite export is approximately 18 MB and uses torchvision's ImageNet initialization, whose redistribution rights are not established by torchvision's BSD-3-Clause code license. It improves validation recall substantially, but at this checkpoint none of the thresholds gave both high recall and a near-zero false-card rate. A from-scratch training run avoids the ImageNet initialization. These are validation-only results; no SSDLite threshold has been selected for held-out testing.

See [the detector experiment instructions](Benchmarks/README.md) for the exact checkpoints, license caveats and Core ML/ONNX export commands.
