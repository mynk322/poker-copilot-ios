import Foundation

@main
struct TablePresetsRegression {
    @MainActor static func main() throws {
        let suite = "River.TablePresetsRegression.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        let encoder = JSONEncoder()
        var legacyTable = TableState()
        legacyTable.currency = "EUR"
        legacyTable.players[0].name = "Legacy seat"
        let legacyHand = SavedHand(table: legacyTable)
        let legacySession = PokerSession(name: "Home game", currency: "EUR", buyIn: 200, handIDs: [legacyHand.id])
        var legacyStreet = legacyTable
        legacyStreet.setStreet(.preflop)
        let original: [String: Data] = [
            "river.table.v1": try encoder.encode(legacyTable),
            "river.table.streets.v1": try encoder.encode([legacyStreet]),
            "river.hands.v1": try encoder.encode([legacyHand]),
            "river.sessions.v1": try encoder.encode([legacySession])
        ]
        for (key, data) in original { defaults.set(data, forKey: key) }

        let store = TableStore(defaults: defaults)
        precondition(store.table == legacyTable && store.table.players.allSatisfy { $0.regularID == nil })
        precondition(store.saved.first?.table == legacyTable && store.sessions.first?.handIDs == [legacyHand.id])
        precondition(store.regulars.isEmpty && store.tablePresets.isEmpty)
        let limited = RegularPlayer(name: "  \(String(repeating: "é", count: 25))  ",
                                    note: "\n \(String(repeating: "a", count: 125))\n")
        precondition(limited.name.count == 24 && limited.note?.count == 120 && limited.style == .unknown)
        precondition(RegularPlayer(name: "  Ada  ", note: " \n ").note == nil)
        let regular = RegularPlayer(name: "\n Ada  ", style: .tag, note: "  Folds to 3-bets.\n")
        store.upsertRegular(regular)
        store.upsertRegular(RegularPlayer(name: " \n "))
        precondition(store.regulars == [regular] && TableStore(defaults: defaults).regulars == [regular])
        precondition(original.allSatisfy { defaults.data(forKey: $0.key) == $0.value },
                     "New collections must not rewrite any preexisting keys")

        store.assignRegular(regular, toSeat: -1)
        store.assignRegular(regular, toSeat: store.table.players.count)
        precondition(store.table == legacyTable)
        store.assignRegular(regular, toSeat: 0)
        precondition(!store.table.isExample && store.table.players[0].name == "Ada" && store.table.players[0].style == .tag)
        precondition(store.table.players[0].note == "Folds to 3-bets." && store.table.players[0].regularID == regular.id)
        precondition(store.table.players[0].stack == legacyTable.players[0].stack && store.table.players[1] == legacyTable.players[1])
        precondition(TableStore(defaults: defaults).table == store.table)
        store.saveHand()
        precondition(store.saved[0].earlierStreets == [legacyStreet], "Seating a regular must not clear street history")

        var setup = store.table
        setup.setPlayerCount(3)
        setup.smallBlind = 2
        setup.bigBlind = 5
        setup.heroStack = 500
        store.saveTablePreset(name: " \n ", from: setup)
        store.saveTablePreset(name: "Invalid stack", from: setup, defaultStack: -.infinity)
        precondition(store.tablePresets.isEmpty)
        store.saveTablePreset(name: "  Friday €2/€5 3-Max  ", from: setup)
        let preset = store.tablePresets[0]
        precondition(preset.name == "Friday €2/€5 3-Max" && preset.defaultStack == 500 && preset.seatedRegulars.count == 1)
        precondition(preset.seatedRegulars[0].seatIndex == 0 && preset.seatedRegulars[0].regularID == regular.id)
        let emptyPreset = TablePreset(name: "Heads up", smallBlind: 1, bigBlind: 2, currency: "USD", playerCount: 2, defaultStack: 100)
        precondition(emptyPreset.regularsSummary == "0 regulars" && preset.regularsSummary == "1 regular")
        let anotherSeat = PresetSeatAssignment(seatIndex: 1, regularID: nil, name: "Lin", style: .nit, note: nil)
        let fullPreset = TablePreset(name: "Full table", smallBlind: 2, bigBlind: 5, currency: "EUR", playerCount: 3,
                                    defaultStack: 500, seatedRegulars: preset.seatedRegulars + [anotherSeat])
        precondition(fullPreset.regularsSummary == "2 regulars")
        store.upsertTablePreset(emptyPreset)
        let reopened = TableStore(defaults: defaults)
        precondition(reopened.tablePresets == [preset, emptyPreset] && reopened.regulars == [regular])

        reopened.assignRegular(regular, toSeat: 3)
        reopened.table.players[0].preflopAction = "raised"
        reopened.table.players[0].streetAction = "called"
        reopened.table.players[0].committed = 50
        reopened.table.players[0].stack = 150
        reopened.table.players[0].isInHand = false
        var expectedSeats = reopened.table.players
        let updated = RegularPlayer(id: regular.id, name: "Ada Updated", style: .callingStation, note: "New read")
        updated.assign(to: &expectedSeats[0])
        updated.assign(to: &expectedSeats[3])
        reopened.upsertRegular(updated)
        precondition(reopened.table.players == expectedSeats, "Roster edits must refresh all linked profiles without changing their hand state")
        let synced = TableStore(defaults: defaults)
        precondition(synced.regulars == [updated] && synced.table.players == expectedSeats)
        reopened.table.heroCommitted = 45
        reopened.table.heroWasPreflopAggressor = true
        let draft = reopened.tableApplyingPreset(preset, to: reopened.table)
        precondition(reopened.table.street == .flop && reopened.table.players[0].committed == 50, "Draft loading must be cancellable")
        reopened.applyTablePreset(preset)
        precondition(reopened.table == draft)
        precondition(draft.smallBlind == 2 && draft.bigBlind == 5 && draft.currency == "EUR")
        precondition(draft.heroStack == 500 && draft.players.count == 2 && draft.dealerSeat == 2)
        precondition(draft.players.allSatisfy { $0.stack == 500 && $0.isInHand && $0.committed == nil && $0.preflopAction == nil && $0.streetAction == nil })
        precondition(draft.street == .preflop && draft.pot == 0 && draft.toCall == 0 && !draft.isExample)
        precondition(draft.allCards.isEmpty && draft.heroCommitted == nil && draft.heroWasPreflopAggressor == nil)
        precondition(draft.players[0].name == updated.name && draft.players[0].style == updated.style && draft.players[0].note == updated.note)
        precondition(draft.players[1].name == "Player 2" && draft.players[1].regularID == nil)
        precondition(defaults.data(forKey: "river.table.streets.v1") == nil && reopened.saved[1].table == legacyTable)

        reopened.deleteRegular(id: regular.id)
        reopened.applyTablePreset(preset)
        precondition(reopened.table.players[0].name == regular.name && reopened.table.players[0].style == regular.style)
        precondition(reopened.table.players[0].note == regular.note && reopened.table.players[0].regularID == regular.id)

        let invalidSeat = PresetSeatAssignment(seatIndex: Int.max, regularID: nil, name: "Unseated", style: .nit, note: nil)
        let edited = TablePreset(id: emptyPreset.id, name: emptyPreset.name, smallBlind: 1, bigBlind: 3, currency: "USD",
                                 playerCount: 2, defaultStack: 130, seatedRegulars: [invalidSeat])
        reopened.upsertTablePreset(edited)
        precondition(reopened.tablePresets == [preset, edited])
        reopened.applyTablePreset(edited)
        precondition(reopened.table.players.count == 1 && reopened.table.players[0].name == "Player 1")
        precondition(reopened.table.heroStack == 130 && reopened.table.players[0].stack == 130)
        reopened.deleteTablePreset(id: edited.id)
        let finalStore = TableStore(defaults: defaults)
        precondition(finalStore.regulars.isEmpty && finalStore.tablePresets == [preset])
        precondition(finalStore.table == reopened.table && finalStore.saved[1].id == legacyHand.id)
        precondition(defaults.data(forKey: "river.sessions.v1") == original["river.sessions.v1"])
        testSeatNameEdits(finalStore)
        testRosterEditDuringSetup(finalStore)
        testStackEditsKeepPresetSeats(finalStore)
        print("Table preset and regulars regression checks passed")
    }

