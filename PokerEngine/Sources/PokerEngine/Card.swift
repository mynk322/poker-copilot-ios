import Foundation

public enum Rank: Int, CaseIterable, Comparable, Codable, Sendable {
    case two = 0, three, four, five, six, seven, eight, nine, ten, jack, queen, king, ace

    public static func < (lhs: Rank, rhs: Rank) -> Bool { lhs.rawValue < rhs.rawValue }

    public var symbol: String { Self.symbols[rawValue] }

    public var name: String {
        ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"][rawValue]
    }

    public var pluralName: String { self == .six ? "Sixes" : name + "s" }

    public init?(symbol: Character) {
        let upper = Character(symbol.uppercased())
        if upper == "1" { self = .ten; return }
        guard let index = Self.symbols.firstIndex(of: String(upper)) else { return nil }
        self.init(rawValue: index)
    }

    static let symbols = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"]
}

public enum Suit: Int, CaseIterable, Codable, Sendable {
    case clubs = 0, diamonds, hearts, spades

    public var letter: String { ["c", "d", "h", "s"][rawValue] }
    public var symbol: String { ["♣", "♦", "♥", "♠"][rawValue] }
    public var isRed: Bool { self == .diamonds || self == .hearts }

    public init?(symbol: Character) {
        switch symbol {
        case "c", "C", "♣", "♧": self = .clubs
        case "d", "D", "♦", "♢": self = .diamonds
        case "h", "H", "♥", "♡": self = .hearts
        case "s", "S", "♠", "♤": self = .spades
        default: return nil
        }
    }
}

/// A playing card. `index` is `suit * 13 + rank` (0...51), which keeps each suit's
/// ranks in a contiguous 13-bit block of a `CardSet`.
public struct Card: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    public let index: Int

    public init(_ rank: Rank, _ suit: Suit) { index = suit.rawValue * 13 + rank.rawValue }

    public init?(index: Int) {
        guard (0..<52).contains(index) else { return nil }
        self.index = index
    }

    /// Parses "As", "Td", "10h", "K♠".
    public init?(_ text: String) {
        let chars = Array(text.trimmingCharacters(in: .whitespaces))
        guard chars.count == 2 || (chars.count == 3 && chars[0] == "1" && chars[1] == "0"),
              let rank = Rank(symbol: chars[0]),
              let suit = Suit(symbol: chars[chars.count - 1]) else { return nil }
        self.init(rank, suit)
    }

    public var rank: Rank { Rank(rawValue: index % 13)! }
    public var suit: Suit { Suit(rawValue: index / 13)! }
    public var mask: UInt64 { 1 << UInt64(index) }
    public var description: String { rank.symbol + suit.letter }
    public var prettyDescription: String { rank.symbol + suit.symbol }

    public static func < (lhs: Card, rhs: Card) -> Bool {
        lhs.rank != rhs.rank ? lhs.rank < rhs.rank : lhs.suit.rawValue < rhs.suit.rawValue
    }

    public static let all: [Card] = (0..<52).map { Card(index: $0)! }

    /// Parses a list such as "AsKd", "As Kd", "As,Kd,Th".
    public static func parseList(_ text: String) -> [Card]? {
        let cleaned = text.filter { !$0.isWhitespace && $0 != "," }
        var cards: [Card] = []
        var chars = Array(cleaned)[...]
        while !chars.isEmpty {
            let take = (chars.count >= 3 && chars.first == "1" && chars.dropFirst().first == "0") ? 3 : 2
            guard chars.count >= take, let card = Card(String(chars.prefix(take))) else { return nil }
            cards.append(card)
            chars = chars.dropFirst(take)
        }
        return cards
    }
}

/// A set of cards stored as a 52-bit mask.
public struct CardSet: Hashable, Sendable, Sequence {
    public var mask: UInt64

    public init(mask: UInt64 = 0) { self.mask = mask }
    public init<S: Sequence>(_ cards: S) where S.Element == Card {
        mask = cards.reduce(0) { $0 | $1.mask }
    }

    public static let fullDeck = CardSet(mask: (1 << 52) - 1)

    public var count: Int { mask.nonzeroBitCount }
    public var isEmpty: Bool { mask == 0 }
    public func contains(_ card: Card) -> Bool { mask & card.mask != 0 }
    public mutating func insert(_ card: Card) { mask |= card.mask }
    public mutating func remove(_ card: Card) { mask &= ~card.mask }
    public func union(_ other: CardSet) -> CardSet { CardSet(mask: mask | other.mask) }
    public func subtracting(_ other: CardSet) -> CardSet { CardSet(mask: mask & ~other.mask) }
    public func intersects(_ other: CardSet) -> Bool { mask & other.mask != 0 }

    public var cards: [Card] { Array(self) }

    public func makeIterator() -> AnyIterator<Card> {
        var remaining = mask
        return AnyIterator {
            guard remaining != 0 else { return nil }
            let index = remaining.trailingZeroBitCount
            remaining &= remaining - 1
            return Card(index: index)
        }
    }
}
