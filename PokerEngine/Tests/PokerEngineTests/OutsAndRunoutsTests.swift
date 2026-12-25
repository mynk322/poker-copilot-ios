import XCTest
@testable import PokerEngine

final class OutsAndRunoutsTests: XCTestCase {
    private func state(hero: String = "AsJs", board: String, dead: String = "") throws -> GameState {
        GameState(hero: try XCTUnwrap(HoleCards(hero)), board: try XCTUnwrap(Card.parseList(board)),
                  heroPosition: .button, opponents: [Opponent(position: .bigBlind)], pot: 24,
                  toCall: 0, heroStack: 100, bigBlind: 2, deadCards: try XCTUnwrap(Card.parseList(dead)))
    }

    func testFlopCleanAndDirtyOutsAndTwoCardHitRates() throws {
        let state = try state(board: "Ks7s2d")
        let range = HandRange(hands: [try XCTUnwrap(HoleCards("7h7d"))])
        let result = try RunoutAnalyzer.analyze(state, opponentRanges: [range])

        XCTAssertEqual(result.street, .flop)
        XCTAssertEqual(result.unseenCount, 47)
        XCTAssertEqual(Set(result.allRunouts.map(\.card)), Set(Card.all).subtracting(state.hero.cards + state.board))
        XCTAssertEqual(result.cleanOuts.count, 8)
        XCTAssertEqual(result.dirtyOuts.map(\.card.description), ["2s"])
        XCTAssertEqual(result.cleanTurnHitProbability, 8.0 / 47, accuracy: 1e-12)
        XCTAssertEqual(result.cleanByRiverHitProbability, 1 - (39.0 / 47) * (38.0 / 46), accuracy: 1e-12)
        XCTAssertEqual(result.totalTurnHitProbability, 9.0 / 47, accuracy: 1e-12)
        XCTAssertEqual(result.totalByRiverHitProbability, 1 - (38.0 / 47) * (37.0 / 46), accuracy: 1e-12)

        let best = try XCTUnwrap(result.bestRunouts.first)
        let direct = try EquityCalculator.equity(hero: state.hero, board: state.board + [best.card], opponents: [range])
        XCTAssertTrue(direct.isExact)
        XCTAssertEqual(best.equity, direct.equity, accuracy: 1e-12)
        XCTAssertEqual(best.delta, best.equity - result.baseEquity, accuracy: 1e-12)
        XCTAssertEqual(best.impact, .best)
    }

    func testTurnCleanDirtyAndBlockedCardsAndDeadCard() async throws {
        let state = try state(board: "Ks7s2d3h", dead: "4s")
        let range = HandRange(hands: [try XCTUnwrap(HoleCards("7h7d"))])
        let result = try await RunoutAnalyzer.analyzeAsync(state, opponentRanges: [range])

        XCTAssertEqual(result.street, .turn)
        XCTAssertEqual(result.unseenCount, 45)
        XCTAssertEqual(result.allRunouts.count, 45)
        XCTAssertFalse(result.allRunouts.contains { $0.card.description == "4s" })
        XCTAssertEqual(result.cleanOuts.count, 6)
        XCTAssertEqual(Set(result.dirtyOuts.map(\.card.description)), ["2s", "3s"])
        XCTAssertTrue(result.cleanOuts.allSatisfy { $0.isOut && $0.isCleanOut && $0.equity == 1 })
        XCTAssertTrue(result.dirtyOuts.allSatisfy { $0.isOut && !$0.isCleanOut && $0.equity == 0 })
        XCTAssertEqual(Set(result.allRunouts.filter(\.isBlocked).map(\.card.description)), ["7h", "7d"])
        XCTAssertEqual(result.baseEquity, 6.0 / 43, accuracy: 1e-12)
        XCTAssertEqual(result.cleanByRiverHitProbability, 6.0 / 45, accuracy: 1e-12)
        XCTAssertEqual(result.totalByRiverHitProbability, 8.0 / 45, accuracy: 1e-12)
        XCTAssertEqual(result.cleanTurnHitProbability, result.cleanByRiverHitProbability)
        XCTAssertEqual(result.totalTurnHitProbability, result.totalByRiverHitProbability)
    }

    func testScareRunoutFlipsTheFavorite() throws {
        let state = try state(hero: "AsAh", board: "2c5h9sQd")
        let range = HandRange(hands: [try XCTUnwrap(HoleCards("KsKh"))])
        let result = try RunoutAnalyzer.analyze(state, opponentRanges: [range])
        XCTAssertGreaterThan(result.baseEquity, 0.5)
        XCTAssertEqual(Set(result.scareRunouts.map(\.card.description)), ["Kc", "Kd"])
        XCTAssertTrue(result.scareRunouts.allSatisfy { $0.equity == 0 && $0.impact == .scare })
    }

    func testNoOutsOrScaresForAnUnbeatableHand() throws {
        let result = try RunoutAnalyzer.analyze(state(hero: "AsKs", board: "QsJsTs"))
        XCTAssertEqual(result.baseEquity, 1, accuracy: 1e-12)
        XCTAssertTrue(result.cleanOuts.isEmpty)
        XCTAssertTrue(result.dirtyOuts.isEmpty)
        XCTAssertTrue(result.bestRunouts.isEmpty)
        XCTAssertTrue(result.scareRunouts.isEmpty)
        XCTAssertEqual(result.totalByRiverHitProbability, 0)
    }

    func testRejectsPreflopRiverDuplicatesAndNoOpponents() throws {
        for board in ["", "Ks7s2d3h4c"] {
            XCTAssertThrowsError(try RunoutAnalyzer.analyze(state(board: board))) {
                XCTAssertEqual($0 as? EquityError, .invalidBoard)
            }
        }
        XCTAssertThrowsError(try RunoutAnalyzer.analyze(state(board: "As7s2d"))) {
            XCTAssertEqual($0 as? EquityError, .duplicateCards)
        }
        XCTAssertThrowsError(try RunoutAnalyzer.analyze(state(board: "Ks7s2d"), opponentRanges: [])) {
            XCTAssertEqual($0 as? EquityError, .noOpponents)
        }
    }

    func testCancelledAsyncAnalysisDoesNotReturnResults() async throws {
        let state = try state(board: "Ks7s2d")
        let work = Task { try await RunoutAnalyzer.analyzeAsync(state) }
        work.cancel()
        do {
            _ = try await work.value
            XCTFail("A cancelled analysis must not return results")
        } catch is CancellationError {}
    }
}
