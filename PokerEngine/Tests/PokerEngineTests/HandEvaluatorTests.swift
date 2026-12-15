import XCTest
@testable import PokerEngine

final class HandEvaluatorTests: XCTestCase {
    private func value(_ text: String) -> HandValue { HandEvaluator.evaluate(Card.parseList(text)!) }

    /// All 2,598,960 five-card hands: textbook category counts and 7,462 distinct strengths.
    func testFiveCardCategoryCountsAndDistinctValues() {
        var counts = [Int](repeating: 0, count: 9)
        var distinct = Set<UInt32>()
        for a in 0..<52 { for b in (a + 1)..<52 { for c in (b + 1)..<52 { for d in (c + 1)..<52 { for e in (d + 1)..<52 {
            let mask: UInt64 = 1 << UInt64(a) | 1 << UInt64(b) | 1 << UInt64(c) | 1 << UInt64(d) | 1 << UInt64(e)
            let v = HandEvaluator.evaluate(mask: mask)
            counts[Int(v >> 20)] += 1
            distinct.insert(v)
        } } } } }
        XCTAssertEqual(counts, [1_302_540, 1_098_240, 123_552, 54_912, 10_200, 5_108, 3_744, 624, 40])
        XCTAssertEqual(distinct.count, 7_462)
    }

    /// All 133,784,560 seven-card hands: textbook category counts.
    func testSevenCardCategoryCounts() {
        let perFirstCard = EquityCalculator.parallelCounts(count: 52) { a -> [Int] in
            var counts = [Int](repeating: 0, count: 9)
            for b in (a + 1)..<52 { for c in (b + 1)..<52 { for d in (c + 1)..<52 {
                let m4: UInt64 = 1 << UInt64(a) | 1 << UInt64(b) | 1 << UInt64(c) | 1 << UInt64(d)
                for e in (d + 1)..<52 { for f in (e + 1)..<52 { for g in (f + 1)..<52 {
                    let v = HandEvaluator.evaluate(mask: m4 | 1 << UInt64(e) | 1 << UInt64(f) | 1 << UInt64(g))
                    counts[Int(v >> 20)] += 1
                } } }
            } } }
            return counts
        }
        let totals = (0..<9).map { i in perFirstCard.reduce(0) { $0 + $1[i] } }
        XCTAssertEqual(totals, [23_294_460, 58_627_800, 31_433_400, 6_461_620, 6_180_020, 4_047_644, 3_473_184, 224_848, 41_584])
    }

    func testOrderingEdgeCases() {
        XCTAssertLessThan(value("As2d3c4h5s"), value("2d3c4h5s6s"), "wheel is the lowest straight")
        XCTAssertGreaterThan(value("AsKsQsJsTs"), value("KsQsJsTs9s"))
        XCTAssertEqual(value("AsKsQsJsTs").description, "Royal Flush")
        XCTAssertEqual(value("AhAdKcKs7h7d2c").category, .twoPair)
        XCTAssertGreaterThan(value("AhAdKcKsQh3d2c"), value("AhAdKcKs7h7d2c"), "kicker beats third pair")
        XCTAssertEqual(value("KhKdKc7s7h7d2c").description, "Full House, Kings full of Sevens")
        XCTAssertEqual(value("9h9d9c9s2h3d4c").description, "Four Nines")
        XCTAssertEqual(value("6h6d6c9s9h2d3c").description, "Full House, Sixes full of Nines")
        XCTAssertGreaterThan(value("Ah2h3h4h5h6c7c"), value("Ah2h3h4h9h6c7c"))
        XCTAssertEqual(value("Ah2h3h4h5h6c7c").category, .straightFlush)
        XCTAssertEqual(value("Ah2h3h4h5hKh7c").category, .straightFlush, "steel wheel beats the bigger flush")
        XCTAssertEqual(value("AsKdQh9c7s5d2h"), value("AsKdQh9c7s4d3h"), "only the best five cards count")
        XCTAssertEqual(value("3s3d3h2c2d2h4c").description, "Full House, Threes full of Twos")
    }

    func testCardParsing() {
        XCTAssertEqual(Card("As")?.description, "As")
        XCTAssertEqual(Card("10h")?.description, "Th")
        XCTAssertEqual(Card("K♠")?.description, "Ks")
        XCTAssertNil(Card("Xs"))
        XCTAssertEqual(Card.parseList("As Kd, 10h")?.map(\.description), ["As", "Kd", "Th"])
        XCTAssertEqual(Set(Card.all.map(\.description)).count, 52)
    }
}
