import Foundation

/// What an opponent did preflop; narrows their range.
public enum PreflopAction: String, Codable, Sendable, CaseIterable {
    /// Posted a blind and has not acted voluntarily, or we don't know.
    case unknown
    /// Called the big blind without raising.
    case limped
    /// Called a raise.
    case called
    /// Made the first raise.
    case raised
    /// Re-raised (3-bet or more).
    case threeBet
}

/// What an opponent did on the current street before the hero acts.
public enum StreetAction: String, Codable, Sendable, CaseIterable {
    case none, checked, called, bet, raised
}

public struct Opponent: Codable, Sendable, Equatable {
    public var profile: PlayerProfile
    public var position: Position?
    public var preflopAction: PreflopAction
    public var streetAction: StreetAction
    /// Chips behind after what they put in on this street: 0 when all-in, nil when unknown (treated as deep).
    public var stack: Double?
    /// Chips they put in on this street (preflop: blinds included). 0 when unknown; then it is inferred from their actions.
    public var committed: Double

    public init(profile: PlayerProfile = .unknown, position: Position? = nil, preflopAction: PreflopAction = .unknown,
                streetAction: StreetAction = .none, stack: Double? = nil, committed: Double = 0) {
        self.profile = profile
        self.position = position
        self.preflopAction = preflopAction
        self.streetAction = streetAction
        self.stack = stack
        self.committed = committed
    }

    public var isAllIn: Bool { stack == 0 }
}

/// Everything the advisor needs about the hand, in chips.
public struct GameState: Codable, Sendable, Equatable {
    public var hero: HoleCards
    public var board: [Card]
    public var heroPosition: Position
    /// Opponents still in the hand (folded players are left out).
    public var opponents: [Opponent]
    /// Total chips in the middle, including bets already made on this street.
    public var pot: Double
    /// Chips the hero must add to call (0 if no bet to face).
    public var toCall: Double
    /// Chips the hero already put in on this street (e.g. 1 BB in the big blind).
    public var heroCommitted: Double
    /// Hero's stack behind, before acting.
    public var heroStack: Double
    public var bigBlind: Double
    /// Defaults to half the big blind.
    public var smallBlind: Double
    /// Players dealt in, folded ones included; nil when unknown (not treated as heads-up).
    public var tableSize: Int?
    /// True when the hero made the last preflop raise (enables continuation bets).
    public var heroIsPreflopAggressor: Bool
    /// Cards known to be out of play (e.g. shown or mucked face up).
    public var deadCards: [Card]

    public init(
        hero: HoleCards,
        board: [Card] = [],
        heroPosition: Position,
        opponents: [Opponent],
        pot: Double,
        toCall: Double,
        heroCommitted: Double = 0,
        heroStack: Double,
        bigBlind: Double,
        smallBlind: Double? = nil,
        tableSize: Int? = nil,
        heroIsPreflopAggressor: Bool = false,
        deadCards: [Card] = []
    ) {
        self.hero = hero
        self.board = board
        self.heroPosition = heroPosition
        self.opponents = opponents
        self.pot = pot
        self.toCall = toCall
        self.heroCommitted = heroCommitted
        self.heroStack = heroStack
        self.bigBlind = bigBlind
        self.smallBlind = smallBlind ?? bigBlind / 2
        self.tableSize = tableSize
        self.heroIsPreflopAggressor = heroIsPreflopAggressor
        self.deadCards = deadCards
    }

    public var street: Street? { Street(boardCount: board.count) }

    /// The state with the amounts the rules imply filled in: preflop only the big blind may check, and a bet
    /// recorded in an opponent's `committed` must be called.
    public var normalized: GameState {
        var s = self
        let topBet = opponents.map(\.committed).max() ?? 0
        if board.isEmpty {
            if heroCommitted == 0 {
                s.heroCommitted = heroPosition == .bigBlind ? bigBlind : (heroPosition == .smallBlind ? smallBlind : 0)
            }
            // Every seat but the big blind owes at least the full big blind, even after a short all-in post, unless
            // only all-in players are left to call.
            let funded = opponents.contains { $0.stack != 0 }
            if heroPosition != .bigBlind && (topBet == 0 || funded) { s.toCall = max(s.toCall, bigBlind - s.heroCommitted) }
        }
        s.toCall = max(s.toCall, topBet - s.heroCommitted)
        // Only posted blinds and limps are inferred here: a bettor without an entered amount may have been raised.
        let bet = s.heroCommitted + s.toCall
        let posted = opponents.reduce(0) { total, o in
            // An all-in player with no entered amount may have put in less than a blind or limp.
            let inferred = board.isEmpty && o.stack != 0 && (o.preflopAction == .unknown || o.preflopAction == .limped)
            return total + (o.committed > 0 || inferred ? s.committed(of: o, currentBet: bet) : 0)
        }
        s.pot = max(s.pot, s.heroCommitted + posted)
        return s
    }

    /// The bet the hero must match on this street.
    public var currentBet: Double { let s = normalized; return s.heroCommitted + s.toCall }

    /// Chips an opponent has in on this street, inferred from their action when `committed` is 0.
    func committed(of o: Opponent) -> Double { committed(of: o, currentBet: currentBet) }

