# River for the web

A responsive, local-first companion to River’s SwiftUI app. It shares the native cream, forest-green, gold, serif, and felt-table design language. All web code stays in this directory; there is no dependency on the Swift packages.

## Run

Requires Node.js 22 or newer and npm. There are no Git hooks in this project.

```sh
cd web
npm ci
npm run dev
```

Open the printed URL. Vite listens on all interfaces. For a production build:

```sh
npm run build
npm start
```

The static production server listens on `0.0.0.0:4173`. Set `PORT` to choose another port. It provides a fallback for navigation and serves the OCR worker/WASM assets with appropriate content types. `npm test` exercises exact hand evaluation, equity/sizing invariants, and persistence validation.

## Features

- Responsive 2–10-seat table, dealer position, folded players, and five opponent-style presets.
- Transactional card editor that prevents duplicates, retains existing cards on cancel, and handles streets explicitly.
- Quick per-hand pot/call/stack entry, configurable blinds, full legal minimum raise-to, opponent stacks (0 = all-in), committed chips, action history and currency. Advice is provisional until betting context is confirmed.
- Exact five-to-seven-card hand ranking with a 4,500-deal Monte Carlo equity estimate in a cancellable Web Worker. Style priors bias starting ranges; recommendations and value sizing are explicitly heuristics, not GTO solutions.
- Browser-local table persistence and a 100-hand library with study notes, search, restore, and deletion.
- Back/Forward-aware views and dialogs, keyboard suit tabs, announced advice, reconnect retry, and compact sticky phone advice/New hand controls. Moving streets resets betting inputs but preserves later cards for review; tapping the active street is a no-op.
- Private table-photo import. River looks for a lower hero pair and a separate board row, fills only clear reads, and shows uncertain identities and seat estimates for review. Every card and the player count must be reviewed before applying. Screenshots with upright, distinct card faces work best. In live photos, visible people are not necessarily the occupied players, and tiny, tilted, covered, or blurred cards may be missed. Photos are never uploaded or saved to the hand library. JPEG, PNG, and WebP up to 15 MB are accepted; HEIC needs conversion.
- Locally bundled fonts, recognition weights, OCR language data, and WebAssembly. No API key, account, or external runtime service is required.
- Home-screen manifest and PNG icons. No service worker is registered (Devin’s authenticated app proxy does not support them).

## Assumptions and limits

This is a single-pot, no-limit Hold’em **study tool**, not a GTO solver. It does not model full betting sequences, exact fold equity/realization, side pots, rake or tournament ICM. Pot includes opponents’ bets; call is the additional amount owed. Unmatched overbets are removed from contestable pot odds and the showdown call estimate. That estimate assumes no future betting and is not realized profit on early streets. “Minimum raise to” is the hero’s total bet this street, including committed chips. Opponent stacks cap effective exposure and sizing. If a full legal raise exceeds an opponent’s reach, the full legal minimum is displayed with an explicit explanation that excess chips are uncalled and returned; a hero all-in can be below the full minimum. When every opponent is all-in, advice cannot raise.

Profile percentages, the 169-class preflop ordering, postflop range narrowing, draw/texture logic and thresholds follow the parallel Swift `PokerEngine` package (including effective-stack and short-blind corrections). Web profiles map Tight→rock, Regular→tight-aggressive, Aggressive→loose-aggressive, Recreational→calling-station. Unknown uses the average profile; unacted blinds use all hands. Heads-up is explicit from the table’s seat count, not the number of unfolded players.

Betting context accepts exact weighted ranges such as `QQ+, AKs, AKo, A5s:0.5`, exact combos, intervals (`A2s-A5s`) and `*`. Ranges are assumptions, not observed cards. Cold 4-bet/squeeze histories and river value/bluff mixtures require reviewed explicit ranges instead of confident generic advice. Opposing explicit ranges that cannot share a legal deal produce a clear validation error. Single-opponent explicit river ranges are enumerated exactly; other estimates can differ from native by sampling error. Decisions are not promises of profit. Use only where permitted.

State and saved hands are scoped to this browser/origin. Clearing site data removes them. Storage errors are surfaced in the UI; photos are held only while the import dialog is open. Native and web saved hands are not synchronized.

## Structure

- `src/App.tsx`, `src/components.tsx`: table, navigation, quick amounts, library, playbook and shared UI.
- `src/entry.tsx`: on-demand transactional setup/card editor and validated private photo review. Confirm requires a decoded image, completed OCR attempt, explicit seat confirmation and manual card review; previous cards are never inherited.
- `src/evaluator.ts`, `src/engine.ts`, `src/native-model.ts`, `src/ranges.ts`, `src/analysis.worker.ts`: exact evaluation, equity, Swift-aligned decisions, weighted ranges and isolated analysis.
- `src/storage.ts`: runtime validation and local storage fallback.
- `src/recognition/`: isolated card worker, layout and confidence logic, and provisional occupied-seat estimation.
- `scripts/prepare-ocr.mjs`: prepares same-origin OCR and inference runtime assets during dev/build.
- `scripts/serve.mjs`: zero-dependency production static server.

