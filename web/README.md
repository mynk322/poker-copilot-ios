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

- Responsive 2–9-seat table, dealer position, folded players, and five opponent-style presets.
- Transactional card editor that prevents duplicates, retains existing cards on cancel, and handles streets explicitly.
- Configurable pot, call, remaining stack, blinds, minimum raise, and currency.
- Exact five-to-seven-card hand ranking with a 4,500-deal Monte Carlo equity estimate in a cancellable Web Worker. Style priors bias starting ranges; recommendations and value sizing are explicitly heuristics, not GTO solutions.
- Browser-local table persistence and a 100-hand library with study notes, search, restore, and deletion.
- Private photo import and local Tesseract OCR for printed **rank hints**. Every card and player count is manually reviewed before applying. No reliable automatic suit/seat/table-layout detection is claimed. Photos are never uploaded or saved to the hand library. JPEG, PNG, and WebP up to 15 MB are accepted; HEIC needs conversion.
- Locally bundled fonts, OCR language data, and WebAssembly. No API key, account, or external runtime service is required.
- Home-screen manifest and PNG icons. No service worker is registered (Devin’s authenticated app proxy does not support them).

## Assumptions and limits

This is a single-pot, no-limit Hold’em **study tool**. It does not model full betting sequences, exact fold equity, side pots, rake, opponent stack depth, or tournament ICM. Pot means the entire current pot including opponents’ bets; call means the additional amount owed. “Minimum raise to” means your total new contribution. An existing player stack field is retained for model compatibility but is not used in recommendations; only hero’s remaining stack limits the recommendation. Profile percentages, the 169-class preflop ordering, postflop range narrowing, draw/texture logic, and recommendation thresholds are ported from the parallel Swift `PokerEngine` package. Web profiles map Tight→rock, Regular→tight-aggressive, Aggressive→loose-aggressive, Recreational→calling-station. Unknown uses the native average profile; unacted blinds use all hands. The advanced setup accepts preflop/street actions, committed chips, and preflop initiative. Estimates can differ from native by Monte Carlo sampling error; the web also respects an explicitly configured minimum raise. Decisions are not promises of profit. Use only where permitted.

State and saved hands are scoped to this browser/origin. Clearing site data removes them. Storage errors are surfaced in the UI; photos are held only while the import dialog is open. Native and web saved hands are not synchronized.

## Structure

- `src/App.tsx`: table, transactional setup/editor, photo review, library, playbook.
- `src/engine.ts`, `src/native-model.ts`, `src/analysis.worker.ts`: local evaluator, Swift-aligned ranges/decisions, and isolated analysis.
- `src/storage.ts`: runtime validation and local storage fallback.
- `scripts/prepare-ocr.mjs`: copies installed OCR assets for same-origin serving during dev/build.
- `scripts/serve.mjs`: zero-dependency production static server.
