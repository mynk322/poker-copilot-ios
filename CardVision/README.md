# CardVision

CardVision is a local Swift package for iOS 17 and macOS 14. It scans a poker-table photo on-device with a bundled Core ML card detector and Apple Vision. It does not upload or store photos.

## Integrate with the app

Add the local `CardVision/` package to the Xcode project and link its `CardVision` product. For a SwiftPM app target use `.package(path: "CardVision")` and `.product(name: "CardVision", package: "CardVision")`.

```swift
import CardVision

let result = try await TableScanner().scan(data: photoData)
let holeCodes = result.holeCards.map { $0.issue == nil ? $0.card?.code : nil }
let boardCodes = result.board.map { $0.issue == nil ? $0.card?.code : nil }
```

Use the codes (e.g. `As`, `Td`) to bridge to the poker engine. Keep manual edits available and confirm the scan before applying it or requesting betting advice. A detection's `card` is only a suggestion when it has an `issue`; duplicate identities, conflicting corners and unreadable positions should not be auto-filled. Show `unassignedCards` as suggestions to place manually. Unreadable detections can also appear in a row, so preserve their slots instead of shifting later cards. Bounding boxes are unit rectangles with a **bottom-left** origin in the orientation-corrected image. Confidence scores are heuristic, not calibrated probabilities.

Use `scan(data:)` for encoded JPEG/HEIC/PNG (honors embedded orientation), `scan(image:orientation:)` for a CGImage, or `scan(image:)` for a UIImage on iOS. All use the bundled detector by default. It is loaded on the first background scan and reused; if loading fails, the scanner falls back to Vision rectangles and corner OCR/glyph recognition. Scans cap the input's long edge at 1600 pixels and support task cancellation between Vision operations.

On iOS, `TablePhotoPicker(onResult:label:)` wraps the system picker and returns a scan result. For camera capture, present `TableCameraCapture(onResult:onCancel:)` in a full-screen cover only if `TableCameraCapture.isAvailable`, then dismiss on either callback. The host app must supply `NSCameraUsageDescription` and handle camera permission; use the photo picker or manual entry when access is unavailable. The system photo picker does not require photo-library-wide permissions.

## Capture guidance and limits

- Use a landscape/level shot from the hero's seat, with the two private cards at the bottom and the community cards in a separate row above. Keep the cards face up, in focus, and separated. The scanner recognizes standard corner ranks and suit symbols; glare, overlap, tiny or nonstandard indices and other rectangular objects can cause misses or uncertain detections.
- The three-to-five-card board row and lower hole pair are position guesses, not evidence of ownership. A partial or ambiguous layout is not filled by guessing card identities.
- Player count is a **visible people estimate**, from face and upper-body detections. Frame everyone you want counted; the photographer, hidden players and off-frame seats cannot be inferred, and spectators can be counted. No estimate is returned without a detected person. Always let the user confirm the actual number playing.

Run the synthetic photo and unit tests with `swift test --package-path CardVision` from the repository root. These do not establish accuracy on real photos.

## Real-photo benchmarks

The bundled SSDLite detector meets the RF100 target, but results on other photo sets are much weaker. **Keep manual entry and confirmation available.** The model is about 18 MB; it preserves detected boxes below the 0.80 acceptance threshold as uncertain suggestions. That threshold was fixed on RF100 validation before the held-out test.

| Held-out photo set | Detector | Card precision / recall | Localization recall | False-card rate | Exact photo | Scan p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| RF100 (128 photos) | Vision baseline | 64.7% (22/34) / 4.0% (22/545) | 35.6% (194/545) | 35.3% (12/34) | 0/128 | 1,263 / 3,365 ms |
| RF100 (128 photos) | Bundled SSDLite | 99.2% (488/492) / 89.5% (488/545) | 98.9% (539/545) | 0.4% (2/492) | 90/128 | 46 / 415 ms |
| Kostadinov (11 photos; hearts-only labels) | Vision baseline | n/a / 0/13 | n/a | n/a | 1/11 | 833 / 1,522 ms |
| Kostadinov (11 photos; hearts-only labels) | Bundled SSDLite | 33.3% (3/9) / 23.1% (3/13) | n/a | 66.7% (6/9) | 3/11 | 83 / 532 ms |
| Wikimedia Commons (14 photos) | Vision baseline | n/a | n/a | n/a | n/a | 3,291 / 5,793 ms |
| Wikimedia Commons (14 photos) | Bundled SSDLite | n/a | n/a | n/a | n/a | 91 / 593 ms |