    func committed(of o: Opponent, currentBet bet: Double) -> Double {
        if o.committed > 0 { return o.committed }
        if board.isEmpty {
            switch o.preflopAction {
            case .raised, .threeBet, .called: return bet
            case .limped: return bigBlind
            case .unknown: return o.position == .bigBlind ? bigBlind : (o.position == .smallBlind ? smallBlind : 0)
            }
        }
        return [.bet, .raised, .called].contains(o.streetAction) ? bet : 0
    }

    /// Most an opponent can have in on this street (their committed chips plus their stack).
    func reach(of o: Opponent) -> Double {
        guard let stack = o.stack else { return .infinity }
        return committed(of: o) + stack
    }

    /// False when nobody left could call more (every opponent all-in or covered) or the hero has nothing extra.
    public var canRaise: Bool {
        let s = normalized
        let bet = s.heroCommitted + s.toCall
        let gap = 1e-6 * max(1, bigBlind)
        return s.heroStack > s.toCall + gap && opponents.contains { s.reach(of: $0) > bet + gap }
    }

    /// Chips the hero can still win or lose this hand: the hero's stack, capped by the deepest opponent's.
    public var effectiveStack: Double {
        let s = normalized
        let deepest = opponents.map { s.reach(of: $0) }.max() ?? 0
        return max(0, min(s.heroStack, deepest - s.heroCommitted))
    }

    /// Smallest legal raise (or bet) target on this street: the current bet plus the last raise, at least a big blind.
    /// Lower only when it puts the hero all-in.
    public var minimumRaiseTo: Double {
        let s = normalized
        let bet = s.heroCommitted + s.toCall
        // The largest step between bet levels is the last full raise; a short all-in does not shrink it.
        // Preflop the big blind is the first bet level, even when the big blind has since folded.
        let blind = board.isEmpty ? [bigBlind] : []
        let gap = 1e-6 * max(1, bigBlind)
        let isRaise = { (o: Opponent) in
            board.isEmpty ? [.raised, .threeBet].contains(o.preflopAction) : [.bet, .raised].contains(o.streetAction)
        }
        // An all-in call off an entered bet or raise by a player with chips behind was a call for less: below it, it may
        // have come after the raise it splits; above it, of an all-in raise that is a level of its own. Neither is a bet
        // level, unless a raise without an entered amount could be the one it matched (an opening bet came before it).
        let enteredRaise = opponents.filter { isRaise($0) && $0.stack != 0 }.map(\.committed).max() ?? 0
        let raisesEntered = !opponents.contains { isRaise($0) && $0.committed == 0 && (board.isEmpty || $0.streetAction != .bet) }
        let shortCall = { (o: Opponent) in
            let c = s.committed(of: o)
            return o.stack == 0 && (board.isEmpty ? [.called, .limped].contains(o.preflopAction) : o.streetAction == .called) &&
                enteredRaise > 0 && (c < enteredRaise - gap || (raisesEntered && c > enteredRaise + gap))
        }
        let levels = Set(opponents.filter { !shortCall($0) }.map { s.committed(of: $0) } + [s.heroCommitted, 0, bet] + blind)
            .filter { $0 <= bet }.sorted()
        var lastRaise = zip(levels, levels.dropFirst()).map { $1 - $0 }.max() ?? 0
        // A raiser with chips behind made a full raise over the bet before it, which every funded level below was
        // already in; that caps the last raise even when bets between them were never entered. All-ins above the top
        // funded raise only set the step when they are bigger. Without an entered amount, only a lone opponent's
        // raise is known to be the current bet.
        let funded = opponents.filter { $0.stack != 0 }.map { s.committed(of: $0) }
        let topRaise = opponents.filter { isRaise($0) && $0.stack != 0 && ($0.committed > 0 || opponents.count == 1) }
            .map { s.committed(of: $0) }.max()
        if let top = topRaise, top > s.heroCommitted + gap, !funded.contains(where: { $0 > top + gap }) {
            let raiseStep = top - ((funded + [s.heroCommitted] + blind).filter { $0 < top - gap }.max() ?? 0)
            let above = levels.filter { $0 > top - gap }
            let shoveStep = zip(above, above.dropFirst()).map { $1 - $0 }.max() ?? 0
            lastRaise = min(lastRaise, max(raiseStep, shoveStep))
        }
        return min(bet + max(bigBlind, lastRaise), s.heroCommitted + s.heroStack)
    }

    /// Largest raise target worth making: what the deepest remaining opponent can match, capped by the hero's stack.
    public var maximumRaiseTo: Double {
        let s = normalized
        let deepest = opponents.map { s.reach(of: $0) }.max() ?? 0
        return min(s.heroCommitted + s.heroStack, max(deepest, minimumRaiseTo))
    }

    /// Hero acts after every remaining opponent postflop.
    public var heroHasPosition: Bool {
        let positions = opponents.compactMap(\.position)
        guard positions.count == opponents.count else { return heroPosition == .button }
        return positions.allSatisfy { $0.postflopOrder < heroPosition.postflopOrder }
    }
}

public enum ActionKind: String, Codable, Sendable {
    case fold, check, call, bet, raise, allIn

    public var displayName: String {
        switch self {
        case .fold: return "Fold"
        case .check: return "Check"
        case .call: return "Call"
        case .bet: return "Bet"
        case .raise: return "Raise"
        case .allIn: return "All-in"
        }
    }
}