## Photo recognition benchmarks

The app uses rendered glyph matching for upright client cards and an experimental original compact ONNX detector for physical photos. It compares rank and suit independently, uses card positions and spacing to assign roles, and leaves ambiguous identities, duplicates, and role guesses out of the prefilled hand. Seat estimates come from stack/state text around client tables or visible faces in live photos, and are never applied automatically. The scores are heuristic, not probabilities.

### Reproduce the real-photo benchmark

Extract the private tester corpus separately; its filenames, labels and fixed tune/held-out split are in `scripts/photo-recognition-labels.json`. No corpus images are stored in the repository. Labels use the tester's visual annotations: unsupported or obscured cards are excluded, occupied seats include the hero, and no cropped live table has a known occupied-seat count.

```sh
npm ci && npm run build
./node_modules/.bin/vite preview --port 4173
# From a second terminal (Node 22, local Chromium/Chrome):
CHROME=/path/to/chrome node scripts/eval-photo-recognition.mjs /path/to/photos held-out
CHROME=/path/to/chrome node scripts/eval-photo-recognition.mjs /path/to/photos all 4
```

The script reports unordered hero-card accuracy, exact board identity per slot, and exact proposed occupied-seat count. Inherited dropdown defaults don't count as recognition. Precision excludes fields with unknown truth; the JSON lines show every prediction. It creates a fresh 390×844 browser context per photo, measures file selection through recognition review, and rejects external or non-read-only requests. Desktop 4× Chrome throttling is a CPU proxy, not a physical phone test. Set `BASELINE=1` and point `RIVER_URL` at a preview of PR #4 commit `6b8b9cf` to rerun baseline timing; the baseline only had OCR rank hints, not automatic cards or seats.

| Tester split | Hero cards, OCR → recognition | Board cards, OCR → recognition | Occupied seats, OCR → recognition |
| --- | ---: | ---: | ---: |
| Held-out (9 photos) | 0/8 → 0/8 | 0/16 → 0/16 | 0/4 → 0/4 |
| All (20 photos, includes tuning data) | 0/24 → 2/24 | 0/43 → 7/43 | 0/9 → 3/9 |

All correct reads were on online tuning screenshots. None of the live photos had a verified occupied-seat count. These results do not establish reliable recognition on either type of held-out photo. At 4× CPU throttling, OCR → recognition p50/p95 was 1,878/2,404 → 787/1,637 ms on held-out and 1,878/3,299 → 852/2,258 ms overall, with assets served locally. Model files are 447,187 bytes (cards) and 229,738 bytes (faces), loaded only for the applicable fallback path; its compressed WASM runtime is another 3,109,268 bytes. The online seating path uses 2,952,873 bytes of compressed OCR language data plus the OCR runtime.

### Detector provenance and standalone benchmark

`public/recognition/cards.onnx` uses the architecture in `scripts/train-card-detector.py`, random initialization and generated card/table renders, then [Roboflow 100 Poker Cards Cxcvz](https://huggingface.co/datasets/LibreYOLO/poker-cards-cxcvz/tree/34c99d732c18ce7e8dc68fb25e306d1e8c52984e), pinned at `34c99d732c18ce7e8dc68fb25e306d1e8c52984e` and licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Only its 964-image train split is used for fitting; class `59` is ignored. The generated examples are only for training; neither benchmark scores synthetic images. No YOLO weights are redistributed. [OpenCV Zoo YuNet](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet) is separately licensed under MIT (notice alongside the model).

Use the pinned downloader in [CardVision/Benchmarks](https://github.com/mynk322/poker-copilot-ios/tree/devin/1797373681-card-vision/CardVision/Benchmarks): `python3 Benchmarks/download_rf100.py train valid test`. Point `--real` only at `train/`. Use valid for threshold selection and test once for final numbers.

At the fixed 0.40 candidate threshold, RF100 valid measured 71/822 correct identities (71/877 precision, 545/822 localized at IoU ≥ 0.5). The one RF100 test run measured 50/545 correct identities (9.2% recall), 50/604 precision (8.3%), 373/545 localized, and 0/128 exact photos. The candidate threshold includes suggestions; a separate confidence check gates prefilling. The standalone detector is experimental and is not validated for production auto-fill.

```sh
# Python with OpenCV, NumPy and ONNX Runtime:
python scripts/eval-rf100-detector.py /path/to/rf100/test/benchmark.json public/recognition/cards.onnx .40
```
