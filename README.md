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
swiftc -parse-as-library PokerCopilot/Models/TableState.swift Tests/StateRegression.swift -o /tmp/river-state-tests && /tmp/river-state-tests
```

## App structure

- `PokerCopilot/Models`: table state, distinct card identities, player profiles, and local persistence.
- `PokerCopilot/Views`: interactive table, transactional card picker and setup forms, saved-hand library, and poker reference.
- `PokerEngine/`: local Swift package supplied by the advice-engine workstream.
- `CardVision/`: local Swift package supplied by the recognition workstream.

The first launch shows a clearly marked practice hand. **New hand** clears cards and wagers while preserving table configuration. Pot means all chips already in the middle, including the bet faced. The amount to call is incremental. Money is displayed in the selected currency; the app never places bets.

The shell does not fabricate recommendations or recognition results. Package integration replaces the explicit not-yet-connected states. Recognition results must be confirmed before changing the hand. Use as a study tool and only where permitted; no strategy can guarantee a result.