public struct Recommendation: Sendable {
    public let action: ActionKind
    /// Chips to put in now (0 for fold/check).
    public let amount: Double
    /// For raises: the hero's total bet on this street after raising.
    public let raiseTo: Double?
    /// Bet or raise size as a share of the pot before it (nil for fold/check/call).
    public let potFraction: Double?
    public let street: Street
    public let equity: EquityResult
    /// Equity needed to call profitably (nil when nothing to call).
    public let requiredEquity: Double?
    /// Expected chips won by calling right now, ignoring future betting (nil when nothing to call).
    public let callEV: Double?
    /// Chance every opponent folds to the recommended postflop bet or raise (nil otherwise).
    public internal(set) var foldEquity: Double? = nil
    /// Expected chips won by that bet or raise, counting folds and a showdown against the hands that continue.
    public internal(set) var raiseEV: Double? = nil
    public let hand: HandAnalysis
    /// 0...1, how clear-cut the decision is.
    public let confidence: Double
    /// Short headline for the UI, e.g. "Raise to 75".
    public let headline: String
    /// One-line reasons, most important first.
    public let reasons: [String]
    /// Short explanation of how to play against the known tendencies, if any.
    public let exploitativeNote: String?
    /// Estimated range per opponent, in the same order as `GameState.opponents`.
    public let opponentRanges: [HandRange]
}

public enum AdvisorError: Error, Equatable, LocalizedError {
    case invalidBoard
    case duplicateCards
    case noOpponents
    case invalidAmounts

    public var errorDescription: String? {
        switch self {
        case .invalidBoard: return "The board must have 0, 3, 4 or 5 cards."
        case .duplicateCards: return "The same card was entered twice."
        case .noOpponents: return "Add at least one opponent still in the hand."
        case .invalidAmounts: return "Pot, stack and bet amounts must be zero or more, with a big blind above zero."
        }
    }
}

/// Turns a `GameState` into a recommended action with a bet size and the reasons for it.
public enum Advisor {
    public static func recommend(_ state: GameState, options: EquityOptions = .interactive) throws -> Recommendation {
        try Task.checkCancellation()
        guard let street = state.street else { throw AdvisorError.invalidBoard }
        guard !state.opponents.isEmpty else { throw AdvisorError.noOpponents }
        let cards = state.hero.cards + state.board + state.deadCards
        guard Set(cards).count == cards.count else { throw AdvisorError.duplicateCards }
        guard state.pot >= 0, state.toCall >= 0, state.heroStack >= 0, state.heroCommitted >= 0, state.bigBlind > 0,
              state.smallBlind >= 0, state.opponents.allSatisfy({ $0.committed >= 0 && ($0.stack ?? 0) >= 0 }) else {
            throw AdvisorError.invalidAmounts
        }
        let state = state.normalized

        let ranges = state.opponents.map { estimatedRange(for: $0, state: state) }
        let hand = HandAnalysis(hero: state.hero, board: state.board, dead: state.deadCards)
        let equity = try EquityCalculator.equity(
            hero: state.hero, board: state.board, opponents: ranges, dead: state.deadCards, options: options
        )
        var context = Context(state: state, street: street, hand: hand, equity: equity, ranges: ranges)
        let decision = street == .preflop ? preflop(&context) : postflop(&context)
        var result = context.finish(decision)
        if street != .preflop && [.bet, .raise, .allIn].contains(result.action) && result.amount > state.toCall {
            let spot = FoldEquity.spot(state, raiseTo: state.heroCommitted + result.amount)
            // Narrow calling ranges can need the same cards; the advice then stands without a raise EV.
            do {
                let called = try FoldEquity.equityWhenCalled(state, spot: spot, ranges: ranges, equity: equity.equity, options: options)
                result.foldEquity = spot.foldEquity
                result.raiseEV = spot.ev(equityWhenCalled: called)
            } catch is EquityError {}
        }
        return result
    }

    /// Runs `recommend` off the main thread.
    public static func recommendAsync(_ state: GameState, options: EquityOptions = .interactive) async throws -> Recommendation {
        let worker = Task.detached(priority: .userInitiated) { try recommend(state, options: options) }
        return try await withTaskCancellationHandler {
            let result = try await worker.value
            try Task.checkCancellation()
            return result
        } onCancel: { worker.cancel() }
    }

    // MARK: - Ranges

