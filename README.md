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

### Daily spot trainer

Open **Playbook → Daily Spot Trainer** for five daily heads-up decisions across preflop, flop, turn, and river. The Table screen and its hand stay unchanged. Each choice reveals fold/call/raise EVs in big blinds, an explanation, and the best estimate. Daily cards and situations are deterministic; a fresh set unlocks at local midnight.

The trainer uses local `PokerEngine` range equity in a transparent, simplified showdown EV model: raises are always called by the same range, with no future betting or rake. It is not a solver or the advisor's full strategy heuristic. Decisions within 0.1 BB of the best estimate count as correct. Partial progress, feedback, completion, accuracy across all answered hands, and consecutive-day streaks persist only on this iPhone. The fifth answer earns the day's streak once; missing a day resets it. A yesterday streak stays visible while today's drill is unfinished.

The first launch shows a clearly marked practice hand. **New hand** clears cards and wagers while preserving table configuration. Pot means all chips already in the middle, including the bet faced. The amount to call is incremental. Money is displayed in the selected currency; the app never places bets.

Advice updates off the main thread when valid cards and decision inputs change. It uses estimated opponent ranges and a heuristic strategy, not a solver or guaranteed best play. The **Next move** shortcut opens it directly. Hidden future board cards are excluded when reviewing earlier streets; changing streets resets call, investments, and street-action inputs, but preserves cards, pot, and stacks. Preflop blind postings and the minimum pot are inferred when left at zero; the displayed decision amounts include these required blinds. Opponent stacks and known investments constrain raises and all-in calls. Busted seats sit out a new hand until replenished.

Photo and camera recognition run on-device. Every result opens a review screen with duplicate-safe manual corrections before changing the hand. Uncertain cards are not auto-filled, and visible-person estimates are separate from the actual player count. Glare, occlusion, and nonstandard decks can reduce accuracy; real-photo validation is tracked in `CardVision/README.md`. Camera capture needs a physical iPhone and permission.

Use as a study tool and only where permitted. No strategy guarantees a result, and side pots or multiway all-ins require separate analysis.
