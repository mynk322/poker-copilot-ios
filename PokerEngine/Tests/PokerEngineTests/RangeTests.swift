import XCTest
@testable import PokerEngine

final class RangeTests: XCTestCase {
    private func count(_ text: String) throws -> Double { try HandRange(parsing: text).comboCount }

    func testParserComboCounts() throws {
        XCTAssertEqual(try count("AA"), 6)
        XCTAssertEqual(try count("AKs"), 4)
        XCTAssertEqual(try count("AKo"), 12)
        XCTAssertEqual(try count("AK"), 16)
        XCTAssertEqual(try count("TT+"), 30)
        XCTAssertEqual(try count("22+"), 78)
        XCTAssertEqual(try count("ATs+"), 16)
        XCTAssertEqual(try count("A5s-A2s"), 16)
        XCTAssertEqual(try count("55-22"), 24)
        XCTAssertEqual(try count("KT+"), 48)
        XCTAssertEqual(try count("AhKh"), 1)
        XCTAssertEqual(try count("random"), 1326)
        XCTAssertEqual(try count("QQ:0.5"), 3)
        XCTAssertEqual(try count("AA, AA"), 6)
        XCTAssertThrowsError(try HandRange(parsing: "AXs"))
        XCTAssertThrowsError(try HandRange(parsing: "AK-QJ"))
    }

    func testComboIndexIsABijection() {
        var seen = Set<Int>()
        for a in 0..<52 { for b in (a + 1)..<52 {
            let h = HoleCards(Card(index: a)!, Card(index: b)!)
            let i = HandRange.comboIndex(h)
            XCTAssertEqual(HandRange.combo(at: i), h)
            seen.insert(i)
        } }
        XCTAssertEqual(seen, Set(0..<1326))
    }

    func testGridAndClasses() {
        XCTAssertEqual(HandClass.all.count, 169)
        XCTAssertEqual(Set(HandClass.all).count, 169)
        XCTAssertEqual(HandClass.grid[0][0].description, "AA")
        XCTAssertEqual(HandClass.grid[0][1].description, "AKs")
        XCTAssertEqual(HandClass.grid[1][0].description, "AKo")
        XCTAssertEqual(HandClass.all.reduce(0) { $0 + $1.comboCount }, 1326)
    }

    func testPreflopRankingOrdersSensibly() {
        let rank = { (s: String) in HandClass(s)!.preflopRank }
        XCTAssertEqual(rank("AA"), 0)
        XCTAssertEqual(rank("KK"), 1)
        XCTAssertLessThan(rank("AKs"), rank("AKo"))
        XCTAssertLessThan(rank("AKo"), rank("JTs"))
        XCTAssertLessThan(rank("22"), rank("72o"))
        XCTAssertGreaterThan(rank("32o"), 160)
        XCTAssertEqual(HandClass("AA")!.preflopPercentile, 6.0 / 1326, accuracy: 1e-12)
    }

    func testTopRanges() {
        XCTAssertEqual(HandRange.top(1).comboCount, 1326, accuracy: 1e-9)
        XCTAssertEqual(HandRange.top(0.1).comboCount, 132.6, accuracy: 1e-9)
        XCTAssertEqual(HandRange.top(0).comboCount, 0)
        XCTAssertEqual(HandRange.top(0.1).weight(of: HandClass("AA")!), 1)
        XCTAssertEqual(HandRange.top(0.1).weight(of: HandClass("72o")!), 0)
    }
}
