import Foundation

/// A reproducible, 100 BB study spot, not a second strategy engine.
/// Unopened charts share the advisor's range rules; facing-open charts call the advisor itself.
public enum PreflopChart {
    public enum TableSize: Int, CaseIterable, Sendable, Identifiable {
        case headsUp = 2, sixMax = 6, nineMax = 9
        public var id: Int { rawValue }
        public var title: String {
            switch self {
            case .headsUp: return "Heads-Up"
            case .sixMax: return "6-Max"
            case .nineMax: return "9-Max"
            }
        }
    }

    public enum Seat: String, CaseIterable, Sendable, Identifiable {
        case utg = "UTG", hijack = "HJ", cutoff = "CO", button = "BTN", smallBlind = "SB", bigBlind = "BB"
        public var id: String { rawValue }

        public func position(at table: TableSize) -> Position {
            switch self {
            case .utg: return table == .sixMax ? .lojack : .utg
            case .hijack: return .hijack
            case .cutoff: return .cutoff
            case .button: return .button
            case .smallBlind: return table == .headsUp ? .button : .smallBlind
            case .bigBlind: return .bigBlind
            }
        }
    }

    public enum Scenario: String, CaseIterable, Sendable, Identifiable {
        case openRaise = "Open Raise", facingOpen = "Facing an Open"
        public var id: String { rawValue }
    }

    public struct Configuration: Hashable, Sendable {
        public let table: TableSize
        public let seat: Seat
        public let scenario: Scenario

        /// Normalizes unavailable seats: HU has only BTN/SB and BB; BB cannot open first in,
        /// and UTG cannot face a prior open. This avoids displaying fictitious poker spots.
        public init(table: TableSize = .sixMax, seat: Seat = .button, scenario: Scenario = .openRaise) {
            self.table = table
            self.scenario = scenario
            let seats = Self.availableSeats(table: table, scenario: scenario)
            self.seat = seats.contains(seat) ? seat : (scenario == .openRaise ? .button : .bigBlind)
        }

        public static func availableSeats(table: TableSize, scenario: Scenario) -> [Seat] {
            if table == .headsUp { return scenario == .openRaise ? [.button] : [.bigBlind] }
            return Seat.allCases.filter { scenario == .openRaise ? $0 != .bigBlind : $0 != .utg }
        }

        public var position: Position { seat.position(at: table) }

        public var opener: Position? {
            guard scenario == .facingOpen else { return nil }
            switch seat {
            case .utg: return nil // excluded by normalization
            case .hijack: return .lojack
            case .cutoff: return .hijack
            case .button: return .cutoff
            case .smallBlind, .bigBlind: return .button
            }
        }

        public var seatTitle: String { table == .headsUp && seat == .button ? "BTN / SB" : seat.rawValue }

        public var context: String {
            if let opener {
                let action = seat == .bigBlind ? "You close the action."
                    : "Players behind you can still call or re-raise; this chart models only the opener."
                return "Facing a \(opener.shortName) open to 2.5 BB. \(action)"
            }
            return "Folded to you. Open to \(position == .smallBlind ? "3" : "2.5") BB or fold."
        }

        public var positionTip: String {
            if table == .headsUp {
                return seat == .button
                    ? "Heads-up, the button posts the small blind and acts first preflop, but last after the flop. Open wider with only one opponent."
                    : "Heads-up, you close the action from the big blind. Your posted blind gives you a better price, but you act first after the flop."
            }
            switch seat {
            case .utg:
                return table == .sixMax
                    ? "UTG is the lojack at a six-handed table. Five players remain behind you, so start tighter than the later seats."
                    : "Eight players remain behind UTG at a nine-handed table. Be selective: a stronger hand can still wake up behind you."
            case .hijack: return "Four seats remain behind you. Stay selective and remember that the cutoff and button can have position on you after the flop."
            case .cutoff: return "Only the button and blinds remain behind you. Widen your opens, but respect the button’s positional advantage."
            case .button: return "You act last after the flop. Use that advantage to open wider and play more hands in position."
            case .smallBlind: return "You act first after the flop. Open a little larger, and be selective when continuing against a raise out of position."
            case .bigBlind: return "You close the action against this open. The blind you already posted improves your price, but you usually play out of position."
            }
        }

