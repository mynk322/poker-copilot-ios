import Foundation
import PokerEngine

struct ReplaySpot: Identifiable {
    let table: TableState
    let isEstimated: Bool
    let actualAction: ReviewAction?
    let actualAmount: Double?
    var id: Street { table.street }
    var shareURL: URL? {
        guard let game = table.engineState, game.heroStack > 0,
              game.pot >= game.toCall, Set(game.hero.cards + game.board).count == game.board.count + 2 else { return nil }
        return SavedHand(table: table).decisionSnapshot.replayURL
    }
    var challengeURL: URL? {
        var hand = SavedHand(table: table)
        hand.actualAction = actualAction
        hand.actualAmount = actualAmount
        return hand.challengeURL
    }

    static func timeline(for hand: SavedHand) -> [Self] {
        Street.allCases.prefix(hand.table.street.rawValue + 1).map { street in
            let visible = hand.table.board.prefix(street.cardCount)
            let recorded = street == hand.table.street ? hand.table : hand.earlierStreets.last {
                $0.street == street && $0.hero == hand.table.hero && $0.currency == hand.table.currency &&
                    $0.board.prefix(street.cardCount).elementsEqual(visible)
            }
            let board = Array(visible) + Array(repeating: nil, count: 5 - visible.count)
            var estimate = hand.table
            estimate.setStreet(street)
            estimate.board = board
            if var recorded {
                recorded.board = board
                if street == hand.table.street || recorded.engineState != nil || estimate.engineState == nil {
                    return Self(table: recorded, isEstimated: false,
                                actualAction: street == hand.table.street ? hand.actualAction : nil,
                                actualAmount: street == hand.table.street ? hand.actualAmount : nil)
                }
            }
            return Self(table: estimate, isEstimated: true, actualAction: nil, actualAmount: nil)
        }
    }
}

struct ReplayAnalysis {
    let equity: Double
    let continueEV: Double
    let advice: HandAdvice

    static func evaluate(_ table: TableState, options: EquityOptions = .interactive) async throws -> Self? {
        guard let game = table.engineState else { return nil }
        let result = try await Advisor.recommendAsync(game, options: options)
        return Self(equity: result.equity.equity,
                    continueEV: result.callEV ?? result.equity.equity * game.pot,
                    advice: HandAdvice(result))
    }
}

struct ReplaySwing {
    let equity: Double
    let ev: Double

    static func timeline(_ results: [Street: ReplayAnalysis]) -> [Street: Self] {
        var swings: [Street: Self] = [:]
        for (previous, street) in zip(Street.allCases, Street.allCases.dropFirst()) {
            guard let before = results[previous], let after = results[street] else { continue }
            swings[street] = Self(equity: after.equity - before.equity, ev: after.continueEV - before.continueEV)
        }
        return swings
    }

    static func biggest(in swings: [Street: Self], by metric: KeyPath<Self, Double>) -> Street? {
        var biggest: Street?
        var magnitude = 0.0
        for street in Street.allCases {
            guard let swing = swings[street], abs(swing[keyPath: metric]) > magnitude else { continue }
            magnitude = abs(swing[keyPath: metric])
            biggest = street
        }
        return biggest
    }
}