Both scanners scored **0/1** for exact hole pair and **0/1** for exact board on the sparse Commons labels. Kostadinov measures distinct identities, not boxes; cards outside its annotated hearts-only label set can count as false. None of these latency measurements are from an iPhone; they are macOS 26.6.2 VM timings including image decode, recognition and layout, excluding disk reads. Bundled timings include the first image's lazy model load in the sample; concurrent workloads can affect them. Glare, occlusion, steep angles, small cards and people outside the frame remain limitations.

Player counts were **1/5** exact on Commons (estimates for all five; mean absolute error **1.20** people), unchanged by the card detector. We compared Vision face detections paired with upper-body, full-body, or both types of human rectangles at confidence cutoffs 0.50, 0.65 and 0.80. On the original three labeled photos, none improved the incumbent's **0/3** exact or **1.67** mean absolute error with all three estimates present. We retained the incumbent; on the two reserved photos it was **1/2** exact with mean absolute error **0.50**. One holdout is a historic poker party and the other is posed, so these results do not credibly measure active-player count. No card-back or chip-based seat counting is shipped.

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

The Create ML threshold shown is an example, not a recommendation. Use `--vision` after the benchmark manifest path to reproduce the legacy baseline; omit it to use the bundled model. Call the evaluator with a model path and a threshold to benchmark a different detector.

### Detector experiments

| RF100 validation (193 photos, 822 labels) | Card precision | Card recall | Localization recall | False-card rate | Scan p50 / p95 |
| --- | --- | --- | --- | --- | --- |
| Vision baseline | 46.3% (25/54) | 3.0% (25/822) | 37.7% (310/822) | 53.7% (29/54) | 1,885 / 3,767 ms |
| Pretrained YOLO11n, threshold 0.50 | 0/254 | 0/822 | 0/822 | 66.5% (169/254) | 49 / 406 ms |
| Pretrained YOLOv8n, threshold 0.50 | 0/225 | 0/822 | 0/822 | 74.2% (167/225) | 49 / 401 ms |
| SSDLite epoch 7, threshold 0.50 | 94.9% (651/686) | 79.2% (651/822) | 99.0% (814/822) | 3.8% (26/686) | 41 / 379 ms |
| SSDLite epoch 7, threshold 0.75 | 97.5% (634/650) | 77.1% (634/822) | 99.0% (814/822) | 2.0% (13/650) | 53 / 466 ms |
| SSDLite epoch 7, threshold 0.90 | 98.8% (569/576) | 69.2% (569/822) | 99.0% (814/822) | 0.9% (5/576) | 45 / 378 ms |
| Bundled SSDLite epoch 12, threshold 0.80 | 98.6% (724/734) | 88.1% (724/822) | 99.3% (816/822) | 0.7% (5/734) | 44 / 328 ms |

Inspecting a validation image showed that the pretrained YOLO models produce corner boxes, not the full-card boxes used in RF100. A manual spot check also found apparent RF100 suit-label errors: several photographed spades are annotated as hearts. Neither exported YOLO model qualified for the held-out test.

The bundled SSDLite uses RF100 train only and torchvision's ImageNet initialization, approved by the project owner for this personal app. The BSD-3-Clause code license alone does not establish redistribution rights for the initialization. A from-scratch training run avoids those initial weights.

See [the detector experiment instructions](Benchmarks/README.md) for the exact checkpoints, license caveats and Core ML/ONNX export commands.
