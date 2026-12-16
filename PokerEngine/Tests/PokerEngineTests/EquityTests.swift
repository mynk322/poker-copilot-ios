import XCTest
@testable import PokerEngine

/// Checks the engine against Resources/equity_reference.json, produced by exhaustive
/// enumeration with the independent eval7 evaluator (Scripts/generate_equity_reference.py).
final class EquityTests: XCTestCase {
    struct Reference: Decodable {
        let name: String
        let hero: String
        let board: String
        let opponents: [String]
        let opponentCombos: [Int]
        let equity: Double
        let win: Double
        let tie: Double
        let trials: Int
    }

    static let references: [Reference] = {
        let url = Bundle.module.url(forResource: "equity_reference", withExtension: "json")!
        return try! JSONDecoder().decode([Reference].self, from: Data(contentsOf: url))
    }()

    private func inputs(_ r: Reference) throws -> (HoleCards, [Card], [HandRange]) {
        let hero = try XCTUnwrap(HoleCards(r.hero))
        let board = try XCTUnwrap(Card.parseList(r.board))
        let ranges = try r.opponents.map { try HandRange(parsing: $0) }
        return (hero, board, ranges)
    }

    func testMonteCarloStopsWhenCancelledDuringSampling() throws {
        let matchup = try XCTUnwrap(HoleCards("KsKh"))
        let setup = EquityCalculator.Setup(
            heroMask: try XCTUnwrap(HoleCards("AsAh")).mask,
            boardMask: 0,
            knownMask: try XCTUnwrap(HoleCards("AsAh")).mask,
            missing: 5,
            ranges: [HandRange(hands: [matchup]).combos(excluding: CardSet(mask: 0))]
        )
        var checks = 0
        XCTAssertThrowsError(try EquityCalculator.monteCarlo(setup, options: .init(iterations: 100_000, parallel: false)) {
            checks += 1
            return checks >= 5
        }) { XCTAssertTrue($0 is CancellationError) }
        XCTAssertLessThan(checks, 20)
    }

    func testCancelledAsyncAdvisorDoesNotReturnRecommendation() async throws {
        let state = GameState(hero: try XCTUnwrap(HoleCards("AsAh")), heroPosition: .button,
                              opponents: [Opponent(position: .bigBlind)], pot: 3, toCall: 0, heroStack: 200, bigBlind: 2)
        let work = Task { try await Advisor.recommendAsync(state, options: .init(maxExactTrials: 0, iterations: 100_000_000)) }
        work.cancel()
        do {
            _ = try await work.value
            XCTFail("A cancelled decision must not produce advice")
        } catch is CancellationError {}
    }

    func testRangeParserMatchesReferenceComboCounts() throws {
        for r in Self.references {
            let ranges = try r.opponents.map { try HandRange(parsing: $0) }
            XCTAssertEqual(ranges.map { Int($0.comboCount) }, r.opponentCombos, r.name)
        }
    }

    /// Exact enumeration must match the reference to floating-point precision.
    func testExactEquityMatchesReference() throws {
        for r in Self.references {
            let (hero, board, ranges) = try inputs(r)
            let result = try EquityCalculator.equity(
                hero: hero, board: board, opponents: ranges,
                options: EquityOptions(maxExactTrials: 30_000_000)
            )
            XCTAssertTrue(result.isExact, r.name)
            XCTAssertEqual(result.trials, r.trials, r.name)
            XCTAssertEqual(result.equity, r.equity, accuracy: 1e-9, r.name)
            XCTAssertEqual(result.win, r.win, accuracy: 1e-9, r.name)
            XCTAssertEqual(result.tie, r.tie, accuracy: 1e-9, r.name)
        }
    }

    /// Monte Carlo must land within 4 standard errors (and 0.6 percentage points) of the truth.
    func testMonteCarloEquityMatchesReference() throws {
        for r in Self.references where r.board.count < 10 {
            let (hero, board, ranges) = try inputs(r)
            let result = try EquityCalculator.equity(
                hero: hero, board: board, opponents: ranges,
                options: EquityOptions(maxExactTrials: 0, iterations: 200_000, seed: 42)
            )
            XCTAssertFalse(result.isExact, r.name)
            XCTAssertEqual(result.equity, r.equity, accuracy: max(4 * result.standardError, 0.0005), r.name)
            XCTAssertEqual(result.equity, r.equity, accuracy: 0.006, r.name)
        }
    }

    func testDefaultOptionsPickTheRightPath() throws {
        let aa = HoleCards("AsAh")!
        let exact = try EquityCalculator.equity(hero: aa, board: [], villains: [HoleCards("KsKh")!])
        XCTAssertTrue(exact.isExact)
        XCTAssertEqual(exact.equity, 0.82637, accuracy: 0.00001)
        let sampled = try EquityCalculator.equity(hero: aa, board: [], opponents: [.any, .any, .any])
        XCTAssertFalse(sampled.isExact)
        XCTAssertEqual(sampled.equity, 0.638, accuracy: 0.01, "AA vs 3 random hands is about 64%")
    }

    func testMonteCarloIsDeterministicForASeed() throws {
        let hero = HoleCards("QhJh")!
        let options = EquityOptions(maxExactTrials: 0, iterations: 20_000, seed: 7)
        let a = try EquityCalculator.equity(hero: hero, board: [], opponents: [.any, .top(0.2)], options: options)
        let b = try EquityCalculator.equity(hero: hero, board: [], opponents: [.any, .top(0.2)], options: options)
        XCTAssertEqual(a, b)
    }

    func testInvalidInputs() {
        let hero = HoleCards("AsAh")!
        XCTAssertThrowsError(try EquityCalculator.equity(hero: hero, board: Card.parseList("AsKdQc")!, opponents: [.any])) {
            XCTAssertEqual($0 as? EquityError, .duplicateCards)
        }
        XCTAssertThrowsError(try EquityCalculator.equity(hero: hero, board: Card.parseList("2c3c")!, opponents: [.any])) {
            XCTAssertEqual($0 as? EquityError, .invalidBoard)
        }
        XCTAssertThrowsError(try EquityCalculator.equity(hero: hero, board: [], opponents: [])) {
            XCTAssertEqual($0 as? EquityError, .noOpponents)
        }
        XCTAssertThrowsError(try EquityCalculator.equity(hero: hero, board: [], opponents: [HandRange(hands: [HoleCards("AdAc")!]), HandRange(hands: [HoleCards("AsKs")!])])) {
            XCTAssertEqual($0 as? EquityError, .emptyRange(opponent: 1))
        }
    }

    func testInteractiveSpeed() throws {
        // A crowded multiway spot must still come back fast enough to feel instant.
        let start = Date()
        _ = try EquityCalculator.equity(
            hero: HoleCards("AhQh")!, board: Card.parseList("Qd7h2h")!,
            opponents: [.top(0.15), .top(0.3), .top(0.45), .any], options: .interactive
        )
        XCTAssertLessThan(Date().timeIntervalSince(start), 1.0)
    }
}
