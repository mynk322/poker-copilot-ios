import Combine
import Foundation

// Run with the macOS Swift compiler; no test runner or third-party dependencies.
@main
struct StateRegression {
    @MainActor static func main() {
        let suite = "River.StateRegression.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let decoder = JSONDecoder()
        let styleAliases: [(String, PlayerStyle)] = [
            ("Tight", .nit), ("Regular", .tag), ("Aggressive", .lag), ("Recreational", .callingStation),
            ("rock", .nit), ("tightAggressive", .tag), ("looseAggressive", .lag), ("callingStation", .callingStation),
            ("maniac", .maniac), ("unknown", .unknown), ("Unrecognized", .unknown)
        ] + PlayerStyle.allCases.map { ($0.rawValue, $0) }
        for (label, expected) in styleAliases {
            let style = try! decoder.decode(PlayerStyle.self, from: JSONEncoder().encode(label))
            precondition(style == expected)
        }
        let legacySeat = Data(#"{"id":"00A17532-7652-4652-BCBC-9FBD616773F1","name":"Legacy","style":"Tight","stack":149,"isInHand":true}"#.utf8)
        var decodedSeat = try! decoder.decode(TablePlayer.self, from: legacySeat)
        precondition(decodedSeat.style == .nit && decodedSeat.note == nil)
        decodedSeat.note = "Folds to 3-bets"
        precondition((try! decoder.decode(TablePlayer.self, from: JSONEncoder().encode(decodedSeat))) == decodedSeat)
        let store = TableStore(defaults: defaults)
        store.table.heroCommitted = 20
        store.table.toCall = 8
        store.table.players[0].streetAction = "bet"
        store.table.players[0].committed = 28
        for index in store.table.players.indices.dropFirst() {
            store.table.players[index].isInHand = false
        }
        precondition(defaults.data(forKey: "river.hands.v1") == nil && defaults.data(forKey: "river.sessions.v1") == nil)
        var streetUpdates: [TableState] = []
        let observation = store.$table.dropFirst().sink { streetUpdates.append($0) }
        store.setStreet(.flop)
        precondition(store.table.heroCommitted == 20, "Selecting the same street must retain its decision")
        store.setStreet(.turn)
        precondition(store.table.heroCommitted == nil && store.table.toCall == 0 && store.table.players[0].streetAction == nil && store.table.players[0].committed == nil, "A new street must not reuse previous street wagers or actions")
        let reopened = TableStore(defaults: defaults)
        reopened.saveHand()
        precondition(reopened.saved[0].earlierStreets.first?.toCall == 8, "Record the previous decision before clearing, even across relaunch")
        reopened.newHand()
        reopened.saveHand()
        precondition(reopened.saved[0].earlierStreets.isEmpty, "A new hand must not inherit the previous hand's history")
        reopened.restoreHand(reopened.saved[1])
        reopened.saveHand()
        precondition(reopened.saved[0].earlierStreets.first?.toCall == 8, "Restore the saved history along with the table")
        observation.cancel()
        precondition(streetUpdates == [store.table], "Street changes must publish only the final decision")
        store.table.pot = 55
        store.table.heroStack = 172
        store.table.board[3] = PlayingCard(rank: "K", suit: "d")
        store.table.smallBlind = 2
        store.table.bigBlind = 4
        store.table.dealerSeat = 1
        store.table.players[0].style = .nit
        store.table.players[0].note = "Folds to 3-bets"
        store.table.players[0].stack = 149
        store.setPlayerCount(7)
        store.table.players[5].isInHand = false
        let addedPlayer = store.table.players.last!
        store.table.players[0].isInHand = false
        precondition(store.table.activeOpponents == 0)
        var restoredUpdates: [TableState] = []
        let restoration = store.$table.dropFirst().sink { restoredUpdates.append($0) }
        store.setStreet(.flop)
        precondition(store.table.toCall == 8, "Revisiting a recorded flop must restore its call amount")
        precondition(store.table.smallBlind == 2 && store.table.bigBlind == 4 && store.table.dealerSeat == 1,
                     "Rewinding must not undo later blind and dealer corrections")
        precondition(store.table.players[0].style == .nit && store.table.players[0].note == "Folds to 3-bets" && store.table.players[0].stack == 149 &&
                     store.table.players.last == addedPlayer, "Rewinding must preserve profile and lineup corrections")
        precondition(store.table.pot == 24 && store.table.heroCommitted == 20 && store.table.heroStack == 172)
        precondition(store.table.players[0].streetAction == "bet" && store.table.players[0].committed == 28)
        precondition(store.table.players[0].isInHand, "Rewinding to the flop must restore an opponent who folded on the turn")
        precondition(store.table.engineState?.opponents.count == 1, "Restoring the only opponent must make the flop analyzable again")
        restoration.cancel()
        precondition(restoredUpdates == [store.table], "Restoring a street must publish one complete decision")
        precondition(store.table.board[3] == PlayingCard(rank: "K", suit: "d"), "Restoration must retain future board cards")
        store.setStreet(.turn)
        store.saveHand()
        precondition(store.saved[0].earlierStreets.first?.toCall == 8, "Advancing again must keep the recorded flop wagers")
        store.deleteHands(ids: [store.saved[0].id])
        store.table.board[4] = PlayingCard(rank: "J", suit: "h")
        store.setStreet(.river)
        let board = store.table.board
        store.setStreet(.preflop)
        store.setStreet(.river)
        precondition(store.table.board == board, "Street navigation must not delete cards")

        var incomplete = board
        incomplete[4] = nil
        store.setBoard(incomplete)
        precondition(store.table.street == .river, "An earlier-card edit must not downgrade River")
        precondition(!store.table.hasCompleteCards, "Incomplete River must not be treated as ready")
        store.setBoard(board)
        for index in store.table.players.indices { store.table.players[index].isInHand = false }
        precondition(store.table.hasCompleteCards && !store.table.isReady, "Saving a complete won hand is separate from advice readiness")

        for _ in 0..<101 { store.saveHand() }
        precondition(store.saved.count == 101, "The library must not silently drop older hands")
        let restored = TableStore(defaults: defaults)
        precondition(restored.saved.count == 101 && restored.table == store.table, "Cards, player folds, and history must survive relaunch")

        store.setPlayerCount(9)
        precondition(store.table.players.count == 8)
        store.table.dealerSeat = 8
        store.setPlayerCount(2)
        precondition(store.table.players.count == 1 && store.table.dealerSeat == 1)
        let players = store.table.players.map(\.id)
        store.newHand()
        precondition(store.table.hero.allSatisfy { $0 == nil } && store.table.board.allSatisfy { $0 == nil })
        precondition(store.table.pot == 0 && store.table.toCall == 0 && store.table.street == .preflop)
        precondition(store.table.players.map(\.id) == players && store.table.players.allSatisfy(\.isInHand))
        precondition(store.table.players[0].style == .nit && store.table.players[0].note == "Folds to 3-bets")
        store.table.players[0].stack = 0
        store.newHand()
        precondition(!store.table.players[0].isInHand, "Busted seats must sit out the next hand until their stack is replenished")
        print("State regressions passed: non-destructive streets, street retention, post-fold save readiness, 101-hand retention, persistence, player count, and new hand")
    }
}
