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
