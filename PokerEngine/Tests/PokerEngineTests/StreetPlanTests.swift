import XCTest
@testable import PokerEngine

final class StreetPlanTests: XCTestCase {
    private func state(board: String = "Ks7s2d", pot: Double = 20, stack: Double = 100) throws -> GameState {
        GameState(hero: try XCTUnwrap(HoleCards("AsJs")), board: try XCTUnwrap(Card.parseList(board)),
                  heroPosition: .button, opponents: [Opponent(position: .bigBlind, stack: stack)],
                  pot: pot, toCall: 0, heroStack: 200, bigBlind: 2)
    }

    func testFlopGeometryUsesEffectiveStackAndGrowsPotOnEachCall() throws {
        let plan = try XCTUnwrap(StreetPlan(state(pot: 20, stack: 70)))
        XCTAssertEqual(plan.spr, 3.5)
        XCTAssertEqual(plan.commitment, .medium)
        XCTAssertEqual(plan.effectiveStack, 70)
        XCTAssertEqual(plan.bets.map(\.street), [.flop, .turn, .river])
        for (bet, amount) in zip(plan.bets, [10.0, 20, 40]) {
            XCTAssertEqual(bet.potFraction, 0.5, accuracy: 1e-12)
            XCTAssertEqual(bet.amount, amount, accuracy: 1e-12)
        }
        XCTAssertEqual(plan.bets.reduce(0) { $0 + $1.amount }, 70)
    }

    func testTurnAndRiverEachUseOnlyRemainingStreets() throws {
        let turn = try XCTUnwrap(StreetPlan(state(board: "Ks7s2d3h", pot: 20, stack: 30)))
        XCTAssertEqual(turn.commitment, .low)
        XCTAssertEqual(turn.bets.map(\.street), [.turn, .river])
        XCTAssertEqual(turn.bets[0].amount, 10, accuracy: 1e-12)
        XCTAssertEqual(turn.bets[1].amount, 20, accuracy: 1e-12)

        let river = try XCTUnwrap(StreetPlan(state(board: "Ks7s2d3h5c", pot: 20, stack: 150)))
        XCTAssertEqual(river.commitment, .high)
        XCTAssertEqual(river.bets.map(\.street), [.river])
        XCTAssertEqual(river.bets.first?.amount, 150)
        XCTAssertEqual(river.bets.first?.potFraction, 7.5)
    }

    func testUnavailableSizing() throws {
        let noPot = try XCTUnwrap(StreetPlan(state(pot: 0)))
        XCTAssertNil(noPot.spr)
        XCTAssertNil(noPot.commitment)
        XCTAssertEqual(noPot.sizingStatus, .noPot)
        XCTAssertTrue(noPot.bets.isEmpty)
        XCTAssertNil(try StreetPlan(state(board: "")))

        var game = try state()
        game.heroStack = 0
        let zeroStack = try XCTUnwrap(StreetPlan(game))
        XCTAssertEqual(zeroStack.spr, 0)
        XCTAssertEqual(zeroStack.sizingStatus, .noMoreBetting)
        XCTAssertTrue(zeroStack.bets.isEmpty)

        game.heroStack = 100
        game.opponents = [Opponent(streetAction: .bet, stack: 0, committed: 8)]
        let allIn = try XCTUnwrap(StreetPlan(game))
        XCTAssertEqual(allIn.spr, 0)
        XCTAssertTrue(allIn.isFacingBet)
        XCTAssertEqual(allIn.sizingStatus, .noMoreBetting)
        XCTAssertTrue(allIn.bets.isEmpty)

        game.opponents.append(Opponent(stack: 80))
        let sidePot = try XCTUnwrap(StreetPlan(game))
        XCTAssertTrue(sidePot.isFacingBet)
        XCTAssertEqual(sidePot.sizingStatus, .available)
        XCTAssertEqual(sidePot.bets.reduce(0) { $0 + $1.amount }, 72, accuracy: 1e-12)
    }

