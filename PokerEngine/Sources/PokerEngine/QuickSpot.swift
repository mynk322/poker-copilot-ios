import Foundation

/// A decision typed on one line, e.g. "AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station".
/// Anything left out is nil.
public struct QuickSpot: Sendable, Equatable {
    public var hero: HoleCards
    public var board: [Card]
    public var position: Position?
    public var pot: Double?
    public var toCall: Double?
    public var stack: Double?
    public var opponentStyle: PlayerStyle?
    public var opponentPosition: Position?
    /// The line says the opponent checked.
    public var opponentChecked: Bool

    public var street: Street { Street(boardCount: board.count) ?? .preflop }

    public enum ParseError: Error, Equatable, LocalizedError {
        case missingHand, incompleteHand, duplicateCard(Card), boardCount(Int), streetMismatch(Street, Int)
        case unknownWord(String), missingAmount(String), repeated(String), missingPot, callExceedsPot, invalidStack
        case checkedWithBet

        public var errorDescription: String? {
            switch self {
            case .missingHand: return "Start with your two cards, like AsKd."
            case .incompleteHand: return "Your hand needs exactly two cards with suits, like AsKd."
            case .duplicateCard(let card): return "\(card.prettyDescription) is entered twice."
            case .boardCount(let count): return "The board needs 3, 4 or 5 cards, not \(count)."
            case .streetMismatch(let street, let count): return "The \(street) doesn't match \(count) board cards."
            case .unknownWord(let word): return "Didn't understand “\(word)”."
            case .missingAmount(let field): return "Add an amount after “\(field)”."
            case .repeated(let field): return "The \(field) is given twice."
            case .missingPot: return "Add the pot, like “pot 24”."
            case .callExceedsPot: return "The call can't be larger than the pot, which includes the bet you face."
            case .invalidStack: return "Your stack must be above zero."
            case .checkedWithBet: return "A checked opponent leaves nothing to call."
            }
        }
    }

