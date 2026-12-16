import Foundation

/// Two hole cards.
public struct HoleCards: Hashable, Codable, Sendable, CustomStringConvertible {
    public let first: Card
    public let second: Card

    public init(_ a: Card, _ b: Card) {
        precondition(a != b, "Hole cards must be distinct")
        (first, second) = a > b ? (a, b) : (b, a)
    }

    public init?(_ text: String) {
        guard let cards = Card.parseList(text), cards.count == 2, cards[0] != cards[1] else { return nil }
        self.init(cards[0], cards[1])
    }

    public var cards: [Card] { [first, second] }
    public var mask: UInt64 { first.mask | second.mask }
    public var handClass: HandClass { HandClass(first.rank, second.rank, suited: first.suit == second.suit) }
    public var description: String { first.description + second.description }
}

/// One of the 169 starting-hand classes ("AA", "AKs", "AKo").
public struct HandClass: Hashable, Codable, Sendable, CustomStringConvertible {
    public enum Kind: String, Codable, Sendable { case pair, suited, offsuit }

    public let high: Rank
    public let low: Rank
    public let kind: Kind

    public init(_ a: Rank, _ b: Rank, suited: Bool) {
        high = max(a, b)
        low = min(a, b)
        kind = a == b ? .pair : (suited ? .suited : .offsuit)
    }

    /// Parses "AA", "AKs", "AKo".
    public init?(_ text: String) {
        let chars = Array(text)
        guard chars.count == 2 || chars.count == 3,
              let a = Rank(symbol: chars[0]), let b = Rank(symbol: chars[1]) else { return nil }
        if chars.count == 2 {
            guard a == b else { return nil }
            self.init(a, b, suited: false)
        } else {
            guard a != b else { return nil }
            switch chars[2] {
            case "s", "S": self.init(a, b, suited: true)
            case "o", "O": self.init(a, b, suited: false)
            default: return nil
            }
        }
    }

    public var description: String {
        switch kind {
        case .pair: return high.symbol + low.symbol
        case .suited: return high.symbol + low.symbol + "s"
        case .offsuit: return high.symbol + low.symbol + "o"
        }
    }

    public var comboCount: Int { kind == .pair ? 6 : (kind == .suited ? 4 : 12) }

    public var combos: [HoleCards] {
        var result: [HoleCards] = []
        for s1 in Suit.allCases {
            for s2 in Suit.allCases {
                switch kind {
                case .pair where s1.rawValue < s2.rawValue:
                    result.append(HoleCards(Card(high, s1), Card(low, s2)))
                case .suited where s1 == s2:
                    result.append(HoleCards(Card(high, s1), Card(low, s2)))
                case .offsuit where s1 != s2:
                    result.append(HoleCards(Card(high, s1), Card(low, s2)))
                default: break
                }
            }
        }
        return result
    }

    /// 13x13 grid in the standard layout: row/column 0 is Ace, suited hands above the diagonal.
    public static let grid: [[HandClass]] = (0..<13).map { row in
        (0..<13).map { col in
            let r1 = Rank(rawValue: 12 - row)!, r2 = Rank(rawValue: 12 - col)!
            return HandClass(r1, r2, suited: col > row)
        }
    }

    public static let all: [HandClass] = grid.flatMap { $0 }

    /// 0 = strongest (AA) ... 168 = weakest (32o), by all-in equity against a random hand.
    public var preflopRank: Int { PreflopRanking.rankByClass[self]! }

    /// Fraction of all 1326 combos that are at least as strong as this class (AA = 0.45%).
    public var preflopPercentile: Double { PreflopRanking.percentileByClass[self]! }

    /// The advisor's playability adjustment: connected suited hands realize equity better.
    var preflopPlayability: Double {
        guard kind == .suited else { return preflopPercentile }
        return preflopPercentile * (high.rawValue - low.rawValue <= 2 ? 0.6 : 0.85)
    }
}

public struct WeightedCombo: Hashable, Sendable {
    public let hand: HoleCards
    public let weight: Double
}

public enum RangeParseError: Error, Equatable, LocalizedError {
    case invalidToken(String)

    public var errorDescription: String? {
        switch self { case .invalidToken(let t): return "Could not understand \"\(t)\" in the range." }
    }
}

/// A weighted set of hole-card combos an opponent may hold.
public struct HandRange: Sendable, Equatable {
    /// Weight per combo, indexed by `HandRange.comboIndex` (0..<1326). 0 = excluded, 1 = always.
    public private(set) var weights: [Double]

    public init() { weights = Array(repeating: 0, count: 1326) }

    public static let any: HandRange = {
        var r = HandRange()
        r.weights = Array(repeating: 1, count: 1326)
        return r
    }()

    public init(classes: [HandClass], weight: Double = 1) {
        self.init()
        for c in classes { set(c, weight: weight) }
    }

    public init(hands: [HoleCards]) {
        self.init()
        for h in hands { weights[Self.comboIndex(h)] = 1 }
    }

    /// The strongest `fraction` (0...1) of all combos by preflop ranking.
    public static func top(_ fraction: Double) -> HandRange {
        var r = HandRange()
        let target = max(0, min(1, fraction)) * 1326
        var taken = 0.0
        for c in PreflopRanking.ordered {
            guard taken < target else { break }
            let n = Double(c.comboCount)
            r.set(c, weight: min(1, (target - taken) / n))
            taken += n
        }
        return r
    }