    func testFacingBetUsesPotAndEffectiveStackAfterCalling() throws {
        var game = try state(board: "Ks7s2d3h")
        game.opponents = [Opponent(streetAction: .bet, stack: 45, committed: 10)]
        let plan = try XCTUnwrap(StreetPlan(game))
        XCTAssertTrue(plan.isFacingBet)
        XCTAssertEqual(plan.spr, 1.5)
        XCTAssertEqual(plan.effectiveStack, 45)
        XCTAssertEqual(plan.bets.map(\.street), [.turn, .river])
        for (bet, amount) in zip(plan.bets, [15.0, 30]) {
            XCTAssertEqual(bet.potFraction, 0.5, accuracy: 1e-12)
            XCTAssertEqual(bet.amount, amount, accuracy: 1e-12)
        }
    }

    func testShortShoveIncludesLiveOpponentsOutstandingCalls() throws {
        var game = try state(board: "Ks7s2d3h", pot: 21)
        game.opponents = [
            Opponent(streetAction: .bet, stack: 0, committed: 8),
            Opponent(stack: 63, committed: 2),
            Opponent(stack: 3, committed: 1),
            Opponent(streetAction: .called, stack: 20)
        ]
        let plan = try XCTUnwrap(StreetPlan(game))
        // Add Hero's 8, the outstanding 6, and the short call of 3. The bettor and prior caller add nothing.
        XCTAssertEqual(plan.effectiveStack, 57)
        XCTAssertEqual(plan.spr, 57.0 / 38)
        XCTAssertEqual(plan.bets[0].amount, 19, accuracy: 1e-12)
        XCTAssertEqual(plan.bets[1].amount, 38, accuracy: 1e-12)
    }

    func testUnassignedWagerIsNotAddedToThePotAgain() throws {
        var game = try state(board: "Ks7s2d3h")
        game.heroStack = 55
        game.toCall = 10
        let plan = try XCTUnwrap(StreetPlan(game))
        XCTAssertEqual(plan.spr, 45.0 / 30)
        XCTAssertEqual(plan.bets.reduce(0) { $0 + $1.amount }, 45, accuracy: 1e-12)
    }

    func testShoveLeavesNobodyWithChipsToCallMore() throws {
        var game = try state()
        game.opponents = [
            Opponent(streetAction: .bet, stack: 0, committed: 8),
            Opponent(stack: 6, committed: 2),
            Opponent(stack: 3, committed: 1)
        ]
        let plan = try XCTUnwrap(StreetPlan(game))
        XCTAssertTrue(plan.isFacingBet)
        XCTAssertEqual(plan.sizingStatus, .noMoreBetting)
        XCTAssertEqual(plan.effectiveStack, 0)
        XCTAssertTrue(plan.bets.isEmpty)
    }

    func testShortStackUsesFewerStreetsToAvoidUnderbets() throws {
        let game = try state(stack: 6)
        let plan = try XCTUnwrap(StreetPlan(game))
        XCTAssertEqual(plan.bets.map(\.street), [.flop, .turn])
        XCTAssertGreaterThanOrEqual(plan.bets[0].amount, game.bigBlind)
        XCTAssertEqual(plan.bets.reduce(0) { $0 + $1.amount }, 6, accuracy: 1e-12)

        for stack in [3.0, 1] {
            let shove = try XCTUnwrap(StreetPlan(state(stack: stack)))
            XCTAssertEqual(shove.bets.map(\.street), [.flop])
            XCTAssertEqual(shove.bets.first?.amount, stack)
        }
    }

    func testRunoutPlanUsesRoundNineClassifications() throws {
        let game = try state()
        let analysis = try RunoutAnalyzer.analyze(game, opponentRanges: [
            HandRange(hands: [try XCTUnwrap(HoleCards("7h7d"))])
        ])
        let plan = try XCTUnwrap(StreetPlan(game))
        let runouts = try XCTUnwrap(plan.runoutPlan(from: analysis))
        XCTAssertFalse(runouts.clean.isEmpty)
        XCTAssertFalse(runouts.scary.isEmpty)
        XCTAssertTrue(Set(analysis.cleanOuts.map(\.card)).isSubset(of: Set(runouts.clean.map(\.card))))
        XCTAssertTrue(Set((analysis.scareRunouts + analysis.dirtyOuts).map(\.card)).isSubset(of: Set(runouts.scary.map(\.card))))
        XCTAssertTrue(Set(runouts.clean.map(\.card)).isDisjoint(with: runouts.scary.map(\.card)))
        XCTAssertNil(try StreetPlan(state(board: "Ks7s2d3h5c"))?.runoutPlan(from: analysis))
    }
}
