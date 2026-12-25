import Foundation
import Combine
import PokerEngine

enum TrainerAction: String, Codable, CaseIterable, Identifiable, Sendable {
    case fold, call, raise
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

struct TrainerEV: Codable, Sendable {
    let action: TrainerAction
    let value: Double
}

struct TrainerEvaluation: Codable, Sendable {
    let values: [TrainerEV]
    let equity: Double
    let hand: String
    let explanation: String
    /// Chance every opponent folds to the raise; nil preflop or when no raise is offered.
    var foldEquity: Double? = nil
    var best: TrainerAction { values.max(by: { $0.value < $1.value })!.action }
    func value(for action: TrainerAction) -> Double { values.first { $0.action == action }!.value }
    // Near-equal estimates are not meaningful mistakes in a sampled equity model.
    func accepts(_ action: TrainerAction) -> Bool { value(for: best) - value(for: action) <= 0.1 }
}

struct TrainerAnswer: Codable {
    let action: TrainerAction
    let evaluation: TrainerEvaluation
    var isCorrect: Bool { evaluation.accepts(action) }
}

struct TrainerDay: Codable {
    let id: String
    var answers: [TrainerAnswer] = []
    var index = 0
    var isComplete: Bool { answers.count == 5 }
    var correct: Int { answers.filter(\.isCorrect).count }
}

/// Small, independent local archive. Daily decisions never touch the live Table or saved hands.
@MainActor
final class DailyTrainerStore: ObservableObject {
    @Published private(set) var days: [String: TrainerDay]
    @Published private(set) var dayID: String
    private let defaults: UserDefaults
    private let calendar: Calendar
    private static let key = "river.daily-trainer.v1"

    init(defaults: UserDefaults = .standard, now: Date = Date(), calendar: Calendar = .autoupdatingCurrent) {
        self.defaults = defaults
        self.calendar = calendar
        dayID = Self.dayKey(now, calendar: calendar)
        days = defaults.data(forKey: Self.key).flatMap { try? JSONDecoder().decode([String: TrainerDay].self, from: $0) } ?? [:]
    }

    var today: TrainerDay { days[dayID] ?? TrainerDay(id: dayID) }
    var spots: [TrainerSpot] { TrainerSpot.daily(dayID) }
    var completedDays: Int { days.values.filter(\.isComplete).count }
    var totalAnswers: Int { days.values.reduce(0) { $0 + $1.answers.count } }
    var totalCorrect: Int { days.values.reduce(0) { $0 + $1.correct } }
    var accuracy: String { totalAnswers == 0 ? "—" : "\(Int((Double(totalCorrect) / Double(totalAnswers) * 100).rounded()))%" }

    var streak: Int { streak(including: []) }

    func streak(including practiceDays: Set<String>) -> Int {
        guard var date = date(for: dayID) else { return 0 }
        func studied(_ key: String) -> Bool { days[key]?.isComplete == true || practiceDays.contains(key) }
        if !studied(dayID) {
            guard let yesterday = calendar.date(byAdding: .day, value: -1, to: date) else { return 0 }
            date = yesterday
        }
        var count = 0
        while studied(Self.dayKey(date, calendar: calendar)) {
            count += 1
            guard let previous = calendar.date(byAdding: .day, value: -1, to: date) else { break }
            date = previous
        }
        return count
    }

    func refresh(now: Date = Date()) { dayID = Self.dayKey(now, calendar: calendar) }

    func answer(_ action: TrainerAction, evaluation: TrainerEvaluation, day: String, index: Int, now: Date = Date()) {
        refresh(now: now)
        // Reject duplicate taps and work that finished after a midnight rollover.
        guard day == dayID, index == today.index, index == today.answers.count, index < 5 else { return }
        var record = today
        record.answers.append(TrainerAnswer(action: action, evaluation: evaluation))
        days[dayID] = record
        save()
    }

    func advance(now: Date = Date()) {
        refresh(now: now)
        var record = today
        guard record.index < record.answers.count, record.index < 5 else { return }
        record.index += 1
        days[dayID] = record
        save()
    }

    private func save() {
        if let data = try? JSONEncoder().encode(days) { defaults.set(data, forKey: Self.key) }
    }

    nonisolated static func dayKey(_ date: Date, calendar: Calendar) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    private func date(for key: String) -> Date? {
        let parts = key.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
}

struct TrainerSpot: Sendable {
    let title: String
    let state: GameState
    let seed: UInt64
    var street: String { [0: "Preflop", 3: "Flop", 4: "Turn", 5: "River"][state.board.count]! }
    var raiseTo: Double { min(state.maximumRaiseTo, max(state.minimumRaiseTo, state.currentBet * 2.5)) }
    var opponent: String { state.opponents[0].profile.style.displayName }

    /// This drill compares a deliberately transparent showdown model, not the advisor's strategy heuristic.
    /// EVs are net of chips invested from this decision onward; existing investments are sunk costs.
    func evaluate() throws -> TrainerEvaluation {
        let options = EquityOptions(maxExactTrials: 50_000, iterations: 12_000, seed: seed, parallel: false)
        let advice = try Advisor.recommend(state, options: options)
        let called = try FoldEquity.equityWhenCalled(state, spot: FoldEquity.spot(state, raiseTo: raiseTo), ranges: advice.opponentRanges,
                                                     equity: advice.equity.equity, options: options)
        return evaluation(equity: advice.equity.equity, hand: advice.hand.summary, equityWhenCalled: called)
    }

