import Foundation

/// The chips at stake in a postflop bet or raise, and how often it takes the pot without a showdown.
public struct RaiseSpot: Sendable, Equatable {
    /// Chips in the middle before hero acts.
    public let pot: Double
    /// Chips hero adds when called.
    public let cost: Double
    /// Chips the opponents add when they all call.
    public let opponentChips: Double
    /// Chance each opponent folds, in the order of `GameState.opponents`.
    public let foldProbabilities: [Double]

    /// Chance every opponent folds.
    public var foldEquity: Double { foldProbabilities.reduce(1, *) }

    /// Expected chips won from this decision on: the pot when everyone folds, otherwise a showdown.
    public func ev(equityWhenCalled equity: Double) -> Double {
        let called = equity * (pot + opponentChips) - (1 - equity) * cost
        return foldEquity * pot + (1 - foldEquity) * called
    }
}

/// A heuristic estimate of how often postflop bets and raises get folds. Preflop raises are always treated as called.
public enum FoldEquity {
    /// The raise size, as a share of the pot after calling, at which a player folds their usual share.
    static let referenceSizing = 0.75

    /// Chance one opponent folds to a bet or raise of `sizing` times the pot (after calling).
    /// Starts from the share of their range that gives up against a bet, then scales for size and street.
    public static func foldProbability(profile: PlayerProfile, street: Street, sizing: Double) -> Double {
        guard street != .preflop, sizing > 0 else { return 0 }
        let pressure = sizing.isFinite ? (sizing / (1 + sizing)) / (referenceSizing / (1 + referenceSizing)) : 0
        // Cards to come keep more hands in; on the river nothing is left to draw to.
        let streetFactor = street == .flop ? 0.9 : street == .river ? 1.1 : 1
        return max(0, min(0.85, (1 - profile.continueFrequency) * pressure * streetFactor))
    }

    /// A raise (or a bet, with no bet to face) to `raiseTo` chips on this street.
    public static func spot(_ state: GameState, raiseTo target: Double) -> RaiseSpot {
        let s = state.normalized
        let bet = s.heroCommitted + s.toCall
        let potAfterCall = s.pot + s.toCall
        let gap = 1e-6 * max(1, s.bigBlind)
        var opponentChips = 0.0
        var matchedTarget = s.heroCommitted
        var folds: [Double] = []
        var commitments = s.opponents.map { s.committed(of: $0) }
        // A postflop bet with no recorded bettor is already in the pot, so one opponent has it in.
        if !s.board.isEmpty && s.toCall > 0 && !commitments.isEmpty && !commitments.contains(where: { $0 >= bet - gap }) {
            commitments[0] = bet
        }
        for (opponent, committed) in zip(s.opponents, commitments) {
            let extra = max(0, target - committed)
            let matched = min(opponent.stack ?? extra, extra)
            opponentChips += matched
            let level = min(target, committed + matched)
            matchedTarget = max(matchedTarget, level)
            // All-in players never fold. One who can't cover the current bet and hasn't matched it can still fold.
            let faced = level > bet + gap ? level - bet : level - committed
            folds.append(opponent.isAllIn || faced <= gap || potAfterCall <= 0 ? 0
                : foldProbability(profile: opponent.profile, street: s.street ?? .preflop, sizing: faced / potAfterCall))
        }
        return RaiseSpot(pot: s.pot, cost: matchedTarget - s.heroCommitted, opponentChips: opponentChips, foldProbabilities: folds)
    }

    /// Hero's equity against the hands that continue: each range loses the weakest share that folds.
    public static func equityWhenCalled(_ state: GameState, spot: RaiseSpot, ranges: [HandRange], equity: Double,
                                        options: EquityOptions = .interactive) throws -> Double {
        guard state.board.count >= 3, spot.foldProbabilities.contains(where: { $0 > 0 }) else { return equity }
        let callers = zip(ranges, spot.foldProbabilities).map { range, fold in
            fold > 0 ? continuing(range, board: state.board, hero: state.hero, dead: state.deadCards, keep: 1 - fold) : range
        }
        return try EquityCalculator.equity(hero: state.hero, board: state.board, opponents: callers,
                                           dead: state.deadCards, options: options).equity
    }

    /// Exactly the `keep` share (by weight) of a range. Like `Advisor.narrowed`, draws rank as strong hands before
    /// the river, but here they take the place of weaker made hands instead of being kept on top of them.
    static func continuing(_ range: HandRange, board: [Card], hero: HoleCards, dead: [Card] = [], keep: Double) -> HandRange {
        let boardSet = CardSet(board)
        let combos = range.combos(excluding: CardSet(board + hero.cards + dead))
        let total = combos.reduce(0) { $0 + $1.weight }
        guard total > 0, keep < 1 else { return range }
        let values = combos.map { HandEvaluator.evaluate(boardSet.union(CardSet($0.hand.cards))).rawValue }
        var scores = [Double](repeating: 0, count: combos.count)
        var running = 0.0
        for tied in Dictionary(grouping: values.indices, by: { values[$0] }).sorted(by: { $0.key < $1.key }) {
            running += tied.value.reduce(0) { $0 + combos[$1].weight }
            for i in tied.value { scores[i] = running / total }
        }
        if board.count < 5 {
            for i in combos.indices where HandAnalysis.drawStrength(hand: combos[i].hand, board: board) {
                scores[i] = max(scores[i], 1 - keep + keep * 0.3)
            }
        }
        var result = HandRange()
        var budget = total * max(0, keep)
        for tied in Dictionary(grouping: combos.indices, by: { scores[$0] }).sorted(by: { $0.key > $1.key }) where budget > 1e-9 {
            let weight = tied.value.reduce(0) { $0 + combos[$1].weight }
            let share = min(1, budget / weight)
            for i in tied.value { result.setWeight(combos[i].weight * share, for: combos[i].hand) }
            budget -= weight * share
        }
        return result
    }
}
