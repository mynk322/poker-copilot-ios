import Foundation
import PokerEngine

struct QuickSprint {
    struct Hand: Sendable {
        let drill: LeakDrillSpot
        let evaluation: TrainerEvaluation
    }

    struct Result {
        let hand: Hand
        let action: TrainerAction
        let isCorrect: Bool
        let evLost: Double
        let multiplier: Int
    }

    static let handCount = 5
    static let timeLimit: Duration = .seconds(60)

    let id = UUID()
    let hands: [Hand]
    private let deadline: ContinuousClock.Instant
    private(set) var results: [Result] = []
    private(set) var index = 0
    private(set) var timedOut = false
    private(set) var points = 0
    private(set) var bestRun = 0
    private var run = 0

    init(hands: [Hand], start: ContinuousClock.Instant) {
        self.hands = hands
        deadline = start.advanced(by: Self.timeLimit)
    }

    var isComplete: Bool { results.count == Self.handCount }
    var showsSummary: Bool { timedOut || index == hands.count }
    var feedback: Result? { results.indices.contains(index) ? results[index] : nil }
    var correct: Int { results.filter(\.isCorrect).count }
    var totalEVLost: Double { results.reduce(0) { $0 + $1.evLost } }

    func remainingSeconds(at now: ContinuousClock.Instant) -> Int {
        let remaining = now.duration(to: deadline).components
        return max(0, Int(remaining.seconds) + (remaining.attoseconds > 0 ? 1 : 0))
    }

    mutating func expire(at now: ContinuousClock.Instant) {
        if !isComplete && now >= deadline { timedOut = true }
    }

    mutating func answer(_ action: TrainerAction, handIndex: Int, at now: ContinuousClock.Instant) {
        expire(at: now)
        guard !showsSummary, handIndex == index, results.count == index else { return }
        let hand = hands[index]
        let evaluation = hand.evaluation
        guard evaluation.values.contains(where: { $0.action == action }) else { return }
        let isCorrect = evaluation.accepts(action)
        run = isCorrect ? run + 1 : 0
        bestRun = max(bestRun, run)
        let multiplier = min(run, 3)
        points += multiplier * 100
        results.append(Result(hand: hand, action: action, isCorrect: isCorrect,
                              evLost: evaluation.value(for: evaluation.best) - evaluation.value(for: action),
                              multiplier: multiplier))
    }

    mutating func advance() {
        guard !showsSummary, feedback != nil else { return }
        index += 1
    }

    static func prepare(day: String) throws -> [Hand] {
        try TrainerSpot.daily(day).map { spot in
            try Task.checkCancellation()
            let drill = LeakDrillSpot(id: "sprint:\(spot.title)", category: spot.street, reason: "", spot: spot,
                                     originalAction: nil, advisedAction: nil, sourceTags: [])
            return Hand(drill: drill, evaluation: try drill.evaluate())
        }
    }

    enum PreparationError: Error { case notEnoughTargetedHands }

    static func prepareTargeted(leak: SessionLeak) throws -> [Hand] {
        var prepared: [Hand] = []
        func append(_ drill: LeakDrillSpot) throws {
            try Task.checkCancellation()
            guard drill.spot.state.isDrillDecision,
                  !prepared.contains(where: { $0.drill.spot.state == drill.spot.state }),
                  let evaluation = try? drill.evaluate() else { return }
            prepared.append(Hand(drill: drill, evaluation: evaluation))
        }

        for hand in leak.hands {
            try Task.checkCancellation()
            guard hand.table.street == leak.street, hand.table.heroPosition == leak.heroPosition,
                  hand.advice?.action == leak.advisedAction,
                  let drill = LeakDrillSpot.saved(hand, category: leak.spotSummary, reason: leak.detail) else { continue }
            try append(drill)
            if prepared.count == handCount { return prepared }
        }
        guard let original = LeakDrillSpot.saved(leak.representativeHand, category: leak.spotSummary, reason: leak.detail) else {
            throw PreparationError.notEnoughTargetedHands
        }
        let base = original.spot.state
        for step in 1...handCount * 3 {
            var state = base
            state.pot += max(base.bigBlind, base.pot / 8) * Double(step)
            let id = "\(leak.id):\(original.id):pot-\(step)"
            try append(LeakDrillSpot(id: id, category: leak.spotSummary, reason: leak.detail,
                                     spot: TrainerSpot(title: "Same spot, different pot", state: state,
                                                       seed: LeakDrillSpot.seed(for: id)),
                                     originalAction: nil, advisedAction: nil, sourceTags: []))
            if prepared.count == handCount { return prepared }
        }
        throw PreparationError.notEnoughTargetedHands
    }
}

struct RangeQuiz {
    typealias Chart = PreflopChart

    struct Answer {
        let entry: Chart.Entry
        let chosen: Chart.Play
        var isCorrect: Bool { chosen == entry.play }
    }

    static let handCount = 5
    let configuration: Chart.Configuration
    let questions: [Chart.Entry]
    private(set) var index = 0
    private(set) var answers: [Answer] = []

    init(configuration: Chart.Configuration, entries: [Chart.Entry]) {
        self.configuration = configuration
        let shuffled = entries.shuffled()
        let picks = Chart.Play.allCases.compactMap { play in shuffled.first { $0.play == play } }
        let chosen = Set(picks.map(\.hand))
        questions = Array((picks + shuffled.filter { !chosen.contains($0.hand) }).prefix(Self.handCount)).shuffled()
    }

    var actions: [Chart.Play] { configuration.scenario == .openRaise ? [.fold, .raise] : [.fold, .call, .raise] }
    var question: Chart.Entry? { questions.indices.contains(index) ? questions[index] : nil }
    var feedback: Answer? { answers.indices.contains(index) ? answers[index] : nil }
    var correct: Int { answers.filter(\.isCorrect).count }

    mutating func answer(_ play: Chart.Play, handIndex: Int) -> Answer? {
        guard let question, handIndex == index, feedback == nil, actions.contains(play) else { return nil }
        let answer = Answer(entry: question, chosen: play)
        answers.append(answer)
        return answer
    }

    mutating func advance() {
        guard feedback != nil else { return }
        index += 1
    }
}
