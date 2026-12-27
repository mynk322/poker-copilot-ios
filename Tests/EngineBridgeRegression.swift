import Foundation
import PokerEngine

@main
struct EngineBridgeRegression {
    @MainActor static func main() async throws {
        var table = TableState()
        table.players[0].isInHand = false
        table.players[1].style = .nit
        table.players[1].preflopAction = "raised"
        table.players[1].streetAction = "bet"
        table.heroCommitted = 4
        table.heroWasPreflopAggressor = true
        table.board[3] = PlayingCard(rank: "K", suit: "d")
        table.board[4] = PlayingCard(rank: "J", suit: "h")
        let game = table.engineState!
        precondition(game.hero == HoleCards("AsQs")!)
        precondition(game.board == PokerEngine.Card.parseList("Qh8c2s")!, "Future board cards must not leak into Flop equity")
        precondition(game.opponents.count == 4 && game.opponents[0].profile.style == .rock)
        precondition(game.tableSize == 6, "Folded seats must still count toward the dealt table size")
        precondition(game.opponents[0].preflopAction == .raised && game.opponents[0].streetAction == .bet)
        precondition(game.heroCommitted == 4 && game.heroIsPreflopAggressor)
        precondition(game.pot == 24 && game.toCall == 8 && game.heroStack == 200)
        let streetPlan = StreetPlan(game)!
        precondition(streetPlan.street == .flop && streetPlan.bets.map(\.street) == [.flop, .turn, .river],
                     "Street Plan must use the live street, not the stored future cards")
        precondition(streetPlan.isFacingBet && streetPlan.spr == 192.0 / 68,
                     "Facing a wager, Street Plan projects the live players' calls, not the folded seat's")
        var turn = table
        turn.setStreet(.turn)
        let turnPlan = StreetPlan(turn.engineState!)!
        precondition(!turnPlan.isFacingBet && turnPlan.bets.map(\.street) == [.turn, .river],
                     "Advancing the live street drops the flop bet and clears the old action")
        let advice = try await Advisor.recommendAsync(game, options: EquityOptions(maxExactTrials: 0, iterations: 500))
        precondition(advice.equity.equity.isFinite && (0...1).contains(advice.equity.equity))
        precondition(advice.amount <= game.heroStack)
        precondition(abs((advice.requiredEquity ?? 0) - 0.25) < 1e-9)
        table.players[0].stack = 0
        precondition(table.engineState != nil, "Folded zero-stack seats must not block advice")
        table.players[1].stack = 0
        table.players = [table.players[1]]
        table.heroCommitted = 0
        table.players[0].committed = 8
        let allIn = table.engineState!
        precondition(allIn.opponents[0].isAllIn && allIn.opponents[0].committed == 8 && !allIn.canRaise)
        let allInAdvice = try await Advisor.recommendAsync(allIn, options: EquityOptions(maxExactTrials: 0, iterations: 500))
        precondition([ActionKind.call, .fold].contains(allInAdvice.action), "Nobody can call a raise against an all-in opponent")
        table.players[0].stack = 200
        table.players[0].committed = nil
        table.street = .preflop
        table.dealerSeat = 0
        table.toCall = 0
        table.heroCommitted = 0
        let opening = table.engineState!
        precondition(opening.toCall == table.bigBlind - table.smallBlind && opening.heroCommitted == table.smallBlind, "Infer blind posting and call, never an illegal free check")
        let sharedOpening = SavedHand(table: table).decisionSnapshot
        let openingParams = URLComponents(url: sharedOpening.replayURL!, resolvingAgainstBaseURL: false)!.queryItems!
        precondition(sharedOpening.table.toCall == opening.toCall && sharedOpening.table.pot == opening.pot)
        precondition(openingParams.first { $0.name == "call" }!.value == String(opening.toCall), "Shared URLs must use the inferred blind call, not the zero input")
        precondition(table.toCall == 0, "Presentation must not mutate saved inputs")
        table.smallBlind = 0.3
        table.bigBlind = 0.9
        table.toCall = 0.6
        table.heroCommitted = 0.3
        precondition(table.engineState != nil, "Valid decimal blinds must not be blocked by floating point comparisons")
        table.toCall = table.bigBlind
        precondition(table.engineState != nil)
        table.street = .flop
        for count in 2...9 {
            table.players = (1..<count).map { TablePlayer(name: "Player \($0)") }
            for dealer in 0..<count {
                table.dealerSeat = dealer
                let position = table.engineState!.heroPosition
                precondition(table.heroPosition == position.shortName || (count == 2 && table.heroPosition == "BTN / SB" && position == .button), "UI and engine positions must agree")
            }
        }
        table.players = [TablePlayer(name: "Busted", stack: 0, isInHand: false), TablePlayer(name: "Active")]
        table.street = .preflop
        table.dealerSeat = 0
        table.heroCommitted = 0
        table.toCall = 0
        table.smallBlind = 1
        table.bigBlind = 2
        let headsUp = table.engineState!
        precondition(headsUp.tableSize == 2 && headsUp.heroPosition == .button && headsUp.opponents[0].position == .bigBlind)
        precondition(headsUp.heroCommitted == 1 && headsUp.toCall == 1, "A busted third seat must not change heads-up blind posting")
        table.players[1].stack = 0
        table.players[1].committed = 1.5
        table.pot = 2.5
        let shortBlind = table.engineState!
        precondition(shortBlind.toCall == 0.5 && shortBlind.pot == 2.5, "A short all-in blind must not be increased to the full big blind")
        var unknownAllIn = TableState()
        unknownAllIn.street = .preflop
        unknownAllIn.dealerSeat = 0
        unknownAllIn.heroCommitted = 0
        unknownAllIn.toCall = 2
        unknownAllIn.pot = 2.5
        unknownAllIn.players = [TablePlayer(name: "Short SB", stack: 0), TablePlayer(name: "Funded BB")]
        unknownAllIn.players[0].preflopAction = "limped"
        precondition(unknownAllIn.engineState!.pot == 2.5, "An unknown short all-in limp must not inflate an entered pot")
        unknownAllIn.players[0].preflopAction = nil
        precondition(unknownAllIn.engineState!.pot == 2.5 && unknownAllIn.engineState!.opponents[0].committed == 0,
                     "Do not invent a full blind for an all-in player with unknown investment")
        unknownAllIn.players[0].committed = 0.5
        precondition(unknownAllIn.engineState!.pot == 2.5 && unknownAllIn.engineState!.opponents[0].committed == 0.5,
                     "Known all-in blind amounts must still be forwarded")
        unknownAllIn.pot = 0
        unknownAllIn.players[0].committed = nil
        precondition(unknownAllIn.needsPot && unknownAllIn.engineState == nil,
                     "Unknown all-in investments need an entered pot before advice, not an understated blind estimate")
        unknownAllIn.players[0].committed = 0.5
        precondition(!unknownAllIn.needsPot && unknownAllIn.engineState!.pot == 2.5,
                     "A known all-in investment permits exact blind inference without blocking advice")
        unknownAllIn.players[0].committed = nil
        unknownAllIn.players[0].isInHand = false
        precondition(!unknownAllIn.needsPot && unknownAllIn.engineState != nil,
                     "A sitting-out zero-stack seat must not require an all-in investment")
        table.players = [TablePlayer(name: "Small blind", isInHand: false), TablePlayer(name: "Big blind")]
        table.dealerSeat = 0
        table.pot = 0
        let foldedBlind = table.engineState!
        precondition(foldedBlind.pot == 3 && foldedBlind.opponents.count == 1, "A folded blind stays in the pot, not in the equity calculation")
        table.street = .flop
        precondition(table.needsPot && table.engineState == nil, "Postflop advice must ask for the pot instead of recommending from zero")
        table.pot = 20
        precondition(!table.needsPot && table.engineState != nil, "Entering the pot must restore postflop advice")
        print("Engine bridge passed: card codes, future-card isolation, styles/actions, folds, position, amounts, and advice")

        try await verifyWhatIf()
        try verifyFoldedInvestment()
        try verifyUntaggedBlindWager()
        try await verifyHeroStack()
        try verifyRangeLoading()
        print("What-if passed: opponent isolation, sizing, normalized baseline, reproducible EV, validation, and reset")
    }