    /// The range an opponent likely holds given their profile and actions.
    public static func estimatedRange(for opponent: Opponent, state: GameState) -> HandRange {
        let p = opponent.profile
        var range: HandRange
        switch opponent.preflopAction {
        case .threeBet: range = .top(p.threeBet)
        case .raised:
            // Opens get wider toward the button, and widest heads-up.
            var seat = opponent.position?.openRaiseFraction ?? 0.2
            if state.tableSize == 2 && opponent.position == .button { seat = 0.8 }
            range = .top(min(1, p.pfr * min(seat, 0.8) / 0.2))
        case .called, .limped:
            range = .top(p.vpip)
            // Aggressive players usually raise their best hands rather than just call.
            if p.pfr / max(p.vpip, 0.01) > 0.5 {
                for c in PreflopRanking.ordered.prefix(while: { $0.preflopPercentile <= p.threeBet }) { range.scale(c, by: 0.3) }
            }
        case .unknown:
            range = opponent.position == .bigBlind || opponent.position == .smallBlind ? .any : .top(p.vpip)
        }
        guard state.board.count >= 3 else { return range }

        let reachedRange = range
        // Players who reached later streets have usually continued against some aggression.
        if state.board.count >= 4 && !p.callsTooMuch {
            range = narrowed(range, board: state.board, hero: state.hero, dead: state.deadCards, keep: state.board.count == 4 ? 0.85 : 0.75)
        }
        // River bets are polarized: add missed draws and air (from everything they could hold) as bluffs,
        // more often for aggressive players.
        let bluffShare = state.board.count == 5 ? min(0.4, 0.1 + p.postflopBetFrequency * 0.4) : 0
        func withBluffs(_ value: HandRange, share: Double) -> HandRange {
            guard share > 0 else { return value }
            return adding(bluffs: reachedRange, share: share, to: value, board: state.board, hero: state.hero, dead: state.deadCards)
        }
        switch opponent.streetAction {
        case .bet: range = withBluffs(narrowed(range, board: state.board, hero: state.hero, dead: state.deadCards, keep: p.postflopBetFrequency), share: bluffShare)
        case .raised: range = withBluffs(narrowed(range, board: state.board, hero: state.hero, dead: state.deadCards, keep: p.postflopBetFrequency * 0.5), share: bluffShare * 0.5)
        case .called: range = narrowed(range, board: state.board, hero: state.hero, dead: state.deadCards, keep: p.continueFrequency)
        case .none, .checked: break
        }
        return range
    }

    /// Keeps the strongest `keep` share (by weight) of a range on this board; draws count as strong before the river.
    static func narrowed(_ range: HandRange, board: [Card], hero: HoleCards, dead deadCards: [Card] = [], keep: Double) -> HandRange {
        let dead = CardSet(board + hero.cards + deadCards)
        let boardSet = CardSet(board)
        let combos = range.combos(excluding: dead)
        guard !combos.isEmpty else { return range }
        let values = combos.map { HandEvaluator.evaluate(boardSet.union(CardSet($0.hand.cards))).rawValue }
        let order = values.indices.sorted { values[$0] < values[$1] }
        var percentile = [Double](repeating: 0, count: combos.count)
        let total = combos.reduce(0) { $0 + $1.weight }
        var running = 0.0
        for i in order {
            running += combos[i].weight
            percentile[i] = running / total
        }
        var result = HandRange()
        let cutoff = 1 - max(0.05, min(1, keep))
        for (i, c) in combos.enumerated() {
            var score = percentile[i]
            if board.count < 5 {
                if HandAnalysis.drawStrength(hand: c.hand, board: board) { score = max(score, cutoff + (1 - cutoff) * 0.3) }
            }
            if score > cutoff { result.setWeight(c.weight, for: c.hand) }
        }
        return result.isEmpty ? range : result
    }

    /// Adds the weakest hands of `source` to `value` until bluffs make up `share` of the combined weight.
    static func adding(bluffs source: HandRange, share: Double, to value: HandRange, board: [Card], hero: HoleCards, dead deadCards: [Card]) -> HandRange {
        let dead = CardSet(board + hero.cards + deadCards)
        let boardSet = CardSet(board)
        let valueWeight = value.combos(excluding: dead).reduce(0) { $0 + $1.weight }
        var budget = valueWeight * share / max(0.01, 1 - share)
        let candidates = source.combos(excluding: dead)
            .filter { value.weight(of: $0.hand) == 0 }
            .map { ($0, HandEvaluator.evaluate(boardSet.union(CardSet($0.hand.cards))).rawValue) }
            .sorted { $0.1 < $1.1 }
        var result = value
        for (c, _) in candidates where budget > 0 {
            let weight = min(c.weight, budget)
            result.setWeight(weight, for: c.hand)
            budget -= weight
        }
        return result
    }

    // MARK: - Decisions

    struct Decision {
        var action: ActionKind
        var amount: Double = 0
        var raiseTo: Double? = nil
        var margin: Double
        var reasons: [String]
    }

    struct Context {
        let state: GameState
        let street: Street
        let hand: HandAnalysis
        let equity: EquityResult
        let ranges: [HandRange]

        var bb: Double { state.bigBlind }
        var currentBet: Double { state.heroCommitted + state.toCall }
        var maxPutIn: Double { state.heroStack }

        /// Sizing step: the largest of 1, 0.5, 0.25, 0.1, 0.05, 0.01 that divides the big blind at least twice.
        var chip: Double {
            for step in [1, 0.5, 0.25, 0.1, 0.05, 0.01] where step <= bb / 2 + 1e-9 {
                let q = bb / step
                if abs(q - q.rounded()) < 1e-6 { return step }
            }
            return bb / 2
        }

        func round(_ amount: Double) -> Double { (amount / chip).rounded() * chip }

        func roundUp(_ amount: Double) -> Double { (amount / chip - 1e-9).rounded(.up) * chip }