    @MainActor private static func testSeatNameEdits(_ store: TableStore) {
        let regular = RegularPlayer(name: "Mina", style: .lag)
        store.upsertRegular(regular)
        store.assignRegular(regular, toSeat: 0)
        var draft = store.table.players[0]
        draft.name = "Mina A"
        precondition(store.regularID(for: draft) == nil, "A different draft name must not target the existing regular")
        draft.name = " Mina "
        precondition(store.regularID(for: draft) == regular.id, "Returning to the regular's name must restore the link")
        store.savePlayer(draft, toSeat: 0)
        store.saveTablePreset(name: "Same regular", from: store.table)
        precondition(store.table.players[0].name == "Mina" && store.table.players[0].regularID == regular.id)
        precondition(store.tablePresets.last?.seatedRegulars.first?.regularID == regular.id)

        draft.name = "Mina A"
        store.savePlayer(draft, toSeat: 0)
        store.saveTablePreset(name: "Renamed seat", from: store.table)
        precondition(store.table.players[0].name == "Mina A" && store.table.players[0].regularID == nil)
        precondition(store.regulars == [regular] && store.tablePresets.last?.seatedRegulars.isEmpty == true)
    }

    @MainActor private static func testRosterEditDuringSetup(_ store: TableStore) {
        let regular = RegularPlayer(name: "Pat", style: .nit, note: "Old read")
        store.upsertRegular(regular)
        store.assignRegular(regular, toSeat: 0)
        var draft = store.table
        draft.bigBlind = 10
        draft.players[0].stack = 100
        let edited = RegularPlayer(id: regular.id, name: "Pat Lee", style: .tag)
        store.upsertRegular(edited)
        draft.syncRegular(edited)
        store.saveTableSetup(draft, startsNewHand: false)
        let seat = store.table.players[0]
        precondition(seat.name == "Pat Lee" && seat.style == .tag && seat.note == nil && seat.regularID == regular.id)
        precondition(store.table.bigBlind == 10 && seat.stack == 100, "Syncing the roster must preserve setup changes")
    }

