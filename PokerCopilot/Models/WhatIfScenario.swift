import Foundation
import PokerEngine

enum WhatIfProfile: String, CaseIterable, Identifiable {
    case tight = "Tight", loose = "Loose", aggressive = "Aggressive", passive = "Passive", unknown = "Unknown"

    var id: Self { self }
    var profile: PlayerProfile {
        switch self {
        case .tight: PlayerProfile(style: .rock)
        case .loose: PlayerProfile(style: .looseAggressive)
        case .aggressive: PlayerProfile(style: .maniac)
        case .passive: PlayerProfile(style: .callingStation)
        case .unknown: .unknown
        }
    }
}

struct WhatIfScenario {
    let original: GameState
    let foldedInvestment: Double
    var profiles: [Int: WhatIfProfile] = [:]
    var pot: String
    var toCall: String
    var heroStack: String

    init(original: GameState, foldedInvestment: Double) {
        self.original = original
        self.foldedInvestment = foldedInvestment
        pot = Self.input(original.pot)
        toCall = Self.input(original.toCall)
        heroStack = Self.input(original.heroStack)
    }

    mutating func reset() { self = Self(original: original, foldedInvestment: foldedInvestment) }

    func game() throws -> GameState {
        let pot = try Self.amount(pot, original: original.pot)
        let toCall = try Self.amount(toCall, original: original.toCall)
        let heroStack = try Self.amount(heroStack, original: original.heroStack)
        guard heroStack > 0 else { throw InputError.emptyHeroStack }
        var game = original
        for index in game.opponents.indices {
            if let profile = profiles[index] { game.opponents[index].profile = profile.profile }
        }
        if toCall != original.toCall {
            let previousBet = original.heroCommitted + original.toCall
            let newBet = original.heroCommitted + toCall
            for index in game.opponents.indices where previousBet > 0 {
                let opponent = game.opponents[index]
                let blind = postedBlind(for: opponent)
                // Resize the wager above a blind, not the blind itself or shorter calls.
                if opponent.committed > blind && abs(opponent.committed - previousBet) < 1e-8 {
                    game.opponents[index].committed = max(blind, newBet)
                }
            }
        }
        game.pot = pot
        game.toCall = toCall
        game.heroStack = heroStack

        let normalized = game.normalized
        if toCall != original.toCall && normalized.toCall > toCall + 1e-8 {
            throw InputError.callBelowMinimum
        }
        if (pot != original.pot || toCall != original.toCall) &&
            (pot <= 0 || pot + 1e-8 < max(minimumPot(for: game), game.heroCommitted + toCall + foldedInvestment)) {
            throw InputError.potTooSmall
        }
        return normalized
    }

    private func postedBlind(for opponent: Opponent) -> Double {
        guard original.board.isEmpty, opponent.preflopAction == .unknown else { return 0 }
        if opponent.position == .bigBlind { return original.bigBlind }
        if opponent.position == .smallBlind || (original.tableSize == 2 && opponent.position == .button) {
            return original.smallBlind
        }
        return 0
    }

    private func minimumPot(for game: GameState) -> Double {
        var commitments = game
        commitments.pot = 0
        return commitments.normalized.pot + foldedInvestment
    }

    private static func input(_ amount: Double) -> String { NSDecimalNumber(value: amount).stringValue }

    private static func amount(_ text: String, original: Double) throws -> Double {
        if text == input(original), original.isFinite, original >= 0 { return original }
        guard let amount = MoneyEntry.parse(text) else { throw InputError.invalidAmount }
        return NSDecimalNumber(decimal: amount).doubleValue
    }

    enum InputError: LocalizedError {
        case invalidAmount, callBelowMinimum, potTooSmall, emptyHeroStack

        var errorDescription: String? {
            switch self {
            case .invalidAmount: "Enter non-negative amounts with up to two decimal places."
            case .callBelowMinimum: "The call must cover the remaining recorded wager or blind."
            case .potTooSmall: "The pot must be positive and include the call you’re facing and the chips already committed."
            case .emptyHeroStack: "Enter a hero stack above zero to explore a decision."
            }
        }
    }
}

struct WhatIfResult {
    let recommendation: Recommendation
    let continueEV: Double
    let rangeCoverage: [Double]

    init(game: GameState, recommendation: Recommendation) {
        self.recommendation = recommendation
        continueEV = recommendation.callEV ?? recommendation.equity.equity * game.pot
        let blocked = game.hero.cards + game.board + game.deadCards
        let unseen = 52 - Set(blocked).count
        let possible = Double(unseen * (unseen - 1) / 2)
        rangeCoverage = recommendation.opponentRanges.map { range in
            range.combos(excluding: CardSet(blocked)).reduce(0) { $0 + $1.weight } / possible
        }
    }

    func evDelta(from original: Self) -> Double { continueEV - original.continueEV }
}
