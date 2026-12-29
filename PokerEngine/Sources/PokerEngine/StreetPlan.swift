import Foundation

public struct StreetPlan: Sendable, Equatable {
    public enum Commitment: Sendable, Equatable {
        case low, medium, high
    }

    public enum SizingStatus: Sendable, Equatable {
        case available, noPot, noMoreBetting
    }

    public struct Bet: Sendable, Equatable {
        public let street: Street
        public let amount: Double
        public let potFraction: Double
    }

    public struct RunoutPlan: Sendable, Equatable {
        public let clean: [RunoutCard]
        public let scary: [RunoutCard]
    }

    public let street: Street
    public let spr: Double?
    public let commitment: Commitment?
    public let effectiveStack: Double
    public let sizingStatus: SizingStatus
    public let isFacingBet: Bool
    public let bets: [Bet]

    /// An equal pot-fraction betting line, assuming one caller on each street and no raises.
    public init?(_ game: GameState) {
        let state = game.normalized
        guard let street = state.street, street != .preflop, !state.opponents.isEmpty else { return nil }
        self.street = street
        let effective = state.effectiveStack
        let call = min(max(0, state.toCall), effective)
        let stack = effective - call
        var calledPot = state.pot + call
        if state.toCall > 0 {
            let bet = state.heroCommitted + state.toCall
            let hasRecordedBettor = state.opponents.contains {
                $0.streetAction != .called && state.committed(of: $0, currentBet: bet) >= bet
            }
            if hasRecordedBettor {
                for opponent in state.opponents {
                    let owed = max(0, bet - state.committed(of: opponent, currentBet: bet))
                    calledPot += min(owed, opponent.stack ?? .infinity)
                }
            }
        }
        effectiveStack = stack
        isFacingBet = state.toCall > 0

        let ratio = calledPot.isFinite && calledPot > 0 ? stack / calledPot : .nan
        spr = ratio.isFinite ? ratio : nil
        commitment = spr.map { $0 <= 2 ? .low : $0 <= 6 ? .medium : .high }

        guard let spr else {
            sizingStatus = .noPot
            bets = []
            return
        }
        guard state.canRaise else {
            sizingStatus = .noMoreBetting
            bets = []
            return
        }
        sizingStatus = .available
        let streets: [Street] = switch street {
        case .flop: [.flop, .turn, .river]
        case .turn: [.turn, .river]
        case .river: [.river]
        case .preflop: []
        }
        func fraction(for count: Int) -> Double {
            count == 1 ? spr : expm1(log1p(2 * spr) / Double(count)) / 2
        }
        var streetCount = streets.count
        while streetCount > 1 && fraction(for: streetCount) * calledPot < state.bigBlind {
            streetCount -= 1
        }
        let potFraction = fraction(for: streetCount)
        var pot = calledPot
        var remaining = stack
        bets = streets.prefix(streetCount).enumerated().map { index, street in
            let amount = index == streetCount - 1 ? remaining : min(remaining, potFraction * pot)
            let bet = Bet(street: street, amount: amount, potFraction: potFraction)
            remaining -= amount
            pot += 2 * amount
            return bet
        }
    }

    /// Route Round 9 classifications to the corresponding barrel or caution line.
    public func runoutPlan(from analysis: RunoutAnalysis) -> RunoutPlan? {
        guard bets.count > 1, analysis.street == street else { return nil }
        let dirty = Set(analysis.dirtyOuts.map(\.card))
        let clean = analysis.cleanOuts + analysis.bestRunouts.filter {
            !$0.isCleanOut && !dirty.contains($0.card) && ($0.impact == .best || $0.impact == .favorable)
        }
        let scary = analysis.scareRunouts + analysis.dirtyOuts.filter { $0.impact != .scare }
        return RunoutPlan(clean: clean, scary: scary)
    }
}
