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
        let expectedRaise = multiEV.equity * (24 + target - 8 + 5) / 2 - (1 - multiEV.equity) * target / 2
        precondition(multi.spot.state.opponents.count == 2 && abs(multiEV.value(for: .raise) - expectedRaise) < 1e-9)

        var shortOpponent = hand(13, tags: ["Mistake"])
        shortOpponent.table.players[0].stack = 2
        let shortRaise = LeakDrillDeck.build(from: [shortOpponent]).spots[0]
        precondition(shortRaise.isAvailable(.raise) && shortRaise.spot.raiseTo == 16)
        let shortRaiseEV = try shortRaise.evaluate()
        let coveredRaiseEV = shortRaiseEV.equity * 13 - (1 - shortRaiseEV.equity) * 5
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
    }
}