    private static func verifyWhatIf() async throws {
        var table = TableState()
        table.players = [
            TablePlayer(name: "Bettor", style: .nit, preflopAction: "raised", streetAction: "bet", committed: 8),
            TablePlayer(name: "Folded", isInHand: false),
            TablePlayer(name: "Caller", streetAction: "called", committed: 4)
        ]
        let hand = SavedHand(table: table)
        let decision = hand.table.engineDecision!
        let original = decision.game
        var scenario = WhatIfScenario(original: original, foldedInvestment: decision.foldedInvestment)
        let unchanged = try scenario.game()
        precondition(unchanged == original)
        scenario.profiles[0] = .loose
        scenario.pot = "40"
        scenario.toCall = "12"
        scenario.heroStack = "30,50"
        let modified = try scenario.game()
        precondition(modified.opponents[0].profile.style == .looseAggressive && modified.opponents[1] == original.opponents[1])
        precondition(modified.opponents[0].committed == 12 && modified.opponents[0].streetAction == .bet)
        precondition(modified.pot == 40 && modified.toCall == 12 && modified.heroStack == 30.5)
        precondition(modified.hero == original.hero && modified.board == original.board && hand.table == table)

        let options = EquityOptions(maxExactTrials: 0, iterations: 2_000, seed: 42, parallel: false)
        let baseline = WhatIfResult(game: original, recommendation: try await Advisor.recommendAsync(original, options: options))
        let updated = WhatIfResult(game: modified, recommendation: try await Advisor.recommendAsync(modified, options: options))
        precondition(updated.rangeCoverage[0] > baseline.rangeCoverage[0])
        precondition(updated.continueEV == updated.recommendation.callEV && updated.evDelta(from: baseline) != 0)
        scenario.toCall = "0"
        precondition((try? scenario.game()) == nil, "The shorter recorded call still sets a minimum")
        scenario.toCall = "100"
        precondition((try? scenario.game()) == nil, "The pot must include the wager")
        scenario.heroStack = "bad"
        precondition((try? scenario.game()) == nil)
        scenario.reset()
        let restored = try scenario.game()
        let reset = WhatIfResult(game: restored, recommendation: try await Advisor.recommendAsync(restored, options: options))
        precondition(restored == original && reset.evDelta(from: baseline) == 0 && reset.rangeCoverage == baseline.rangeCoverage)

        table.toCall = 0
        table.players[0].committed = nil
        table.players[1].committed = nil
        table.players[2].committed = nil
        let checkedTo = table.engineState!
        let check = WhatIfResult(game: checkedTo, recommendation: try await Advisor.recommendAsync(checkedTo, options: options))
        precondition(check.recommendation.callEV == nil && check.continueEV == check.recommendation.equity.equity * checkedTo.pot)
    }

