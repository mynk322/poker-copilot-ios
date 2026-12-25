import Combine
import Foundation
import PokerEngine

struct LeakDrillSpot: Identifiable, Sendable {
    let id: String
    let category: String
    let reason: String
    let spot: TrainerSpot
    let originalAction: ReviewAction?
    let advisedAction: ReviewAction?
    let sourceTags: [String]

    var isStarter: Bool { id.hasPrefix("starter:") }
    private var state: GameState { spot.state }
    private var callCost: Double { min(state.toCall, state.heroStack) }
    var potLabel: String { bigBlinds(state.pot) }
    var stackLabel: String { bigBlinds(state.heroStack) }
    var toCallLabel: String { callCost == 0 ? "No bet to call" : "\(bigBlinds(callCost)) to call" }
    var raiseToLabel: String { state.canRaise ? bigBlinds(spot.raiseTo) : "Unavailable" }

    func title(for action: TrainerAction) -> String {
        switch action {
        case .call where callCost == 0: "Check"
        case .raise where state.currentBet == 0: "Bet"
        default: action.title
        }
    }

    func isAvailable(_ action: TrainerAction) -> Bool {
        switch action {
        case .fold: callCost > 0
        case .call: true
        case .raise: state.canRaise
        }
    }

    func evaluate() throws -> TrainerEvaluation {
        let options = EquityOptions(maxExactTrials: 50_000, iterations: 12_000, seed: spot.seed, parallel: false)
        let advice = try Advisor.recommend(state, options: options)
        let equity = advice.equity.equity
        let unmatched = state.opponents.count == 1 ? state.toCall - callCost : 0
        let pot = max(0, state.pot - unmatched) / state.bigBlind
        var values = [
            TrainerEV(action: .call, value: equity * pot - (1 - equity) * callCost / state.bigBlind)
        ]
        if isAvailable(.fold) { values.insert(TrainerEV(action: .fold, value: 0), at: 0) }
        var foldEquity: Double?
        if isAvailable(.raise) {
            let raise = FoldEquity.spot(state, raiseTo: spot.raiseTo)
            var called = equity
            do {
                called = try FoldEquity.equityWhenCalled(state, spot: raise, ranges: advice.opponentRanges, equity: equity, options: options)
            } catch is EquityError {}
            values.append(TrainerEV(action: .raise, value: raise.ev(equityWhenCalled: called) / state.bigBlind))
            if !state.board.isEmpty { foldEquity = raise.foldEquity }
        }
        guard equity.isFinite, values.allSatisfy({ $0.value.isFinite }) else { throw AdvisorError.invalidAmounts }
        let best = values.max(by: { $0.value < $1.value })!.action
        let share = equity.formatted(.percent.precision(.fractionLength(0)))
        let explanation: String
        switch best {
        case .fold: explanation = "Your estimated \(share) equity is too low for the price of continuing. Folding avoids investing more."
        case .call where callCost == 0: explanation = "Checking realizes your estimated \(share) equity without putting in more chips."
        case .call: explanation = "At \(share) estimated equity, calling gives you a better return than the other available choices."
        case .raise where (foldEquity ?? 0) > 0: explanation = "With \(share) estimated equity and about a \((foldEquity ?? 0).formatted(.percent.precision(.fractionLength(0)))) chance they fold, putting in more at this size has the highest estimated return."
        case .raise: explanation = "With \(share) estimated equity, putting in more at this size has the highest estimated return if called."
        }
        return TrainerEvaluation(values: values, equity: equity, hand: advice.hand.summary, explanation: explanation,
                                 foldEquity: foldEquity)
    }

    private func bigBlinds(_ chips: Double) -> String { "\(TrainerSpot.bb(chips / state.bigBlind)) BB" }

    static func saved(_ hand: SavedHand, category: String, reason: String) -> Self? {
        guard let state = hand.table.engineState, state.isDrillDecision else { return nil }
        let id = "saved:\(hand.id.uuidString)"
        return Self(id: id, category: category, reason: reason,
                    spot: TrainerSpot(title: "Replay your \(hand.table.street.title.lowercased()) decision",
                                      state: state, seed: seed(for: id)),
                    originalAction: hand.actualAction, advisedAction: hand.advice?.action, sourceTags: hand.tags)
    }

    static func seed(for id: String) -> UInt64 {
        id.utf8.reduce(UInt64(14695981039346656037)) { ($0 ^ UInt64($1)) &* 1099511628211 }
    }
}

