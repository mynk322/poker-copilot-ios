# PokerEngine

Advice engine for Poker Copilot: hand evaluation, equity against ranges and a fold / check / call / bet / raise recommendation with a size and a plain-English reason. Pure Swift, no dependencies, iOS 17 / macOS 14.

## Use from the app

```swift
import PokerEngine

let state = GameState(
    hero: HoleCards("AsQs")!,
    board: Card.parseList("Qh 8c 2s")!,
    heroPosition: .button,
    opponents: [Opponent(profile: PlayerProfile(style: .callingStation), position: .bigBlind,
                         preflopAction: .called, streetAction: .bet)],
    pot: 24, toCall: 8, heroStack: 200, bigBlind: 2
)
let advice = try await Advisor.recommendAsync(state)   // off the main thread
advice.headline        // e.g. "Raise to 34"; advice.action, advice.amount, advice.potFraction
advice.equity.equity   // 0.0–1.0, exact when small enough, else seeded Monte Carlo
advice.requiredEquity  // pot odds
advice.hand.summary    // "Top pair, Ace kicker"
advice.reasons         // ["Top pair, Ace kicker. You're well ahead of …", …]
```

- Fold equity: postflop bets and raises carry `advice.foldEquity` and `advice.raiseEV`. `FoldEquity.foldProbability(profile:street:sizing:)` starts from how often the style continues (a nit folds most, a calling station least), grows with the size of the raise relative to the pot, is a little lower on the flop and higher on the river, and is capped at 85%; all-in opponents and preflop raises never fold. Callers continue with the stronger part of their range. Multiway, every opponent must fold to take the pot, otherwise all are assumed to call. These are rough defaults, not measured frequencies.
- Quick entry: `QuickSpot.parse("AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station", bigBlind: 2)` reads cards, position, board, pot, call, stack and opponent type, and throws a `QuickSpot.ParseError` with a readable message for anything it does not understand.
- Stacks and wagers: `Opponent(stack:committed:)` takes chips behind (`0` = all-in, `nil` = unknown/deep) and chips already in on this street; `GameState(smallBlind:tableSize:)`: the small blind defaults to half the big blind, and `tableSize` (players dealt in) marks a heads-up game when it is 2. `effectiveStack` caps the hero's stack at the deepest opponent's, for implied odds. The advisor works on `state.normalized` (preflop only the big blind may check; an opponent's `committed` bet must be called), never raises when nobody can call (`canRaise`), and keeps sizes within `minimumRaiseTo...maximumRaiseTo`, rounded to whole chips (or 0.5/0.25/0.05/0.01 for small blinds).
- `Position.positions(forPlayers:)` / `Position.position(seatsAfterButton:players:)` map a seat to a position.
- `PlayerStyle` (rock, tight-aggressive, loose-aggressive, calling station, maniac, unknown) and `ExperienceLevel.typicalStyle` give each opponent a range. Suggested mapping from the app's styles: Tight → `.rock`, Regular → `.tightAggressive`, Aggressive → `.looseAggressive`, Recreational → `.callingStation`.
- The app defines its own `PlayerStyle` and `Street`; refer to the engine's as `PokerEngine.PlayerStyle` / `PokerEngine.Street`.
- Lower-level APIs: `HandEvaluator.evaluate`, `EquityCalculator.equity(hero:board:opponents:)`, `HandRange(parsing: "TT+, AJs+, KQo, QQ:0.5")`.
- `PreflopChart.entries(for:)` returns the standard 169-hand grid’s plays, BB sizing and reasons for a legal 100 BB study configuration. Unopened charts share the advisor’s playability/cutoff helpers; facing-open charts call `Advisor.recommend` against a named unknown-profile 2.5 BB opener using seeded 10,000-sample equity. Generate off the main thread; it supports task cancellation between hands. `Configuration` normalizes unavailable seats, maps six-handed UTG to lojack, and combines heads-up BTN/SB. Pass `style:` to shift a chart against a player type, or use `entries(at:style:)` to chart an actual preflop `GameState` (amounts in BB; a check is a `.call` of 0).

## Verification

- Evaluator: every 5-card (2,598,960) and 7-card (133,784,560) hand classified, category counts equal the textbook counts.
- Equity: 21 exact cases (preflop to river, 2–4 players, weighted ranges) match [eval7](https://pypi.org/project/eval7/), an independent evaluator, to 1e-9; Monte Carlo is within 4 standard errors. Regenerate with `python Scripts/generate_equity_reference.py` (needs `pip install eval7`).
- Advisor: scenario tests for opens, 3-bets, set mining, value bets, draws vs pot odds, c-bets, all-ins and input validation; a recommendation takes well under 250 ms in release with 5 opponents.

```sh
swift test -c release
```
