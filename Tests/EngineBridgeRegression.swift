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
        precondition(game.tableSize == 6, "Folded seats must still count toward the dealt table size")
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
        table.players = [table.players[1]]
        table.heroCommitted = 0
        table.players[0].committed = 8
        let allIn = table.engineState!
        precondition(allIn.opponents[0].isAllIn && allIn.opponents[0].committed == 8 && !allIn.canRaise)
        let allInAdvice = try await Advisor.recommendAsync(allIn, options: EquityOptions(maxExactTrials: 0, iterations: 500))
        precondition([ActionKind.call, .fold].contains(allInAdvice.action), "Nobody can call a raise against an all-in opponent")
        table.players[0].stack = 200
        table.players[0].committed = nil
        table.street = .preflop
        table.dealerSeat = 0
        table.toCall = 0
        table.heroCommitted = 0
        let opening = table.engineState!
        precondition(opening.toCall == table.bigBlind - table.smallBlind && opening.heroCommitted == table.smallBlind, "Infer blind posting and call, never an illegal free check")
        let sharedOpening = SavedHand(table: table).decisionSnapshot
        let openingParams = URLComponents(url: sharedOpening.replayURL!, resolvingAgainstBaseURL: false)!.queryItems!
        precondition(sharedOpening.table.toCall == opening.toCall && sharedOpening.table.pot == opening.pot)
        precondition(openingParams.first { $0.name == "call" }!.value == String(opening.toCall), "Shared URLs must use the inferred blind call, not the zero input")
        precondition(table.toCall == 0, "Presentation must not mutate saved inputs")
        table.smallBlind = 0.3
        table.bigBlind = 0.9
        table.toCall = 0.6
        table.heroCommitted = 0.3
        precondition(table.engineState != nil, "Valid decimal blinds must not be blocked by floating point comparisons")
        table.toCall = table.bigBlind
        precondition(table.engineState != nil)
        table.street = .flop
        for count in 2...9 {
            table.players = (1..<count).map { TablePlayer(name: "Player \($0)") }
            for dealer in 0..<count {
                table.dealerSeat = dealer
                let position = table.engineState!.heroPosition
                precondition(table.heroPosition == position.shortName || (count == 2 && table.heroPosition == "BTN / SB" && position == .button), "UI and engine positions must agree")
            }
        }
        table.players = [TablePlayer(name: "Busted", stack: 0, isInHand: false), TablePlayer(name: "Active")]
        table.street = .preflop
        table.dealerSeat = 0
        table.heroCommitted = 0
        table.toCall = 0
        table.smallBlind = 1
        table.bigBlind = 2
        let headsUp = table.engineState!
        precondition(headsUp.tableSize == 2 && headsUp.heroPosition == .button && headsUp.opponents[0].position == .bigBlind)
        precondition(headsUp.heroCommitted == 1 && headsUp.toCall == 1, "A busted third seat must not change heads-up blind posting")
        table.players[1].stack = 0
        table.players[1].committed = 1.5
        table.pot = 2.5
        let shortBlind = table.engineState!
        precondition(shortBlind.toCall == 0.5 && shortBlind.pot == 2.5, "A short all-in blind must not be increased to the full big blind")
        var unknownAllIn = TableState()
        unknownAllIn.street = .preflop
        unknownAllIn.dealerSeat = 0
        unknownAllIn.heroCommitted = 0
        unknownAllIn.toCall = 2
        unknownAllIn.pot = 2.5
        unknownAllIn.players = [TablePlayer(name: "Short SB", stack: 0), TablePlayer(name: "Funded BB")]
        unknownAllIn.players[0].preflopAction = "limped"
        precondition(unknownAllIn.engineState!.pot == 2.5, "An unknown short all-in limp must not inflate an entered pot")
        unknownAllIn.players[0].preflopAction = nil
        precondition(unknownAllIn.engineState!.pot == 2.5 && unknownAllIn.engineState!.opponents[0].committed == 0,
                     "Do not invent a full blind for an all-in player with unknown investment")
        unknownAllIn.players[0].committed = 0.5
        precondition(unknownAllIn.engineState!.pot == 2.5 && unknownAllIn.engineState!.opponents[0].committed == 0.5,
                     "Known all-in blind amounts must still be forwarded")
        unknownAllIn.pot = 0
        unknownAllIn.players[0].committed = nil
        precondition(unknownAllIn.needsPot && unknownAllIn.engineState == nil,
                     "Unknown all-in investments need an entered pot before advice, not an understated blind estimate")
        unknownAllIn.players[0].committed = 0.5
        precondition(!unknownAllIn.needsPot && unknownAllIn.engineState!.pot == 2.5,
                     "A known all-in investment permits exact blind inference without blocking advice")
        unknownAllIn.players[0].committed = nil
        unknownAllIn.players[0].isInHand = false
        precondition(!unknownAllIn.needsPot && unknownAllIn.engineState != nil,
                     "A sitting-out zero-stack seat must not require an all-in investment")
        table.players = [TablePlayer(name: "Small blind", isInHand: false), TablePlayer(name: "Big blind")]
        table.dealerSeat = 0
        table.pot = 0
        let foldedBlind = table.engineState!
        precondition(foldedBlind.pot == 3 && foldedBlind.opponents.count == 1, "A folded blind stays in the pot, not in the equity calculation")
        table.street = .flop
        precondition(table.needsPot && table.engineState == nil, "Postflop advice must ask for the pot instead of recommending from zero")
        table.pot = 20
        precondition(!table.needsPot && table.engineState != nil, "Entering the pot must restore postflop advice")
        print("Engine bridge passed: card codes, future-card isolation, styles/actions, folds, position, amounts, and advice")
    }
}
