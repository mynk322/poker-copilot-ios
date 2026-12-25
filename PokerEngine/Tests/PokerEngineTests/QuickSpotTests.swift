import XCTest
@testable import PokerEngine

final class QuickSpotTests: XCTestCase {
    private func assertError(_ text: String, _ expected: QuickSpot.ParseError, line: UInt = #line) {
        XCTAssertThrowsError(try QuickSpot.parse(text), text, line: line) {
            XCTAssertEqual($0 as? QuickSpot.ParseError, expected, text, line: line)
        }
    }

    func testTicketExample() throws {
        let spot = try QuickSpot.parse("AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station")
        XCTAssertEqual(spot.hero, HoleCards("AsKd"))
        XCTAssertEqual(spot.board, Card.parseList("Kc8c8h"))
        XCTAssertEqual(spot.street, .flop)
        XCTAssertEqual(spot.position, .button)
        XCTAssertEqual(spot.pot, 24)
        XCTAssertEqual(spot.toCall, 8)
        XCTAssertNil(spot.stack)
        XCTAssertEqual(spot.opponentStyle, .callingStation)
        XCTAssertNil(spot.opponentPosition)
        XCTAssertFalse(spot.opponentChecked)
    }

    func testAliasesSymbolsAmountsAndOpponentSeat() throws {
        let spot = try QuickSpot.parse("I have A♠ 10h in the small blind; turn: Kc 8c 8h 2d | pot $1,200.50, facing a bet of 300, 5000 behind, vs BB tight-aggressive")
        XCTAssertEqual(spot.hero, HoleCards("AsTh"))
        XCTAssertEqual(spot.street, .turn)
        XCTAssertEqual(spot.position, .smallBlind)
        XCTAssertEqual(spot.pot, 1200.5)
        XCTAssertEqual(spot.toCall, 300)
        XCTAssertEqual(spot.stack, 5000)
        XCTAssertEqual(spot.opponentStyle, .tightAggressive)
        XCTAssertEqual(spot.opponentPosition, .bigBlind)
    }

    func testStreetByStreetBoardAndBigBlindUnits() throws {
        let spot = try QuickSpot.parse("qsqh utg+1 flop 9d5c2s turn 3h river 4d pot 24bb call 8 bb stack 100BB nit", bigBlind: 5)
        XCTAssertEqual(spot.street, .river)
        XCTAssertEqual(spot.board.count, 5)
        XCTAssertEqual(spot.position, .utg1)
        XCTAssertEqual(spot.pot, 120)
        XCTAssertEqual(spot.toCall, 40)
        XCTAssertEqual(spot.stack, 500)
        XCTAssertEqual(spot.opponentStyle, .rock)
    }

    func testPreflopNeedsOnlyCardsAndCheckedIsRecorded() throws {
        let bare = try QuickSpot.parse("7s2d")
        XCTAssertEqual(bare.street, .preflop)
        XCTAssertNil(bare.position)
        XCTAssertNil(bare.pot)
        let checked = try QuickSpot.parse("AsKd CO flop Kc8c8h pot 10, checked to me, vs maniac")
        XCTAssertTrue(checked.opponentChecked)
        XCTAssertNil(checked.toCall)
    }

    func testStackPhrasings() throws {
        for phrase in ["stack 150", "stack 150 behind", "effective stack 150", "eff 150", "150 behind", "150bb effective stack"] {
            XCTAssertEqual(try QuickSpot.parse("AsKd \(phrase)", bigBlind: 1).stack, 150, phrase)
        }
    }

    func testEveryStyleName() throws {
        let names: [(String, PlayerStyle)] = [("nit", .rock), ("rock", .rock), ("TAG", .tightAggressive), ("LAG", .looseAggressive),
                                              ("loose aggressive", .looseAggressive), ("station", .callingStation),
                                              ("maniac", .maniac), ("unknown", .unknown)]
        for (name, style) in names {
            XCTAssertEqual(try QuickSpot.parse("AsKd vs \(name)").opponentStyle, style, name)
        }
    }

    func testInvalidLinesExplainThemselves() {
        assertError("", .missingHand)
        assertError("BTN pot 10", .missingHand)
        assertError("As BTN", .incompleteHand)
        assertError("AK BTN", .unknownWord("ak"))
        assertError("AsAs", .duplicateCard(Card("As")!))
        assertError("AsKd flop AsKcQh pot 10", .duplicateCard(Card("As")!))
        assertError("AsKd flop Kc8c pot 10", .boardCount(2))
        assertError("AsKd turn Kc8c8h pot 10", .streetMismatch(.turn, 3))
        assertError("AsKd flop pot 10", .streetMismatch(.flop, 0))
        assertError("AsKd flop Kc8c8h", .missingPot)
        assertError("AsKd flop Kc8c8h pot 0", .missingPot)
        assertError("AsKd pot", .missingAmount("pot"))
        assertError("AsKd call lots", .missingAmount("call"))
        assertError("AsKd pot 10 pot 12", .repeated("pot"))
        assertError("AsKd BTN CO", .repeated("position"))
        assertError("AsKd vs nit maniac", .repeated("opponent type"))
        assertError("AsKd flop Kc8c8h pot 10 call 11", .callExceedsPot)
        assertError("AsKd stack 0", .invalidStack)
        assertError("AsKd flop Kc8c8h pot 24 call 8 checked", .checkedWithBet)
        assertError("AsKd vs whale", .unknownWord("whale"))
        assertError("AsKd 24", .unknownWord("24"))
        assertError("AsKd pot -5", .missingAmount("pot"))
    }
}
