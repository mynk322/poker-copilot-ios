import Foundation

@main
struct SessionRegression {
    @MainActor static func main() throws {
        let suite = "River.SessionRegression.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        // The shipped v1 schema has only these three keys, not null placeholders.
        let original = SavedHand(table: TableState())
        var legacy = try JSONSerialization.jsonObject(with: JSONEncoder().encode(original)) as! [String: Any]
        legacy.removeValue(forKey: "advice")
        legacy.removeValue(forKey: "actualAction")
        legacy.removeValue(forKey: "actualAmount")
        defaults.set(try JSONSerialization.data(withJSONObject: [legacy]), forKey: "river.hands.v1")
        let store = TableStore(defaults: defaults)
        precondition(store.saved.count == 1 && store.saved[0].id == original.id && store.saved[0].actualAction == nil)
        precondition(store.sessions.isEmpty, "Existing installs must migrate without losing hands")

        for invalid in ["", "-1", "NaN", "inf", "1e4", "12x", "1.234", "1,000.00", "1000000001"] {
            precondition(MoneyEntry.parse(invalid) == nil, "Reject invalid or partial money input: \(invalid)")
        }
        precondition(MoneyEntry.parse("200,50") == Decimal(string: "200.50"))
        precondition(MoneyEntry.parse("0") == 0 && MoneyEntry.parse("200.50") == Decimal(string: "200.50"))

        var session = PokerSession(name: "Friday", buyIn: Decimal(string: "200.50")!, cashOut: Decimal(string: "281.25")!, handIDs: [original.id])
        precondition(session.net == Decimal(string: "80.75"), "P&L must use exact decimal arithmetic")
        store.saveSession(session)
        session.cashOut = 0
        store.saveSession(session)
        precondition(store.sessions.count == 1 && store.sessions[0].net == -session.buyIn, "Editing replaces a session; a bust is valid")
        var invalid = session
        invalid.buyIn = 0
        store.saveSession(invalid)
        precondition(store.sessions[0].buyIn == session.buyIn, "Invalid input must not overwrite a session")
        var euro = SavedHand(table: TableState())
        euro.table.currency = "EUR"
        store.saved.append(euro)
        session.handIDs = [original.id, original.id, euro.id, UUID()]
        store.saveSession(session)
        precondition(store.sessions[0].handIDs == [original.id], "Links must be unique, existing, and in the same currency")

        var hand = store.saved[0]
        hand.advice = .init(action: .fold, amount: 0, reason: "The price is too high.")
        hand.actualAction = .call
        hand.actualAmount = 8
        store.updateHand(hand)
        let leak = LeakTakeaway.summarize(store.saved.filter { session.handIDs.contains($0.id) })
        precondition(leak.reviewedCount == 1 && leak.differenceCount == 1 && leak.title == "Find the fold.")
        hand.actualAction = .fold
        precondition(LeakTakeaway.summarize([hand]).differenceCount == 0)
        precondition(LeakTakeaway.summarize([original]).reviewedCount == 0, "Unreviewed hands must not imply no leaks")
        hand.advice = .init(action: .raise, amount: 32, reason: "Value")
        precondition(hand.advice!.title(at: hand.table).contains("to"), "Raise advice must use a raise-to label")

        hand.table.players[0].name = "Private opponent"
        hand.table.board[3] = PlayingCard(rank: "K", suit: "d")
        hand.table.board[4] = PlayingCard(rank: "J", suit: "h")
        hand.table.heroCommitted = 12
        hand.table.heroWasPreflopAggressor = true
        let components = URLComponents(url: hand.replayURL!, resolvingAgainstBaseURL: false)!
        let params = Dictionary(uniqueKeysWithValues: components.queryItems!.map { ($0.name, $0.value ?? "") })
        precondition(components.scheme == "https" && components.host == "mynk322.github.io" && components.path == "/poker-copilot-ios/")
        precondition(params["hero"] == "AsQs" && params["board"] == "Qh8c2s" && params["street"] == "flop", "Never expose future street cards")
        precondition(params["pot"] == "24.0" && params["call"] == "8.0" && params["stack"] == "200.0" && params["players"] == "6")
        precondition(params["committed"] == "12.0" && params["aggressor"] == "true" && params["sb"] == "1.0" && params["bb"] == "2.0")
        let sharedOpponents = try JSONSerialization.jsonObject(with: Data(params["opponents"]!.utf8)) as! [[String: Any]]
        precondition(sharedOpponents.count == 5 && sharedOpponents[0]["name"] == nil)
        precondition(!hand.replayURL!.absoluteString.contains("Private"), "Do not share private names or session data")
        hand.table.street = .preflop
        precondition(URLComponents(url: hand.replayURL!, resolvingAgainstBaseURL: false)!.queryItems!.first { $0.name == "board" }!.value == "")
        hand.table.hero[0] = nil
        precondition(hand.replayURL == nil, "Incomplete spots must not be shared as playable hands")
        var missingPot = original
        missingPot.table.pot = 0
        precondition(missingPot.replayURL == nil, "A complete flop without a known pot is not a playable decision")
        missingPot.table.street = .preflop
        precondition(missingPot.replayURL != nil, "Preflop may infer the pot from known blinds")

        let restored = TableStore(defaults: defaults)
        precondition(restored.sessions.count == 1 && restored.sessions[0].cashOut == 0 && restored.sessions[0].handIDs == [original.id])
        precondition(restored.saved[0].actualAction == .call && restored.saved[0].advice?.action == .fold && restored.saved[0].actualAmount == 8)
        restored.deleteHands(at: IndexSet(integer: 0))
        precondition(restored.sessions[0].handIDs.isEmpty, "Deleting hands must remove dangling session links")
        precondition(TableStore(defaults: defaults).sessions[0].handIDs.isEmpty)
        print("Session regressions passed: v1 migration, money validation, decimal P&L, session editing, currency-safe links, leak focus, replay privacy, persistence, and deletion")
    }
}
