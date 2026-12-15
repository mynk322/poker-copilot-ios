import Foundation

public enum Street: String, Codable, Sendable, CaseIterable {
    case preflop, flop, turn, river

    public init?(boardCount: Int) {
        switch boardCount {
        case 0: self = .preflop
        case 3: self = .flop
        case 4: self = .turn
        case 5: self = .river
        default: return nil
        }
    }

    public var displayName: String { rawValue.capitalized }
}

public enum StraightDraw: String, Codable, Sendable {
    case none, gutshot, openEnded
}

/// How coordinated the board is; drives bet sizing.
public struct BoardTexture: Sendable, Equatable {
    public let isPaired: Bool
    public let maxSuitCount: Int
    public let isConnected: Bool
    public let cardCount: Int

    public init(board: [Card]) {
        cardCount = board.count
        let ranks = board.map(\.rank)
        isPaired = Set(ranks).count < ranks.count
        maxSuitCount = Dictionary(grouping: board, by: \.suit).values.map(\.count).max() ?? 0
        let sorted = Set(ranks.map(\.rawValue)).sorted()
        var connected = false
        if sorted.count >= 3 {
            for i in 0...(sorted.count - 3) where sorted[i + 2] - sorted[i] <= 4 { connected = true }
        }
        isConnected = connected
    }

    /// Flush- or straight-heavy boards where draws are likely.
    public var isWet: Bool { maxSuitCount >= 3 || (maxSuitCount == 2 && isConnected) || (isConnected && !isPaired) }
    public var isDry: Bool { !isWet }

    public var description: String {
        var parts: [String] = []
        if cardCount == 5 && maxSuitCount <= 2 { parts.append("no flush possible") }
        else if maxSuitCount >= 3 { parts.append(maxSuitCount >= 4 ? "four-flush" : "monotone/flush possible") }
        else if maxSuitCount == 2 { parts.append("two-tone") } else { parts.append("rainbow") }
        if isPaired { parts.append("paired") }
        if isConnected { parts.append("connected") }
        return parts.joined(separator: ", ")
    }
}

/// What the hero holds right now: made hand, draws and outs.
public struct HandAnalysis: Sendable {
    public let street: Street
    public let value: HandValue?
    public let flushDraw: Bool
    public let nutFlushDraw: Bool
    public let straightDraw: StraightDraw
    /// Unseen cards that improve the hero to a likely-better hand (0 on the river / preflop).
    public let outs: [Card]
    public let texture: BoardTexture
    /// Plain-English summary, e.g. "Top pair, Ace kicker" or "Flush draw (9 outs)".
    public let summary: String