        /// A raise (or a bet, with no bet to face) to `total` on this street. Kept between the legal minimum and what
        /// an opponent can still call, and upgraded to all-in when it would commit most of the stack.
        func raise(to total: Double, margin: Double, reasons: [String]) -> Decision {
            guard state.canRaise else {
                if let required = requiredEquity, equity.equity < required {
                    return checkOrFold(margin: required - equity.equity,
                                       reasons: ["Nobody left can call a raise, and you need \(percent(required)) equity to call but have \(percent(equity.equity))."])
                }
                let why = "Nobody left can call a raise, so just \(state.toCall > 0 ? "call" : "check")."
                let reasons = reasons.filter { !$0.contains("all-in if they push") }.map {
                    $0.replacingOccurrences(of: ": re-raise for value.", with: ".")
                        .replacingOccurrences(of: ": raise for value.", with: ".")
                }
                return state.toCall > 0 ? call(margin: margin, reasons: reasons + [why]) : Decision(action: .check, margin: margin, reasons: reasons + [why])
            }
            let heroAll = state.heroCommitted + state.heroStack
            let minTo = state.minimumRaiseTo, maxTo = state.maximumRaiseTo
            var target = max(round(total), minTo < heroAll ? roundUp(minTo) : minTo)
            var reasons = reasons
            if target >= maxTo {
                target = maxTo
                if maxTo < heroAll { reasons.append("That puts them all-in; more would not be called.") }
            }
            let putIn = target - state.heroCommitted
            if maxTo >= heroAll && (putIn >= maxPutIn * 0.7 || putIn >= maxPutIn) {
                return Decision(action: .allIn, amount: maxPutIn, raiseTo: heroAll, margin: margin, reasons: reasons)
            }
            if currentBet == 0 { return Decision(action: .bet, amount: putIn, margin: margin, reasons: reasons) }
            return Decision(action: .raise, amount: putIn, raiseTo: target, margin: margin, reasons: reasons)
        }

        func bet(_ amount: Double, margin: Double, reasons: [String]) -> Decision {
            raise(to: state.heroCommitted + amount, margin: margin, reasons: reasons)
        }

        func call(margin: Double, reasons: [String]) -> Decision {
            if state.toCall >= maxPutIn {
                return Decision(action: .allIn, amount: maxPutIn, margin: margin, reasons: reasons)
            }
            return Decision(action: .call, amount: state.toCall, margin: margin, reasons: reasons)
        }

        func checkOrFold(margin: Double, reasons: [String]) -> Decision {
            Decision(action: state.toCall > 0 ? .fold : .check, margin: margin, reasons: reasons)
        }

        var requiredEquity: Double? {
            guard state.toCall > 0 else { return nil }
            let call = min(state.toCall, state.heroStack)
            return call / (winnablePot(call: call) + call)
        }

        /// The pot hero can win when calling `call`: chips beyond hero's call go back to whoever put them in.
        func winnablePot(call: Double) -> Double {
            state.pot - max(0, min(state.toCall - call, state.pot - call))
        }

        var exploitativeNote: String? {
            let styles = Set(state.opponents.map { $0.profile.style }).subtracting([.unknown])
            guard let style = styles.first else { return nil }
            guard styles.count == 1 else { return "Mixed reads: favor value and be selective with bluffs." }
            switch style {
            case .unknown: return nil
            case .rock:
                return state.toCall > 0 && (street != .preflop || state.opponents.contains {
                    $0.preflopAction == .raised || $0.preflopAction == .threeBet
                }) ? "Nit: give their bets and raises extra credit." : "Nit: pressure when they show weakness."
            case .tightAggressive: return "TAG: use standard sizes and bluff selectively."
            case .looseAggressive: return "LAG: size up for value; skip marginal bluffs."
            case .callingStation: return "Calling Station: bet thinner for value; bluff less."
            case .maniac:
                return state.toCall > 0 && street != .preflop
                    ? "Maniac: trap with strength; respect big bets."
                    : "Maniac: let them bluff; don't force the action."
            }
        }

        func finish(_ d: Decision) -> Recommendation {
            let potBefore = state.pot + (d.action == .raise || d.action == .allIn ? state.toCall : 0)
            let sized = [.bet, .raise, .allIn].contains(d.action) && potBefore > 0
            let fraction = sized ? (d.amount - (d.action == .bet ? 0 : state.toCall)) / potBefore : nil
            let headline: String
            switch d.action {
            case .fold, .check: headline = d.action.displayName
            case .call: headline = "Call \(format(d.amount))"
            case .bet: headline = "Bet \(format(d.amount))"
            case .raise: headline = "Raise to \(format(d.raiseTo ?? d.amount))"
            case .allIn: headline = "All-in \(format(d.amount))"
            }
            var reasons = d.reasons
            reasons.append("Equity \(percent(equity.equity)) vs \(state.opponents.count == 1 ? "1 opponent" : "\(state.opponents.count) opponents")\(equity.isExact ? " (exact)" : "").")
            let callEV = requiredEquity.map { _ -> Double in
                let call = min(state.toCall, state.heroStack)
                return equity.equity * (winnablePot(call: call) + call) - call
            }
            return Recommendation(
                action: d.action,
                amount: d.amount,
                raiseTo: d.action == .raise ? d.raiseTo : nil,
                potFraction: fraction.map { max(0, $0) },
                street: street,
                equity: equity,
                requiredEquity: requiredEquity,
                callEV: callEV,
                hand: hand,
                confidence: max(0.05, min(1, 0.5 + d.margin * 2.5)),
                headline: headline,
                reasons: reasons,
                exploitativeNote: exploitativeNote,
                opponentRanges: ranges
            )
        }
    }

