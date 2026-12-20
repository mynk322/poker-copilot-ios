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

## Public hosting

Shared challenges link to `https://mynk322.github.io/poker-copilot-ios/`. In the repository’s [Pages settings](https://github.com/mynk322/poker-copilot-ios/settings/pages), set the build and deployment source to **GitHub Actions** and ensure the site is public. Pages on a private repository requires an eligible GitHub plan. The Pages workflow builds and deploys `web/` on pushes to `main` or when run manually. To preview the same project path locally, run `npm run build -- --base /poker-copilot-ios/` and `npx vite preview --base /poker-copilot-ios/`.

## Features

- Responsive 2–10-seat table, dealer position, folded players, and seven opponent-style presets.
- Transactional card editor that prevents duplicates, retains existing cards on cancel, and handles streets explicitly.
- Quick per-hand pot/call/stack entry, configurable blinds, full legal minimum raise-to, opponent stacks (0 = all-in), committed chips, action history and currency. Advice is provisional until betting context is confirmed.
- Exact five-to-seven-card hand ranking with a 4,500-deal Monte Carlo equity estimate in a cancellable Web Worker. Style priors bias starting ranges; recommendations and value sizing are explicitly heuristics, not GTO solutions.
- Browser-local table persistence and a 100-hand library with study notes, tags, combined search/filters, saved advice and actual-play reviews, restore, and deletion.
- Session P&L journal with exact decimal amounts, same-currency hand links, action comparisons, and top study focus; performance breakdowns by position, street, and starting-hand type.
- Back/Forward-aware views and dialogs, keyboard suit tabs, announced advice, reconnect retry, and compact sticky phone advice/New hand controls. Moving streets resets betting inputs but preserves later cards for review; tapping the active street is a no-op.
- Private table-photo import. River looks for a lower hero pair and a separate board row, fills only clear reads, and shows uncertain identities and seat estimates for review. Every card and the player count must be reviewed before applying. Screenshots with upright, distinct card faces work best. In live photos, visible people are not necessarily the occupied players, and tiny, tilted, covered, or blurred cards may be missed. Photos are never uploaded or saved to the hand library. JPEG, PNG, and WebP up to 15 MB are accepted; HEIC needs conversion.
- Locally bundled fonts, recognition weights, OCR language data, and WebAssembly. No API key, account, or external runtime service is required.
- Home-screen manifest and PNG icons. No service worker is registered (Devin’s authenticated app proxy does not support them).

## Assumptions and limits

### Saved hands, tags & session journal

Open **Saved hands → Tags & record play** to add quick tags (3-Bet Pot, Bluff, Value, Cooler, Mistake) or a custom label up to 32 characters. Tags ignore case/accents when deduplicating and collapse whitespace. Save review commits tag and actual-play changes together; Cancel discards them. A blank actual action clears the recorded play. Optional Raise amounts mean the total raise-to; other amounts are incremental.

Search combines every term with **Filters → Tag, Position, Street**. Card queries accept `As Qs`, `AsQs`, `A♠`, `10s`, and `Ace of spades`; only hero cards and the saved street’s visible board can match. Notes and hand types remain searchable. Clearing filters restores the full library. A filtered delete removes only that hand and its session links.

**Log session** records a local date, optional name, stakes, currency, total buy-in (including rebuys), cash-out, and linked hands. Amounts accept a dot or comma decimal separator, up to two decimal places and 1,000,000,000 per amount; buy-in must be positive and cash-out can be zero. Integer minor units keep net P&L exact. Different currencies are never added together; only same-currency hands can be linked, and switching a session’s currency clears its selection. Sessions can be edited or deleted without deleting saved hands.

New hands saved after a completed, confirmed table analysis snapshot River’s advice; provisional, loading, unavailable, and legacy reviews deliberately have no saved advice. Record actual play to compare actions and optional amounts against that snapshot. Top study focus counts the most frequent suggested action among differences, not estimated profit lost. Performance & leak breakdown shows advice-match and action-difference rates by position, street, and pocket pair/suited/offsuit hand type. Counts and rates follow the current hand filters; all-session P&L stays explicitly unfiltered. Only hands with both advice and an actual action enter rates, and no reviews display a dash, not 0%. Matches compare actions, not sizing. A difference is a study prompt, not proof of a mistake, and advice matches do not guarantee wins.

All data stays in this browser/origin. Existing `river.web.hands.v1` libraries migrate additively on read with empty tags/notes where absent, retaining IDs, dates, table state, advice and actual play; edits persist the normalized shape under the same key. Sessions use `river.web.sessions.v1` with `buyInCents`, `cashOutCents`, and local `handIDs`. Storage errors are surfaced rather than showing a successful save. Tabs refresh their libraries on storage changes. No tags, session results, or actual-play data enter shared challenges. Clearing site data removes both stores.

### Preflop lab & position coach

Open **Playbook → A stronger starting point** for a 13×13 starting-hand matrix. Choose Heads-Up, 6-Max or 9-Max, then a position and Open Raise or Facing an Open. Facing an Open also lets you choose an earlier opener. Tap any hand for its action, category, combination count and position tip; keyboard users can enter the chart once and use arrow keys, Home and End (Ctrl for the whole matrix). Raise is emerald, Call gold, and Fold ivory; accessible labels name each action.

These authored, pure-action study presets assume 100 BB cash play, no rake/ante/limpers, and a single 2.5 BB open with no callers when defending. They are not solver outputs and do not change the table advisor. SB defense is simplified to 3-bet or fold. The BB has no first-in opening range (a walk), and UTG cannot face an earlier open; these unavailable seats are disabled. Heads-up uses SB/Button first in and BB facing SB. Nine-max displays six reference seats, omitting UTG+1, UTG+2 and LJ. Range percentages weight pairs/suited/offsuit classes by their 6/4/12 actual combinations. The chart does not model mixed strategies, different stacks, squeezes or ICM.

### What-if range & sizing explorer

After choosing Fold/Call/Raise on a shared `?spot=1` challenge, **What if?** opens below the reveal. It is not mounted before the choice, and it does not change your answer. In **Saved hands**, choose **What if? Explore this hand** to open the same private sandbox without restoring or editing the hand or current table. Closing it discards the draft; **Reset** restores every original read and sizing.

Keep each opponent’s original read or try Tight, Loose, Aggressive, Passive, or Unknown. Changed profiles intentionally replace that opponent’s explicit range with a fixed, illustrative study range; **View assumed ranges** shows the actual hands, and Unknown means every legal hand. These are not ranges inferred from a river line or a solver. Folded opponents and unchanged reads retain their original settings. Complex action histories still require valid explicit ranges.

Edit **Pot** (including the wager faced), **To call** (incremental), or **Bet / raise to** (total this street). Changing the call resizes known current wagers while preserving opponent bankrolls; an invalid pot, impossible price, or illegal raise displays an error instead of stale advice. A blank raise size uses River’s recommendation or the legal minimum. An entered raise changes the raise EV comparison, not the heuristic’s own recommended size.

Original and hypothetical recommendation/equity stay side by side, with per-action showdown EV and deltas in the hand’s currency. Sampling is seeded identically from visible cards, so sizing-only edits do not introduce equity noise; heads-up river equity is exact. Original and hypothetical EV use the same conservative model described below; unsupported contributions or unequal all-ins remain **Not modeled**, never a fabricated delta. All draft state is memory-only, including when browser storage is unavailable.

### Daily trainer and shared challenges

Open **Daily trainer** for five locally analyzed, deterministic hands each local calendar day. Pick Fold, Call (Check when free), or Raise (Bet when unopened) before seeing River’s heuristic recommendation, explanation and EV comparison. Progress and lifetime accuracy save after every choice in `river.web.trainer.v1`; a completed five-hand drill earns a streak day. Refresh resumes a partial drill, and completed drills can be reviewed without adding attempts. Streaks tolerate an unfinished current day, but reset after a missed day. Storage is browser/origin-local and failures are surfaced.

**Share challenge** on the table or any trainer hand opens the native share sheet or copies a replay URL. **Share image** uses file sharing where supported and otherwise downloads a PNG; **Download card** always downloads it. The image deliberately contains no answer: send it with its challenge link to let friends play. Clipboard denial provides a selectable link. No image, opponent name or saved note is uploaded.

The public iPhone/web URL contract is `?spot=1&hero=AsKd&board=Kc8c8h&pot=24&call=8&stack=200&players=6&street=flop`. Preflop omits `board`; other streets require exactly 3/4/5 board cards. `players` includes hero. Optional `sb`, `bb`, `currency`, `dealer` (zero-based), `committed`, `aggressor` and `opponents` preserve context. `opponents` is a JSON array of `style`, `stack`, `isInHand`, `preflopAction`, `streetAction`, `committed`; web also preserves explicit `range` and `minRaise`. Future board cards, names and IDs are omitted. Core-only links use default $1/$2 blinds, unknown profiles and the big-blind hero position; core-only river links explicitly assume uniform legal ranges. Detailed river links preserve supplied profiles and ranges; if betting ranges are missing, pick a play and then explicitly opt into uniform missing ranges or edit the reads in the advisor. Invalid links show an error instead of an unrelated example. **Open spot in full table advisor** confirms before replacing the current table. Back/Forward retain challenge navigation.

Fold EV is zero from the current decision (past contributions are sunk); call EV is the engine’s contestable-pot showdown estimate. Raise EV uses the displayed legal size and assumes **every active opponent calls, unchanged equity, no fold equity and no future betting**. Missing bettor commitments and unequal all-ins show “Not modeled” rather than inventing contributions or side-pot EV. These simplified comparison numbers are not action-value solver outputs and need not be maximized by River’s heuristic recommendation. Accuracy measures agreement with that recommendation, not profit or optimal play.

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

The app tries rendered glyph matching for upright client cards without requiring an aligned pair to classify a screenshot. It supports light and colored faces and uses repeated suit pips as additional evidence for small corner glyphs. Without a digital card candidate, the shared CardVision SSDLite320-MobileNetV3 model scans the full image, a center crop, and four overlapping tiles sampled from the original bitmap. Uncorroborated crop reads are suggestions only and cannot determine the board or hero positions. The app leaves ambiguous identities, duplicates, and role guesses out of the prefilled hand. Seat estimates come from stack/state text around client tables or visible faces in live photos. If neither digital faces nor visible people are detected, seat OCR can still propose a count with independent poker-text evidence. Seat estimates are never applied automatically. The scores are not calibrated probabilities.

### Reproduce the real-photo benchmark

Extract the private tester corpus separately; its filenames, labels and fixed tune/held-out split are in `scripts/photo-recognition-labels.json`. No corpus images are stored in the repository. Labels use the tester's visual annotations: unsupported or obscured cards are excluded, occupied seats include the hero, and no cropped live table has a known occupied-seat count.

```sh
npm ci && npm run build
./node_modules/.bin/vite preview --port 4173
# From a second terminal (Node 22, local Chromium/Chrome):
DETECTIONS=/path/to/tune.json CHROME=/path/to/chrome node scripts/eval-photo-recognition.mjs /path/to/photos tune 4
# Freeze changes before this run. The combined table reuses the saved tuning run.
DETECTIONS=/path/to/held-out.json TUNE_DETECTIONS=/path/to/tune.json \
  CHROME=/path/to/chrome node scripts/eval-photo-recognition.mjs /path/to/photos held-out 4
python scripts/render-photo-detections.py /path/to/photos /path/to/held-out.json /path/to/contact.png
```

The script reports unordered hero-card accuracy, correct board identity per slot, and exact proposed occupied-seat count. Inherited dropdown defaults don't count as recognition. Per-photo diagnostics also compare above-threshold worker detections with the union of readable labels, ignoring roles; `notAccepted` shows misses (and best below-threshold score), `notAssigned` separates correctly detected codes that did not fill their labeled role, and `cropOnly` lists uncorroborated crop reads. Tester labels are partial and have no boxes, so label precision counts unmatched identities as unmatched even if an unlabeled exposed card really has that identity; it is not full-image detector precision. The script creates a fresh 390×844 browser context per photo, measures file selection through recognition review, and rejects external or non-read-only requests. Desktop 4× Chrome throttling is a CPU proxy, not a physical phone test. Set `BASELINE=1` and point `RIVER_URL` at a preview of PR #4 commit `6b8b9cf` to rerun baseline timing; the baseline only had OCR rank hints, not automatic cards or seats.

On the 11 tuning photos, the original single-pass pipeline matched 10/43 readable card identities before role assignment; all ten already filled their correct roles. Tiling added no correct tuning identities and did introduce high-score disagreements, so single-crop reads cannot displace the full-frame geometry or fill a field. For example, a naive merge dropped the one correctly assigned queen in `wood-close.jpg`; the guarded merge preserves it. Resampling the digital glyph path promoted two wrong suits on `full_tilt.jpg`, so the original digital path was retained. Larger crops alone did not resolve the domain gap: the tuning set includes glared or rotated physical cards and client glyphs that are missing or identified as the wrong suit before layout.

| Tester split | Hero, OCR → single pass → tiled | Board, OCR → single pass → tiled | Seats, OCR → single pass → tiled | 4× Chrome p50 / p95, single pass → tiled |
| --- | ---: | ---: | ---: | ---: |
| Tuning (11 photos) | 0/16 → 3/16 → 3/16 | 0/27 → 7/27 → 7/27 | 0/5 → 3/5 → 3/5 | 2,106 / 2,919 → 2,370 / 3,299 ms |
| Held-out (9 photos) | 0/8 → 0/8 → 0/8 | 0/16 → 0/16 → 1/16 | 0/4 → 0/4 → 0/4 | 1,593 / 2,118 → 2,239 / 3,527 ms |
| All (20 photos) | 0/24 → 3/24 → 3/24 | 0/43 → 7/43 → 8/43 | 0/9 → 3/9 → 3/9 | 1,593 / 2,118 → 2,244 / 3,299 ms |

The previous frozen held-out diagnosis had already exposed the routing failure: online screenshots fell through to the model and never ran the OCR seat path. The routing and glyph changes were developed only on tuning photos, without using individual held-out photos to guide changes. None of the live photos had a verified occupied-seat count.

| Frozen tester split, new routing and corrected model | Hero cards | Board cards | Seats | 4× Chrome p50 / p95 |
|---|---:|---:|---:|---:|
| Tuning (11 photos) | 3/16 | 8/27 | 3/5 | 3,394 / 5,869 ms |
| Held-out (9 photos) | 0/8 | 5/16 | 0/4 | 3,528 / 4,193 ms |
| All (20 photos) | 3/24 | 13/43 | 3/9 | 3,394 / 4,831 ms |

On tuning, PokerStars entered the digital path, placed one of five labeled cards and correctly proposed six seats. All four held-out online screenshots entered the digital path, and their four prefilled board cards were correct. None of their hero cards or seat counts were correct. The live path still prefilled incorrect cards, so these results do not support shipping the recognizer as reliable auto-fill.

The timings include tiling and asset loads from a local server, not mobile network download time; the single-pass figures are separate runs, not an isolated measure of the cost of the added crops. Historical OCR 4× p50/p95 was 1,878 / 2,404 ms held-out and 1,878 / 3,299 ms overall. In the final run, held-out online p50/p95 was 2,023 / 3,307 ms and held-out live p50/p95 was 3,958 / 4,193 ms. The fallback downloads the 9,294,601-byte card model and 3,109,268-byte compressed WASM runtime; visible-face estimation can also load its 229,738-byte model. Seat OCR uses 2,952,873 bytes of compressed language data plus the OCR runtime.

### Detector provenance and standalone benchmark

The original weights learned the pinned RF100 release's mislabeled cards: source IDs 0–18 should read `Th Ts Tc 2d 2h 2s 2c 3d 3h 3s 3c 4d 4h 4s 4c 5d 5h 5s 5c`, ID 19 is `Jh`, and ID 20 (declared `59` and previously dropped) is `Td`. The four-card regression photo is byte-identical to an RF100 validation image: its three small spades were labeled as hearts by the upstream name list. The new weights were fine-tuned on the corrected RF100 train split, and the 0.72 threshold was fixed on corrected validation; NMS remains 0.45 IoU. The browser's export class order is unchanged (ranks `23456789TJQKA`, suits `cdhs`).

`public/recognition/cards.onnx` packs the convolution weights of `ssdlite-corrected.onnx` from [CardVision PR #10](https://github.com/mynk322/poker-copilot-ios/pull/10) as FP16. SHA-256: checkpoint `961b21ac26d21dcc5516f93ec43627419ee038f6043ce4f2453d70c359d6c479`; source ONNX `212e6ce10d769af42d92326ee4f6a8e2c2a31374ce832f13eb01fd7c9dae9830`; packed ONNX `5ab32a3134d748ad87f15b12d07b3018146c224bda2ce8f4679396caecf5be17`. ONNX casts the weights to FP32 for inference; this saves transfer size, not FP16 compute. The source and exact training/export commands are in CardVision's benchmark directory. Training used the 964-image train split of [RF100 Poker Cards Cxcvz](https://huggingface.co/datasets/LibreYOLO/poker-cards-cxcvz/tree/34c99d732c18ce7e8dc68fb25e306d1e8c52984e), credited to its contributors via LibreYOLO and licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Torchvision code](https://github.com/pytorch/vision/blob/v0.24.1/LICENSE) is BSD-3-Clause. The owner approved the ImageNet initialization for this app; that code license does not establish pretrained-weight redistribution rights, and other users should verify upstream terms before reuse. No Ultralytics code or weights are used. [OpenCV Zoo YuNet](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet) is separately licensed under MIT (notice alongside the model).

Use the pinned downloader in CardVision: `python3 Benchmarks/download_rf100.py train valid test`. Model scores below the 0.72 acceptance threshold may be shown for review but never prefill fields. This single-pass detector benchmark bypasses layout, counting an accepted read as correct only if both its code and a bounding-box IoU of at least 0.5 match a unique reference.

| Previous model at 0.80, mislabeled ground truth (128 photos; historical only) | Recall | Precision | Exact photos |
| --- | ---: | ---: | ---: |
| Chromium WASM, original FP32 (18,317,235 bytes) | 493/545 (90.5%) | 493/505 (97.6%) | 88/128 |
| Chromium WASM, packed FP16 (9,294,601 bytes) | 493/545 (90.5%) | 493/505 (97.6%) | 88/128 |
| ONNX Runtime CPU, original FP32 | 502/545 (92.1%) | 502/512 (98.0%) | 96/128 |
| PyTorch checkpoint | 502/545 (92.1%) | 502/512 (98.0%) | 96/128 |

The RF100 comparison uses one full-frame pass per model to isolate the effect of FP16 packing. In the original comparison, ONNX CPU and PyTorch used the same Pillow-resized input and agreed on all 128 photos. The browser used the app's canvas preprocessing and matched ONNX CPU's accepted codes and boxes (IoU ≥ 0.5) on 113/128 photos; this is not a claim of identical tensors or identical results to the native Core ML pipeline.

The evaluator reads the adjacent raw YOLO `labels/` directory and applies the pinned dataset correction in `scripts/rf100_labels.py`. It does not remap model predictions. The historical metrics above used the mislabeled manifest and are not true-card accuracy.

| Previous model at 0.80, corrected ground truth (128 photos) | Recall | Precision | Exact photos |
|---|---:|---:|---:|
| Chromium WASM, packed FP16 weights | 316/555 (56.9%) | 316/505 (62.6%) | 0/128 |
| ONNX Runtime CPU, original FP32 export | 321/555 (57.8%) | 321/512 (62.7%) | 0/128 |
| PyTorch, original checkpoint | 321/555 (57.8%) | 321/512 (62.7%) | 0/128 |

The historical browser row reuses saved predictions from the original evaluation; the ONNX CPU row uses the original FP32 export.

| Corrected model at 0.72, RF100 test (128 photos) | Recall | Precision | Exact photos |
|---|---:|---:|---:|
| Chromium WASM, source FP32 | 525/555 (94.6%) | 525/539 (97.4%) | 102/128 |
| Chromium WASM, packed FP16 | 526/555 (94.8%) | 526/540 (97.4%) | 102/128 |
| ONNX Runtime CPU, source FP32 | 526/555 (94.8%) | 526/539 (97.6%) | 103/128 |
| ONNX Runtime CPU, packed FP16 | 525/555 (94.6%) | 525/538 (97.6%) | 101/128 |
| PyTorch, corrected checkpoint | 526/555 (94.8%) | 526/539 (97.6%) | 103/128 |

The source export and checkpoint agree on accepted codes and boxes on 128/128 images, with maximum absolute differences of 6.05e-6 for scores and 5.96e-7 for boxes. The packed CPU run agrees with PyTorch on 125/128; Chromium agrees with the corresponding CPU run on 117/128 for either export. Packing stays within one percentage point of FP32 on recall and precision, shrinking the file from 18,317,235 to 9,294,601 bytes. These are browser/CPU results, not a reproduction of the Core ML benchmark.

```sh
# Browser runner needs Vite dev serving this checkout; no photo is served by Vite.
# Optional: replicate packing from the original CardVision ONNX.
python scripts/pack-card-detector-fp16.py /path/to/ssdlite-corrected.onnx /path/to/cards-fp16.onnx
npm run dev
# In a second terminal:
node scripts/eval-rf100-browser.mjs /path/to/rf100/test/benchmark.json > browser-rf100.json
# Python with NumPy, Pillow, ONNX Runtime, and CardVision's PyTorch dependencies:
PYTHONPATH=/path/to/CardVision/Benchmarks python scripts/eval-rf100-detector.py \
  /path/to/rf100/test/benchmark.json public/recognition/cards.onnx browser-rf100.json \
  --torch-source /path/to/CardVision/Benchmarks/ssdlite_rf100.py --checkpoint /path/to/ssdlite-corrected.pt
```
