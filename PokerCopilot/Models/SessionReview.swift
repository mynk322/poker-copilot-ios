import Foundation

enum ReviewAction: String, CaseIterable, Codable, Identifiable, Sendable {
    case fold, check, call, bet, raise, allIn
    var id: String { rawValue }
    var title: String { self == .allIn ? "All-in" : rawValue.capitalized }
    var hasAmount: Bool { self != .fold && self != .check }
}

struct HandAdvice: Codable, Equatable, Sendable {
    var action: ReviewAction
    /// A raise is a total (raise-to), other amounts are incremental.
    var amount: Double
    var reason: String

    func title(at table: TableState) -> String {
        action.title + (action.hasAmount ? "\(action == .raise ? " to" : "") \(table.money(amount))" : "")
    }
}

struct HomeGameLedger: Codable {
    struct Rebuy: Codable, Identifiable {
        let id: UUID
        let amount: Decimal
        let date: Date
    }

    let presetID: UUID
    var rebuys: [Rebuy] = []
    var endedAt: Date?
}

struct PokerSession: Codable, Identifiable {
    var id = UUID()
    var date = Date()
    var name = ""
    var stakes = "1 / 2 NLH"
    var currency = "USD"
    var buyIn: Decimal = 200
    var cashOut: Decimal = 200
    var handIDs: [UUID] = []
    var durationMinutes: Int? = nil
    var handsPlayed: Int? = nil
    var bigBlind: Decimal? = nil
    var homeGame: HomeGameLedger? = nil
    var isLive: Bool { homeGame != nil && homeGame?.endedAt == nil }
    var rebuysTotal: Decimal { homeGame?.rebuys.reduce(0) { $0 + $1.amount } ?? 0 }
    var totalBuyIn: Decimal { buyIn + rebuysTotal }
    var net: Decimal { cashOut - totalBuyIn }
    var settledNet: Decimal? { isLive ? nil : net }
    var settledDurationSeconds: TimeInterval? {
        if let homeGame {
            return homeGame.endedAt.map { elapsed(at: $0) }
        }
        return durationMinutes.map { Double($0) * 60 }
    }
    var netBigBlinds: Decimal? {
        guard let settledNet, let bigBlind, !bigBlind.isNaN, bigBlind > 0 else { return nil }
        return settledNet / bigBlind
    }
    var bbPerHour: Decimal? {
        guard let netBigBlinds, let seconds = settledDurationSeconds, seconds > 0 else { return nil }
        return netBigBlinds * 3_600 / Decimal(seconds)
    }

    func elapsed(at now: Date) -> TimeInterval { max(0, now.timeIntervalSince(date)) }

    static func elapsedLabel(seconds: TimeInterval) -> String {
        let seconds = Int(seconds.rounded(.down))
        let hours = seconds / 3_600
        let minutes = seconds / 60 % 60
        let remainder = seconds % 60
        if hours > 0 { return "\(hours)h \(minutes)m" }
        if minutes > 0 { return "\(minutes)m \(remainder)s" }
        return "\(remainder)s"
    }

    var durationLabel: String? {
        if homeGame != nil {
            return settledDurationSeconds.map(Self.elapsedLabel)
        }
        guard let durationMinutes, durationMinutes > 0 else { return nil }
        let hours = durationMinutes / 60
        let minutes = durationMinutes % 60
        if hours == 0 { return "\(minutes)m" }
        return minutes == 0 ? "\(hours)h" : "\(hours)h \(minutes)m"
    }
    var title: String { name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Cash game" : name }
    var isValid: Bool {
        !buyIn.isNaN && !cashOut.isNaN && buyIn > 0 && cashOut >= 0 &&
        (homeGame?.rebuys.allSatisfy { !$0.amount.isNaN && $0.amount > 0 } ?? true) &&
        totalBuyIn <= MoneyEntry.maximum && cashOut <= MoneyEntry.maximum &&
        (homeGame?.endedAt.map { $0 >= date } ?? true) && (!isLive || cashOut == 0) &&
        !stakes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        (durationMinutes.map { $0 > 0 } ?? true) &&
        (handsPlayed.map { $0 > 0 } ?? true) &&
        (bigBlind.map { !$0.isNaN && $0 > 0 && $0 <= MoneyEntry.maximum } ?? true)
    }
    func money(_ amount: Decimal, signed: Bool = false) -> String {
        (signed && amount > 0 ? "+" : "") + amount.formatted(.currency(code: currency))
    }
}

enum MoneyEntry {
    static let maximum: Decimal = 1_000_000_000
    private static let inputLocale = Locale(identifier: "en_US_POSIX")

