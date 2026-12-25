import PokerEngine
import SwiftUI

struct QuickSprintCard: View {
    var body: some View {
        NavigationLink {
            QuickSprintView()
        } label: {
            PaperPanel {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Image(systemName: "bolt.fill").foregroundStyle(Palette.gold)
                        Eyebrow(text: "60 seconds · 5 hands")
                        Spacer()
                        Image(systemName: "arrow.up.right").foregroundStyle(Palette.green)
                    }
                    Text("Quick Drill Sprint").font(.system(.title2, design: .serif)).foregroundStyle(Palette.ink)
                    Text("Make the call. See the EV. Build your streak.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }
                .multilineTextAlignment(.leading)
            }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("quick-sprint-entry")
    }
}

struct QuickSprintView: View {
    @EnvironmentObject private var trainer: DailyTrainerStore
    @EnvironmentObject private var drills: LeakDrillStore
    @State private var prepared: [QuickSprint.Hand]?
    @State private var sprint: QuickSprint?
    @State private var seconds = 60
    @State private var failed = false
    @State private var retry = 0
    private let clock = ContinuousClock()
    let targetedLeak: SessionLeak?

    init(targetedLeak: SessionLeak? = nil) {
        self.targetedLeak = targetedLeak
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let targetedLeak {
                    VStack(alignment: .leading, spacing: 6) {
                        Eyebrow(text: "Targeted leak drill")
                        Text(targetedLeak.title).font(.system(.title2, design: .serif)).foregroundStyle(Palette.green)
                            .accessibilityAddTraits(.isHeader)
                        Text(targetedLeak.spotSummary).font(.subheadline).foregroundStyle(Palette.muted)
                    }
                }
                if let sprint {
                    if sprint.showsSummary { summary(sprint) }
                    else { round(sprint) }
                } else {
                    introduction
                }
            }
            .padding(20).frame(maxWidth: 600).frame(maxWidth: .infinity, alignment: .top)
        }
        .background(Palette.canvas).foregroundStyle(Palette.ink)
        .navigationTitle("Quick Drill Sprint").navigationBarTitleDisplayMode(.inline)
        .task(id: retry) { await prepare() }
        .task(id: sprint?.id) {
            while let sprint, !sprint.isComplete, !sprint.showsSummary {
                updateClock()
                do { try await Task.sleep(for: .milliseconds(200)) }
                catch { return }
            }
        }
    }

    private var introduction: some View {
        VStack(alignment: .leading, spacing: 16) {
            Eyebrow(text: "Playbook · Timed practice")
            Text("Five hands.\nOne minute.").font(.system(.largeTitle, design: .serif)).foregroundStyle(Palette.green)
                .accessibilityAddTraits(.isHeader)
            Text(targetedLeak == nil ? "Go from preflop to river. Each decision reveals the estimated EV you left on the table." :
                    "Practice five versions of this spot. Each decision reveals the estimated EV you left on the table.")
                .foregroundStyle(Palette.muted)
            PaperPanel {
                VStack(alignment: .leading, spacing: 10) {
                    Label("Build up to 3× points", systemImage: "bolt.fill")
                        .font(.headline).foregroundStyle(Palette.green)
                    Text("Optimal decisions in a row earn 1×, 2×, then 3× points. A miss resets the run. Finish all five before time runs out to add them to your streak and leak stats.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            if prepared != nil {
                PrimaryButton(title: "Start 60s sprint", icon: "timer", action: start)
                    .accessibilityIdentifier("quick-sprint-start")
            } else if failed {
                Text("The hands couldn’t load.").foregroundStyle(Palette.muted)
                PrimaryButton(title: "Try again", action: { retry += 1 })
            } else {
                HStack(spacing: 10) {
                    ProgressView().tint(Palette.green)
                    Text("Preparing your five hands…").font(.subheadline).foregroundStyle(Palette.muted)
                }
            }
            Text("Study EV in big blinds (BB), using estimated showdown equity. Postflop raises count an estimated chance of a fold.")
                .font(.footnote).foregroundStyle(Palette.muted)
        }
    }

    private func round(_ sprint: QuickSprint) -> some View {
        let index = sprint.index
        let hand = sprint.hands[index]
        let drill = hand.drill
        let spot = drill.spot
        return VStack(alignment: .leading, spacing: 14) {
            HStack {
                Eyebrow(text: "Hand \(index + 1) of \(QuickSprint.handCount)")
                Spacer()
                Label("\(seconds)s", systemImage: "timer")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(seconds <= 10 ? Palette.red : Palette.green)
                    .accessibilityLabel("\(seconds) seconds left")
                    .accessibilityIdentifier("quick-sprint-clock")
            }
            PracticeProgress(answered: sprint.results.count, total: QuickSprint.handCount)
            PaperPanel {
                VStack(alignment: .leading, spacing: 9) {
                    Eyebrow(text: "\(spot.street) · \(spot.state.heroPosition.displayName)")
                    Text(spot.title).font(.system(.title2, design: .serif)).accessibilityAddTraits(.isHeader)
                    cardRow(spot.state.hero.cards, name: "You")
                    if !spot.state.board.isEmpty { cardRow(spot.state.board, name: "Board") }
                    Text("\(drill.potLabel) pot · \(drill.toCallLabel)")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
                    Text("Opponent: \(spot.opponent) · \(drill.stackLabel) behind")
                        .font(.caption).foregroundStyle(Palette.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            if let feedback = sprint.feedback {
                PracticeFeedback(correct: feedback.isCorrect,
                                 title: feedback.isCorrect ? "Optimal · \(feedback.multiplier)× points" : "Miss · run reset",
                                 detail: "\(drill.title(for: feedback.action)) · \(feedback.evLost.formatted(.number.precision(.fractionLength(2)))) BB below best",
                                 explanation: "Best: \(drill.title(for: hand.evaluation.best)). \(hand.evaluation.explanation)")
                    .accessibilityIdentifier("quick-sprint-feedback")
                PrimaryButton(title: sprint.isComplete ? "See sprint summary" : "Next hand") { advance(sprintID: sprint.id) }
                    .accessibilityIdentifier("quick-sprint-next")
            } else {
                PracticeChoices(options: hand.evaluation.values.map(\.action), title: drill.title(for:)) { action in
                    answer(action, index: index, sprintID: sprint.id)
                }
                .accessibilityIdentifier("quick-sprint-actions")
                Text("Raise to \(drill.raiseToLabel) · \(sprint.points) points")
                    .font(.caption).foregroundStyle(Palette.muted)
            }
        }
    }

    private func cardRow(_ cards: [PokerEngine.Card], name: String) -> some View {
        HStack(spacing: 5) {
            Text(name).font(.caption.weight(.semibold)).foregroundStyle(Palette.muted).frame(width: 45, alignment: .leading)
            ForEach(cards, id: \.self) { card in
                PlayingCardView(card: PlayingCard(rank: card.rank.symbol, suit: card.suit.letter), width: 34)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func summary(_ sprint: QuickSprint) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Eyebrow(text: "60-second Quick Drill")
            PaperPanel {
                VStack(alignment: .leading, spacing: 12) {
                    Label(sprint.isComplete ? "Sprint complete" : "Time’s up",
                          systemImage: sprint.isComplete ? "flag.checkered" : "timer")
                        .font(.system(.title, design: .serif)).foregroundStyle(Palette.green).accessibilityAddTraits(.isHeader)
                    PracticeProgress(answered: sprint.results.count, total: QuickSprint.handCount)
                    PracticeMetric(label: "Optimal decisions", value: "\(sprint.correct)/\(QuickSprint.handCount)")
                    PracticeMetric(label: "Points", value: sprint.points.formatted())
                    PracticeMetric(label: "Best run", value: "\(sprint.bestRun) in a row")
                    PracticeMetric(label: "EV left on answered hands",
                                   value: "\(sprint.totalEVLost.formatted(.number.precision(.fractionLength(2)))) BB")
                    Text(sprint.isComplete ? "Added to your Daily Streak and leak stats." :
                         "\(sprint.results.count)/\(QuickSprint.handCount) answered. Finish all five to log the sprint.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.accessibilityIdentifier("quick-sprint-summary")
            PrimaryButton(title: "Sprint again", icon: "arrow.clockwise", action: start)
        }
    }

    @MainActor private func prepare() async {
        failed = false
        trainer.refresh()
        let day = trainer.dayID
        let leak = targetedLeak
        let worker = Task.detached(priority: .userInitiated) {
            if let leak { return try QuickSprint.prepareTargeted(leak: leak) }
            return try QuickSprint.prepare(day: day)
        }
        do {
            let hands = try await withTaskCancellationHandler { try await worker.value } onCancel: { worker.cancel() }
            try Task.checkCancellation()
            prepared = hands
        } catch is CancellationError {
            return
        } catch {
            failed = true
        }
    }

    private func start() {
        guard let prepared else { return }
        seconds = 60
        sprint = QuickSprint(hands: prepared, start: clock.now)
    }

    private func answer(_ action: TrainerAction, index: Int, sprintID: UUID) {
        guard var active = sprint, active.id == sprintID else { return }
        active.answer(action, handIndex: index, at: clock.now)
        sprint = active
        if active.isComplete {
            drills.recordSprint(active)
            if let targetedLeak { drills.markLeakPatched(targetedLeak.id) }
            trainer.refresh()
        }
    }

    private func advance(sprintID: UUID) {
        guard var active = sprint, active.id == sprintID else { return }
        active.expire(at: clock.now)
        active.advance()
        sprint = active
    }

    private func updateClock() {
        guard var active = sprint else { return }
        let now = clock.now
        let remaining = active.remainingSeconds(at: now)
        if seconds != remaining { seconds = remaining }
        active.expire(at: now)
        if active.timedOut { sprint = active }
    }
}

struct RangeTrainerView: View {
    @EnvironmentObject private var trainer: DailyTrainerStore
    @EnvironmentObject private var drills: LeakDrillStore
    @State private var quiz: RangeQuiz
    private let entries: [PreflopChart.Entry]

    init(configuration: PreflopChart.Configuration, entries: [PreflopChart.Entry]) {
        self.entries = entries
        _quiz = State(initialValue: RangeQuiz(configuration: configuration, entries: entries))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Eyebrow(text: "\(quiz.configuration.seatTitle) · \(quiz.configuration.table.title) · \(quiz.configuration.scenario.rawValue)")
                if let question = quiz.question {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Play this hand?").font(.system(.largeTitle, design: .serif)).foregroundStyle(Palette.green)
                            .accessibilityAddTraits(.isHeader)
                        Text(quiz.configuration.context).font(.subheadline).foregroundStyle(Palette.muted)
                        Text("Hand \(quiz.index + 1) of \(quiz.questions.count)").font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.green)
                        PracticeProgress(answered: quiz.answers.count, total: quiz.questions.count)
                    }
                    PaperPanel {
                        VStack(spacing: 7) {
                            Text(question.hand.description).font(.system(.largeTitle, design: .serif)).bold()
                                .accessibilityLabel(question.hand.spokenName)
                            Text(question.hand.category).font(.caption)
                        }.foregroundStyle(Palette.green).frame(maxWidth: .infinity)
                    }
                    controls
                } else {
                    summary
                }
                Text("Study the active chart’s 100 BB baseline. Reads, stack depth and bet size can change the play.")
                    .font(.footnote).foregroundStyle(Palette.muted)
            }.padding(20).frame(maxWidth: 600).frame(maxWidth: .infinity, alignment: .top)
        }
        .foregroundStyle(Palette.ink).background(Palette.canvas)
        .navigationTitle("Range Trainer").navigationBarTitleDisplayMode(.inline)
    }

    private var controls: some View {
        let index = quiz.index
        return Group {
            if let feedback = quiz.feedback {
                PracticeFeedback(correct: feedback.isCorrect,
                                 title: feedback.isCorrect ? "On range" : "Off range",
                                 detail: "You: \(feedback.chosen.rawValue) · Chart: \(feedback.entry.play.rawValue)",
                                 explanation: feedback.entry.reasons.first ?? "")
                    .accessibilityIdentifier("range-quiz-feedback")
                PrimaryButton(title: index + 1 == quiz.questions.count ? "See range results" : "Next hand") { quiz.advance() }
                    .accessibilityIdentifier("range-quiz-next")
            } else {
                PracticeChoices(options: quiz.actions, title: { $0.rawValue }) { play in
                    guard let answer = quiz.answer(play, handIndex: index) else { return }
                    drills.recordRangeAnswer(answer, configuration: quiz.configuration)
                    trainer.refresh()
                }
                .accessibilityIdentifier("range-quiz-actions")
            }
        }
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 16) {
            PaperPanel {
                VStack(alignment: .leading, spacing: 12) {
                    Label("Range round complete", systemImage: "checkmark.seal")
                        .font(.system(.title2, design: .serif)).foregroundStyle(Palette.green)
                    PracticeMetric(label: "Matched the chart", value: "\(quiz.correct)/\(quiz.questions.count)")
                    Text("Added to your Daily Streak and leak stats. Go back to train a different seat.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.accessibilityIdentifier("range-quiz-summary")
            PrimaryButton(title: "Practice again", icon: "arrow.clockwise") {
                quiz = RangeQuiz(configuration: quiz.configuration, entries: entries)
            }
        }
    }
}

private struct PracticeProgress: View {
    let answered: Int
    let total: Int

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<total, id: \.self) { index in
                Capsule().fill(index < answered ? Palette.green : index == answered ? Palette.gold : Palette.line)
                    .frame(height: 5)
            }
        }.accessibilityLabel("\(answered) of \(total) answered")
    }
}

private struct PracticeChoices<Action: Hashable>: View {
    let options: [Action]
    let title: (Action) -> String
    let choose: (Action) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))
        layout {
            ForEach(options, id: \.self) { option in
                Button { choose(option) } label: {
                    Text(title(option)).font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .foregroundStyle(Palette.green)
                        .background(.white, in: RoundedRectangle(cornerRadius: 13))
                        .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Palette.line))
                }.buttonStyle(.plain)
            }
        }
    }
}

private struct PracticeFeedback: View {
    let correct: Bool
    let title: String
    let detail: String
    let explanation: String

    var body: some View {
        let tint = correct ? Palette.green : Palette.red
        VStack(alignment: .leading, spacing: 5) {
            Label(title, systemImage: correct ? "checkmark.circle.fill" : "arrow.uturn.backward.circle")
                .font(.headline).foregroundStyle(tint)
            Text(detail).font(.subheadline.weight(.semibold))
            Text(explanation).font(.footnote).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12).background(tint.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .combine)
    }
}

private struct PracticeMetric: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.subheadline).foregroundStyle(Palette.muted)
            Spacer()
            Text(value).font(.headline.monospacedDigit()).foregroundStyle(Palette.green)
        }.accessibilityElement(children: .combine)
    }
}
