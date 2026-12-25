import Combine
import Foundation
import PokerEngine

// Run with the macOS Swift compiler; no test runner or third-party dependencies.
@main
struct StateRegression {
    @MainActor static func main() throws {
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
        try quickEntry(defaults: defaults)
        print("State regressions passed: non-destructive streets, street retention, post-fold save readiness, 101-hand retention, persistence, player count, new hand, and quick entry")
    }

    @MainActor static func quickEntry(defaults: UserDefaults) throws {
        let store = TableStore(defaults: defaults)
        store.table = TableState()
        store.setPlayerCount(6)
        store.table.players[0].stack = 0
        store.table.hero = [PlayingCard(rank: "2", suit: "c"), PlayingCard(rank: "3", suit: "c")]
        let line = "AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station"
        let spot = try QuickSpot.parse(line, bigBlind: store.table.bigBlind)
        let draft = try store.table.applying(spot)
        store.apply(draft)
        let table = store.table
        precondition(table.hero.compactMap { $0?.id } == ["As", "Kd"] && table.board.compactMap { $0 }.count == 3)
        precondition(table.street == .flop && table.pot == 24 && table.toCall == 8 && table.heroPosition == "BTN")
        precondition(table.isReady && !table.isExample && table.activeOpponents == 1)
        let villain = table.players.first(where: \.isInHand)!
        precondition(villain.style == .callingStation && villain.streetAction == "bet" && villain.committed == 8)
        store.saveHand()
        precondition(store.saved.first!.earlierStreets.isEmpty, "A typed hand must not inherit the previous hand's streets")
        precondition(table.engineState?.pot == 24 && table.engineState?.toCall == 8 && table.engineState?.heroPosition == .button)
        precondition(draft.clampedPotNote(for: spot) == nil, "A legal pot does not show a clamp note")

        let shortPot = try QuickSpot.parse("AsKd BTN pot 6 call 6", bigBlind: table.bigBlind)
        let clamped = try table.applying(shortPot)
        let legalMinimum = 6 + table.smallBlind
        precondition(clamped.pot == 6 && clamped.engineState?.pot == legalMinimum, "The preview uses the legal minimum without changing the entered amount")
        precondition(clamped.clampedPotNote(for: shortPot) == "Pot raised from \(table.money(6)) to \(table.money(legalMinimum)), the legal minimum.")

        let minimumPot = try QuickSpot.parse("AsKd BTN flop Kc8c8h pot 8 call 8", bigBlind: table.bigBlind)
        let atMinimum = try table.applying(minimumPot)
        precondition(atMinimum.clampedPotNote(for: minimumPot) == nil, "The legal minimum is not a clamp")
        let omittedPot = try QuickSpot.parse("AsKd BB call 4", bigBlind: table.bigBlind)
        let withoutPot = try table.applying(omittedPot)
        precondition(withoutPot.clampedPotNote(for: omittedPot) == nil, "No entered pot means no clamp note")

        let preflop = try table.applying(QuickSpot.parse("QhQs BB call 4 stack 90 vs CO nit", bigBlind: table.bigBlind))
        let raiser = preflop.players.first(where: \.isInHand)!
        precondition(preflop.heroPosition == "BB" && preflop.heroStack == 90 && raiser.style == .nit)
        precondition(raiser.preflopAction == "raised" && raiser.committed == 4 + preflop.bigBlind && preflop.board.allSatisfy { $0 == nil })
        precondition(preflop.engineState?.opponents.first?.position == .cutoff && preflop.engineState?.toCall == 4)

        let open = try table.applying(QuickSpot.parse("7s2d", bigBlind: table.bigBlind))
        precondition(open.activeOpponents == 4 && !open.players[0].isInHand && open.toCall == 0 && open.pot == 0)

        let unnamed = try table.applying(QuickSpot.parse("AsKd BB call 4", bigBlind: table.bigBlind))
        let big = unnamed.bigBlind, small = unnamed.smallBlind
        func recordedRaiser(_ table: TableState) -> Opponent? { table.engineState?.opponents.first { $0.preflopAction == .raised } }
        precondition(unnamed.activeOpponents > 1 && recordedRaiser(unnamed)?.position == .smallBlind, "An unnamed raise is still recorded")
        precondition(unnamed.engineState?.pot == big + (big + 4), "The raising blind's post is counted once")
        let onButton = try table.applying(QuickSpot.parse("AsKd BTN call 6", bigBlind: big))
        precondition(recordedRaiser(onButton)?.position == .bigBlind && onButton.engineState?.pot == small + 6)
        let flop = try table.applying(QuickSpot.parse("AsKd BTN flop Kc8c8h pot 24 call 8", bigBlind: big))
        precondition(flop.activeOpponents > 1 && flop.players.filter { $0.committed == 8 && $0.streetAction == "bet" }.count == 1)
        precondition(flop.engineState?.pot == 24)

        do {
            _ = try table.applying(QuickSpot.parse("AsKd BB vs BB nit"))
            preconditionFailure("Hero and villain cannot share a seat")
        } catch QuickEntryError.sameSeat {}
        var busted = table
        for index in busted.players.indices { busted.players[index].stack = 0 }
        do {
            _ = try busted.applying(QuickSpot.parse("AsKd"))
            preconditionFailure("A busted opponent must not be given chips")
        } catch QuickEntryError.noOpponent {}
        var headsUp = TableState()
        headsUp.setPlayerCount(2)
        let button = try headsUp.applying(QuickSpot.parse("AsKd SB"))
        precondition(button.heroPosition == "BTN / SB")
        do {
            _ = try headsUp.applying(QuickSpot.parse("AsKd CO"))
            preconditionFailure("A two-player table has no cutoff")
        } catch QuickEntryError.noSeat {}
    }
}
