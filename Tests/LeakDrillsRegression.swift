import Foundation
import PokerEngine

@main
struct LeakDrillsRegression {
    @MainActor static func main() throws {
        let suite = "leak-drills-regression-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        let starter = LeakDrillDeck.build(from: [])
        precondition(starter.isStarter && starter.spots.count == 5 && Set(starter.spots.map(\.id)).count == 5)
        precondition(starter.topFocus == "Start with five common leak spots")
        let starterEvaluations = try starter.spots.map { try $0.evaluate() }
        precondition(starterEvaluations.allSatisfy { $0.values.map(\.action) == TrainerAction.allCases &&
            $0.values.allSatisfy { $0.value.isFinite } && (0...1).contains($0.equity) })
        precondition(starterEvaluations.first?.best == .fold && starterEvaluations.last?.best == .raise)

        var table = TableState()
        table.setPlayerCount(2)
        table.players[0].committed = 8
        table.players[0].streetAction = "bet"
        func hand(_ date: TimeInterval, tags: [String] = [], actual: ReviewAction? = .call, advice: ReviewAction? = .call) -> SavedHand {
            var hand = SavedHand(table: table)
            hand.date = Date(timeIntervalSince1970: date)
            hand.tags = tags
            hand.actualAction = actual
            hand.advice = advice.map { HandAdvice(action: $0, amount: 8, reason: "Review") }
            return hand
        }
        let taggedDifference = hand(1, tags: ["mIsTaKe", "Value"], actual: .fold)
        let recentTaggedDifference = hand(2, tags: ["Mistake"], actual: .raise)
        let taggedOnly = hand(3, tags: ["Mistake"], actual: nil, advice: nil)
        let difference = hand(4, actual: .fold)
        let olderDifference = hand(0, actual: .fold)
        let outsideDeck = hand(-1, actual: .raise)
        let sameAction = hand(5, tags: ["Value"])
        let unreviewed = hand(6, advice: nil)
        var incomplete = hand(7, tags: ["Mistake"], actual: .raise)
        incomplete.table.hero[0] = nil
        var duplicate = hand(8, tags: ["Mistake"], actual: .raise)
        duplicate.table.board[0] = duplicate.table.hero[0]
        var invalidAmounts = hand(9, tags: ["Mistake"], actual: .raise)
        invalidAmounts.table.bigBlind = 0
        let invalidOnly = [sameAction, unreviewed, incomplete, duplicate, invalidAmounts]
        precondition(LeakDrillDeck.build(from: invalidOnly).spots.map(\.id) == starter.spots.map(\.id))

        let hands = invalidOnly + [difference, taggedOnly, taggedDifference, recentTaggedDifference, olderDifference, outsideDeck]
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let before = try encoder.encode(hands)
        let deck = LeakDrillDeck.build(from: hands)
        let expected = [recentTaggedDifference, taggedDifference, taggedOnly, difference, olderDifference].map { "saved:\($0.id.uuidString)" }
        precondition(!deck.isStarter && deck.spots.map(\.id) == expected)
        precondition(LeakDrillDeck.build(from: hands.reversed()).spots.map(\.id) == expected)
        precondition(deck.topFocus.contains("Flop") && deck.topFocus.contains("Tagged mistake"))
        let first = deck.spots[0]
        precondition(first.originalAction == .raise && first.advisedAction == .call && first.sourceTags == ["Mistake"])
        precondition(first.potLabel == "12 BB" && first.toCallLabel == "4 BB to call")
        let evaluation = try first.evaluate()
        precondition(evaluation.equity > 0 && evaluation.equity < 1)
        precondition(evaluation.values.count == 3 && evaluation.value(for: .fold) == 0)
        let expectedCall = evaluation.equity * 12 - (1 - evaluation.equity) * 4
        precondition(abs(evaluation.value(for: .call) - expectedCall) < 1e-9)
        let repeatEvaluation = try first.evaluate()
        precondition(repeatEvaluation.values.map(\.value) == evaluation.values.map(\.value))
        let after = try encoder.encode(hands)
        precondition(after == before, "Building and evaluating drills must not edit the journal")

        var free = hand(10, tags: ["Mistake"])
        free.table.toCall = 0
        free.table.players[0].committed = nil
        free.table.players[0].streetAction = "checked"
        let checking = LeakDrillDeck.build(from: [free]).spots[0]
        let checkEV = try checking.evaluate()
        precondition(checking.title(for: .call) == "Check" && checking.title(for: .raise) == "Bet")
        precondition(checkEV.values.map(\.action) == [.call, .raise] && checkEV.values.allSatisfy { $0.value.isFinite })

        var short = hand(11, tags: ["Mistake"])
        short.table.heroStack = 2
        let allInCall = LeakDrillDeck.build(from: [short]).spots[0]
        let shortEV = try allInCall.evaluate()
        precondition(allInCall.toCallLabel == "1 BB to call" && allInCall.raiseToLabel == "Unavailable")
        precondition(shortEV.values.map(\.action) == [.fold, .call] && shortEV.values.allSatisfy { $0.value.isFinite })
        precondition(abs(shortEV.value(for: .call) - (shortEV.equity * 9 - (1 - shortEV.equity))) < 1e-9)

        var multiway = hand(12, tags: ["Mistake"])
        multiway.table.setPlayerCount(3)
        multiway.table.players[1].isInHand = true
        multiway.table.players[1].stack = 5
        multiway.table.players[1].committed = 8
        multiway.table.players[1].streetAction = "called"
        let multi = LeakDrillDeck.build(from: [multiway]).spots[0]
        let multiEV = try multi.evaluate()
        let target = multi.spot.raiseTo
        let multiRaise = FoldEquity.spot(multi.spot.state, raiseTo: target)
        precondition(multiRaise.cost == target && multiRaise.opponentChips == target - 8 + 5 && multiRaise.foldProbabilities.count == 2)
        let multiOptions = EquityOptions(maxExactTrials: 50_000, iterations: 12_000, seed: multi.spot.seed, parallel: false)
        let multiRanges = try Advisor.recommend(multi.spot.state, options: multiOptions).opponentRanges
        let multiCalled = try FoldEquity.equityWhenCalled(multi.spot.state, spot: multiRaise, ranges: multiRanges,
                                                          equity: multiEV.equity, options: multiOptions)
        precondition(multi.spot.state.opponents.count == 2 && multiRaise.foldEquity > 0
                     && abs(multiEV.value(for: .raise) - multiRaise.ev(equityWhenCalled: multiCalled) / 2) < 1e-9)

        var shortOpponent = hand(13, tags: ["Mistake"])
        shortOpponent.table.players[0].stack = 2
        let shortRaise = LeakDrillDeck.build(from: [shortOpponent]).spots[0]
        precondition(shortRaise.isAvailable(.raise) && shortRaise.spot.raiseTo == 16)
        let shortRaiseEV = try shortRaise.evaluate()
        let coveredRaise = FoldEquity.spot(shortRaise.spot.state, raiseTo: 16)
        precondition(coveredRaise.cost == 10 && coveredRaise.opponentChips == 2)
        let shortOptions = EquityOptions(maxExactTrials: 50_000, iterations: 12_000, seed: shortRaise.spot.seed, parallel: false)
        let shortRanges = try Advisor.recommend(shortRaise.spot.state, options: shortOptions).opponentRanges
        let shortCalled = try FoldEquity.equityWhenCalled(shortRaise.spot.state, spot: coveredRaise, ranges: shortRanges,
                                                          equity: shortRaiseEV.equity, options: shortOptions)
        let coveredRaiseEV = coveredRaise.ev(equityWhenCalled: shortCalled) / (shortRaise.spot.state.bigBlind)
        precondition(abs(shortRaiseEV.value(for: .raise) - coveredRaiseEV) < 1e-9,
                     "Only 10 chips are matched when the opponent has 8 committed and 2 behind")

        let store = LeakDrillStore(defaults: defaults)
        precondition(store.accuracy == "—" && store.masteredCount(for: deck.spots) == 0)
        store.recordAnswer(spotID: allInCall.id, action: .raise, evaluation: shortEV)
        precondition(store.progress[allInCall.id] == nil, "An unavailable answer must not be recorded")
        let lesson = starterEvaluations[0]
        let key = starter.spots[0].id
        store.recordAnswer(spotID: key, action: .fold, evaluation: lesson)
        precondition(!store.isMastered(key) && store.progress[key]?.streak == 1)
        store.recordAnswer(spotID: key, action: .call, evaluation: lesson)
        precondition(store.progress[key]?.streak == 0)
        store.recordAnswer(spotID: key, action: .fold, evaluation: lesson)
        let restored = LeakDrillStore(defaults: defaults)
        precondition(restored.isMastered(key) && restored.masteredCount(for: starter.spots) == 1)
        precondition(restored.masteredCount(for: deck.spots) == 0)
        precondition(restored.progress[key]?.attempts == 3 && restored.progress[key]?.correct == 2 &&
                     restored.progress[key]?.streak == 1 && restored.progress[key]?.lastAction == .fold)
        defaults.set(Data([0xff]), forKey: "river.leak-drills.v1")
        precondition(LeakDrillStore(defaults: defaults).progress.isEmpty, "Corrupt progress should recover as empty")
        print("Leak drill deck, legal EV choices, and persisted mastery regression checks passed")
        try targetedPractice()

        try playbookPractice(defaults: defaults)
        print("Playbook practice regressions passed: sprint EV, timer, multipliers, active-range quiz, streak and mastery persistence")
    }