    public init(hero: HoleCards, board: [Card], dead: [Card] = []) {
        street = Street(boardCount: board.count) ?? .preflop
        texture = BoardTexture(board: board)
        guard board.count >= 3 else {
            value = nil
            flushDraw = false; nutFlushDraw = false; straightDraw = .none; outs = []
            let c = hero.handClass
            summary = c.kind == .pair ? "Pocket \(c.high.pluralName)" : "\(c.high.name)-\(c.low.name) \(c.kind == .suited ? "suited" : "offsuit")"
            return
        }
        let heroSet = CardSet(hero.cards + board)
        let v = HandEvaluator.evaluate(heroSet)
        value = v

        // Flush draw: exactly four of a suit, using at least one hole card.
        var fd = false, nfd = false
        if v.category < .flush && board.count < 5 {
            for suit in Suit.allCases {
                let count = (hero.cards + board).filter { $0.suit == suit }.count
                let holeInSuit = hero.cards.filter { $0.suit == suit }
                if count == 4 && !holeInSuit.isEmpty {
                    fd = true
                    let nutRank = Rank.allCases.reversed().first { r in !board.contains(Card(r, suit)) }
                    nfd = holeInSuit.contains { $0.rank == nutRank }
                }
            }
        }
        flushDraw = fd
        nutFlushDraw = nfd

        // Straight draw: how many ranks complete a straight that uses a hole card.
        var completing = 0
        if v.category < .straight && board.count < 5 {
            let allRanks = UInt32((hero.cards + board).reduce(0) { $0 | (1 << $1.rank.rawValue) })
            let boardRanks = UInt32(board.reduce(0) { $0 | (1 << $1.rank.rawValue) })
            for r in Rank.allCases where allRanks & (1 << r.rawValue) == 0 {
                let with = allRanks | (1 << r.rawValue)
                if let high = HandEvaluator.straightHigh(with) {
                    let boardOnly = HandEvaluator.straightHigh(boardRanks | (1 << r.rawValue))
                    if boardOnly == nil || boardOnly! < high { completing += 1 }
                }
            }
        }
        straightDraw = completing >= 2 ? .openEnded : (completing == 1 ? .gutshot : .none)

        // Outs: unseen cards that lift the hero's hand category beyond what the board alone gives.
        var outCards: [Card] = []
        if board.count < 5 {
            let known = heroSet.union(CardSet(dead))
            let boardTopRank = board.map(\.rank).max()!
            for card in Card.all where !known.contains(card) {
                let newValue = HandEvaluator.evaluate(heroSet.union(CardSet([card])))
                let boardValue = HandEvaluator.evaluate(CardSet(board + [card]))
                guard newValue.category > v.category, newValue.category > boardValue.category else { continue }
                // With a flush or straight draw, only completions count; overcard pairs are not clean outs.
                if (fd || completing > 0) && newValue.category < .straight { continue }
                if newValue.category == .onePair {
                    guard newValue.rank(0) >= max(boardTopRank, card.rank), hero.cards.contains(where: { $0.rank == newValue.rank(0) }) else { continue }
                }
                if newValue.category == .twoPair {
                    // Pairing the board does not help a hand that already has one pair.
                    guard hero.cards.contains(where: { $0.rank == card.rank }) || v.category == .highCard else { continue }
                }
                outCards.append(card)
            }
        }
        outs = outCards

        summary = Self.describe(hero: hero, board: board, value: v, flushDraw: fd, straightDraw: straightDraw, outs: outCards.count)
    }

    public var hasStrongDraw: Bool { flushDraw || straightDraw == .openEnded }

    static func describe(hero: HoleCards, board: [Card], value v: HandValue, flushDraw: Bool, straightDraw: StraightDraw, outs: Int) -> String {
        var made: String
        let boardRanks = board.map(\.rank).sorted(by: >)
        switch v.category {
        case .onePair:
            let pair = v.rank(0)
            let holeRanks = hero.cards.map(\.rank)
            if hero.first.rank == hero.second.rank && !boardRanks.contains(pair) {
                made = pair > boardRanks[0] ? "Overpair (\(pair.pluralName))" : "Underpair (\(pair.pluralName))"
            } else if !holeRanks.contains(pair) {
                made = "Board pair, \(hero.first.rank.name) high"
            } else if pair == boardRanks[0] {
                let kicker = holeRanks.first { $0 != pair } ?? pair
                made = "Top pair, \(kicker.name) kicker"
            } else if boardRanks.count > 1 && pair == Array(Set(boardRanks)).sorted(by: >).dropFirst().first {
                made = "Second pair (\(pair.pluralName))"
            } else {
                made = "Low pair (\(pair.pluralName))"
            }
        case .threeOfAKind:
            let t = v.rank(0)
            made = hero.first.rank == t && hero.second.rank == t ? "Set of \(t.pluralName)" : (hero.cards.contains { $0.rank == t } ? "Trips, \(t.pluralName)" : "Trips on the board")
        case .highCard:
            made = "No pair, \(hero.first.rank.name) high"
        default:
            made = v.description
        }
        var draws: [String] = []
        if flushDraw { draws.append("flush draw") }
        if straightDraw == .openEnded { draws.append("open-ended straight draw") }
        if straightDraw == .gutshot { draws.append("gutshot") }
        if draws.isEmpty { return made }
        return made + " + " + draws.joined(separator: " + ") + " (\(outs) outs)"
    }
}