    @MainActor private static func testStackEditsKeepPresetSeats(_ store: TableStore) {
        let regular = RegularPlayer(name: "Max", style: .maniac, note: "Old note")
        store.upsertRegular(regular)
        store.assignRegular(regular, toSeat: 0)
        let savedHand = SavedHand(table: store.table)
        store.saveTablePreset(name: "Snapshot", from: store.table)
        let snapshot = store.tablePresets.last!
        store.deleteRegular(id: regular.id)
        store.applyTablePreset(snapshot)
        var draft = store.table.players[0]
        draft.stack = 75
        store.savePlayer(draft, toSeat: 0)
        store.saveTablePreset(name: "Snapshot after stack edit", from: store.table)
        precondition(store.table.players[0].stack == 75 && store.table.players[0].regularID == regular.id)
        precondition(store.tablePresets.last?.seatedRegulars.first == snapshot.seatedRegulars.first)

        let renamed = RegularPlayer(id: regular.id, name: "Max Lee", style: .maniac)
        store.upsertRegular(renamed)
        store.restoreHand(savedHand)
        draft = store.table.players[0]
        draft.stack = 50
        store.savePlayer(draft, toSeat: 0)
        precondition(store.table.players[0].name == "Max" && store.table.players[0].stack == 50)
        precondition(store.table.players[0].regularID == regular.id, "Stack edits must retain the link on restored seats")

        draft.name = renamed.name
        store.savePlayer(draft, toSeat: 0)
        precondition(store.table.players[0].regularID == regular.id, "Matching the current roster name must retain the link")
        draft.name = "Another player"
        store.savePlayer(draft, toSeat: 0)
        precondition(store.table.players[0].regularID == nil, "A name different from both the seat and roster must detach the link")
    }
}