struct SessionLeak: Identifiable, Sendable {
    let id: String
    let title: String
    let spotSummary: String
    let detail: String
    let handCount: Int
    let estimatedEVSavedBB: Double
    let street: Street
    let heroPosition: String
    let advisedAction: ReviewAction
    let representativeHand: SavedHand
    let hands: [SavedHand]
}

struct PostSessionLeakAnalysis: Sendable {
    let reviewedCount: Int
    let matchedCount: Int
    let riverAccuracyPercent: Int?
    let leaks: [SessionLeak]
    var totalEstimatedEVSavedBB: Double { leaks.reduce(0) { $0 + $1.estimatedEVSavedBB } }

    private struct Bucket: Hashable {
        let street: Street
        let heroPosition: String
        let action: ReviewAction

        var id: String { "session-leak:\(street.rawValue):\(heroPosition):\(action.rawValue)" }
        var spotSummary: String { "\(street.title) · \(heroPosition) · River advised \(action.title.lowercased())" }
    }

    static func analyze(_ hands: [SavedHand]) -> Self {
        var reviewed = 0
        var matched = 0
        var buckets: [Bucket: [(hand: SavedHand, loss: Double)]] = [:]
        for hand in hands {
            if Task.isCancelled { break }
            guard let advice = hand.advice, let actual = hand.actualAction else { continue }
            reviewed += 1
            if actual == advice.action {
                matched += 1
                continue
            }
            let bucket = Bucket(street: hand.table.street, heroPosition: hand.table.heroPosition, action: advice.action)
            guard let drill = LeakDrillSpot.saved(hand, category: bucket.spotSummary, reason: ""),
                  let evaluation = try? drill.evaluate() else { continue }
            let state = drill.spot.state
            let action: TrainerAction
            switch actual {
            case .fold: action = .fold
            case .check, .call: action = .call
            case .bet, .raise: action = .raise
            case .allIn: action = state.heroStack <= state.toCall ? .call : .raise
            }
            let availableAction: TrainerAction = drill.isAvailable(action) ? action : .call
            let loss = max(0, evaluation.value(for: evaluation.best) - evaluation.value(for: availableAction))
            buckets[bucket, default: []].append((hand, loss))
        }
        let ranked = buckets.compactMap { bucket, entries -> SessionLeak? in
            let sorted = entries.sorted {
                if $0.loss != $1.loss { return $0.loss > $1.loss }
                return $0.hand.id.uuidString < $1.hand.id.uuidString
            }
            guard let representative = sorted.first?.hand else { return nil }
            return SessionLeak(id: bucket.id, title: "\(bucket.street.title) \(bucket.action.title.lowercased()) decisions",
                               spotSummary: bucket.spotSummary,
                               detail: "\(entries.count) reviewed hand\(entries.count == 1 ? "" : "s") differed from River’s advice.",
                               handCount: entries.count, estimatedEVSavedBB: sorted.reduce(0) { $0 + $1.loss },
                               street: bucket.street, heroPosition: bucket.heroPosition, advisedAction: bucket.action,
                               representativeHand: representative, hands: sorted.map(\.hand))
        }.sorted {
            if $0.estimatedEVSavedBB != $1.estimatedEVSavedBB { return $0.estimatedEVSavedBB > $1.estimatedEVSavedBB }
            if $0.handCount != $1.handCount { return $0.handCount > $1.handCount }
            return $0.id < $1.id
        }
        return Self(reviewedCount: reviewed, matchedCount: matched,
                    riverAccuracyPercent: reviewed == 0 ? nil : Int((100 * Double(matched) / Double(reviewed)).rounded()),
                    leaks: Array(ranked.prefix(3)))
    }
}

struct LeakDrillDeck {
    let spots: [LeakDrillSpot]
    var isStarter: Bool { spots.first?.isStarter == true }
    var topFocus: String { isStarter ? "Start with five common leak spots" : spots.first?.category ?? "" }

