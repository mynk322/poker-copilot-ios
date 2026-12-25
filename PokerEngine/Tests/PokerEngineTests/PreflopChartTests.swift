import XCTest
@testable import PokerEngine

final class PreflopChartTests: XCTestCase {
    typealias Chart = PreflopChart

    func testAllConfigurationsAreLegalAndRespectPostedBlinds() {
        for table in Chart.TableSize.allCases {
            for scenario in Chart.Scenario.allCases {
                for seat in Chart.Seat.allCases {
                    let config = Chart.Configuration(table: table, seat: seat, scenario: scenario)
                    XCTAssertTrue(Chart.Configuration.availableSeats(table: table, scenario: scenario).contains(config.seat))
                    let state = config.state(for: HandClass("AKs")!)
                    XCTAssertEqual(state.heroStack + state.heroCommitted, 100)
                    XCTAssertEqual(state.toCall + state.heroCommitted, scenario == .openRaise ? 1 : 2.5)
                    XCTAssertEqual(state.pot, scenario == .openRaise ? 1.5 : (table == .headsUp ? 3.5 : 4))
                    XCTAssertEqual(state.normalized.toCall, state.toCall)
                    XCTAssertEqual(state.tableSize, table.rawValue)
                    if let opener = config.opener {
                        XCTAssertNotEqual(opener, config.position)
                        XCTAssertEqual(state.opponents.count, 1)
                        XCTAssertEqual(state.opponents[0].preflopAction, .raised)
                    }
                }
            }
        }
        XCTAssertEqual(Chart.Configuration(table: .sixMax, seat: .utg).position, .lojack)
        XCTAssertEqual(Chart.Configuration(table: .nineMax, seat: .utg).position, .utg)
        XCTAssertEqual(Chart.Configuration(table: .headsUp, seat: .smallBlind).seat, .button)
        XCTAssertEqual(Chart.Configuration(seat: .bigBlind).seat, .button)
        XCTAssertEqual(Chart.Configuration(seat: .utg, scenario: .facingOpen).seat, .bigBlind)
    }

    func testOpenChartsAgreeWithAdvisorForEveryHandAndAvailableSeat() throws {
        // Opening decisions do not use equity. A tiny sample checks the shared range boundaries
        // against the real advisor without spending time on irrelevant showdown simulation.
        let options = EquityOptions(maxExactTrials: 0, iterations: 1, parallel: false)
        for table in Chart.TableSize.allCases {
            for seat in Chart.Configuration.availableSeats(table: table, scenario: .openRaise) {
                let config = Chart.Configuration(table: table, seat: seat)
                let entries = try Chart.entries(for: config)
                XCTAssertEqual(entries.count, 169)
                XCTAssertEqual(Set(entries.map(\.hand)).count, 169)
                for entry in entries {
                    let advice = try Advisor.recommend(config.state(for: entry.hand), options: options)
                    XCTAssertEqual(entry.play.rawValue, advice.action.displayName, "\(table) \(seat) \(entry.hand)")
                    XCTAssertEqual(entry.amount, advice.raiseTo)
                }
            }
        }
    }

    func testRangesWidenWithPositionAndShorterTables() throws {
        func raises(_ config: Chart.Configuration) throws -> Set<HandClass> {
            Set(try Chart.entries(for: config).filter { $0.play == .raise }.map(\.hand))
        }
        let utg9 = try raises(.init(table: .nineMax, seat: .utg))
        let utg6 = try raises(.init(seat: .utg))
        let btn6 = try raises(.init())
        let hu = try raises(.init(table: .headsUp))
        XCTAssertTrue(utg9.isStrictSubset(of: utg6))
        XCTAssertTrue(utg6.isStrictSubset(of: btn6))
        XCTAssertTrue(btn6.isStrictSubset(of: hu))
        XCTAssertTrue(utg9.contains(HandClass("AA")!))
        XCTAssertFalse(utg9.contains(HandClass("72o")!))
    }

    func testFacingOpenUsesRealAdvisorAndHasRaiseCallFold() throws {
        let config = Chart.Configuration(seat: .bigBlind, scenario: .facingOpen)
        let start = Date()
        let entries = try Chart.entries(for: config)
        print("169-hand facing-open chart: \(Date().timeIntervalSince(start))s")
        XCTAssertEqual(Set(entries.map(\.play)), Set(Chart.Play.allCases))
        for name in ["AA", "AKs", "AQo", "JTs", "44", "72o", "32o"] {
            let entry = try XCTUnwrap(entries.first { $0.hand.description == name })
            let advice = try Advisor.recommend(config.state(for: entry.hand), options: Chart.equityOptions)
            XCTAssertEqual(entry.play.rawValue, advice.action.displayName)
            XCTAssertEqual(entry.reasons, advice.reasons)
            XCTAssertEqual(entry.amount, advice.action == .raise ? advice.raiseTo : (advice.action == .call ? 1.5 : nil))
        }
        XCTAssertEqual(entries.first { $0.hand.description == "AA" }?.play, .raise)
        XCTAssertEqual(entries.first { $0.hand.description == "44" }?.play, .call)
        XCTAssertEqual(entries.first { $0.hand.description == "72o" }?.play, .fold)
    }