    /// Parses PokerStove-style text: "TT+, AJs+, KQo, A5s-A2s, 76s, AhKh, QQ:0.5, random".
    public init(parsing text: String) throws {
        self.init()
        let tokens = text.split(whereSeparator: { $0 == "," || $0 == " " || $0 == "\n" }).map(String.init)
        for raw in tokens where !raw.isEmpty {
            var token = raw
            var weight = 1.0
            if let colon = token.firstIndex(of: ":") {
                guard let w = Double(token[token.index(after: colon)...]), (0...1).contains(w) else {
                    throw RangeParseError.invalidToken(raw)
                }
                weight = w
                token = String(token[..<colon])
            }
            if ["random", "any", "100%"].contains(token.lowercased()) {
                for i in 0..<1326 { weights[i] = max(weights[i], weight) }
                continue
            }
            if token.hasSuffix("%"), let pct = Double(token.dropLast()) {
                let top = HandRange.top(pct / 100)
                for i in 0..<1326 { weights[i] = max(weights[i], top.weights[i] * weight) }
                continue
            }
            if token.count == 4, let hand = HoleCards(token) {
                weights[Self.comboIndex(hand)] = weight
                continue
            }
            guard let classes = Self.expand(token) else { throw RangeParseError.invalidToken(raw) }
            for c in classes { set(c, weight: weight) }
        }
    }

    public mutating func set(_ handClass: HandClass, weight: Double) {
        for h in handClass.combos { weights[Self.comboIndex(h)] = weight }
    }

    public func weight(of hand: HoleCards) -> Double { weights[Self.comboIndex(hand)] }

    public mutating func setWeight(_ weight: Double, for hand: HoleCards) { weights[Self.comboIndex(hand)] = weight }

    /// Average weight of a class (for drawing a 13x13 grid).
    public func weight(of handClass: HandClass) -> Double {
        let combos = handClass.combos
        return combos.reduce(0) { $0 + weight(of: $1) } / Double(combos.count)
    }

    /// Weighted number of combos.
    public var comboCount: Double { weights.reduce(0, +) }
    /// Share of all 1326 starting hands.
    public var fraction: Double { comboCount / 1326 }
    public var isEmpty: Bool { comboCount == 0 }

    public var combos: [WeightedCombo] {
        var result: [WeightedCombo] = []
        for i in 0..<1326 where weights[i] > 0 {
            result.append(WeightedCombo(hand: Self.combo(at: i), weight: weights[i]))
        }
        return result
    }

    /// Combos that do not use any of `dead`.
    public func combos(excluding dead: CardSet) -> [WeightedCombo] {
        combos.filter { $0.hand.mask & dead.mask == 0 }
    }

    public mutating func scale(_ handClass: HandClass, by factor: Double) {
        for h in handClass.combos {
            let i = Self.comboIndex(h)
            weights[i] = min(1, weights[i] * factor)
        }
    }

    /// Compact description such as "TT+, AQs+, AKo".
    public var summary: String {
        let included = HandClass.all.filter { weight(of: $0) >= 0.5 }
        if included.count == 169 { return "Any two cards" }
        if included.isEmpty { return "No hands" }
        return included.sorted { $0.preflopRank < $1.preflopRank }.prefix(12).map(\.description).joined(separator: ", ")
            + (included.count > 12 ? ", …" : "")
    }

    // MARK: - Combo indexing

    static let comboTable: [HoleCards] = {
        var table: [HoleCards] = []
        for a in 0..<52 { for b in (a + 1)..<52 { table.append(HoleCards(Card(index: a)!, Card(index: b)!)) } }
        return table
    }()

    static func combo(at index: Int) -> HoleCards { comboTable[index] }

    static func comboIndex(_ hand: HoleCards) -> Int {
        let a = min(hand.first.index, hand.second.index), b = max(hand.first.index, hand.second.index)
        return a * (103 - a) / 2 + (b - a - 1)
    }

    // MARK: - Token expansion

    private static func expand(_ token: String) -> [HandClass]? {
        if token.contains("-") {
            let parts = token.split(separator: "-").map(String.init)
            guard parts.count == 2, let a = HandClass(parts[0]), let b = HandClass(parts[1]), a.kind == b.kind else { return nil }
            if a.kind == .pair {
                let lo = min(a.high, b.high), hi = max(a.high, b.high)
                return Rank.allCases.filter { $0 >= lo && $0 <= hi }.map { HandClass($0, $0, suited: false) }
            }
            guard a.high == b.high else { return nil }
            let lo = min(a.low, b.low), hi = max(a.low, b.low)
            return Rank.allCases.filter { $0 >= lo && $0 <= hi }.map { HandClass(a.high, $0, suited: a.kind == .suited) }
        }
        let plus = token.hasSuffix("+")
        let base = plus ? String(token.dropLast()) : token
        let chars = Array(base)
        if chars.count == 2, let a = Rank(symbol: chars[0]), let b = Rank(symbol: chars[1]), a != b {
            // "AK" or "AT+" means both suited and offsuit.
            guard let s = expand(base + "s" + (plus ? "+" : "")), let o = expand(base + "o" + (plus ? "+" : "")) else { return nil }
            return s + o
        }
        guard let c = HandClass(base) else { return nil }
        guard plus else { return [c] }
        if c.kind == .pair { return Rank.allCases.filter { $0 >= c.high }.map { HandClass($0, $0, suited: false) } }
        return Rank.allCases.filter { $0 >= c.low && $0 < c.high }.map { HandClass(c.high, $0, suited: c.kind == .suited) }
    }
}