    static func prefill(_ amount: Double) -> String {
        amount.formatted(.number.grouping(.never).precision(.fractionLength(0...2)).locale(inputLocale))
    }

    /// No grouping/exponents/partial parses. Accept decimal keyboards in dot/comma locales.
    static func parse(_ text: String) -> Decimal? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard value.range(of: #"^[0-9]+([.,][0-9]{1,2})?$"#, options: .regularExpression) != nil,
              let amount = Decimal(string: value.replacingOccurrences(of: ",", with: "."), locale: inputLocale),
              amount <= maximum else { return nil }
        return amount
    }
}

struct LeakTakeaway {
    var title: String
    var detail: String
    var reviewedCount: Int
    var differenceCount: Int

    static func summarize(_ hands: [SavedHand]) -> LeakTakeaway {
        let reviewed = hands.filter { $0.advice != nil && $0.actualAction != nil }
        let differences = reviewed.filter { $0.actualAction != $0.advice?.action }
        guard !reviewed.isEmpty else {
            return .init(title: "Turn a hand into a habit.", detail: "Link a hand and record your actual play to find your next study focus.", reviewedCount: 0, differenceCount: 0)
        }
        guard !differences.isEmpty else {
            return .init(title: "Your actions are in sync.", detail: "Your recorded actions match River’s suggestions. Revisit sizing and opponent reads next; matching advice does not guarantee a win.", reviewedCount: reviewed.count, differenceCount: 0)
        }
        // Deterministic ties: prioritize the most frequent action mismatch, then action order.
        let action = ReviewAction.allCases.max { lhs, rhs in
            differences.filter { $0.advice?.action == lhs }.count < differences.filter { $0.advice?.action == rhs }.count
        }!
        let focuses: [ReviewAction: (String, String)] = [
            .fold: ("Find the fold.", "You continued where River suggested folding. Review pot odds and the range you put your opponent on before paying off."),
            .check: ("Leave room to check.", "You chose a different action where River suggested checking. Review whether betting builds value or only folds out weaker hands."),
            .call: ("Give the call another look.", "You took a different line where River suggested calling. Compare your pot odds with the hands your opponent can have."),
            .bet: ("Look for missed value.", "River suggested betting in spots you played differently. Study which worse hands can call, and which draws need to pay."),
            .raise: ("Revisit your raise spots.", "River suggested raising in spots you played differently. Review value targets, fold equity, and raise sizing."),
            .allIn: ("Review stack commitment.", "River suggested an all-in in spots you played differently. Check effective stacks and pot commitment.")
        ]
        let focus = focuses[action]!
        return .init(title: focus.0, detail: focus.1, reviewedCount: reviewed.count, differenceCount: differences.count)
    }
}

extension SavedHand {
    /// Use the same inferred blinds/wagers as advice, without changing the saved inputs.
    var decisionSnapshot: SavedHand {
        guard let game = table.engineState else { return self }
        var hand = self
        hand.table.pot = game.pot
        hand.table.toCall = game.toCall
        return hand
    }

    var actualTitle: String {
        guard let action = actualAction else { return "Not recorded" }
        return action.title + (action.hasAmount ? actualAmount.map { "\(action == .raise ? " to" : "") \(table.money($0))" } ?? "" : "")
    }

    /// Public spot data only: no local session results, dates, IDs, names, or notes.
    var replayURL: URL? { spotURL() }

