import Foundation

public enum HandCategory: Int, CaseIterable, Comparable, Codable, Sendable {
    case highCard = 0, onePair, twoPair, threeOfAKind, straight, flush, fullHouse, fourOfAKind, straightFlush

    public static func < (lhs: HandCategory, rhs: HandCategory) -> Bool { lhs.rawValue < rhs.rawValue }

    public var name: String {
        ["High Card", "One Pair", "Two Pair", "Three of a Kind", "Straight", "Flush",
         "Full House", "Four of a Kind", "Straight Flush"][rawValue]
    }
}

/// The strength of a 5-7 card hand. Larger values beat smaller ones; equal values tie.
public struct HandValue: Comparable, Hashable, Sendable, CustomStringConvertible {
    /// `category << 20 | r1 << 16 | r2 << 12 | r3 << 8 | r4 << 4 | r5`, ranks in significance order.
    public let rawValue: UInt32

    public init(rawValue: UInt32) { self.rawValue = rawValue }

    public static func < (lhs: HandValue, rhs: HandValue) -> Bool { lhs.rawValue < rhs.rawValue }

    public var category: HandCategory { HandCategory(rawValue: Int(rawValue >> 20))! }

    func rank(_ position: Int) -> Rank { Rank(rawValue: Int((rawValue >> UInt32(16 - 4 * position)) & 0xF))! }

    public var description: String {
        switch category {
        case .straightFlush:
            return rank(0) == .ace ? "Royal Flush" : "Straight Flush, \(rank(0).name) high"
        case .fourOfAKind: return "Four \(rank(0).pluralName)"
        case .fullHouse: return "Full House, \(rank(0).pluralName) full of \(rank(1).pluralName)"
        case .flush: return "Flush, \(rank(0).name) high"
        case .straight: return "Straight, \(rank(0).name) high"
        case .threeOfAKind: return "Three \(rank(0).pluralName)"
        case .twoPair: return "Two Pair, \(rank(0).pluralName) and \(rank(1).pluralName)"
        case .onePair: return "Pair of \(rank(0).pluralName)"
        case .highCard: return "\(rank(0).name) High"
        }
    }
}

/// Bitmask 5-7 card evaluator. Works directly on `CardSet` masks with no lookup files.
public enum HandEvaluator {
    @inline(__always)
    public static func evaluate(_ cards: CardSet) -> HandValue { HandValue(rawValue: evaluate(mask: cards.mask)) }

    public static func evaluate(_ cards: [Card]) -> HandValue { evaluate(CardSet(cards)) }

    @inline(__always)
    public static func evaluate(mask: UInt64) -> UInt32 {
        let c = UInt32(truncatingIfNeeded: mask) & 0x1FFF
        let d = UInt32(truncatingIfNeeded: mask >> 13) & 0x1FFF
        let h = UInt32(truncatingIfNeeded: mask >> 26) & 0x1FFF
        let s = UInt32(truncatingIfNeeded: mask >> 39) & 0x1FFF

        let suited: UInt32
        if c.nonzeroBitCount >= 5 { suited = c }
        else if d.nonzeroBitCount >= 5 { suited = d }
        else if h.nonzeroBitCount >= 5 { suited = h }
        else if s.nonzeroBitCount >= 5 { suited = s }
        else { suited = 0 }
        if suited != 0 {
            if let high = straightHigh(suited) { return 8 << 20 | high << 16 }
            return 5 << 20 | topRanks(suited, count: 5)
        }

        let all = c | d | h | s
        let quads = c & d & h & s
        if quads != 0 {
            let q = highestRank(quads)
            return 7 << 20 | q << 16 | highestRank(all & ~(1 << q)) << 12
        }
        let threeOrMore = (c & d & h) | (c & d & s) | (c & h & s) | (d & h & s)
        let twoOrMore = (c & d) | (c & h) | (c & s) | (d & h) | (d & s) | (h & s)
        if threeOrMore != 0 {
            let t = highestRank(threeOrMore)
            let pairCandidates = twoOrMore & ~(1 << t)
            if pairCandidates != 0 {
                return 6 << 20 | t << 16 | highestRank(pairCandidates) << 12
            }
        }
        if let high = straightHigh(all) { return 4 << 20 | high << 16 }
        if threeOrMore != 0 {
            let t = highestRank(threeOrMore)
            return 3 << 20 | t << 16 | topRanks(all & ~(1 << t), count: 2) >> 4
        }
        if twoOrMore != 0 {
            if twoOrMore.nonzeroBitCount >= 2 {
                let p1 = highestRank(twoOrMore)
                let p2 = highestRank(twoOrMore & ~(1 << p1))
                let kicker = highestRank(all & ~(1 << p1) & ~(1 << p2))
                return 2 << 20 | p1 << 16 | p2 << 12 | kicker << 8
            }
            let p = highestRank(twoOrMore)
            return 1 << 20 | p << 16 | topRanks(all & ~(1 << p), count: 3) >> 4
        }
        return topRanks(all, count: 5)
    }

    @inline(__always)
    static func highestRank(_ ranks: UInt32) -> UInt32 { ranks == 0 ? 0 : UInt32(31 - ranks.leadingZeroBitCount) }

    /// Packs the `count` highest ranks into nibbles starting at bit 16.
    @inline(__always)
    static func topRanks(_ ranks: UInt32, count: Int) -> UInt32 {
        var remaining = ranks
        var packed: UInt32 = 0
        var shift: UInt32 = 16
        for _ in 0..<count where remaining != 0 {
            let r = highestRank(remaining)
            packed |= r << shift
            remaining &= ~(1 << r)
            shift &-= 4
        }
        return packed
    }

    /// Highest rank of a 5-card straight within a 13-bit rank mask (wheel counts as Five high).
    @inline(__always)
    static func straightHigh(_ ranks: UInt32) -> UInt32? {
        let extended = ranks << 1 | (ranks >> 12) & 1
        let runs = extended & extended >> 1 & extended >> 2 & extended >> 3 & extended >> 4
        guard runs != 0 else { return nil }
        return highestRank(runs) + 3
    }
}