    static func build(from hands: [SavedHand]) -> LeakDrillDeck {
        let ranked = hands.compactMap { hand -> (hand: SavedHand, priority: Int)? in
            let tagged = hand.tags.contains { HandTags.key($0) == HandTags.key("Mistake") }
            let differs = hand.actualAction.map { actual in hand.advice.map { actual != $0.action } ?? false } ?? false
            guard tagged || differs else { return nil }
            return (hand, tagged ? (differs ? 0 : 1) : 2)
        }.sorted {
            if $0.priority != $1.priority { return $0.priority < $1.priority }
            if $0.hand.date != $1.hand.date { return $0.hand.date > $1.hand.date }
            return $0.hand.id.uuidString < $1.hand.id.uuidString
        }

        let spots = Array(ranked.lazy.compactMap { item -> LeakDrillSpot? in
            let hand = item.hand
            let focus = item.priority == 2 ? "Action differed" : "Tagged mistake"
            return LeakDrillSpot.saved(hand, category: "\(hand.table.street.title) · \(hand.table.heroPosition) · \(focus)",
                                 reason: item.priority == 0 ? "Tagged Mistake, and your recorded action differed from the saved advice."
                                     : item.priority == 1 ? "You tagged this hand Mistake."
                                     : "Your recorded action differed from the saved advice.")
        }.prefix(5))
        return LeakDrillDeck(spots: spots.isEmpty ? starterSpots : spots)
    }

    private static let starterSpots: [LeakDrillSpot] = [
        starter("loose-defend", "Choose what to defend", "Loose preflop calls", "7s2d", "", pot: 5.5, bet: 4, style: .rock),
        starter("weak-pair", "A pair under pressure", "Overcalling with one pair", "Qs9d", "Kh9c2s", pot: 24, bet: 10, style: .rock),
        starter("draw-price", "Price out the draw", "Mispricing draws", "AsJs", "Ks7s2d4h", pot: 24, bet: 4, style: .tightAggressive),
        starter("river-catch", "Catch it or let it go?", "River bluff-catching", "AhJd", "Ac9s7h4c2d", pot: 40, bet: 8, style: .maniac),
        starter("missed-value", "Get paid with your best", "Missed river value", "AsKs", "QsJsTs2d3c", pot: 40, bet: 15, style: .callingStation)
    ]

    private static func starter(_ key: String, _ title: String, _ category: String, _ hole: String, _ board: String,
                                pot: Double, bet: Double, style: PokerEngine.PlayerStyle) -> LeakDrillSpot {
        let preflop = board.isEmpty
        let posted: Double = preflop ? 1 : 0
        let villain = Opponent(profile: PlayerProfile(style: style), position: preflop ? .button : .bigBlind,
                               preflopAction: preflop ? .raised : .called, streetAction: preflop ? .none : .bet,
                               stack: 100, committed: bet)
        let id = "starter:\(key)"
        let state = GameState(hero: HoleCards(hole)!, board: PokerEngine.Card.parseList(board)!,
                              heroPosition: preflop ? .bigBlind : .button, opponents: [villain], pot: pot,
                              toCall: bet - posted, heroCommitted: posted, heroStack: 100, bigBlind: 1, tableSize: 6)
        return LeakDrillSpot(id: id, category: category, reason: "A common decision from the Starter Leak Pack.",
                             spot: TrainerSpot(title: title, state: state, seed: LeakDrillSpot.seed(for: id)),
                             originalAction: nil, advisedAction: nil, sourceTags: [])
    }

}

extension GameState {
    var isDrillDecision: Bool {
        let known = hero.cards + board + deadCards
        let amounts = [pot, toCall, heroStack, heroCommitted, bigBlind, smallBlind, currentBet] +
            opponents.flatMap { opponent -> [Double] in [opponent.committed, opponent.stack ?? 0] }
        return street != nil && !opponents.isEmpty && Set(known).count == known.count &&
            bigBlind > 0 && heroStack > 0 && pot > 0 &&
            amounts.allSatisfy { $0.isFinite && $0 >= 0 && ($0 / bigBlind).isFinite } &&
            (toCall > 0 || canRaise)
    }
}

struct LeakSpotProgress: Codable {
    var attempts = 0
    var correct = 0
    var streak = 0
    var lastAction: TrainerAction?
    var isMastered: Bool { streak >= 2 || correct >= 2 }

    mutating func record(action: TrainerAction, isCorrect: Bool) {
        attempts += 1
        if isCorrect { correct += 1 }
        streak = isCorrect ? streak + 1 : 0
        lastAction = action
    }
}

private struct PlaybookPracticeArchive: Codable {
    var progress: [String: LeakSpotProgress] = [:]
    var days: Set<String> = []
    var completedSprints: Set<UUID> = []
    var patchedLeakIDs: Set<String> = []

    init() {}

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        progress = try values.decode([String: LeakSpotProgress].self, forKey: .progress)
        days = try values.decode(Set<String>.self, forKey: .days)
        completedSprints = try values.decode(Set<UUID>.self, forKey: .completedSprints)
        patchedLeakIDs = try values.decodeIfPresent(Set<String>.self, forKey: .patchedLeakIDs) ?? []
    }
}

