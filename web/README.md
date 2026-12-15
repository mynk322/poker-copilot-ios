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
- Private photo import and local Tesseract OCR for printed **rank hints**. Every card and player count is manually reviewed before applying. No reliable automatic suit/seat/table-layout detection is claimed. Photos are never uploaded or saved to the hand library. JPEG, PNG, and WebP up to 15 MB are accepted; HEIC needs conversion.
- Locally bundled fonts, OCR language data, and WebAssembly. No API key, account, or external runtime service is required.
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
- `scripts/prepare-ocr.mjs`: copies installed OCR assets for same-origin serving during dev/build.
- `scripts/serve.mjs`: zero-dependency production static server.