    private static func verifyFoldedInvestment() throws {
        var table = TableState()
        table.players = [
            TablePlayer(name: "Active", committed: 8),
            TablePlayer(name: "Folded", isInHand: false, committed: 10)
        ]
        let decision = table.engineDecision!
        precondition(decision.game.opponents.count == 1, "Folded seats must stay out of equity")
        var scenario = WhatIfScenario(original: decision.game, foldedInvestment: decision.foldedInvestment)
        scenario.pot = "8"
        precondition((try? scenario.game()) == nil, "Cannot drop the folded player's chips from the pot")
        scenario.pot = "18"
        let exact = try scenario.game()
        precondition(exact.pot == 18, "The explorer should allow a pot equal to all recorded commitments")
        scenario.reset()
        scenario.pot = "17"
        precondition((try? scenario.game()) == nil, "Reset must preserve the folded investment")
    }

    private static func verifyUntaggedBlindWager() throws {
        var table = TableState()
        table.street = .preflop
        table.dealerSeat = 0
        table.toCall = 0
        table.players = [TablePlayer(name: "Big blind", committed: 10)]
        let decision = table.engineDecision!
        precondition(decision.game.opponents[0].position == .bigBlind && decision.game.toCall == 9)
        var scenario = WhatIfScenario(original: decision.game, foldedInvestment: decision.foldedInvestment)
        scenario.toCall = "5"
        let changed = try scenario.game()
        precondition(changed.toCall == 5 && changed.opponents[0].committed == 6,
                     "An untagged wager above the blind is resizable")
        scenario.toCall = "1"
        let blindOnly = try scenario.game()
        precondition(blindOnly.opponents[0].committed == 2)
        scenario.toCall = "0"
        precondition((try? scenario.game()) == nil, "The posted blind still sets the minimum")

        table.players[0].stack = 0
        table.players[0].committed = 1.5
        let shortBlind = table.engineDecision!
        scenario = WhatIfScenario(original: shortBlind.game, foldedInvestment: shortBlind.foldedInvestment)
        scenario.toCall = "0"
        precondition((try? scenario.game()) == nil, "Do not erase a short posted blind")
    }