    func testCancellationStopsChartWork() async throws {
        let task = Task {
            while !Task.isCancelled { await Task.yield() }
            return try Chart.entries(for: .init(scenario: .facingOpen))
        }
        task.cancel()
        do {
            _ = try await task.value
            XCTFail("Expected cancellation")
        } catch is CancellationError { }
    }

    func testOpenRangeShiftsWithOpponentTendency() throws {
        let button = Chart.Configuration()
        let baseline = try Chart.entries(for: button)
        func raises(_ entries: [Chart.Entry]) -> Set<HandClass> { Set(entries.filter { $0.play == .raise }.map(\.hand)) }
        XCTAssertTrue(raises(baseline).isStrictSubset(of: raises(try Chart.entries(for: button, style: .rock))))
        XCTAssertTrue(raises(try Chart.entries(for: button, style: .maniac)).isStrictSubset(of: raises(baseline)))
        let station = try Chart.entries(for: button, style: .callingStation)
        XCTAssertEqual(raises(station), raises(baseline))
        XCTAssertEqual(station.first { $0.hand.description == "AA" }?.amount, 3)
        XCTAssertFalse(station.contains { $0.reasons.contains { $0.hasPrefix("Equity ") } })
    }

    func testFacingOpenRangeShiftsWithOpenerTendency() throws {
        let config = Chart.Configuration(seat: .bigBlind, scenario: .facingOpen)
        let nit = try Chart.entries(for: config, style: .rock)
        let maniac = try Chart.entries(for: config, style: .maniac)
        func combos(_ entries: [Chart.Entry]) -> Int {
            entries.filter { $0.play != .fold }.reduce(0) { $0 + $1.hand.comboCount }
        }
        XCTAssertGreaterThan(combos(maniac), combos(nit))
        XCTAssertTrue(try XCTUnwrap(nit.first { $0.hand.description == "AA" }).play == .raise)
    }

    func testLiveSpotUsesItsActionSizesAndReads() throws {
        // Chips, not BB: a 3 BB button open faced by the big blind at 1/2.
        let state = GameState(hero: HandClass("AA")!.combos[0], heroPosition: .bigBlind,
                              opponents: [Opponent(profile: PlayerProfile(style: .rock), position: .button,
                                                   preflopAction: .raised, stack: 194, committed: 6)],
                              pot: 9, toCall: 4, heroCommitted: 2, heroStack: 198, bigBlind: 2, tableSize: 6)
        let entries = try Chart.entries(at: state)
        for name in ["AA", "JTs", "72o"] {
            let entry = try XCTUnwrap(entries.first { $0.hand.description == name })
            var spot = state
            spot.hero = entry.hand.combos[0]
            let advice = try Advisor.recommend(spot, options: Chart.equityOptions)
            XCTAssertEqual(entry.play == .fold, advice.action == .fold)
            if advice.action == .raise { XCTAssertEqual(entry.amount, advice.raiseTo! / 2) }
            if advice.action == .call { XCTAssertEqual(entry.amount, 2) }
        }
        let maniac = try Chart.entries(at: state, style: .maniac)
        XCTAssertNotEqual(entries.map(\.play), maniac.map(\.play))
    }

    func testLimpedBigBlindShowsCheckInsteadOfFold() throws {
        let state = GameState(hero: HandClass("72o")!.combos[0], heroPosition: .bigBlind,
                              opponents: [Opponent(position: .button, preflopAction: .limped, stack: 99, committed: 1)],
                              pot: 2.5, toCall: 0, heroCommitted: 1, heroStack: 99, bigBlind: 1, tableSize: 6)
        let entries = try Chart.entries(at: state)
        XCTAssertFalse(entries.contains { $0.play == .fold })
        XCTAssertEqual(entries.first { $0.hand.description == "72o" }?.amount, 0)
    }

    func testAllInBlindIsChartedWithRealEquity() throws {
        let state = GameState(hero: HandClass("AA")!.combos[0], heroPosition: .button,
                              opponents: [Opponent(position: .bigBlind, stack: 0, committed: 1)],
                              pot: 1.5, toCall: 0.5, heroCommitted: 0.5, heroStack: 99.5, bigBlind: 1, tableSize: 2)
        for entry in try Chart.entries(at: state) {
            var spot = state
            spot.hero = entry.hand.combos[0]
            let advice = try Advisor.recommend(spot, options: Chart.equityOptions)
            XCTAssertEqual(entry.play == .fold, advice.action == .fold, entry.hand.description)
        }
    }
}