    func evaluation(equity: Double, hand: String, equityWhenCalled: Double? = nil) -> TrainerEvaluation {
        let s = state.normalized
        let raise = FoldEquity.spot(state, raiseTo: raiseTo)
        let callEV = equity * s.pot - (1 - equity) * s.toCall
        let raiseEV = raise.ev(equityWhenCalled: equityWhenCalled ?? equity)
        let values = [TrainerEV(action: .fold, value: 0), TrainerEV(action: .call, value: callEV), TrainerEV(action: .raise, value: raiseEV)]
        let best = values.max(by: { $0.value < $1.value })!.action
        let odds = Int((s.toCall / (s.pot + s.toCall) * 100).rounded())
        let share = Int((equity * 100).rounded())
        let reason: String
        switch best {
        case .fold: reason = "Calling needs about \(odds)% equity, but your estimated share is \(share)%. Folding keeps the chips you would otherwise lose."
        case .call: reason = "Your estimated \(share)% equity clears the \(odds)% needed to call. Putting in more with a raise earns less in this model, so take the better price."
        case .raise where raise.foldEquity > 0: reason = "Raising to \(Self.bb(raiseTo)) BB has the highest estimated return of these three choices, counting about a \(Int((raise.foldEquity * 100).rounded()))% chance they fold."
        case .raise: reason = "Your estimated \(share)% equity makes extra chips valuable when called. Raising to \(Self.bb(raiseTo)) BB has the highest estimated return of these three choices."
        }
        return TrainerEvaluation(values: values, equity: equity, hand: hand, explanation: reason,
                                 foldEquity: state.board.isEmpty ? nil : raise.foldEquity)
    }

    static func bb(_ value: Double) -> String { String(format: "%g", value) }

    static func daily(_ day: String) -> [TrainerSpot] {
        // Stable across launches and Swift's randomized Hasher, with new card/spot combinations each local day.
        let seed = day.utf8.reduce(UInt64(14695981039346656037)) { ($0 ^ UInt64($1)) &* 1099511628211 }
        let variants: [[(String, String, String, Double, Double, PokerEngine.PlayerStyle)]] = [
            [("Facing an open", "AsKd", "", 4.5, 3, .tightAggressive), ("A premium decision", "QsQh", "", 4.5, 3, .looseAggressive), ("Choose your battles", "7s2d", "", 5.5, 4, .rock)],
            [("One pair, one decision", "AsQd", "Qh8c2s", 16, 4, .looseAggressive), ("An overpair under pressure", "KsKh", "9d5c2s", 18, 6, .callingStation), ("No pair, no draw", "7s6d", "AhKc2s", 24, 12, .rock)],
            [("The price of a draw", "AsJs", "Ks7s2d", 20, 4, .tightAggressive), ("A draw with a price", "QsJs", "Ts9d2s", 24, 8, .looseAggressive), ("Protect your stack", "5s5h", "AcKd9s", 30, 20, .rock)],
            [("One card to come", "AsJs", "Ks7s2d4h", 24, 4, .tightAggressive), ("A set on the turn", "8s8h", "Kd8c2s3h", 30, 10, .callingStation), ("A thin turn decision", "QsJd", "Qh9c5sAh", 28, 12, .rock)],
            [("River value", "AsKs", "QsJsTs2d3c", 40, 15, .callingStation), ("The bluff catcher", "AhJd", "Ac9s7h4c2d", 40, 8, .maniac), ("Let the hand go", "6s5s", "AhKdQc9s2h", 40, 25, .rock)]
        ]
        return variants.enumerated().map { index, options in
            let v = options[Int((seed >> (index * 7)) % UInt64(options.count))]
            let shift = Int((seed >> (index * 5)) % 4)
            func cards(_ text: String) -> [PokerEngine.Card] {
                PokerEngine.Card.parseList(text)!.map { PokerEngine.Card($0.rank, Suit(rawValue: ($0.suit.rawValue + shift) % 4)!) }
            }
            let hero = cards(v.1)
            let board = cards(v.2)
            // Preflop: button opens, small blind folds, hero responds from the big blind.
            // Postflop: hero is on the button facing a big-blind lead.
            let villain = Opponent(profile: PlayerProfile(style: v.5), position: board.isEmpty ? .button : .bigBlind,
                                   preflopAction: board.isEmpty ? .raised : .called,
                                   streetAction: board.isEmpty ? .none : .bet, stack: 100, committed: v.4)
            return TrainerSpot(title: v.0, state: GameState(hero: HoleCards(hero[0], hero[1]), board: board,
                heroPosition: board.isEmpty ? .bigBlind : .button, opponents: [villain], pot: v.3,
                toCall: board.isEmpty ? v.4 - 1 : v.4, heroCommitted: board.isEmpty ? 1 : 0, heroStack: 100,
                bigBlind: 1, tableSize: 6), seed: seed &+ UInt64(index))
        }
    }
}