@MainActor
final class LeakDrillStore: ObservableObject {
    @Published private(set) var progress: [String: LeakSpotProgress]
    @Published private(set) var studyDays: Set<String>
    @Published private var practice: PlaybookPracticeArchive
    private let defaults: UserDefaults
    private let calendar: Calendar
    private static let key = "river.leak-drills.v1"
    private static let studyDaysKey = "river.leak-drill-study-days.v1"
    private static let practiceKey = "river.playbook-practice.v1"

    init(defaults: UserDefaults = .standard, calendar: Calendar = .autoupdatingCurrent) {
        self.defaults = defaults
        self.calendar = calendar
        progress = defaults.data(forKey: Self.key)
            .flatMap { try? JSONDecoder().decode([String: LeakSpotProgress].self, from: $0) } ?? [:]
        studyDays = Set(defaults.stringArray(forKey: Self.studyDaysKey) ?? [])
        practice = defaults.data(forKey: Self.practiceKey)
            .flatMap { try? JSONDecoder().decode(PlaybookPracticeArchive.self, from: $0) } ?? .init()
    }

    var practiceDays: Set<String> { practice.days }
    var allStudyDays: Set<String> { studyDays.union(practiceDays) }
    var practiceTotal: Int { practice.progress.count }
    var practiceMastered: Int { practice.progress.values.filter(\.isMastered).count }

    var accuracy: String {
        let records = Array(progress.values) + Array(practice.progress.values)
        let attempts = records.reduce(0) { $0 + $1.attempts }
        guard attempts > 0 else { return "—" }
        let correct = records.reduce(0) { $0 + $1.correct }
        return (Double(correct) / Double(attempts)).formatted(.percent.precision(.fractionLength(0)))
    }

    func recordSprint(_ sprint: QuickSprint, now: Date = Date()) {
        guard sprint.isComplete, !practice.completedSprints.contains(sprint.id) else { return }
        var updated = practice
        updated.completedSprints.insert(sprint.id)
        for result in sprint.results {
            updated.progress[result.hand.drill.id, default: .init()].record(action: result.action, isCorrect: result.isCorrect)
        }
        savePractice(updated, now: now)
    }

    func isLeakPatched(_ leakID: String) -> Bool { practice.patchedLeakIDs.contains(leakID) }

    func markLeakPatched(_ leakID: String) {
        var updated = practice
        guard updated.patchedLeakIDs.insert(leakID).inserted else { return }
        savePractice(updated)
    }

    func recordRangeAnswer(_ answer: RangeQuiz.Answer, configuration: PreflopChart.Configuration, now: Date = Date()) {
        let spotID = "range:\(configuration.table.rawValue):\(configuration.seat.rawValue):\(configuration.scenario.rawValue):\(answer.entry.hand)"
        var updated = practice
        let action: TrainerAction = answer.chosen == .fold ? .fold : answer.chosen == .call ? .call : .raise
        updated.progress[spotID, default: .init()].record(action: action, isCorrect: answer.isCorrect)
        savePractice(updated, now: now)
    }

    private func savePractice(_ updated: PlaybookPracticeArchive, now: Date) {
        var updated = updated
        updated.days.insert(DailyTrainerStore.dayKey(now, calendar: calendar))
        savePractice(updated)
    }

    private func savePractice(_ updated: PlaybookPracticeArchive) {
        guard let data = try? JSONEncoder().encode(updated) else { return }
        defaults.set(data, forKey: Self.practiceKey)
        practice = updated
    }

    func recordAnswer(spotID: String, action: TrainerAction, evaluation: TrainerEvaluation, now: Date = Date()) {
        guard evaluation.values.contains(where: { $0.action == action }) else { return }
        progress[spotID, default: .init()].record(action: action, isCorrect: evaluation.accepts(action))
        if let data = try? JSONEncoder().encode(progress) { defaults.set(data, forKey: Self.key) }
        let today = DailyTrainerStore.dayKey(now, calendar: calendar)
        if !studyDays.contains(today) {
            studyDays.insert(today)
            defaults.set(Array(studyDays), forKey: Self.studyDaysKey)
        }
    }

    func masteredCount(for spots: [LeakDrillSpot]) -> Int { spots.filter { isMastered($0.id) }.count }
    func isMastered(_ spotID: String) -> Bool { progress[spotID]?.isMastered == true }
}
