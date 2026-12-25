import XCTest
@testable import PokerEngine

final class FoldEquityTests: XCTestCase {
    private func folds(_ style: PlayerStyle, _ street: Street = .turn, _ sizing: Double = 0.75) -> Double {
        FoldEquity.foldProbability(profile: PlayerProfile(style: style), street: street, sizing: sizing)
    }

    private func state(_ style: PlayerStyle = .unknown, board: String = "Kc8c8h", stack: Double = 200,
                       hero: String = "5s4s") -> GameState {
        GameState(hero: HoleCards(hero)!, board: Card.parseList(board)!, heroPosition: .button,
                  opponents: [Opponent(profile: PlayerProfile(style: style), position: .bigBlind, preflopAction: .called,
                                       streetAction: .bet, stack: stack, committed: 8)],
                  pot: 24, toCall: 8, heroStack: 200, bigBlind: 2)
    }

    func testTendenciesOrderFoldEquity() {
        XCTAssertGreaterThan(folds(.rock), folds(.tightAggressive))
        XCTAssertGreaterThan(folds(.tightAggressive), folds(.unknown) - 1e-12)
        XCTAssertGreaterThan(folds(.unknown), folds(.maniac))
        XCTAssertGreaterThan(folds(.maniac), folds(.callingStation))
        XCTAssertEqual(folds(.rock), 0.6, accuracy: 1e-12)
        XCTAssertEqual(folds(.callingStation), 0.15, accuracy: 1e-12)
    }

    func testSizingAndStreet() {
        XCTAssertLessThan(folds(.unknown, .turn, 0.33), folds(.unknown, .turn, 0.75))
        XCTAssertLessThan(folds(.unknown, .turn, 0.75), folds(.unknown, .turn, 2))
        XCTAssertLessThan(folds(.unknown, .flop), folds(.unknown, .turn))
        XCTAssertLessThan(folds(.unknown, .turn), folds(.unknown, .river))
        XCTAssertEqual(folds(.rock, .river, 100), 0.85)
        XCTAssertEqual(folds(.rock, .river, .infinity), 0)
        XCTAssertEqual(folds(.rock, .preflop), 0)
        XCTAssertEqual(folds(.rock, .flop, 0), 0)
    }

    func testRaiseEVMath() {
        let spot = RaiseSpot(pot: 24, cost: 26, opponentChips: 18, foldProbabilities: [0.4])
        // 0.4 * 24 + 0.6 * (0.2 * 42 - 0.8 * 26)
        XCTAssertEqual(spot.ev(equityWhenCalled: 0.2), 9.6 + 0.6 * (8.4 - 20.8), accuracy: 1e-12)
        let multiway = RaiseSpot(pot: 24, cost: 26, opponentChips: 36, foldProbabilities: [0.5, 0.2])
        XCTAssertEqual(multiway.foldEquity, 0.1, accuracy: 1e-12)
        let called = RaiseSpot(pot: 24, cost: 26, opponentChips: 18, foldProbabilities: [0])
        XCTAssertEqual(called.ev(equityWhenCalled: 0.2), 0.2 * 42 - 0.8 * 26, accuracy: 1e-12)
    }

    func testSpotAmountsAndShortStacks() {
        let spot = FoldEquity.spot(state(), raiseTo: 26)
        XCTAssertEqual(spot.pot, 24)
        XCTAssertEqual(spot.cost, 26)
        XCTAssertEqual(spot.opponentChips, 18)
        // 18 more into a pot of 32 after calling.
        XCTAssertEqual(spot.foldEquity, folds(.unknown, .flop, 18.0 / 32), accuracy: 1e-12)

        let short = FoldEquity.spot(state(stack: 4), raiseTo: 26)
        XCTAssertEqual(short.opponentChips, 4)
        XCTAssertEqual(short.cost, 12)
        XCTAssertEqual(short.foldEquity, folds(.unknown, .flop, 4.0 / 32), accuracy: 1e-12)

        XCTAssertEqual(FoldEquity.spot(state(stack: 0), raiseTo: 26).foldEquity, 0)
    }

    func testBluffRaiseIsWorthMoreAgainstNitThanStationAndThanAlwaysCalled() {
        func ev(_ style: PlayerStyle) -> Double { FoldEquity.spot(state(style), raiseTo: 26).ev(equityWhenCalled: 0.1) }
        let alwaysCalled = 0.1 * 42 - 0.9 * 26
        XCTAssertGreaterThan(ev(.rock), ev(.unknown))
        XCTAssertGreaterThan(ev(.unknown), ev(.callingStation))
        XCTAssertGreaterThan(ev(.callingStation), alwaysCalled)
        XCTAssertLessThan(ev(.callingStation), 0)
    }