    private static let phrases: [(String, String)] = [
        (#"(?<=\d),(?=\d{3}(?!\d))"#, ""),
        (#"\bcalling[ -]station\b"#, "station"),
        (#"\btight[ -]aggressive\b"#, "tag"),
        (#"\bloose[ -]aggressive\b"#, "lag"),
        (#"\bsmall blind\b"#, "sb"),
        (#"\bbig blind\b"#, "bb"),
        (#"\bunder the gun\b"#, "utg"),
        (#"\bcut[ -]off\b"#, "co"),
        (#"\bpre[ -]flop\b"#, "preflop"),
        (#"\bto call\b"#, "call"),
        (#"\bfacing( a)?( bet( of)?)?(?= +[$€£₹]?\d)"#, "call"),
        (#"[,;|]"#, " , "),
        (#"[:=]|\.(?!\d)"#, " "),
    ]

    private static let positions: [String: Position] = [
        "utg": .utg, "utg+1": .utg1, "utg1": .utg1, "utg+2": .utg2, "utg2": .utg2, "lj": .lojack, "lojack": .lojack,
        "hj": .hijack, "hijack": .hijack, "co": .cutoff, "cutoff": .cutoff, "btn": .button, "button": .button,
        "bu": .button, "sb": .smallBlind, "bb": .bigBlind,
    ]

    private static let styles: [String: PlayerStyle] = [
        "nit": .rock, "rock": .rock, "tag": .tightAggressive, "lag": .looseAggressive, "station": .callingStation,
        "maniac": .maniac, "unknown": .unknown,
    ]

    private static let amountWords: [String: String] = [
        "pot": "pot", "call": "call", "bet": "call", "stack": "stack", "eff": "stack", "effective": "stack", "behind": "stack",
    ]

    private static let fillers: Set<String> = [
        "a", "an", "the", "on", "in", "from", "i", "im", "i'm", "am", "have", "with", "at", "is", "of", "my",
        "hero", "opponent", "villain", "player", "me", "to", "into", "hand",
    ]

    /// `bigBlind` converts amounts written in big blinds ("24bb").
    public static func parse(_ text: String, bigBlind: Double = 2) throws -> QuickSpot {
        var line = text.lowercased()
        for (pattern, replacement) in phrases {
            line = line.replacingOccurrences(of: pattern, with: replacement, options: .regularExpression)
        }
        let words = line.split(whereSeparator: \.isWhitespace).map(String.init)

        var hero: [Card] = [], board: [Card] = []
        var amounts: [String: Double] = [:]
        var position: Position?, opponentPosition: Position?
        var style: PlayerStyle?
        var street: Street?
        var checked = false, readingBoard = false, aboutOpponent = false
        var index = 0

        func amount(_ word: String) -> (value: Double, inBigBlinds: Bool)? {
            var digits = Substring(word)
            if let first = digits.first, "$€£₹".contains(first) { digits = digits.dropFirst() }
            let inBigBlinds = digits.hasSuffix("bb")
            if inBigBlinds { digits = digits.dropLast(2) }
            guard !digits.isEmpty, digits.allSatisfy({ $0.isNumber || $0 == "." }), let value = Double(digits),
                  value <= 1_000_000_000 else { return nil }
            return (value, inBigBlinds)
        }

        /// Reads the number at `index`, with an optional "bb" unit after it.
        func take(_ field: String) throws {
            guard index < words.count, let number = amount(words[index]) else { throw ParseError.missingAmount(field) }
            index += 1
            var inBigBlinds = number.inBigBlinds
            if !inBigBlinds && index < words.count && words[index] == "bb" { inBigBlinds = true; index += 1 }
            guard amounts[field] == nil else { throw ParseError.repeated(field) }
            amounts[field] = number.value * (inBigBlinds ? bigBlind : 1)
        }

        /// Skips further stack words, as in "effective stack 150" or "stack 150 behind".
        func skipStackWords() {
            while index < words.count && amountWords[words[index]] == "stack" { index += 1 }
        }

        while index < words.count {
            let word = words[index]
            index += 1
            if word == "," {
                aboutOpponent = false
            } else if let field = amountWords[word] {
                // "150 behind" is read by the number branch below; this is "call 8", "pot of 24".
                while index < words.count && fillers.contains(words[index]) { index += 1 }
                if field == "stack" { skipStackWords() }
                try take(field)
                if field == "stack" { skipStackWords() }
            } else if amount(word) != nil {
                var next = index
                if next < words.count && words[next] == "bb" { next += 1 }
                guard next < words.count, ["behind", "effective", "eff", "stack"].contains(words[next]) else {
                    throw ParseError.unknownWord(word)
                }
                index -= 1
                try take("stack")
                skipStackWords()
            } else if let found = positions[word] {
                if aboutOpponent {
                    guard opponentPosition == nil else { throw ParseError.repeated("opponent's position") }
                    opponentPosition = found
                } else {
                    guard position == nil else { throw ParseError.repeated("position") }
                    position = found
                }
            } else if let found = styles[word] {
                guard style == nil else { throw ParseError.repeated("opponent type") }
                style = found
                aboutOpponent = true
            } else if word == "vs" || word == "versus" || word == "v" {
                aboutOpponent = true
            } else if word == "preflop" || word == "flop" || word == "turn" || word == "river" {
                let named: Street = word == "preflop" ? .preflop : word == "flop" ? .flop : word == "turn" ? .turn : .river
                street = max(street ?? named, named)
                readingBoard = named != .preflop
                aboutOpponent = false
            } else if word == "board" {
                readingBoard = true
                aboutOpponent = false
            } else if word == "check" || word == "checks" || word == "checked" {
                checked = true
            } else if fillers.contains(word) {
                continue
            } else if let cards = Card.parseList(word), !cards.isEmpty {
                if !readingBoard && hero.count < 2 { hero += cards } else { board += cards }
            } else {
                throw ParseError.unknownWord(word)
            }
        }

        guard !hero.isEmpty else { throw ParseError.missingHand }
        guard hero.count == 2 else { throw ParseError.incompleteHand }
        var seen = Set<Card>()
        for card in hero + board where !seen.insert(card).inserted { throw ParseError.duplicateCard(card) }
        guard [0, 3, 4, 5].contains(board.count) else { throw ParseError.boardCount(board.count) }
        if let street, street != Street(boardCount: board.count) { throw ParseError.streetMismatch(street, board.count) }

        let pot = amounts["pot"], toCall = amounts["call"], stack = amounts["stack"]
        if !board.isEmpty && (pot ?? 0) <= 0 { throw ParseError.missingPot }
        if let pot, pot > 0, let toCall, toCall > pot { throw ParseError.callExceedsPot }
        if let stack, stack <= 0 { throw ParseError.invalidStack }
        if checked && (toCall ?? 0) > 0 { throw ParseError.checkedWithBet }

        return QuickSpot(hero: HoleCards(hero[0], hero[1]), board: board, position: position, pot: pot, toCall: toCall,
                         stack: stack, opponentStyle: style, opponentPosition: opponentPosition, opponentChecked: checked)
    }
}

extension Street: Comparable {
    public static func < (lhs: Street, rhs: Street) -> Bool {
        allCases.firstIndex(of: lhs)! < allCases.firstIndex(of: rhs)!
    }
}
