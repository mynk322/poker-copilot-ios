import Foundation

@main
struct SavedHandInsightsRegression {
    @MainActor static func main() throws {
        let suite = "River.InsightsRegression.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        var original = SavedHand(table: TableState())
        original.advice = .init(action: .call, amount: 8, reason: "Study")
        original.actualAction = .call
        original.actualAmount = 8
        var legacy = try JSONSerialization.jsonObject(with: JSONEncoder().encode(original)) as! [String: Any]
        legacy.removeValue(forKey: "tags")
        var v1 = legacy
        for key in ["advice", "actualAction", "actualAmount"] { v1.removeValue(forKey: key) }
        v1["id"] = UUID().uuidString
        defaults.set(try JSONSerialization.data(withJSONObject: [legacy, v1]), forKey: "river.hands.v1")
        let store = TableStore(defaults: defaults)
        precondition(store.saved.count == 2 && store.saved.allSatisfy { $0.tags.isEmpty })
        precondition(store.saved[0].id == original.id && store.saved[0].date == original.date)
        precondition(store.saved[0].actualAction == .call && store.saved[0].advice?.action == .call && store.saved[0].actualAmount == 8,
                     "Both legacy schemas must preserve all review data without tags")
        store.updateTags(["  bluff  ", "BLUFF", "", "  Missed   Value  ", String(repeating: "x", count: 50)], for: original.id)
        precondition(store.saved[0].tags == ["Bluff", "Missed Value", String(repeating: "x", count: 32)])
        precondition(TableStore(defaults: defaults).saved[0].tags == store.saved[0].tags)
        precondition(store.saved[0].advice?.action == .call, "A tag edit must not replace advice")
        original = store.saved[0]
        precondition(HandTags.available(in: store.saved).filter { HandTags.key($0) == "bluff" }.count == 1)

        var hiddenBoard = original
        precondition([original].filter(SavedHandFilter(query: "  \n").predicate()).count == 1)
        precondition([original].filter(SavedHandFilter(query: "As", street: .river).predicate()).isEmpty)
        hiddenBoard.table.board[3] = PlayingCard(rank: "K", suit: "d")
        precondition(!SavedHandFilter(query: "Kd").matches(hiddenBoard), "Search must not reveal future cards")
        for query in ["as qs", "A♠", "Ace of spades", "flop", "LJ", "missed value", "suited", "  BLUFF flop "] {
            precondition(SavedHandFilter(query: query).matches(original), "Expected search match: \(query)")
        }
        var ten = original
        ten.table.hero[0] = PlayingCard(rank: "T", suit: "s")
        precondition(SavedHandFilter(query: "10s").matches(ten) && SavedHandFilter(query: "T♠").matches(ten))
        precondition(SavedHandFilter(query: "10 of spades").matches(ten) && SavedHandFilter(query: "Ten of spades").matches(ten))
        precondition(SavedHandFilter(query: "AsQs").matches(original))
        precondition(!SavedHandFilter(query: "10s").matches(original), "A visible heart must not match Ts inside the word hearts")
        var mixed = original
        mixed.table.hero = [PlayingCard(rank: "A", suit: "h"), PlayingCard(rank: "2", suit: "s")]
        mixed.table.board = Array(repeating: nil, count: 5)
        precondition(!SavedHandFilter(query: "Ace of spades").matches(mixed), "Spoken cards must match a single visible card")
        for query in ["Ace of spades🏿", "Ace of spades\u{301}", "As🏿", "A♠️", "🃏"] {
            _ = SavedHandFilter(query: query).matches(original) // Arbitrary pasted Unicode must not crash.
        }
        precondition(SavedHandFilter(tag: "bluff", position: "LJ", street: .flop).matches(original))
        precondition(!SavedHandFilter(query: "as", tag: "Bluff", position: "BB").matches(original))
        precondition(!SavedHandFilter(street: .river).matches(original))
        precondition(!SavedHandFilter(query: "not found").matches(original))
        mixed.tags = ["As played", "Ace of spades"]
        precondition(SavedHandFilter(query: "As played").matches(mixed))
        precondition(SavedHandFilter(query: "As played flop").matches(mixed), "Card-like words must still search custom tags")
        precondition(SavedHandFilter(query: "Ace of spades").matches(mixed), "Explicit custom tag names remain searchable")
        mixed.tags = ["Cash game"]
        precondition(!SavedHandFilter(query: "Ace of spades").matches(mixed), "Card tokens must not match fragments of unrelated tags")
        precondition(!SavedHandFilter(query: "As").matches(mixed))
        mixed.tags = ["Cash game Backhand"]
        precondition(!SavedHandFilter(query: "Kh").matches(mixed), "Whole queries must not bypass exact card matching through raw tag substrings")
        precondition(SavedHandFilter(query: "Cash game").matches(mixed))
        mixed.tags = ["10 of spades"]
        mixed.table.street = .river
        precondition(SavedHandFilter(query: "10 of spades river").matches(mixed), "Mixed card-tag searches must canonicalize tag phrases too")
        precondition(SavedHandFilter(query: "Ten of spades river").matches(mixed))
        mixed.tags = ["10s study"]
        precondition(SavedHandFilter(query: "Ts river").matches(mixed) && SavedHandFilter(query: "T♠️ river").matches(mixed))
        var numberedTag = original
        numberedTag.tags = ["Session 9"]
        precondition(!SavedHandFilter(query: "Session 10").matches(numberedTag), "Numeric tag text must never be rewritten as a card rank")
        numberedTag.tags = ["Session 10"]
        precondition(SavedHandFilter(query: "Session 10").matches(numberedTag))

        var difference = original
        difference.id = UUID()
        difference.table.street = .turn
        difference.table.dealerSeat = 0
        difference.table.hero = [PlayingCard(rank: "A", suit: "s"), PlayingCard(rank: "A", suit: "h")]
        difference.actualAction = .fold
        var unreviewed = SavedHand(table: TableState())
        unreviewed.table.hero[1] = PlayingCard(rank: "Q", suit: "d")
        unreviewed.actualAction = .call // No saved advice, so not in the denominator.
        let hands = [original, difference, unreviewed]
        let summary = ActionBreakdown.summary(hands)
        precondition(summary.total == 3 && summary.reviewed == 2 && summary.matched == 1 && summary.different == 1)
        precondition(summary.matchRate == 0.5 && summary.differenceRate == 0.5)
        let positions = ActionBreakdown.rows(hands, by: .position)
        precondition(positions.first { $0.title == "LJ" }?.matchRate == 1)
        precondition(positions.first { $0.title == "BTN" }?.differenceRate == 1)
        let streets = ActionBreakdown.rows(hands, by: .street)
        precondition(streets.map(\.title) == ["Flop", "Turn"] && streets[0].reviewed == 1)
        let types = ActionBreakdown.rows(hands, by: .handType)
        precondition(types.map(\.title) == ["Pocket pair", "Suited", "Offsuit"] && types[2].matchRate == nil)
        precondition(ActionBreakdown.summary([]).matchRate == nil && ActionBreakdown.rows([], by: .position).isEmpty)
        var sizeOnly = original
        sizeOnly.actualAmount = 99
        precondition(ActionBreakdown.summary([sizeOnly]).matched == 1, "Rates compare actions, not sizing")

        let sessions = [PokerSession(currency: "USD", buyIn: Decimal(string: "200.10")!, cashOut: Decimal(string: "250.25")!, handIDs: [original.id]),
                        PokerSession(currency: "USD", buyIn: 100, cashOut: 90),
                        PokerSession(currency: "EUR", buyIn: 200, cashOut: 0)]
        let totals = CurrencyPerformance.totals(sessions)
        precondition(totals.map(\.currency) == ["EUR", "USD"])
        precondition(totals[0].net == -200 && totals[1].net == Decimal(string: "40.15") && totals[1].sessionCount == 2)
        store.saveSession(sessions[0])
        store.saved.append(difference)
        let filtered = store.saved.filter { SavedHandFilter(street: .turn).matches($0) }
        store.deleteHands(ids: Set(filtered.map(\.id)))
        precondition(!store.saved.contains { $0.id == difference.id } && store.saved.contains { $0.id == original.id },
                     "Deleting a filtered row must not use its offset in the full library")
        precondition(store.sessions[0].handIDs == [original.id])
        store.deleteHands(ids: [original.id])
        precondition(TableStore(defaults: defaults).sessions[0].handIDs.isEmpty)
        print("Saved-hand insights passed: legacy migration, tag normalization/persistence, conjunctive search/filters, visible-card privacy, filtered deletion, reviewed denominators, all breakdowns, and currency-safe decimal totals")
    }
}
