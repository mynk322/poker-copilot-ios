import Foundation
import PokerEngine

@main
struct EngineBridgeRegression {
    @MainActor static func main() async throws {
        var table = TableState()
        table.players[0].isInHand = false
        table.players[1].style = .tight
        table.players[1].preflopAction = "raised"
        table.players[1].streetAction = "bet"
        table.heroCommitted = 4
        table.heroWasPreflopAggressor = true
        table.board[3] = PlayingCard(rank: "K", suit: "d")
        table.board[4] = PlayingCard(rank: "J", suit: "h")
        let game = table.engineState!
        precondition(game.hero == HoleCards("AsQs")!)
        precondition(game.board == PokerEngine.Card.parseList("Qh8c2s")!, "Future board cards must not leak into Flop equity")
        precondition(game.opponents.count == 4 && game.opponents[0].profile.style == .rock)
        precondition(game.opponents[0].preflopAction == .raised && game.opponents[0].streetAction == .bet)
        precondition(game.heroCommitted == 4 && game.heroIsPreflopAggressor)
        precondition(game.pot == 24 && game.toCall == 8 && game.heroStack == 200)
        let advice = try await Advisor.recommendAsync(game, options: EquityOptions(maxExactTrials: 0, iterations: 500))
        precondition(advice.equity.equity.isFinite && (0...1).contains(advice.equity.equity))
        precondition(advice.amount <= game.heroStack)
        precondition(abs((advice.requiredEquity ?? 0) - 0.25) < 1e-9)
        table.players[0].stack = 0
        precondition(table.engineState != nil, "Folded zero-stack seats must not block advice")
        table.players[1].stack = 0
        precondition(table.engineState == nil && table.adviceIssue != nil, "Never suggest a raise when the active opponent is all-in")
        table.players[1].stack = 200
        table.street = .preflop
        table.dealerSeat = 0
        table.toCall = 0
        table.heroCommitted = 0
        precondition(table.engineState == nil, "A new hand must not offer a free preflop check outside the big blind")
        table.toCall = table.bigBlind
        precondition(table.engineState != nil)
        table.street = .flop
        for count in 2...9 {
            table.players = (1..<count).map { TablePlayer(name: "Player \($0)") }
            for dealer in 0..<count {
                table.dealerSeat = dealer
                let position = table.engineState!.heroPosition
                precondition(table.heroPosition == position.shortName || (count == 2 && table.heroPosition == "BTN / SB" && position == .smallBlind), "UI and engine positions must agree")
            }
        }
        print("Engine bridge passed: card codes, future-card isolation, styles/actions, folds, position, amounts, and advice")
    }
}