    static func preflop(_ c: inout Context) -> Decision {
        let s = c.state
        let handClass = s.hero.handClass
        let pct = handClass.preflopPercentile
        let name = handClass.description
        let threeBettor = s.opponents.first { $0.preflopAction == .threeBet }
        let raiser = s.opponents.first { $0.preflopAction == .raised }
        let limpers = s.opponents.filter { $0.preflopAction == .limped }.count
        let stackBB = (s.heroStack + s.heroCommitted) / c.bb
        let isPair = handClass.kind == .pair
        let isSuitedConnector = handClass.kind == .suited && handClass.high.rawValue - handClass.low.rawValue <= 2
        // Showdown-equity rank undervalues suited and connected hands, which make strong hands more often.
        let playable = handClass.preflopPlayability
        let required = c.requiredEquity ?? 0
        let e = c.equity.equity
        let committing = s.toCall >= s.heroStack * 0.5

        if let aggressor = threeBettor, s.toCall > 0 {
            // Facing a 3-bet or more.
            let reraisers = s.opponents.filter { $0.preflopAction == .threeBet }.count
            let premium = 0.026 + aggressor.profile.threeBet * 0.1
            // A cold 4-bet behind a 3-bet shows a much stronger range than either alone.
            let need = required + (reraisers > 1 ? 0.05 : 0)
            if pct <= premium && e >= 0.58 {
                return c.raise(to: c.currentBet * 2.3, margin: premium - pct + 0.1,
                               reasons: ["\(name) is well ahead of their re-raising range: re-raise for value.", "Ready to get all-in if they push."])
            }
            if committing && e >= need {
                return c.call(margin: e - need, reasons: ["The call commits most of your stack, so pot odds decide: you need \(percent(required)) and have \(percent(e))."])
            }
            if pct <= 0.065 + aggressor.profile.threeBet * 0.15, s.toCall <= s.heroStack * 0.25, e >= need {
                return c.call(margin: e - need, reasons: ["\(name) is strong enough to call the re-raise but not to build a bigger pot."])
            }
            if isPair, reraisers == 1, s.toCall * 20 <= s.effectiveStack {
                return c.call(margin: 0.02, reasons: ["Calling to hit a set: stacks are deep enough (20x the call) to get paid."])
            }
            return c.checkOrFold(margin: pct - premium, reasons: ["\(name) is too weak against a re-raise range (\(c.ranges[s.opponents.firstIndex(of: aggressor)!].summary))."])
        }

        if let raiser {
            // Facing a single raise.
            let range = c.ranges[s.opponents.firstIndex(of: raiser)!]
            let style = raiser.profile.style
            let valueCut = max(0.025, raiser.profile.pfr * 0.22) + (style == .looseAggressive ? 0.015 : 0)
            if pct <= valueCut {
                let multiplier = (s.heroHasPosition ? 3.0 : 3.8) + (style == .looseAggressive || style == .callingStation ? 0.3 : 0)
                let callers = s.opponents.filter { $0.preflopAction == .called }.count
                return c.raise(to: c.currentBet * multiplier + Double(callers) * c.currentBet, margin: valueCut - pct + 0.1,
                               reasons: ["\(name) is ahead of their raising range (\(range.summary)): 3-bet for value."])
            }
            let defendWidth = s.heroPosition == .bigBlind ? 0.42 : (s.heroHasPosition ? 0.22 : 0.15)
            var callCut = min(defendWidth, max(0.08, raiser.profile.pfr * 1.4))
            if s.toCall > s.heroStack * 0.1 { callCut *= 0.6 }
            if playable <= callCut && e + 0.04 >= required {
                return c.call(margin: min(callCut - playable, e - required + 0.04),
                              reasons: ["\(name) plays well against this raise.", "Pot odds need \(percent(required)); you have \(percent(c.equity.equity))."])
            }
            if committing && e >= required {
                return c.call(margin: e - required, reasons: ["The call commits most of your stack, so pot odds decide: you need \(percent(required)) and have \(percent(e))."])
            }
            if s.heroPosition == .bigBlind && s.toCall <= s.heroStack * 0.1 && e >= required + 0.06 {
                return c.call(margin: e - required - 0.06, reasons: ["Defend your big blind: you need \(percent(required)) and have \(percent(e)), closing the action."])
            }
            if isPair && s.toCall * 15 <= s.effectiveStack {
                return c.call(margin: 0.03, reasons: ["Set mining: a cheap call (under 1/15 of your stack) to hit three of a kind."])
            }
            if isSuitedConnector && s.heroHasPosition && s.toCall * 20 <= s.effectiveStack && s.opponents.count >= 2 {
                return c.call(margin: 0.02, reasons: ["Suited connector in position in a multiway pot: good implied odds."])
            }
            return c.checkOrFold(margin: pct - callCut, reasons: ["\(name) is too weak to continue against a raise from a \(raiser.profile.style.displayName.lowercased()) player."])
        }

        // Unraised pot.
        if s.toCall == 0 {
            // Big blind with the option.
            if pct <= 0.15 {
                return c.raise(to: c.bb * (3 + Double(limpers)), margin: 0.15 - pct,
                               reasons: ["\(name) is strong: raise the limpers to take the lead."])
            }
            return Decision(action: .check, margin: pct - 0.15, reasons: ["Check your option and see a free flop."])
        }
        let headsUpButton = s.heroPosition == .button && s.opponents.count == 1 && s.opponents[0].position == .bigBlind
        var openCut = s.heroPosition.openRaiseCutoff(headsUpButton: headsUpButton, limpers: limpers, stackBB: stackBB)
        let nitSteal = limpers == 0 && [.cutoff, .button, .smallBlind].contains(s.heroPosition)
            && s.opponents.allSatisfy { $0.profile.style == .rock && !$0.isAllIn }
        let station = s.opponents.contains { $0.profile.callsTooMuch && !$0.isAllIn }
        if nitSteal { openCut = min(1, openCut + 0.09) }
        if s.opponents.contains(where: { $0.profile.style == .maniac && !$0.isAllIn }) { openCut *= 0.9 }
        if playable <= openCut {
            let base = limpers == 0 ? (s.heroPosition == .smallBlind ? 3.0 : 2.5) : 3.0 + Double(limpers)
            let size = base + (station ? 0.5 : nitSteal ? -0.5 : 0)
            return c.raise(to: c.bb * size, margin: openCut - playable,
                           reasons: [limpers == 0 ? "\(name) is in your opening range from \(s.heroPosition.phrase)." : "\(name) is strong enough to raise over \(limpers) limper\(limpers == 1 ? "" : "s")."])
        }
        if limpers >= 2 && (isPair || isSuitedConnector) && pct <= 0.55 {
            return c.call(margin: 0.02, reasons: ["Several limpers: cheap call with a hand that can flop big."])
        }
        if s.heroPosition == .smallBlind && limpers >= 1 && pct <= 0.5 {
            return c.call(margin: 0.02, reasons: ["Complete the small blind: you're getting a good price."])
        }
        return c.checkOrFold(margin: playable - openCut, reasons: ["\(name) is outside a profitable range from \(s.heroPosition.phrase)."])
    }

