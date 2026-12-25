import Foundation
import PokerEngine

@main
struct TrainerRegression {
    @MainActor static func main() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        func date(_ day: Int, month: Int = 3, hour: Int = 12) -> Date {
            calendar.date(from: DateComponents(year: 2026, month: month, day: day, hour: hour))!
        }
        let suite = "trainer-regression-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = DailyTrainerStore(defaults: defaults, now: date(7), calendar: calendar)
        precondition(store.today.answers.isEmpty && store.streak == 0 && store.accuracy == "—")
        let state = GameState(hero: HoleCards("AsJs")!, board: Card.parseList("Ks7s2d")!, heroPosition: .button,
            opponents: [Opponent(stack: 100, committed: 4)], pot: 20, toCall: 4, heroStack: 100, bigBlind: 1)
        let spot = TrainerSpot(title: "Test", state: state, seed: 42)
        let call = spot.evaluation(equity: 0.3, hand: "Flush draw", equityWhenCalled: 0.2)
        precondition(abs(call.value(for: .call) - 3.2) < 1e-9)
        let folds = FoldEquity.spot(state, raiseTo: spot.raiseTo).foldEquity
        precondition(folds > 0 && call.foldEquity == folds)
        precondition(abs(call.value(for: .raise) - (folds * 20 + (1 - folds) * -2.8)) < 1e-9)
        precondition(call.best == .call && call.accepts(.call) && !call.accepts(.fold))
        precondition(spot.evaluation(equity: 0.05, hand: "No pair").best == .fold)
        precondition(spot.evaluation(equity: 0.8, hand: "Strong hand").best == .raise)

        store.answer(.call, evaluation: call, day: "wrong-day", index: 0, now: date(7))
        precondition(store.today.answers.isEmpty, "Stale work must not count toward another day")
        store.answer(.call, evaluation: call, day: store.dayID, index: 0, now: date(7))
        store.answer(.fold, evaluation: call, day: store.dayID, index: 0, now: date(7))
        precondition(store.today.answers.count == 1, "A second tap must not overwrite an answer")
        precondition(store.streak == 0, "A partial drill does not earn a streak")
        let resumed = DailyTrainerStore(defaults: defaults, now: date(7), calendar: calendar)
        precondition(resumed.today.index == 0 && resumed.today.answers[0].action == .call, "Relaunch restores unanswered feedback")
        precondition(resumed.today.answers[0].evaluation.explanation == call.explanation)
        resumed.advance(now: date(7))
        resumed.advance(now: date(7))
        precondition(resumed.today.index == 1, "Cannot skip an unanswered hand")
        for index in 1..<5 {
            resumed.answer(index == 1 ? .fold : .call, evaluation: call, day: resumed.dayID, index: index, now: date(7))
            resumed.advance(now: date(7))
        }
        precondition(resumed.today.isComplete && resumed.today.index == 5 && resumed.today.correct == 4)
        precondition(resumed.streak == 1 && resumed.accuracy == "80%" && resumed.completedDays == 1)
        resumed.answer(.call, evaluation: call, day: resumed.dayID, index: 5, now: date(7))
        precondition(resumed.totalAnswers == 5, "Same-day revisits cannot farm the streak or accuracy")
        let completed = DailyTrainerStore(defaults: defaults, now: date(7), calendar: calendar)
        precondition(completed.today.index == 5 && completed.streak == 1 && completed.accuracy == "80%")

        // March 8 crosses the 23-hour daylight-saving boundary. Streaks use civil days, not 24h intervals.
        completed.refresh(now: date(8, hour: 0))
        precondition(completed.today.answers.isEmpty && completed.streak == 1)
        for index in 0..<5 {
            completed.answer(.call, evaluation: call, day: completed.dayID, index: index, now: date(8))
            if index < 4 { completed.advance(now: date(8)) }
        }
        precondition(completed.streak == 2 && completed.today.isComplete, "The fifth answer earns completion before leaving feedback")
        precondition(completed.totalAnswers == 10 && completed.accuracy == "90%")
        completed.refresh(now: date(9))
        precondition(completed.streak == 2)
        completed.refresh(now: date(10))
        precondition(completed.streak == 0, "Missing a local day resets the visible streak")
        completed.answer(.call, evaluation: call, day: "2026-03-08", index: 0, now: date(10))
        precondition(completed.today.answers.isEmpty)
        completed.refresh(now: date(31, month: 12))
        precondition(completed.dayID == "2026-12-31" && completed.totalAnswers == 10)

