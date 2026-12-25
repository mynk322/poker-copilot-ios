import Foundation

enum HandTags {
    static let quick = ["3-Bet Pot", "Bluff", "Value", "Cooler", "Mistake"]
    static let maximumLength = 32

    static func key(_ value: String) -> String {
        value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX"))
    }

    static func normalized(_ tags: [String]) -> [String] {
        var seen = Set<String>()
        return tags.compactMap { raw in
            let trimmed = raw.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
            let text = String(trimmed.prefix(maximumLength))
            guard !text.isEmpty, seen.insert(key(text)).inserted else { return nil }
            return quick.first { key($0) == key(text) } ?? text
        }
    }

    static func available(in hands: [SavedHand]) -> [String] {
        quick + normalized(hands.flatMap(\.tags)).filter { tag in !quick.contains { key($0) == key(tag) } }
            .sorted { key($0) < key($1) }
    }
}

struct SavedHandFilter {
    var query = ""
    var tag: String?
    var position: String?
    var street: Street?
    var count: Int { [tag != nil, position != nil, street != nil].filter { $0 }.count }
    var isActive: Bool { count > 0 || !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    func matches(_ hand: SavedHand) -> Bool {
        predicate()(hand)
    }

    func predicate() -> (SavedHand) -> Bool {
        let tagKey = tag.map(HandTags.key)
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let terms = trimmed.isEmpty ? [] : Self.searchTerms(trimmed).map { ($0, Self.cardCodes($0)) }
        return { hand in
            if let tagKey, !hand.tags.contains(where: { HandTags.key($0) == tagKey }) { return false }
            if let position, hand.table.heroPosition != position { return false }
            if let street, hand.table.street != street { return false }
            return terms.isEmpty || Self.matchesSearch(terms, hand: hand)
        }
    }

    private static func matchesSearch(_ terms: [(String, [String]?)], hand: SavedHand) -> Bool {
        // Future board cards are deliberately excluded when studying an earlier street.
        let cards = hand.table.hero.compactMap { $0 } + hand.table.board.prefix(hand.table.street.cardCount).compactMap { $0 }
        let cardText = cards.map { "\($0.id) \($0.spoken)" }.joined(separator: " ")
        let metadataFields = [hand.table.heroPosition, hand.table.street.title, hand.startingHandType] + hand.tags
        let metadata = HandTags.key(metadataFields.joined(separator: " "))
        // Canonicalize tag card phrases exactly like queries, but never match a card
        // code inside an unrelated word (e.g. As inside Cash).
        let hasCardTerms = terms.contains { $0.1 != nil }
        let metadataTerms = hasCardTerms ? Set(metadataFields.flatMap(Self.searchTerms)) : []
        let haystack = metadata + " " + HandTags.key(cardText)
        let visibleCodes = hasCardTerms ? Set(cards.map { HandTags.key($0.id) }) : []
        return terms.allSatisfy { term, codes in
            if let codes {
                return codes.allSatisfy { visibleCodes.contains($0) } || metadataTerms.contains(term)
            }
            return haystack.contains(term)
        }
    }

    private static let spokenCardPattern = try! NSRegularExpression(pattern: #"\b(ace|king|queen|jack|ten|10|[2-9])\s+of\s+(spades|hearts|diamonds|clubs)\b"#)
    private static let cardTermPattern = try! NSRegularExpression(pattern: #"^(?:(?:10|[akqjt2-9])[shdc])+$"#)
    private static let cardCodePattern = try! NSRegularExpression(pattern: #"(?:10|[akqjt2-9])[shdc]"#)

    private static func searchTerms(_ text: String) -> [String] {
        var text = HandTags.key(text)
            .replacingOccurrences(of: "\u{FE0F}", with: "")
            .replacingOccurrences(of: "♠", with: "s").replacingOccurrences(of: "♥", with: "h")
            .replacingOccurrences(of: "♦", with: "d").replacingOccurrences(of: "♣", with: "c")
        // Keep a spoken card together: "Ace of spades" must not match Ah + 2s.
        let ranks = ["ace": "a", "king": "k", "queen": "q", "jack": "j", "ten": "t", "10": "t"]
        let suits = ["spades": "s", "hearts": "h", "diamonds": "d", "clubs": "c"]
        // Foundation regex ranges are UTF-16, not necessarily Swift Character boundaries.
        // Keep all regex slicing/replacement in NSString so pasted grapheme modifiers are safe.
        for match in spokenCardPattern.matches(in: text, range: NSRange(location: 0, length: (text as NSString).length)).reversed() {
            let source = text as NSString
            let rank = source.substring(with: match.range(at: 1))
            let suit = source.substring(with: match.range(at: 2))
            text = source.replacingCharacters(in: match.range, with: (ranks[rank] ?? rank) + (suits[suit] ?? suit))
        }
        return text.split(whereSeparator: { $0.isWhitespace || $0 == "," }).map {
            let term = String($0)
            return cardCodes(term)?.joined() ?? term
        }
    }

    private static func cardCodes(_ term: String) -> [String]? {
        // Exact card tokens only; "Ts" must not match a word such as "hearts".
        let range = NSRange(location: 0, length: (term as NSString).length)
        guard cardTermPattern.firstMatch(in: term, range: range) != nil else { return nil }
        return cardCodePattern.matches(in: term, range: range).map {
            (term as NSString).substring(with: $0.range).replacingOccurrences(of: "10", with: "t")
        }
    }
}

extension SavedHand {
    var startingHandType: String {
        let cards = table.hero.compactMap { $0 }
        guard cards.count == 2 else { return "Incomplete" }
        if cards[0].rank == cards[1].rank { return "Pocket pair" }
        return cards[0].suit == cards[1].suit ? "Suited" : "Offsuit"
    }
}

enum BreakdownDimension: String, CaseIterable, Identifiable {
    case position = "Position", street = "Street", handType = "Hand type"
    var id: String { rawValue }
}

struct ActionBreakdown: Identifiable {
    var title: String
    var total: Int
    var reviewed: Int
    var matched: Int
    var id: String { title }
    var different: Int { reviewed - matched }
    var matchRate: Double? { reviewed == 0 ? nil : Double(matched) / Double(reviewed) }
    var differenceRate: Double? { reviewed == 0 ? nil : Double(different) / Double(reviewed) }

    static func summary(_ hands: [SavedHand], title: String = "All hands") -> ActionBreakdown {
        let reviewed = hands.filter { $0.advice != nil && $0.actualAction != nil }
        return .init(title: title, total: hands.count, reviewed: reviewed.count,
                     matched: reviewed.filter { $0.advice?.action == $0.actualAction }.count)
    }

    static func rows(_ hands: [SavedHand], by dimension: BreakdownDimension) -> [ActionBreakdown] {
        let groups = Dictionary(grouping: hands) { hand in
            switch dimension {
            case .position: hand.table.heroPosition
            case .street: hand.table.street.title
            case .handType: hand.startingHandType
            }
        }
        let order: [String]
        switch dimension {
        case .position: order = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "BTN / SB", "SB", "BB"]
        case .street: order = Street.allCases.map(\.title)
        case .handType: order = ["Pocket pair", "Suited", "Offsuit", "Incomplete"]
        }
        return order.compactMap { title in groups[title].map { summary($0, title: title) } }
    }
}

struct CurrencyPerformance: Identifiable {
    var currency: String
    var sessionCount: Int
    var net: Decimal
    var id: String { currency }
    var formatted: String { (net > 0 ? "+" : "") + net.formatted(.currency(code: currency)) }

    static func totals(_ sessions: [PokerSession]) -> [CurrencyPerformance] {
        Dictionary(grouping: sessions.filter { !$0.isLive }, by: \.currency).map { currency, sessions in
            .init(currency: currency, sessionCount: sessions.count, net: sessions.reduce(Decimal.zero) { $0 + $1.net })
        }.sorted { $0.currency < $1.currency }
    }
}
