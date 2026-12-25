# River · Poker Copilot

A native, offline-first iPhone study companion for No-Limit Texas Hold’em. The table, cards, and player profiles are directly editable; saved hands live only on the device.

## Run

Open `PokerCopilot.xcodeproj` in Xcode 16 or newer, select the **PokerCopilot** scheme and an iPhone simulator, then Run. No dependency installation or project generator is required. iOS 17 or later is supported.

For a simulator build from the command line:

```sh
xcodebuild -project PokerCopilot.xcodeproj -scheme PokerCopilot -sdk iphonesimulator -configuration Debug -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
```

To run on an iPhone, select your Apple development team in Signing & Capabilities, choose a unique bundle identifier if necessary, and select the connected device. Device signing and App Store distribution require the owner's Apple account.

State regression checks (macOS, no dependencies):

```sh
bash Scripts/test-app-state.sh
```

## App structure

- `PokerCopilot/Models`: table state, distinct card identities, player profiles, and local persistence.
- `PokerCopilot/Views`: interactive table, transactional card picker and setup forms, saved-hand library, and poker reference.
- `PokerEngine/`: local Swift package supplied by the advice-engine workstream.
- `CardVision/`: local Swift package supplied by the recognition workstream.

### Preflop range chart & position coach

Open **Playbook → Preflop, with a plan.** to explore all 169 starting-hand classes. Choose Heads-Up, 6-Max or 9-Max, your seat, and **Open Raise** or **Facing an Open**. Emerald is raise, gold is call, and ivory is fold. Pairs run down the diagonal, suited hands sit above it, and offsuit hands below. Tap a hand for its recommended sizing, category, reasons and position tip; **Enlarge** provides bigger, scrollable cells (also automatic with accessibility text sizes). Percentages count all 1,326 card combinations, not equally weighted grid cells.

The chart is a reproducible 100 BB, no-ante study baseline. Open ranges share `PokerEngine`’s advisor rules, including suited-hand playability and wider heads-up opens. Facing-open charts run the actual advisor with seeded estimated equity against one unknown player’s 2.5 BB open; the opener is named above the grid. Stacks include posted blinds, and dead blinds remain in the pot. Different sizing, stack depth, reads or rake can change the recommendation. The chart edits the Table hand only when you load a combo, and never the trainer.

At 6-Max, UTG maps to the engine’s lojack; at 9-Max it maps to UTG. Unavailable spots are disabled: BB cannot open first in, UTG cannot face an earlier open, and heads-up has only BTN/SB opening or BB defending. Switching table/scenario moves an unavailable selection to BTN or BB automatically.

**Exploitative shift.** Toggle an **Opponent tendency** (Unknown, Nit, TAG, LAG, Station, Maniac) and the grid is recomputed with the advisor’s reads. Hands whose play differs from the same spot against unknown players are dotted, with the change in Raise/Call/Fold share above the grid. Some reads change only sizing, or nothing, in a given spot, and the chart says so.

**Preflop range for this seat** on the Table screen opens the grid live: your seat, the recorded preflop action, sizes, stacks and seat reads (**Table reads**). Past preflop it shows the closest study chart. Tap a hand, then **Load Combo into Live Table**: a live chart swaps only your cards (and applies a chosen tendency to players still in); a study chart replaces the Table hand with that 100 BB spot, keeping stakes, currency and names (seats the spot doesn’t need sit out). The loaded hand posts a half-big-blind small blind, as the chart assumes, so the call price matches.

### Daily spot trainer

Open **Playbook → Daily Spot Trainer** for five daily heads-up decisions across preflop, flop, turn, and river. The Table screen and its hand stay unchanged. Each choice reveals fold/call/raise EVs in big blinds, an explanation, and the best estimate. Daily cards and situations are deterministic; a fresh set unlocks at local midnight.

The trainer uses local `PokerEngine` range equity in a transparent, simplified showdown EV model: preflop raises are always called by the same range, while postflop raises also count an estimated chance everyone folds (by street, size and player type) and face the stronger hands that continue, with no future betting or rake. It is not a solver or the advisor's full strategy heuristic. Decisions within 0.1 BB of the best estimate count as correct. Partial progress, feedback, completion, accuracy across all answered hands, and consecutive-day streaks persist only on this iPhone. The fifth answer earns the day's streak once; missing a day resets it. A yesterday streak stays visible while today's drill is unfinished.

The first launch shows a clearly marked practice hand. **New hand** clears cards and wagers while preserving table configuration. Pot means all chips already in the middle, including the bet faced. The amount to call is incremental. Money is displayed in the selected currency; the app never places bets.

