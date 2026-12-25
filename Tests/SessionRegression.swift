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
        let presetPrefill = MoneyEntry.prefill(1_000_000.25)
        precondition(presetPrefill == "1000000.25" && MoneyEntry.parse(presetPrefill) == Decimal(string: "1000000.25"))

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
        precondition(components.scheme == "https" && components.host == "river.mynk322.in" && components.path == "/")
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
        precondition(restored.saved[0].reviewedAt != nil, "Recording actual play must persist the review date")
        restored.deleteHands(at: IndexSet(integer: 0))
        precondition(restored.sessions[0].handIDs.isEmpty, "Deleting hands must remove dangling session links")
        precondition(TableStore(defaults: defaults).sessions[0].handIDs.isEmpty)
        print("Session regressions passed: v1 migration, money validation, decimal P&L, session editing, currency-safe links, leak focus, replay privacy, persistence, and deletion")
        try bankrollAndRecap()
        try postSessionLeakAnalysis()
        try untimedWinRate()
        homeGameLedger()
        weeklyProgress(defaults: defaults)
        print("Bankroll regressions passed: duration migration, currency-safe curve and win rates, advice and leak trends, weekly study, and recap spot selection")
    }

    @MainActor private static func homeGameLedger() {
        let suite = "River.HomeGameRegression.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = TableStore(defaults: defaults)
        let preset = TablePreset(name: "Friday home game", smallBlind: 1, bigBlind: 2, currency: "USD",
                                 playerCount: 6, defaultStack: 300)
        store.upsertTablePreset(preset)
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        precondition(store.startHomeGame(presetID: UUID(), buyIn: 200, now: start) == nil)
        precondition(store.startHomeGame(presetID: preset.id, buyIn: 0, now: start) == nil)
        store.updateTable { $0.dealerSeat = 4 }
        let beforeRejectedStart = store.table
        precondition(!preset.allowsHomeGameBuyIn(2) && store.startHomeGame(presetID: preset.id, buyIn: 2, now: start) == nil,
                     "Posting the entire buy-in would leave no editable stack")
        precondition(!preset.allowsHomeGameBuyIn(1) && store.startHomeGame(presetID: preset.id, buyIn: 1, now: start) == nil,
                     "Quick Entry would replace a partial post with a full blind")
        precondition(store.liveSession == nil && store.table == beforeRejectedStart)
        store.updateTable { $0.dealerSeat = 3 }
        let session = store.startHomeGame(presetID: preset.id, buyIn: 200, now: start)!
        precondition(session.isLive && session.homeGame?.presetID == preset.id && session.title == preset.name)
        precondition(session.bigBlind == 2 && store.table.bigBlind == 2)
        store.updateTable { $0.hero = TableState().hero }
        precondition(store.table.engineState?.heroStack == 200, "Hero stack must match the actual buy-in")
        precondition(store.table.players.allSatisfy { $0.stack == 300 }, "The preset still supplies opponent stacks")
        precondition(session.settledNet == nil && session.bbPerHour == nil && session.durationLabel == nil)
        precondition(session.elapsed(at: start.addingTimeInterval(90)) == 90)
        precondition(session.elapsed(at: start.addingTimeInterval(-1)) == 0)
        precondition(store.startHomeGame(presetID: preset.id, buyIn: 200, now: start) == nil)
        precondition(!store.recordRebuy(sessionID: session.id, amount: 0, now: start))
        precondition(!store.recordRebuy(sessionID: session.id, amount: .nan, now: start))
        precondition(!store.recordRebuy(sessionID: session.id, amount: MoneyEntry.maximum, now: start))
        precondition(store.recordRebuy(sessionID: session.id, amount: Decimal(string: "50.25")!, now: start))
        precondition(store.recordRebuy(sessionID: session.id, amount: Decimal(string: "25.75")!, now: start))
        store.saveHand()
        store.deleteTablePreset(id: preset.id)
        let restored = TableStore(defaults: defaults)
        let live = restored.liveSession!
        precondition(live.id == session.id && live.title == preset.name && live.totalBuyIn == 276 && live.homeGame?.rebuys.count == 2)
        precondition(live.handIDs == [restored.saved[0].id])
        var recap = SessionRecapSummary(session: live, hands: restored.saved)
        precondition(recap.biggestPotHand?.id == restored.saved[0].id && recap.shareURL.host == "river.mynk322.in")
        precondition(BankrollAnalytics.summarize(sessions: restored.sessions, hands: [], currency: "USD").points.isEmpty)
        precondition(CurrencyPerformance.totals(restored.sessions).isEmpty)
        let end = start.addingTimeInterval(1_800)
        precondition(!restored.cashOutHomeGame(sessionID: session.id, amount: -1, now: end))
        precondition(restored.cashOutHomeGame(sessionID: session.id, amount: 200, now: end))
        precondition(!restored.recordRebuy(sessionID: session.id, amount: 25, now: end))
        precondition(!restored.cashOutHomeGame(sessionID: session.id, amount: 250, now: end))
        let finished = TableStore(defaults: defaults).sessions[0]
        precondition(!finished.isLive && finished.settledNet == -76 && finished.bbPerHour == -76)
        precondition(finished.settledDurationSeconds == 1_800 && finished.durationLabel == "30m 0s")
        recap = SessionRecapSummary(session: finished, hands: restored.saved)
        precondition(recap.biggestPotHand?.id == restored.saved[0].id && recap.shareURL.host == "river.mynk322.in")
        var instant = finished
        instant.homeGame?.endedAt = start
        precondition(instant.bbPerHour == nil && instant.settledDurationSeconds == 0)
        let other = PokerSession(date: end, currency: "USD", buyIn: 100, cashOut: 160, durationMinutes: 60, bigBlind: 1)
        var openCanadianGame = live
        openCanadianGame.currency = "CAD"
        precondition(BankrollAnalytics.defaultCurrency(sessions: [openCanadianGame, other], fallback: "CAD") == "USD",
                     "An open game must not hide completed bankroll history")
        precondition(BankrollAnalytics.defaultCurrency(sessions: [openCanadianGame], fallback: "USD") == "CAD")
        precondition(BankrollAnalytics.defaultCurrency(sessions: [], fallback: "USD") == "USD")
        let summary = BankrollAnalytics.summarize(sessions: [other, finished], hands: [], currency: "USD")
        precondition(summary.points.map(\.cumulativeNet) == [-76, -16])
        precondition(summary.bbPerHour! > Decimal(14) && summary.bbPerHour! < Decimal(15),
                     "Weight total big blinds won by total elapsed time, not by number of sessions")

        let blindCases: [(players: Int, dealer: Int, buyIn: Decimal, behind: Double, posted: Double)] = [
            (6, 4, 200, 198, 2), (6, 4, Decimal(string: "2.01")!, 0.01, 2), (2, 0, 200, 199.25, 0.75)
        ]
        for scenario in blindCases {
            let stakes = TablePreset(name: "Blinds", smallBlind: 0.75, bigBlind: 2, currency: "USD",
                                      playerCount: scenario.players, defaultStack: 300)
            restored.upsertTablePreset(stakes)
            restored.updateTable { $0.dealerSeat = scenario.dealer }
            let gameSession = restored.startHomeGame(presetID: stakes.id, buyIn: scenario.buyIn, now: end)!
            restored.updateTable { $0.hero = TableState().hero }
            let game = restored.table.engineState!
            precondition(abs(game.heroStack - scenario.behind) < 0.000_001 && game.heroCommitted == scenario.posted,
                         "Posted blinds are part of the buy-in, not chips added on top")
            precondition(restored.cashOutHomeGame(sessionID: gameSession.id, amount: 0, now: end))
        }
        print("Home-game ledger regressions passed: presets, persistence, rebuys, linked hands, cash-out, duration, cumulative P&L, and BB/hr")
    }

    static func bankrollAndRecap() throws {
        let legacy = PokerSession()
        let legacyJSON = try JSONEncoder().encode(legacy)
        let decoded = try JSONDecoder().decode(PokerSession.self, from: legacyJSON)
        precondition(decoded.durationMinutes == nil && decoded.durationLabel == nil)
        precondition(decoded.handsPlayed == nil && decoded.bigBlind == nil)
        let date = Date(timeIntervalSince1970: 1000)

        var low = SavedHand(table: TableState())
        low.date = date
        low.advice = HandAdvice(action: .fold, amount: 0, reason: "")
        low.actualAction = .call
        var high = SavedHand(table: TableState())
        high.date = date.addingTimeInterval(10)
        high.table.pot = 80
        high.advice = low.advice
        high.actualAction = .fold
        var unplayable = SavedHand(table: TableState())
        unplayable.table.pot = 100
        unplayable.table.hero[0] = nil
        var unlinked = SavedHand(table: TableState())
        unlinked.table.pot = 200
        let hands = [unplayable, unlinked, high, low]
        let firstID = UUID(uuidString: "00000000-0000-0000-0000-000000000001")!
        let secondID = UUID(uuidString: "00000000-0000-0000-0000-000000000002")!
        let first = PokerSession(id: firstID, date: date, name: "First", cashOut: 160)
        var second = PokerSession(id: secondID, date: date, name: "Second", cashOut: 275,
                                  handIDs: [high.id, low.id, unplayable.id, high.id, UUID()], durationMinutes: 150)
        let euros = PokerSession(currency: "EUR", cashOut: 999)
        let summary = BankrollAnalytics.summarize(sessions: [second, euros, first], hands: hands, currency: "USD")
        precondition(summary.points.map(\.id) == [firstID, secondID])
        precondition(summary.points.map(\.cumulativeNet) == [-40, 35] && summary.totalNet == 35 && summary.sessionCount == 2)
        let chartLocale = Locale(identifier: "en_US")
        precondition(summary.points.map { $0.accessibilityValue(currency: "USD", locale: chartLocale) } ==
                     ["First, -$40.00 cumulative", "Second, +$35.00 cumulative"])
        precondition(summary.hourlyRate == 30, "Exclude the untimed session from both parts of the hourly rate")
        precondition(summary.averageNetPerSession == Decimal(string: "17.50"))
        precondition(summary.adviceAlignmentRate == 0.5 && summary.adviceAlignmentDelta == 1)
        precondition(summary.biggestLeakImproved?.action == .fold && summary.biggestLeakImproved?.differenceRateDrop == 1)
        let encoded = try JSONEncoder().encode(second)
        let roundTrip = try JSONDecoder().decode(PokerSession.self, from: encoded)
        precondition(roundTrip.durationMinutes == 150 && roundTrip.durationLabel == "2h 30m")

        let recap = SessionRecapSummary(session: second, hands: hands)
        precondition(recap.reviewedCount == 2 && recap.adviceMatchPercent == 50)
        let patchedRecap = SessionRecapSummary(session: second, hands: hands, topLeakPatched: "Flop call decisions")
        precondition(patchedRecap.topLeakPatched == "Flop call decisions")
        precondition(recap.biggestPotHand?.id == high.id, "Use the highest playable linked pot, not a larger incomplete or unlinked hand")
        let url = recap.replayURL!
        precondition(recap.shareURL == url && recap.shareURL.host == "river.mynk322.in")
        precondition(url.absoluteString.hasPrefix("https://river.mynk322.in/?"))
        precondition(url.query?.hasPrefix("spot=1&") == true)
        precondition(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "pot" }?.value == "80.0")
        var folded = SavedHand(table: TableState())
        folded.table.pot = 1_000
        for index in folded.table.players.indices { folded.table.players[index].isInHand = false }
        var inferred = SavedHand(table: TableState())
        inferred.table.street = .preflop
        inferred.table.pot = 0
        inferred.table.heroCommitted = 40
        let beforeFlop = SessionRecapSummary(session: PokerSession(handIDs: [folded.id, low.id, inferred.id]), hands: [folded, low, inferred])
        precondition(beforeFlop.biggestPotHand?.id == inferred.id, "Rank by normalized pot and skip pots without an active opponent")
        let normalizedPot = beforeFlop.biggestPotHand!.table.pot
        let preflopQuery = URLComponents(url: beforeFlop.replayURL!, resolvingAgainstBaseURL: false)?.queryItems
        precondition(normalizedPot > low.table.pot && preflopQuery?.first { $0.name == "pot" }?.value == String(normalizedPot),
                     "Share a preflop spot with the same normalized pot shown on the card")

        let empty = BankrollAnalytics.summarize(sessions: [], hands: [], currency: "USD")
        precondition(empty.points.isEmpty && empty.totalNet == 0 && empty.hourlyRate == nil && empty.averageNetPerSession == nil)
        precondition(empty.adviceAlignmentRate == nil && empty.adviceAlignmentDelta == nil && empty.biggestLeakImproved == nil)
        second.stakes = "unknown"
        second.durationMinutes = 0
        second.handIDs = [unplayable.id]
        let invalid = BankrollAnalytics.summarize(sessions: [second], hands: [low, unplayable], currency: "USD")
        precondition(!second.isValid && second.durationLabel == nil && invalid.hourlyRate == nil)
        precondition(invalid.averageNetPerSession == 75, "Average P&L must not depend on parseable stakes or duration")
        var relinked = second
        relinked.handIDs += [low.id, high.id]
        let relinkedSummary = BankrollAnalytics.summarize(sessions: [relinked], hands: hands, currency: "USD")
        precondition(relinkedSummary.averageNetPerSession == invalid.averageNetPerSession,
                     "Linking more study hands must not change the average session result")
        precondition(invalid.adviceAlignmentRate == 0 && invalid.adviceAlignmentDelta == nil && invalid.biggestLeakImproved == nil)
        let noReplay = SessionRecapSummary(session: second, hands: hands)
        precondition(noReplay.biggestPotHand?.id == unplayable.id && noReplay.replayURL == nil && noReplay.adviceMatchPercent == nil)
        let noHands = SessionRecapSummary(session: second, hands: [])
        precondition(noHands.reviewedCount == 0 && noHands.biggestPotHand == nil && noHands.replayURL == nil)
        precondition(noReplay.shareURL.absoluteString == "https://river.mynk322.in" && noHands.shareURL == noReplay.shareURL)
        precondition(noReplay.topLeakPatched == nil && noHands.topLeakPatched == nil)
    }

    static func postSessionLeakAnalysis() throws {
        var table = TableState()
        table.setPlayerCount(2)
        table.street = .river
        table.board[3] = PlayingCard(rank: "9", suit: "d")
        table.board[4] = PlayingCard(rank: "3", suit: "c")
        table.players[0].committed = 8
        table.players[0].streetAction = "bet"
        func reviewed(_ advice: ReviewAction, _ actual: ReviewAction) -> SavedHand {
            var hand = SavedHand(table: table)
            hand.advice = HandAdvice(action: advice, amount: 8, reason: "Review")
            hand.actualAction = actual
            return hand
        }
        let missed = reviewed(.call, .fold)
        let repeatMiss = reviewed(.call, .fold)
        let matched = reviewed(.call, .call)
        let unreviewed = SavedHand(table: table)
        var invalid = reviewed(.call, .fold)
        invalid.table.hero[0] = nil
        let analysis = PostSessionLeakAnalysis.analyze([missed, unreviewed, matched, repeatMiss, invalid])
        precondition(analysis.reviewedCount == 4 && analysis.matchedCount == 1 && analysis.riverAccuracyPercent == 25)
        precondition(analysis.leaks.count == 1 && analysis.leaks[0].handCount == 2)
        let leak = analysis.leaks[0]
        precondition(leak.street == .river && leak.heroPosition == table.heroPosition && leak.advisedAction == .call)
        precondition(Set(leak.hands.map(\.id)) == [missed.id, repeatMiss.id])
        let expectedLoss = try [missed, repeatMiss].reduce(0.0) { sum, hand in
            let ev = try LeakDrillSpot.saved(hand, category: "", reason: "")!.evaluate()
            return sum + ev.value(for: ev.best) - ev.value(for: .fold)
        }
        precondition(expectedLoss > 0 && abs(analysis.totalEstimatedEVSavedBB - expectedLoss) < 1e-9)

        let more = [missed, repeatMiss, reviewed(.bet, .fold), reviewed(.raise, .fold), reviewed(.allIn, .fold)]
        let top = PostSessionLeakAnalysis.analyze(more)
        precondition(top.leaks.count == 3 && top.leaks.first?.id == leak.id)
        precondition(top.leaks.map(\.id) == PostSessionLeakAnalysis.analyze(more.reversed()).leaks.map(\.id))
        let empty = PostSessionLeakAnalysis.analyze([unreviewed])
        precondition(empty.reviewedCount == 0 && empty.riverAccuracyPercent == nil && empty.leaks.isEmpty)
        precondition(PostSessionLeakAnalysis.analyze([invalid]).leaks.isEmpty)
        precondition(PostSessionLeakAnalysis.analyze([matched]).leaks.isEmpty)
        var allInCall = reviewed(.fold, .allIn)
        allInCall.table.heroStack = 2
        let allInEV = try LeakDrillSpot.saved(allInCall, category: "", reason: "")!.evaluate()
        precondition(PostSessionLeakAnalysis.analyze([allInCall]).totalEstimatedEVSavedBB ==
                     allInEV.value(for: allInEV.best) - allInEV.value(for: .call))
        var unavailableRaise = allInCall
        unavailableRaise.actualAction = .raise
        precondition(PostSessionLeakAnalysis.analyze([unavailableRaise]).totalEstimatedEVSavedBB ==
                     allInEV.value(for: allInEV.best) - allInEV.value(for: .call))
        print("Post-session leak analysis regressions passed: review accuracy, grouped EV, top three, and unavailable actions")
    }

    static func untimedWinRate() throws {
        var winner = PokerSession(cashOut: 260, handsPlayed: 100, bigBlind: 2)
        let loser = PokerSession(cashOut: 180, handsPlayed: 300, bigBlind: 1)
        let partial = PokerSession(cashOut: 400, handsPlayed: 100)
        let otherCurrency = PokerSession(currency: "EUR", cashOut: 280, handsPlayed: 80, bigBlind: 4)
        let locale = Locale(identifier: "en_US")
        func summarize(_ sessions: [PokerSession]) -> BankrollSummary {
            BankrollAnalytics.summarize(sessions: sessions, hands: [], currency: "USD")
        }
        let untimed = summarize([winner, loser, partial, otherCurrency])
        precondition(untimed.hourlyRate == nil && untimed.bbPerHundred == Decimal(string: "2.5"))
        precondition(untimed.formattedWinRate(locale: locale) == "+2.5 BB/100")
        precondition(summarize([loser]).formattedWinRate(locale: locale) == "-6.67 BB/100")
        let even = PokerSession(handsPlayed: 100, bigBlind: 2)
        precondition(summarize([even]).formattedWinRate(locale: locale) == "0 BB/100")
        precondition(summarize([partial]).formattedWinRate(locale: locale) == nil)
        let restored = try JSONDecoder().decode(PokerSession.self, from: JSONEncoder().encode(winner))
        precondition(restored.isValid && restored.handsPlayed == 100 && restored.bigBlind == 2)
        precondition(!PokerSession(handsPlayed: 0, bigBlind: 2).isValid)
        precondition(!PokerSession(handsPlayed: 100, bigBlind: 0).isValid)
        winner.durationMinutes = 60
        precondition(summarize([winner, loser]).formattedWinRate(locale: locale) == "+$60.00/hr")
        print("Untimed win rate regressions passed: weighted BB/100 formatting and hourly precedence")
    }

    @MainActor static func weeklyProgress(defaults: UserDefaults) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        calendar.firstWeekday = 2
        let now = calendar.date(from: DateComponents(year: 2026, month: 5, day: 20, hour: 12))!
        let monday = now.addingTimeInterval(-2 * 86_400)
        let tuesday = now.addingTimeInterval(-86_400)
        var old = SavedHand(table: TableState())
        old.date = now.addingTimeInterval(-3 * 86_400)
        old.actualAction = .call
        var reviewed = old
        reviewed.id = UUID()
        reviewed.reviewedAt = monday
        var unreviewed = SavedHand(table: TableState())
        unreviewed.date = now
        var future = reviewed
        future.reviewedAt = now.addingTimeInterval(60)

        let drills = LeakDrillStore(defaults: defaults, calendar: calendar)
        let evaluation = TrainerEvaluation(values: [.init(action: .call, value: 1)], equity: 0.5, hand: "Pair", explanation: "")
        drills.recordAnswer(spotID: "invalid", action: .raise, evaluation: evaluation, now: now)
        drills.recordAnswer(spotID: "drill", action: .call, evaluation: evaluation, now: tuesday)
        let restored = LeakDrillStore(defaults: defaults, calendar: calendar)
        precondition(restored.studyDays == [DailyTrainerStore.dayKey(tuesday, calendar: calendar)])
        let digest = WeeklyProgressDigest(hands: [old, reviewed, unreviewed, future],
                                          trainerDays: [DailyTrainerStore.dayKey(monday, calendar: calendar)],
                                          drillDays: restored.studyDays, leakDrillsMastered: 1,
                                          leakDrillsTotal: 5, now: now, calendar: calendar)
        precondition(digest.studyStreakDays == 2 && digest.handsReviewedThisWeek == 1)
        precondition(digest.leakDrillsMastered == 1 && digest.leakDrillsTotal == 5)
        let empty = WeeklyProgressDigest(hands: [], trainerDays: [], drillDays: [], leakDrillsMastered: 0,
                                         leakDrillsTotal: 5, now: now, calendar: calendar)
        precondition(empty.studyStreakDays == 0 && empty.handsReviewedThisWeek == 0)
    }
}
