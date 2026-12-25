import Foundation

public enum RunoutImpact: Sendable, Equatable {
    case best, favorable, neutral, scare
}

public struct RunoutCard: Sendable, Equatable {
    public let card: Card
    public let equity: Double
    public let delta: Double
    public let isOut: Bool
    public let isCleanOut: Bool
    public let impact: RunoutImpact
    /// No opponent assignment could be evaluated with this card. Equity and delta are neutral placeholders.
    public let isBlocked: Bool
}

public struct RunoutAnalysis: Sendable, Equatable {
    public let street: Street
    public let baseEquity: Double
    public let unseenCount: Int
    public let cleanOuts: [RunoutCard]
    public let dirtyOuts: [RunoutCard]
    public let bestRunouts: [RunoutCard]
    public let scareRunouts: [RunoutCard]
    public let allRunouts: [RunoutCard]
    public let cleanTurnHitProbability: Double
    public let cleanByRiverHitProbability: Double
    public let totalTurnHitProbability: Double
    public let totalByRiverHitProbability: Double
}

public enum RunoutAnalyzer {
    public static func analyze(
        _ state: GameState, opponentRanges: [HandRange]? = nil, baseEquity: Double? = nil
    ) throws -> RunoutAnalysis {
        try Task.checkCancellation()
        guard let street = state.street, street == .flop || street == .turn else { throw EquityError.invalidBoard }
        let known = state.hero.cards + state.board + state.deadCards
        let knownSet = Set(known)
        guard knownSet.count == known.count else { throw EquityError.duplicateCards }
        let unseen = Card.all.filter { !knownSet.contains($0) }
        let ranges = opponentRanges ?? state.opponents.map { Advisor.estimatedRange(for: $0, state: state) }
        guard !ranges.isEmpty else { throw EquityError.noOpponents }
        guard unseen.count >= 2 * ranges.count + 5 - state.board.count else { throw EquityError.emptyRange(opponent: 0) }
        let baseline = try baseEquity ?? EquityCalculator.equity(
            hero: state.hero, board: state.board, opponents: ranges, dead: state.deadCards,
            options: ranges.count == 1 ? .default : .interactive
        ).equity
        let outs = Set(HandAnalysis(hero: state.hero, board: state.board, dead: state.deadCards).outs)
        let options = EquityOptions(maxExactTrials: 80_000, iterations: 2_500, seed: 0x5EED, parallel: false)
        let evaluations: [Result<RunoutCard, Error>] = withUnsafeCurrentTask { task in
            EquityCalculator.parallelCounts(count: unseen.count) { index in
                let card = unseen[index]
                return Result {
                    do {
                        let equity = try EquityCalculator.equity(
                            hero: state.hero, board: state.board + [card], opponents: ranges,
                            dead: state.deadCards, options: options, isCancelled: { task?.isCancelled ?? false }
                        ).equity
                        let delta = equity - baseline
                        let isOut = outs.contains(card)
                        let isClean = isOut && (delta >= 0.05 || (equity >= 0.65 && delta >= 0))
                        let impact: RunoutImpact
                        if delta <= -0.04 || (baseline >= 0.50 && equity < 0.50) { impact = .scare }
                        else if delta >= 0.08 { impact = .best }
                        else if delta >= 0.025 { impact = .favorable }
                        else { impact = .neutral }
                        return RunoutCard(card: card, equity: equity, delta: delta,
                                          isOut: isOut, isCleanOut: isClean, impact: impact, isBlocked: false)
                    } catch EquityError.emptyRange {
                        return RunoutCard(card: card, equity: baseline, delta: 0,
                                          isOut: false, isCleanOut: false, impact: .neutral, isBlocked: true)
                    }
                }
            }
        }
        try Task.checkCancellation()
        let runouts = try evaluations.map { try $0.get() }
        guard runouts.contains(where: { !$0.isBlocked }) else { throw EquityError.emptyRange(opponent: 0) }
        let rankedOuts = runouts.filter(\.isOut).sorted {
            $0.equity == $1.equity ? $0.card > $1.card : $0.equity > $1.equity
        }
        let clean = rankedOuts.filter(\.isCleanOut)
        let dirty = rankedOuts.filter { !$0.isCleanOut }

        func nextCard(_ count: Int) -> Double { Double(count) / Double(unseen.count) }
        // Hit rates draw from the unseen deck and use the outs on the current board.
        func byRiver(_ count: Int) -> Double {
            guard street == .flop else { return nextCard(count) }
            let misses = unseen.count - count
            return 1 - Double(misses) * Double(max(0, misses - 1)) / (Double(unseen.count) * Double(unseen.count - 1))
        }

        return RunoutAnalysis(
            street: street, baseEquity: baseline, unseenCount: unseen.count, cleanOuts: clean, dirtyOuts: dirty,
            bestRunouts: runouts.filter { $0.delta > 0 }.sorted {
                $0.delta == $1.delta ? $0.card > $1.card : $0.delta > $1.delta
            },
            scareRunouts: runouts.filter { $0.impact == .scare }.sorted {
                $0.delta == $1.delta ? $0.card > $1.card : $0.delta < $1.delta
            },
            allRunouts: runouts, cleanTurnHitProbability: nextCard(clean.count),
            cleanByRiverHitProbability: byRiver(clean.count), totalTurnHitProbability: nextCard(rankedOuts.count),
            totalByRiverHitProbability: byRiver(rankedOuts.count)
        )
    }

    public static func analyzeAsync(
        _ state: GameState, opponentRanges: [HandRange]? = nil, baseEquity: Double? = nil
    ) async throws -> RunoutAnalysis {
        let worker = Task.detached(priority: .userInitiated) {
            try analyze(state, opponentRanges: opponentRanges, baseEquity: baseEquity)
        }
        return try await withTaskCancellationHandler {
            let result = try await worker.value
            try Task.checkCancellation()
            return result
        } onCancel: { worker.cancel() }
    }
}