        // A fifth tap just after midnight cannot backdate completion before the periodic UI refresh.
        completed.refresh(now: date(11))
        for index in 0..<4 {
            completed.answer(.call, evaluation: call, day: completed.dayID, index: index, now: date(11, hour: 23))
            completed.advance(now: date(11, hour: 23))
        }
        completed.answer(.call, evaluation: call, day: "2026-03-11", index: 4, now: date(12, hour: 0))
        precondition(completed.dayID == "2026-03-12" && completed.today.answers.isEmpty)
        precondition(completed.days["2026-03-11"]?.answers.count == 4 && completed.streak == 0)

        // Travel across the date line while the same store is alive: do not retain the launch-time zone.
        let oldTimeZone = NSTimeZone.default
        defer { NSTimeZone.default = oldTimeZone }
        let travelNow = Date(timeIntervalSince1970: 1783080000)
        NSTimeZone.default = TimeZone(identifier: "Pacific/Honolulu")!
        let travelling = DailyTrainerStore(defaults: defaults, now: travelNow)
        let beforeTravel = travelling.dayID
        NSTimeZone.default = TimeZone(identifier: "Pacific/Kiritimati")!
        travelling.refresh(now: travelNow)
        precondition(travelling.dayID != beforeTravel, "An existing store must follow the phone’s new local day")
        precondition(travelling.dayID == DailyTrainerStore.dayKey(travelNow, calendar: .autoupdatingCurrent))
        travelling.answer(.call, evaluation: call, day: beforeTravel, index: 0, now: travelNow)
        precondition(travelling.today.answers.isEmpty, "A stale pre-travel decision cannot credit the new date")
        NSTimeZone.default = oldTimeZone

        var signatures = Set<String>()
        for offset in 0..<60 {
            let key = DailyTrainerStore.dayKey(calendar.date(byAdding: .day, value: offset, to: date(1))!, calendar: calendar)
            let spots = TrainerSpot.daily(key)
            precondition(spots.count == 5)
            signatures.insert(spots.map { $0.state.hero.description }.joined())
            for (index, dailySpot) in spots.enumerated() {
                let s = dailySpot.state
                precondition(s.board.count == [0, 3, 3, 4, 5][index])
                if index == 0 {
                    precondition(s.heroPosition == .bigBlind && s.heroCommitted == 1 && s.opponents[0].position == .button)
                    precondition(s.opponents[0].preflopAction == .raised && s.toCall == s.opponents[0].committed - 1)
                    precondition(s.pot == s.opponents[0].committed + 1.5, "Opening pot includes the open and both blinds")
                }
                precondition(Set(s.hero.cards + s.board).count == s.hero.cards.count + s.board.count)
                precondition(s.toCall > 0 && s.canRaise && dailySpot.raiseTo >= s.minimumRaiseTo && dailySpot.raiseTo <= s.maximumRaiseTo)
                precondition(dailySpot.raiseTo - s.toCall <= s.opponents[0].stack!)
            }
            precondition(spots.map(\.state) == TrainerSpot.daily(key).map(\.state), "Daily spots must not shuffle on a relaunch")
        }
        precondition(signatures.count > 30, "Daily content should vary")
        // Exercise real PokerEngine integration, not hand-authored EVs.
        for dailySpot in TrainerSpot.daily("2026-12-16") {
            let result = try dailySpot.evaluate()
            precondition((0...1).contains(result.equity) && result.values.allSatisfy { $0.value.isFinite })
            precondition(result.values.count == 3 && !result.explanation.isEmpty)
        }
        print("Daily trainer regressions passed: EV math, deterministic legal spots, resume, accuracy, deduplication, midnight, DST, streaks, and engine integration")
    }
}