    func testUnattributedBetIsCountedOnce() {
        var s = state()
        s.opponents = [Opponent(stack: 200), Opponent(stack: 200)]
        XCTAssertEqual(FoldEquity.spot(s, raiseTo: 26).opponentChips, 18 + 26)
    }

    func testShortStackYetToCallCanStillFold() {
        var s = state()
        s.opponents.append(Opponent(stack: 4))
        let spot = FoldEquity.spot(s, raiseTo: 26)
        XCTAssertEqual(spot.opponentChips, 18 + 4)
        XCTAssertEqual(spot.foldProbabilities[1], folds(.unknown, .flop, 4.0 / 32), accuracy: 1e-12)
        s.opponents[1].stack = 0
        XCTAssertEqual(FoldEquity.spot(s, raiseTo: 26).foldProbabilities[1], 0)
    }

    func testCallingRangeMatchesTheFoldRate() {
        let hero = HoleCards("QsJd")!
        for board in ["Kc8c8h", "Kc8c2h5d", "Kc8c2h5d9s"].map({ Card.parseList($0)! }) {
            let dead = CardSet(board + hero.cards)
            func weight(_ range: HandRange) -> Double { range.combos(excluding: dead).reduce(0) { $0 + $1.weight } }
            for keep in [0.15, 0.4, 0.85] {
                let called = FoldEquity.continuing(.any, board: board, hero: hero, keep: keep)
                XCTAssertEqual(weight(called), keep * weight(.any), accuracy: 0.01)
            }
        }
    }

    func testRecommendationSurvivesCallingRangesThatCannotBothBeDealt() throws {
        var station = PlayerProfile(style: .rock)
        station.threeBet = 6.6 / 1326 // AA and a sliver of KK, which folds
        var aces = station
        aces.threeBet = 6.0 / 1326
        let s = GameState(hero: HoleCards("7s7h")!, board: Card.parseList("Ac7c7d")!, heroPosition: .button,
                          opponents: [Opponent(profile: station, preflopAction: .threeBet, stack: 500),
                                      Opponent(profile: aces, preflopAction: .threeBet, stack: 500)],
                          pot: 100, toCall: 0, heroStack: 500, bigBlind: 2)
        let advice = try Advisor.recommend(s)
        XCTAssertTrue([.bet, .allIn].contains(advice.action), "\(advice.action)")
        XCTAssertThrowsError(try FoldEquity.equityWhenCalled(s, spot: FoldEquity.spot(s, raiseTo: advice.amount),
                                                             ranges: advice.opponentRanges, equity: 1))
        XCTAssertNil(advice.raiseEV)
        XCTAssertNil(advice.foldEquity)
    }

    func testFoldChanceGrowsSmoothlyAsAnUncalledStackCrossesTheBet() {
        var s = state()
        s.opponents.append(Opponent(stack: 200))
        let folds = [7.9, 8.0, 8.1].map { stack -> Double in
            s.opponents[1].stack = stack
            return FoldEquity.spot(s, raiseTo: 26).foldProbabilities[1]
        }
        XCTAssertLessThan(folds[0], folds[1])
        XCTAssertLessThan(folds[1], folds[2])
        XCTAssertEqual(folds[2], folds[1], accuracy: 0.01)
    }

    func testCallersContinueWithStrongerHands() throws {
        let s = state(.rock, hero: "QsJd")
        let ranges = [HandRange.any]
        let options = EquityOptions(maxExactTrials: 2_000_000, iterations: 20_000, seed: 7, parallel: false)
        let spot = FoldEquity.spot(s, raiseTo: 26)
        let all = try EquityCalculator.equity(hero: s.hero, board: s.board, opponents: ranges, options: options).equity
        let called = try FoldEquity.equityWhenCalled(s, spot: spot, ranges: ranges, equity: all, options: options)
        XCTAssertLessThan(called, all)
    }

    func testRecommendationCarriesRaiseEVOnlyForPostflopAggression() throws {
        var s = state(.rock, hero: "8s8d")
        let raise = try Advisor.recommend(s)
        XCTAssertTrue([.raise, .allIn].contains(raise.action))
        XCTAssertNotNil(raise.raiseEV)
        XCTAssertGreaterThan(try XCTUnwrap(raise.foldEquity), 0)

        s = state(.rock, hero: "3s2d")
        let fold = try Advisor.recommend(s)
        XCTAssertEqual(fold.action, .fold)
        XCTAssertNil(fold.raiseEV)
        XCTAssertNil(fold.foldEquity)

        s.board = []
        s.hero = HoleCards("AsAd")!
        XCTAssertNil(try Advisor.recommend(s).raiseEV)
    }
}