        /// All amounts are BB. Blinds posted by folded players remain in the pot.
        public func state(for hand: HandClass, style: PlayerStyle = .unknown) -> GameState {
            let committed: Double = position == .bigBlind ? 1 : (position == .smallBlind || table == .headsUp ? 0.5 : 0)
            let opponents: [Opponent]
            let pot: Double
            let toCall: Double
            if let opener {
                opponents = [Opponent(profile: PlayerProfile(style: style), position: opener, preflopAction: .raised,
                                      stack: 97.5, committed: 2.5)]
                pot = table == .headsUp ? 3.5 : 4 // 2.5 BB open + both posted blinds
                toCall = 2.5 - committed
            } else {
                let blinds: [Position] = position == .smallBlind || table == .headsUp ? [.bigBlind] : [.smallBlind, .bigBlind]
                opponents = blinds.map {
                    Opponent(profile: PlayerProfile(style: style), position: $0, stack: $0 == .bigBlind ? 99 : 99.5,
                             committed: $0 == .bigBlind ? 1 : 0.5)
                }
                pot = 1.5
                toCall = 1 - committed
            }
            return GameState(hero: hand.combos[0], heroPosition: position, opponents: opponents,
                             pot: pot, toCall: toCall, heroCommitted: committed, heroStack: 100 - committed,
                             bigBlind: 1, tableSize: table.rawValue)
        }
    }

    public enum Play: String, CaseIterable, Sendable {
        case raise = "Raise", call = "Call", fold = "Fold"
    }

    public struct Entry: Sendable, Identifiable {
        public let hand: HandClass
        public let play: Play
        /// Total raise-to or incremental call, in BB; nil when folding.
        public let amount: Double?
        public let reasons: [String]
        public var id: HandClass { hand }
    }

    /// Seeded Monte Carlo, with no nested parallelism: stable charts and bounded background work.
    public static let equityOptions = EquityOptions(maxExactTrials: 0, iterations: 10_000, seed: 0xC0AC4, parallel: false)

    /// Plays against opponents of `style`; `.unknown` is the baseline every shift is measured from.
    public static func entries(for configuration: Configuration, style: PlayerStyle = .unknown) throws -> [Entry] {
        try HandClass.all.map { hand in
            try Task.checkCancellation()
            if configuration.scenario == .openRaise && style == .unknown {
                let cutoff = configuration.position.openRaiseCutoff(headsUpButton: configuration.table == .headsUp)
                let raises = hand.preflopPlayability <= cutoff
                return Entry(hand: hand, play: raises ? .raise : .fold,
                             amount: raises ? (configuration.position == .smallBlind ? 3 : 2.5) : nil,
                             reasons: [raises ? "\(hand) is in your opening range from \(configuration.position.phrase)."
                                       : "\(hand) is outside your opening range from \(configuration.position.phrase)."])
            }
            // Opening decisions don't use equity, so one sample is enough there.
            return try entry(hand, state: configuration.state(for: hand, style: style),
                             usesEquity: configuration.scenario == .facingOpen)
        }
    }

    /// Plays for every hand in an actual preflop spot (its seat, action, sizes and stacks), with amounts in BB.
    /// `style` replaces every opponent's read; nil keeps the reads in `state`. A check is a `.call` of 0.
    public static func entries(at state: GameState, style: PlayerStyle? = nil) throws -> [Entry] {
        var spot = state
        spot.board = []
        spot.deadCards = []
        if let style {
            for index in spot.opponents.indices { spot.opponents[index].profile = PlayerProfile(style: style) }
        }
        let unraised = !spot.opponents.contains { $0.preflopAction == .raised || $0.preflopAction == .threeBet }
        // With nobody left to call a raise, even an unraised pot is decided by equity.
        let usesEquity = !unraised || (!spot.canRaise && spot.normalized.toCall > 0)
        return try HandClass.all.map { hand in
            try Task.checkCancellation()
            spot.hero = hand.combos[0]
            return try entry(hand, state: spot, usesEquity: usesEquity)
        }
    }

    private static func entry(_ hand: HandClass, state: GameState, usesEquity: Bool) throws -> Entry {
        let options = usesEquity ? equityOptions : EquityOptions(maxExactTrials: 0, iterations: 1, seed: 0xC0AC4, parallel: false)
        let advice = try Advisor.recommend(state, options: options)
        let toCall = state.normalized.toCall
        let play: Play
        switch advice.action {
        case .fold: play = .fold
        case .check, .call: play = .call
        case .bet, .raise: play = .raise
        case .allIn: play = advice.amount > toCall ? .raise : .call
        }
        let total = advice.raiseTo ?? state.normalized.heroCommitted + advice.amount
        let amount = play == .raise ? total : (play == .call ? advice.amount : nil)
        var reasons = advice.reasons
        if !usesEquity { reasons.removeAll { $0.hasPrefix("Equity ") } }
        if let note = advice.exploitativeNote { reasons.append(note) }
        return Entry(hand: hand, play: play, amount: amount.map { $0 / state.bigBlind }, reasons: reasons)
    }
}