    static func postflop(_ c: inout Context) -> Decision {
        let s = c.state
        let e = c.equity.equity
        let n = s.opponents.count
        let hand = c.hand
        let texture = hand.texture
        let outs = hand.outs.count
        let stations = s.opponents.allSatisfy { $0.profile.callsTooMuch }
        let canBluff = s.opponents.allSatisfy { !$0.profile.callsTooMuch && $0.profile.style != .maniac && !$0.isAllIn }
        let hasLAG = s.opponents.contains { $0.profile.style == .looseAggressive }
        let hasTAG = s.opponents.contains { $0.profile.style == .tightAggressive }
        let headsUpStyle = n == 1 ? s.opponents[0].profile.style : .unknown
        let spr = s.pot > 0 ? s.effectiveStack / s.pot : 10
        let drawingStreet = c.street != .river
        var reasons: [String] = [hand.summary + "."]

        if s.toCall > 0 {
            let required = c.requiredEquity!
            let bettor = s.opponents.filter { $0.streetAction == .bet || $0.streetAction == .raised }
                .max {
                    (s.committed(of: $0, currentBet: c.currentBet), $0.streetAction == .raised ? 1 : 0)
                        < (s.committed(of: $1, currentBet: c.currentBet), $1.streetAction == .raised ? 1 : 0)
                } ?? (n == 1 ? s.opponents[0] : nil)
            let bettorStyle = bettor?.profile.style ?? .unknown
            let impliedBonus = drawingStreet && outs >= 8 && spr > 2 ? (c.street == .flop ? 0.05 : 0.03) : 0
            let bigPressure = s.toCall >= (s.pot - s.toCall) * 0.75 || bettor?.streetAction == .raised
            let caution = bettorStyle == .rock ? 0.04 : bettorStyle == .maniac && (bigPressure || n > 1) ? 0.03 : 0
            let callThreshold = min(1, required + caution)
            let drawBonus = caution == 0 ? impliedBonus : 0
            var raiseThreshold = 0.72 + 0.05 * Double(n - 1)
            if stations { raiseThreshold -= 0.07 }
            if bettorStyle == .rock { raiseThreshold += 0.07 }
            if bettorStyle == .looseAggressive { raiseThreshold -= 0.03 }
            if bettorStyle == .maniac && n == 1 && drawingStreet && texture.isDry && e >= raiseThreshold {
                reasons.append("Flat-call on this dry board to keep their bluffs in.")
                return c.call(margin: e - callThreshold, reasons: reasons)
            }
            if e >= raiseThreshold && s.heroStack > s.toCall {
                let target = c.currentBet + (s.pot + s.toCall) * (stations ? 1.0 : bettorStyle == .looseAggressive ? 0.9 : 0.8)
                reasons.append("You're well ahead of their betting range: raise for value.")
                return c.raise(to: target, margin: e - raiseThreshold + 0.1, reasons: reasons)
            }
            if c.street == .flop && n == 1 && outs >= 12 && e >= 0.4 && canBluff
                && bettorStyle != .rock && (bettorStyle != .looseAggressive || e >= 0.5) && s.heroStack > s.toCall * 3 {
                reasons.append("Big draw (\(outs) outs): raising wins the pot now or builds it for when you hit.")
                return c.raise(to: c.currentBet + (s.pot + s.toCall) * 0.8, margin: 0.05, reasons: reasons)
            }
            if caution > 0 { reasons.append("Allow extra equity against this pressure.") }
            if e + drawBonus >= callThreshold {
                reasons.append("Pot odds need \(percent(required)) equity; you have \(percent(e))\(drawBonus > 0 ? " plus implied odds from your draw" : "").")
                return c.call(margin: e + drawBonus - callThreshold, reasons: reasons)
            }
            reasons.append("You need \(percent(callThreshold)) equity to call here but have \(percent(e)).")
            return c.checkOrFold(margin: callThreshold - e - drawBonus, reasons: reasons)
        }

        // No bet to face: bet or check.
        var valueThreshold = 0.6 * pow(2.0 / Double(n + 1), 0.6)
        if stations { valueThreshold -= 0.05 }
        if headsUpStyle == .looseAggressive { valueThreshold -= 0.02 }
        if headsUpStyle == .maniac && drawingStreet && texture.isDry && !s.heroHasPosition
            && s.opponents[0].streetAction == .none && !s.opponents[0].isAllIn && e >= valueThreshold {
            return Decision(action: .check, margin: e - valueThreshold, reasons: reasons + ["Check to let them bet their bluffs."])
        }
        if e >= valueThreshold {
            // Size with the edge: bigger when far ahead, smaller multiway; river bets size for worse hands calling.
            let edge = min(1, max(0, (e - valueThreshold) / max(0.05, 1 - valueThreshold)))
            var fraction: Double
            if c.street == .river {
                fraction = 0.4 + 0.35 * edge
            } else {
                fraction = (texture.isWet ? 0.55 : 0.33) + (texture.isWet ? 0.2 : 0.25) * edge
            }
            fraction += stations ? (c.street == .river ? 0.1 : 0.15) : 0
            if hasLAG && !stations { fraction += 0.05 }
            if n >= 3 && !stations { fraction -= 0.08 }
            if c.street == .river {
                reasons.append("Bet for value: worse hands can call.")
            } else {
                reasons.append(texture.isWet ? "Wet board (\(texture.description)): bet to charge draws." : "Bet for value; worse hands will call.")
            }
            return c.bet(s.pot * fraction, margin: e - valueThreshold + 0.05, reasons: reasons)
        }
        if drawingStreet && outs >= (hasLAG ? 12 : hasTAG ? 9 : 8) && n <= 2 && canBluff {
            reasons.append("Semi-bluff: \(outs) outs if called, and they may fold now.")
            return c.bet(s.pot * 0.55, margin: 0.03, reasons: reasons)
        }
        if headsUpStyle == .rock && canBluff && s.heroHasPosition && s.opponents[0].streetAction == .checked && texture.isDry
            && (drawingStreet ? e >= 0.15 : hand.value?.category == .highCard && e <= 0.25) {
            reasons.append("They checked: bet small to pressure their weak hands.")
            return c.bet(s.pot * (drawingStreet ? 0.33 : 0.4), margin: 0.03, reasons: reasons)
        }
        if c.street == .flop && s.heroIsPreflopAggressor && n == 1 && texture.isDry && canBluff && e >= (hasLAG ? 0.4 : 0.25) {
            reasons.append("Continuation bet: small bets win often on dry boards after you raised preflop.")
            return c.bet(s.pot * 0.33, margin: 0.03, reasons: reasons)
        }
        reasons.append(stations && e < valueThreshold ? "Don't bluff a player who rarely folds; check." : "Check and keep the pot small.")
        return Decision(action: .check, margin: valueThreshold - e, reasons: reasons)
    }