    var challengeURL: URL? {
        canChallenge ? decisionSnapshot.spotURL(challenge: true) : nil
    }

    var canChallenge: Bool {
        guard table.hasCompleteCards, !table.needsPot,
              let game = table.engineState, game.heroStack > 0, game.pot >= game.toCall else { return false }
        return Set(game.hero.cards + game.board).count == game.board.count + 2
    }

    /// The recorded play as challenge links encode it: bets and all-ins are raises, unless the all-in only calls.
    var sharedPlay: (action: ReviewAction, amount: Double?)? {
        guard let actualAction else { return nil }
        var action = actualAction == .bet || actualAction == .allIn ? ReviewAction.raise : actualAction
        var amount = actualAmount.flatMap { action.hasAmount && $0.isFinite && $0 >= 0 ? $0 : nil }
        if actualAction == .allIn, let game = table.engineState {
            let calls = game.heroStack <= game.toCall
            if calls { action = .call }
            // The recorded all-in may be the chips added or the street total.
            let total = game.heroCommitted + game.heroStack
            if let entered = amount, [game.heroStack, total].contains(where: { abs(entered - $0) < 1e-6 }) {
                amount = calls ? game.heroStack : total
            }
        }
        return (action, amount)
    }

    private func spotURL(challenge: Bool = false) -> URL? {
        guard table.hasCompleteCards, !table.needsPot else { return nil }
        struct SharedOpponent: Encodable {
            var style: String
            var stack: Double
            var isInHand: Bool
            var preflopAction: String?
            var streetAction: String?
            var committed: Double?
        }
        // Busted seats are not dealt in, so they must not take a position or a blind.
        let seats = table.participatingSeats
        let opponents = seats.dropFirst().map { seat in
            let player = table.players[seat - 1]
            let style: String
            switch player.style {
            case .unknown, .maniac: style = "Unknown"
            case .nit: style = "Tight"
            case .tag: style = "Regular"
            case .lag: style = "Aggressive"
            case .callingStation: style = "Recreational"
            }
            return SharedOpponent(style: style, stack: player.stack, isInHand: player.isInHand, preflopAction: player.preflopAction, streetAction: player.streetAction, committed: player.committed)
        }
        guard let data = try? JSONEncoder().encode(opponents), let json = String(data: data, encoding: .utf8) else { return nil }
        var components = URLComponents(string: "https://river.mynk322.in/")!
        components.queryItems = [
            .init(name: "spot", value: "1"),
            .init(name: "hero", value: table.hero.compactMap { $0?.id }.joined()),
            .init(name: "board", value: table.board.prefix(table.street.cardCount).compactMap { $0?.id }.joined()),
            .init(name: "pot", value: String(table.pot)), .init(name: "call", value: String(table.toCall)),
            .init(name: "stack", value: String(table.heroStack)), .init(name: "players", value: String(seats.count)),
            .init(name: "street", value: table.street.title.lowercased()),
            .init(name: "sb", value: String(table.smallBlind)), .init(name: "bb", value: String(table.bigBlind)),
            .init(name: "currency", value: table.currency), .init(name: "dealer", value: String(seats.firstIndex(of: table.effectiveDealerSeat) ?? 0)),
            .init(name: "aggressor", value: String(table.heroWasPreflopAggressor ?? false)),
            .init(name: "opponents", value: json)
        ]
        if let committed = table.heroCommitted { components.queryItems?.append(.init(name: "committed", value: String(committed))) }
        // The web app's default minimum raise can exceed the native one.
        if let game = table.engineState { components.queryItems?.append(.init(name: "minRaise", value: String(game.minimumRaiseTo))) }
        if challenge {
            components.queryItems?.append(.init(name: "challenge", value: "1"))
            if let play = sharedPlay {
                components.queryItems?.append(.init(name: "actual", value: play.action.rawValue))
                if let amount = play.amount {
                    components.queryItems?.append(.init(name: "actualAmt", value: String(amount)))
                }
            }
        }
        return components.url
    }
}