    @MainActor static func targetedPractice() throws {
        var table = TableState()
        table.setPlayerCount(2)
        table.street = .river
        table.board[3] = PlayingCard(rank: "9", suit: "d")
        table.board[4] = PlayingCard(rank: "3", suit: "c")
        table.players[0].style = .maniac
        table.players[0].committed = 8
        var missed = SavedHand(table: table)
        missed.advice = HandAdvice(action: .call, amount: 8, reason: "Review")
        missed.actualAction = .fold
        var second = SavedHand(table: table)
        second.advice = missed.advice
        second.actualAction = missed.actualAction
        second.table.hero[1] = PlayingCard(rank: "J", suit: "s")
        let leak = PostSessionLeakAnalysis.analyze([missed, second]).leaks[0]
        let prepared = try QuickSprint.prepareTargeted(leak: leak)
        let repeated = try QuickSprint.prepareTargeted(leak: leak)
        let base = leak.representativeHand.table.engineState!
        precondition(prepared.count == QuickSprint.handCount && prepared.map(\.drill.id) == repeated.map(\.drill.id))
        precondition(Set(prepared.prefix(2).map(\.drill.id)) == ["saved:\(missed.id)", "saved:\(second.id)"])
        precondition(Set(prepared.map(\.drill.id)).count == QuickSprint.handCount)
        precondition(Set(prepared.dropFirst(2).map(\.drill.spot.state.pot)).count == 3)
        precondition(prepared.allSatisfy {
            let state = $0.drill.spot.state
            return state.isDrillDecision && state.street == base.street && state.heroPosition == base.heroPosition &&
                state.opponents == base.opponents && state.toCall == base.toCall &&
                $0.evaluation.values.allSatisfy { $0.value.isFinite }
        })

        var invalid = missed
        invalid.table.hero[0] = nil
        let invalidLeak = SessionLeak(id: leak.id, title: leak.title, spotSummary: leak.spotSummary, detail: leak.detail,
                                      handCount: 0, estimatedEVSavedBB: 0, street: leak.street, heroPosition: leak.heroPosition,
                                      advisedAction: leak.advisedAction, representativeHand: invalid, hands: [])
        do {
            _ = try QuickSprint.prepareTargeted(leak: invalidLeak)
            preconditionFailure("An invalid targeted spot must not fall back to a generic sprint")
        } catch QuickSprint.PreparationError.notEnoughTargetedHands {}

        let suite = "targeted-practice-regression-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let legacy = ["progress": ["legacy": ["attempts": 2, "correct": 2, "streak": 2]],
                      "days": ["2025-05-01"], "completedSprints": []] as [String: Any]
        defaults.set(try JSONSerialization.data(withJSONObject: legacy), forKey: "river.playbook-practice.v1")
        let store = LeakDrillStore(defaults: defaults)
        precondition(store.practiceMastered == 1 && !store.isLeakPatched(leak.id))
        store.markLeakPatched(leak.id)
        store.markLeakPatched(leak.id)
        let restored = LeakDrillStore(defaults: defaults)
        precondition(restored.isLeakPatched(leak.id) && !restored.isLeakPatched("another leak"))
        precondition(restored.practiceMastered == 1 && restored.practiceDays == ["2025-05-01"])
        print("Targeted Quick Drill regressions passed: five same-spot decisions, invalid input, and archive migration")
    }

    @MainActor private static func playbookPractice(defaults: UserDefaults) throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        let firstDay = calendar.date(from: DateComponents(year: 2026, month: 12, day: 16, hour: 12))!
        let secondDay = firstDay.addingTimeInterval(86_400)
        let hands = try QuickSprint.prepare(day: "2026-12-16")
        precondition(hands.count == 5 && hands.map { $0.drill.spot.street } == ["Preflop", "Flop", "Flop", "Turn", "River"])
        precondition(hands.allSatisfy { hand in
            hand.evaluation.values.map(\.action) == TrainerAction.allCases &&
                hand.evaluation.values.allSatisfy { $0.value.isFinite && hand.drill.isAvailable($0.action) }
        })
        let journal = TableStore(defaults: defaults)
        journal.saveHand()
        let savedIDs = journal.saved.map(\.id)
        let store = LeakDrillStore(defaults: defaults, calendar: calendar)
        let trainer = DailyTrainerStore(defaults: defaults, now: firstDay, calendar: calendar)
        let start = ContinuousClock().now
        var sprint = QuickSprint(hands: hands, start: start)
        precondition(sprint.remainingSeconds(at: start) == 60 && sprint.remainingSeconds(at: start.advanced(by: .milliseconds(59_999))) == 1)
        sprint.advance()
        sprint.answer(hands[0].evaluation.best, handIndex: 1, at: start)
        precondition(sprint.index == 0 && sprint.results.isEmpty)
        for (index, hand) in hands.enumerated() {
            let evaluation = hand.evaluation
            let worst = evaluation.values.min { $0.value < $1.value }!.action
            let action = index == 3 ? worst : evaluation.best
            sprint.answer(action, handIndex: index, at: start.advanced(by: .seconds(10 * (index + 1))))
            let feedback = sprint.feedback!
            precondition(abs(feedback.evLost - (evaluation.value(for: evaluation.best) - evaluation.value(for: action))) < 1e-9)
            sprint.answer(.fold, handIndex: index, at: start)
            precondition(sprint.results.count == index + 1, "Duplicate taps cannot alter scored hands")
            sprint.advance()
        }
        precondition(sprint.results.map(\.multiplier) == [1, 2, 3, 0, 1] && sprint.points == 700 && sprint.bestRun == 3)
        precondition(sprint.isComplete && sprint.showsSummary && sprint.correct == 4 && sprint.totalEVLost > 0.1)
        var expired = QuickSprint(hands: hands, start: start)
        expired.answer(hands[0].evaluation.best, handIndex: 0, at: start)
        expired.advance()
        expired.answer(hands[1].evaluation.best, handIndex: 1, at: start.advanced(by: .seconds(60)))
        precondition(expired.timedOut && expired.showsSummary && expired.results.count == 1)
        store.recordSprint(expired, now: firstDay)
        precondition(store.practiceDays.isEmpty && store.practiceTotal == 0)
        store.recordSprint(sprint, now: firstDay)
        precondition(trainer.streak(including: store.practiceDays) == 1 && trainer.today.answers.isEmpty)
        precondition(store.accuracy == "80%" && store.practiceTotal == 5 && store.practiceMastered == 0)
        let restored = LeakDrillStore(defaults: defaults, calendar: calendar)
        restored.recordSprint(sprint, now: secondDay)
        precondition(restored.practiceDays.count == 1 && restored.practiceMastered == 0, "One completed sprint is credited exactly once across reloads")

        let configuration = PreflopChart.Configuration(table: .sixMax, seat: .cutoff, scenario: .openRaise)
        let entries = try PreflopChart.entries(for: configuration)
        var quiz = RangeQuiz(configuration: configuration, entries: entries)
        precondition(quiz.questions.count == 5 && Set(quiz.questions.map(\.hand)).count == 5)
        precondition(Set(quiz.questions.map(\.play)) == [.fold, .raise] && quiz.actions == [.fold, .raise])
        let expected = Dictionary(uniqueKeysWithValues: entries.map { ($0.hand, $0.play) })
        precondition(quiz.questions.allSatisfy { expected[$0.hand] == $0.play })
        precondition(quiz.configuration == configuration && quiz.answer(.call, handIndex: 0) == nil)
        let question = quiz.question!
        let correct = quiz.answer(question.play, handIndex: 0)!
        precondition(correct.isCorrect && quiz.answer(question.play, handIndex: 0) == nil)
        restored.recordRangeAnswer(correct, configuration: quiz.configuration, now: secondDay)
        quiz.advance()
        let wrong = quiz.answer(quiz.question!.play == .fold ? .raise : .fold, handIndex: 1)!
        precondition(!wrong.isCorrect && quiz.correct == 1)
        restored.recordRangeAnswer(wrong, configuration: quiz.configuration, now: secondDay)
        let thirdStore = LeakDrillStore(defaults: defaults, calendar: calendar)
        thirdStore.recordRangeAnswer(correct, configuration: configuration, now: secondDay)
        trainer.refresh(now: secondDay)
        precondition(trainer.streak(including: thirdStore.practiceDays) == 2)
        precondition(thirdStore.accuracy == "75%" && thirdStore.practiceTotal == 7 && thirdStore.practiceMastered == 1)
        precondition(thirdStore.progress.isEmpty && thirdStore.allStudyDays.isSuperset(of: thirdStore.practiceDays))
        precondition(TableStore(defaults: defaults).saved.map(\.id) == savedIDs, "Practice must not write to the saved hand journal")
    }
}