    private static func verifyRangeLoading() throws {
        var table = TableState()
        precondition(table.preflopSpot == nil, "The range is only live preflop")
        let kings = HandClass("KK")!
        let chips = table.bigBlind
        for size in PreflopChart.TableSize.allCases {
            for scenario in PreflopChart.Scenario.allCases {
                for seat in PreflopChart.Configuration.availableSeats(table: size, scenario: scenario) {
                    let chart = PreflopChart.Configuration(table: size, seat: seat, scenario: scenario)
                    let loaded = table.loading(kings, from: chart, style: .maniac)
                    let game = loaded.engineState!
                    let study = chart.state(for: kings, style: .maniac)
                    precondition(game.hero.handClass == kings && game.heroPosition.postflopOrder == study.heroPosition.postflopOrder, "\(chart)")
                    precondition(game.pot == study.pot * chips && game.toCall == study.toCall * chips, "\(chart)")
                    precondition(game.heroStack == study.heroStack * chips && game.opponents.count == study.opponents.count, "\(chart)")
                    precondition(game.opponents.allSatisfy { $0.profile.style == .maniac }, "\(chart)")
                    precondition(loaded.studyConfiguration == chart, "\(chart) became \(loaded.studyConfiguration)")
                    precondition(loaded.smallBlind == table.smallBlind && loaded.currency == table.currency && !loaded.isExample)
                }
            }
        }
        var stakes = table
        stakes.smallBlind = 2
        stakes.bigBlind = 5
        for (size, seat) in [(PreflopChart.TableSize.sixMax, PreflopChart.Seat.smallBlind), (.headsUp, .button), (.sixMax, .button)] {
            for scenario in PreflopChart.Scenario.allCases where PreflopChart.Configuration.availableSeats(table: size, scenario: scenario).contains(seat) {
                let chart = PreflopChart.Configuration(table: size, seat: seat, scenario: scenario)
                let loaded = stakes.loading(kings, from: chart, style: .unknown)
                let game = loaded.engineState!
                let study = chart.state(for: kings)
                precondition(game.toCall == study.toCall * 5 && game.pot == study.pot * 5, "\(chart) changed price")
                precondition(loaded.smallBlind == 2 && loaded.bigBlind == 5)
            }
        }
        var full = table
        full.setPlayerCount(9)
        full.players[7].name = "Sam"
        full.players[7].note = "Overfolds rivers"
        let shrunk = full.loading(kings, from: .init(table: .headsUp, seat: .button, scenario: .openRaise), style: .unknown)
        precondition(shrunk.players.map(\.name) == full.players.map(\.name) && shrunk.players[7].note == full.players[7].note)
        precondition(shrunk.participatingSeats == [0, 1] && shrunk.engineState!.tableSize == 2, "Extra seats sit out")
        table = table.loading(kings, from: .init(seat: .bigBlind, scenario: .facingOpen), style: .nit)
        let spot = table.preflopSpot!
        let aces = table.loading(HandClass("AA")!, style: nil)
        precondition(aces.engineState!.hero.handClass == HandClass("AA")! && aces.players == table.players)
        precondition(aces.pot == table.pot && aces.toCall == table.toCall && aces.dealerSeat == table.dealerSeat)
        precondition(aces.preflopSpot == spot, "Holding other cards must not change the live range")
        let read = table.loading(kings, style: .lag)
        precondition(read.engineState!.opponents.allSatisfy { $0.profile.style == .looseAggressive })
        table.hero = [nil, nil]
        precondition(table.preflopSpot == spot, "The live range needs no hole cards")
        table.board = [PlayingCard(rank: "A", suit: "s"), PlayingCard(rank: "8", suit: "c"), PlayingCard(rank: "2", suit: "d"), nil, nil]
        let kept = table.loading(HandClass("AA")!, style: nil)
        precondition(kept.board == table.board, "A live load keeps the recorded board")
        precondition(!kept.hero.contains(table.board[0]) && kept.engineState!.hero.handClass == HandClass("AA")!)
        table.board = ["s", "h", "d", "c"].map { PlayingCard(rank: "A", suit: $0) } + [nil]
        let blocked = table.loading(HandClass("AKs")!, style: nil)
        precondition(blocked.board.compactMap { $0 }.count == 3 && blocked.allCards.count == Set(blocked.allCards).count,
                     "Only a card the hand needs leaves the board")
    }

    private static func verifyHeroStack() async throws {
        var table = TableState()
        table.players = [TablePlayer(name: "Bettor", committed: 8)]
        let decision = table.engineDecision!
        var scenario = WhatIfScenario(original: decision.game, foldedInvestment: decision.foldedInvestment)
        scenario.heroStack = "0"
        precondition((try? scenario.game()) == nil, "A player with no chips behind cannot make a decision")
        scenario.heroStack = "1"
        let shortStack = try scenario.game()
        let advice = try await Advisor.recommendAsync(shortStack, options: EquityOptions(maxExactTrials: 0, iterations: 2_000, seed: 42, parallel: false))
        precondition(advice.action == .allIn && advice.amount == 1, "A genuine short-stack all-in call remains available")
    }
}