    static func format(_ amount: Double) -> String {
        if amount == amount.rounded() { return String(Int(amount)) }
        var text = String(format: "%.2f", amount)
        if text.hasSuffix("0") { text.removeLast() }
        return text
    }

    static func percent(_ x: Double) -> String { String(format: "%.0f%%", x * 100) }
}

extension HandAnalysis {
    /// True when a hand has a flush draw or an open-ended straight draw on this board.
    static func drawStrength(hand: HoleCards, board: [Card]) -> Bool {
        let cards = hand.cards + board
        for suit in Suit.allCases where cards.filter({ $0.suit == suit }).count == 4 && hand.cards.contains(where: { $0.suit == suit }) {
            return true
        }
        let ranks = UInt32(cards.reduce(0) { $0 | (1 << $1.rank.rawValue) })
        let boardRanks = UInt32(board.reduce(0) { $0 | (1 << $1.rank.rawValue) })
        guard HandEvaluator.straightHigh(ranks) == nil else { return false }
        var completing = 0
        for r in 0..<13 where ranks & (1 << r) == 0 {
            guard let high = HandEvaluator.straightHigh(ranks | (1 << r)) else { continue }
            if let boardOnly = HandEvaluator.straightHigh(boardRanks | (1 << r)), boardOnly >= high { continue }
            completing += 1
        }
        return completing >= 2
    }
}