**Quick entry** on the Table screen reads one line such as `AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station`: your cards, position (`UTG` to `BB`), board, `pot`, `call`, `stack` (or `150 behind`), amounts in chips or big blinds (`24bb`), and `vs` a player type (`nit`, `TAG`, `LAG`, `calling station`, `maniac`, `unknown`) with an optional seat. It checks the line as you type, previews the result, and applies it in one tap. Naming an opponent leaves that one player in the hand; otherwise every seat with chips is dealt in, and a call is recorded as a bet from the big blind (the small blind preflop, or the button postflop, when you are the big blind).

Advice updates off the main thread when valid cards and decision inputs change. It uses estimated opponent ranges and a heuristic strategy, not a solver or guaranteed best play. The **Next move** shortcut opens it directly. Hidden future board cards are excluded when reviewing earlier streets; changing streets resets call, investments, and street-action inputs, but preserves cards, pot, and stacks. Preflop blind postings and the minimum pot are inferred when left at zero; the displayed decision amounts include these required blinds. Opponent stacks and known investments constrain raises and all-in calls. Busted seats sit out a new hand until replenished.

## Session journal & hand sharing

### Find the lesson in your saved hands

Open a saved hand and choose **What if?** to compare its original decision with a temporary scenario. Try a different profile for any active opponent, change the pot or amount to call, or adjust your remaining stack. Both sides use the same PokerEngine advisor. The EV delta compares calling (or checking when there is no wager) through showdown, not the EV of the recommended action. **Reset** restores the original inputs without editing the saved hand or current table.

Open a saved hand and choose **Add tags** for 3-Bet Pot, Bluff, Value, Cooler, Mistake, or a custom label (up to 32 characters). Tags can be removed or edited later; Cancel discards edits. Search the Hands library with tags, positions, streets, or visible card text (`As Qs`, `A♠`, `10s`, or `Ace of spades`). **Filters** combines a tag, position, and street with your search. Deleting a filtered hand removes only that hand and its session links.

The **Performance & Leak Breakdown** card shows all logged session P&L separately by currency. Expand it for advice-match and action-difference rates by position, saved street, or starting-hand type (pocket pair, suited, offsuit). Hand counts and rates follow the current search and filters; session P&L remains explicitly unfiltered and is never attributed to a particular position or hand. Only hands with both saved advice and a recorded actual action enter the rates; missing reviews show a dash, not a misleading zero. Rates compare actions, not sizing. A difference is a study prompt, not a proven mistake or a measure of profit lost.

Tags and review data persist locally in the existing saved-hand store. Libraries from before tags (including the original three-field hand format) decode with empty tags, preserving IDs, dates, advice, recorded play, and session links. Tags are not included in shared cards or replay URLs.

In **Saved hands**, switch to **Sessions** or tap **+** to log a session: date, stakes, currency, total buy-in (including rebuys), and cash-out. Net P&L uses decimal arithmetic; results in different currencies are never added together. Link saved hands in the same currency, open a hand, and **Record play** to compare your actual action and optional sizing with River’s saved review. Session reviews surface the most frequent action difference as a study focus—not a proven mistake or an estimate of lost profit. You can edit sessions, change linked hands, or delete a session without deleting its hands. All journal data remains on the device, and existing saved hands migrate automatically.

From a hand review, **Share this hand** opens the iOS share sheet in one tap with a high-resolution ivory/emerald/gold “What would you do?” card and a browser replay link. The link includes the visible cards, decision amounts, blinds, seats, opponent reads, and street context using query parameters. It omits future board cards, player names, local IDs, session results, and actual-play notes. Hand shares, Hand Replayer spots, and playable Session Recap Card links all open `https://river.mynk322.in/`. Sharing does not publish the app or upload the journal.

**Beat My Pack** shares exactly three saved hands in one `https://river.mynk322.in/?pack=1` link: pick them in **Saved hands**, or use **Share Top 3 Toughest Spots** there or in a session recap. On iPhone, toughest means tagged Mistake or played against River’s advice first, then spots facing a bet, then the biggest pots in big blinds. The link holds three `s` values, each the query of a single-spot challenge link (`web/src/pack.ts`). Future cards, names, notes and tags are never included.

Photo and camera recognition run on-device. Every result opens a review screen with duplicate-safe manual corrections before changing the hand. Uncertain cards are not auto-filled, and visible-person estimates are separate from the actual player count. Glare, occlusion, and nonstandard decks can reduce accuracy; real-photo validation is tracked in `CardVision/README.md`. Camera capture needs a physical iPhone and permission.

Use as a study tool and only where permitted. No strategy guarantees a result, and side pots or multiway all-ins require separate analysis.
