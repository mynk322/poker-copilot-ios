import SwiftUI
import PokerEngine

struct DailyTrainerCard: View {
    @EnvironmentObject private var trainer: DailyTrainerStore
    @EnvironmentObject private var drills: LeakDrillStore

    var body: some View {
        NavigationLink {
            DailyTrainerView()
        } label: {
            VStack(alignment: .leading, spacing: 17) {
                HStack {
                    Label("DAILY SPOT TRAINER", systemImage: "sun.max")
                        .font(.system(size: 10, weight: .bold, design: .rounded)).tracking(1.4)
                    Spacer()
                    Image(systemName: trainer.today.isComplete ? "checkmark.seal.fill" : "arrow.up.right")
                }.foregroundStyle(Palette.gold)
                Text(trainer.today.isComplete ? "A little better, every day." : "Five hands.\nA sharper instinct.")
                    .font(.system(size: 29, design: .serif)).multilineTextAlignment(.leading)
                Text("A two-minute ritual for your next real game.")
                    .font(.subheadline).foregroundStyle(.white.opacity(0.8))
                HStack(spacing: 24) {
                    Label("\(trainer.streak(including: drills.practiceDays)) day streak", systemImage: "flame")
                    Text("\(trainer.accuracy) accuracy")
                }.font(.caption.weight(.medium)).foregroundStyle(.white.opacity(0.85))
                HStack {
                    Text(trainer.today.isComplete ? "View today's results" : trainer.today.answers.isEmpty ? "Start today's five" : "Continue today's five")
                    Spacer()
                    Text("\(trainer.today.answers.count)/5")
                    Image(systemName: "arrow.right")
                }.font(.subheadline.weight(.semibold)).padding(.top, 4)
            }
            .padding(22).foregroundStyle(.white)
            .background(LinearGradient(colors: [Palette.green, Palette.felt], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 24))
        }.buttonStyle(.plain).accessibilityIdentifier("daily-trainer-entry")
    }
}

struct DailyTrainerView: View {
    @EnvironmentObject private var trainer: DailyTrainerStore
    @EnvironmentObject private var drills: LeakDrillStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var evaluation: TrainerEvaluation?
    @State private var error: String?
    @State private var retry = 0

    private var day: TrainerDay { trainer.today }
    private var streak: Int { trainer.streak(including: drills.practiceDays) }
    private var answer: TrainerAnswer? { day.answers.indices.contains(day.index) ? day.answers[day.index] : nil }
    private var taskID: String { "\(trainer.dayID)-\(day.index)-\(retry)" }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if day.index >= 5 {
                        completion
                    } else {
                        progress
                        let spot = trainer.spots[day.index]
                        situation(spot)
                        if let answer {
                            feedback(answer, spot: spot).id("feedback")
                            PrimaryButton(title: day.index == 4 ? "See my daily summary" : "Next hand", action: next)
                                .accessibilityIdentifier("trainer-next")
                        } else {
                            choices(spot)
                        }
                        modelNote
                    }
                }.padding(22).frame(maxWidth: 600).frame(maxWidth: .infinity).id("trainer-top")
            }
            .onChange(of: day.answers.count) { _, _ in
                withAnimation { proxy.scrollTo("feedback", anchor: .top) }
            }
            .onChange(of: day.index) { _, _ in proxy.scrollTo("trainer-top", anchor: .top) }
        }
        .background(Palette.canvas).foregroundStyle(Palette.ink)
        .navigationTitle("Daily spot trainer").navigationBarTitleDisplayMode(.inline)
        .task(id: taskID) { await loadEvaluation() }
        .task {
            trainer.refresh()
            // Also refresh if midnight passes while this screen remains open.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(15))
                if !Task.isCancelled { trainer.refresh() }
            }
        }
        .onChange(of: scenePhase) { _, phase in if phase == .active { trainer.refresh() } }
    }

    private var progress: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Eyebrow(text: "Today's five · Hand \(day.index + 1) of 5")
                Spacer()
                Label("\(streak)", systemImage: "flame.fill").foregroundStyle(Palette.green).font(.caption.bold())
                    .accessibilityLabel("\(streak) day streak")
            }
            HStack(spacing: 6) {
                ForEach(0..<5) { index in
                    Capsule().fill(index < day.answers.count ? Palette.green : index == day.index ? Palette.gold : Palette.line).frame(height: 5)
                }
            }.accessibilityLabel("\(day.answers.count) of 5 hands answered")
        }.id("progress")
    }

    private func situation(_ spot: TrainerSpot) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(spot.title).font(.system(size: 31, design: .serif))
            Text("\(spot.street) · You act from \(spot.state.heroPosition.phrase) · 6-handed")
                .font(.caption).foregroundStyle(Palette.muted)
            VStack(spacing: 18) {
                HStack {
                    Label("HEADS-UP POT", systemImage: "suit.spade.fill")
                    Spacer()
                    Text("\(TrainerSpot.bb(spot.state.pot)) BB")
                }.font(.caption.weight(.semibold)).foregroundStyle(Palette.gold)
                VStack(spacing: 10) {
                    Text(spot.state.board.isEmpty ? "PREFLOP · NO COMMUNITY CARDS" : "THE BOARD")
                        .font(.system(size: 9, weight: .bold)).tracking(1.5).foregroundStyle(.white.opacity(0.65))
                    if !spot.state.board.isEmpty {
                        HStack(spacing: 6) {
                            ForEach(spot.state.board, id: \.index) { card in PlayingCardView(card: playingCard(card), width: 46) }
                        }
                    }
                }
                Rectangle().fill(.white.opacity(0.16)).frame(height: 1)
                HStack(spacing: 12) {
                    ForEach(spot.state.hero.cards, id: \.index) { card in PlayingCardView(card: playingCard(card), width: 48) }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 5) {
                        Text("YOUR HAND").font(.system(size: 9, weight: .bold)).tracking(1.5).foregroundStyle(Palette.gold)
                        Text("100 BB behind").font(.caption).foregroundStyle(.white.opacity(0.8))
                    }
                }
            }.padding(20).background(Palette.green, in: RoundedRectangle(cornerRadius: 22))
            Text("\(spot.opponent) opponent \(spot.state.board.isEmpty ? "on the button raises to" : "in the big blind bets") \(TrainerSpot.bb(spot.state.currentBet)) BB. It’s on you.")
                .font(.subheadline).lineSpacing(3)
            HStack {
                Label("\(TrainerSpot.bb(spot.state.toCall)) BB to call", systemImage: "circle.stack")
                Spacer()
                Text("Blinds 0.5 / 1 BB")
            }.font(.caption.weight(.medium)).foregroundStyle(Palette.muted)
        }
    }

    @ViewBuilder private func choices(_ spot: TrainerSpot) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow(text: "Which choice earns the most in this model?")
            if let error {
                Text(error).font(.subheadline).foregroundStyle(Palette.red)
                Button("Try again") { retry += 1 }
            } else if evaluation == nil {
                ProgressView("Preparing your spot, on-device…").font(.subheadline).tint(Palette.green)
                    .frame(maxWidth: .infinity, minHeight: 60)
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 9) { actionButtons(spot, expectedDay: trainer.dayID, expectedIndex: day.index) }
                    VStack(spacing: 9) { actionButtons(spot, expectedDay: trainer.dayID, expectedIndex: day.index) }
                }
            }
            Text(spot.state.board.isEmpty ? "Raise assumes a call, with no fold equity. All amounts are in big blinds (BB)." : "Raise counts an estimated chance they fold. All amounts are in big blinds (BB).")
                .font(.caption).foregroundStyle(Palette.muted).lineSpacing(3)
        }
    }

    @ViewBuilder private func actionButtons(_ spot: TrainerSpot, expectedDay: String, expectedIndex: Int) -> some View {
        ForEach(TrainerAction.allCases) { action in
            Button {
                guard let evaluation else { return }
                trainer.answer(action, evaluation: evaluation, day: expectedDay, index: expectedIndex)
            } label: {
                VStack(spacing: 5) {
                    Text(action.title).font(.subheadline.weight(.semibold))
                    Text(action == .fold ? "Keep your chips" : action == .call ? "\(TrainerSpot.bb(spot.state.toCall)) BB" : "to \(TrainerSpot.bb(spot.raiseTo)) BB")
                        .font(.system(size: 10)).fixedSize()
                }.frame(maxWidth: .infinity, minHeight: 64).padding(.horizontal, 9)
                    .foregroundStyle(action == .raise ? .white : Palette.green)
                    .background(action == .raise ? Palette.green : .white, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.line, lineWidth: action == .raise ? 0 : 1))
            }.buttonStyle(.plain).accessibilityIdentifier("trainer-\(action.rawValue)")
        }
    }

    private func feedback(_ answer: TrainerAnswer, spot: TrainerSpot) -> some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 15) {
                Label(answer.isCorrect ? "Good decision." : "An edge to learn.", systemImage: answer.isCorrect ? "checkmark.circle.fill" : "sparkles")
                    .font(.system(size: 24, design: .serif)).foregroundStyle(Palette.green)
                Text("You chose \(answer.action.title.lowercased()) · Best estimate: \(answer.evaluation.best.title.lowercased())")
                    .font(.caption.weight(.medium)).foregroundStyle(Palette.muted)
                evRows(answer.evaluation, chosen: answer.action)
                if let folds = answer.evaluation.foldEquity {
                    Text("Raise EV assumes they fold about \(folds.formatted(.percent.precision(.fractionLength(0)))) of the time.")
                        .font(.caption.weight(.medium)).foregroundStyle(Palette.green)
                }
                Text("EV = average profit from this decision, in BB. Fold is 0; chips already in the pot are not counted as a new cost.")
                    .font(.caption).foregroundStyle(Palette.muted).lineSpacing(3)
                Divider()
                Text(answer.evaluation.hand).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
                Text(answer.evaluation.explanation).font(.subheadline).lineSpacing(4)
                if answer.isCorrect && answer.action != answer.evaluation.best {
                    Text("Within 0.1 BB of the best estimate counts as correct.").font(.caption).foregroundStyle(Palette.muted)
                }
            }
        }.accessibilityIdentifier("trainer-feedback")
    }

    private func evRows(_ evaluation: TrainerEvaluation, chosen: TrainerAction) -> some View {
        VStack(spacing: 8) {
            ForEach(evaluation.values, id: \.action) { value in
                HStack {
                    Text(value.action.title).font(.subheadline.weight(.medium))
                    if value.action == chosen { Text("YOU").font(.system(size: 8, weight: .bold)).foregroundStyle(Palette.muted) }
                    if value.action == evaluation.best { Text("BEST").font(.system(size: 8, weight: .bold)).foregroundStyle(Palette.green) }
                    Spacer()
                    Text(String(format: "%+.2f BB", value.value)).font(.system(.subheadline, design: .monospaced).weight(.semibold))
                }.padding(11).background(value.action == evaluation.best ? Palette.green.opacity(0.08) : Palette.canvas, in: RoundedRectangle(cornerRadius: 10))
            }
        }
    }

    private var completion: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack { Spacer(); Image(systemName: "checkmark.seal.fill").font(.system(size: 54)).foregroundStyle(Palette.gold); Spacer() }.padding(.top, 12)
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: "Today's five · Complete")
                Text("Small ritual.\nStronger decisions.").font(.system(size: 35, design: .serif))
                Text("You showed up for your next game. Come back tomorrow for five fresh spots.")
                    .font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
            }
            PaperPanel {
                HStack(alignment: .top, spacing: 18) {
                    metric("\(day.correct)/5", label: "Today’s accuracy")
                    Spacer(minLength: 0)
                    metric("\(streak)", label: "Day streak")
                    Spacer(minLength: 0)
                    metric(trainer.accuracy, label: "All-time accuracy")
                }
            }
            Label("Your progress is saved on this iPhone.", systemImage: "iphone")
                .font(.caption).foregroundStyle(Palette.green)
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow(text: "Your five decisions")
                ForEach(Array(day.answers.enumerated()), id: \.offset) { index, answer in
                    DisclosureGroup {
                        VStack(alignment: .leading, spacing: 12) {
                            evRows(answer.evaluation, chosen: answer.action)
                            Text(answer.evaluation.explanation).font(.subheadline).lineSpacing(3)
                        }.padding(.top, 12)
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: answer.isCorrect ? "checkmark.circle.fill" : "circle.dashed").foregroundStyle(answer.isCorrect ? Palette.green : Palette.muted)
                            VStack(alignment: .leading, spacing: 3) {
                                Text("\(index + 1). \(trainer.spots[index].title)").font(.subheadline.weight(.medium))
                                Text("You: \(answer.action.title) · Best: \(answer.evaluation.best.title)").font(.caption).foregroundStyle(Palette.muted)
                            }
                        }
                    }.padding(15).background(.white, in: RoundedRectangle(cornerRadius: 16))
                }
            }
            Text("A fresh five unlocks at local midnight. Finish a daily drill or sprint, or answer a Range Trainer question to keep your streak going.")
                .font(.footnote).foregroundStyle(Palette.muted).lineSpacing(3)
            modelNote
        }.accessibilityIdentifier("trainer-summary")
    }

    private func metric(_ value: String, label: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(value).font(.system(size: 27, design: .serif)).foregroundStyle(Palette.green)
            Text(label).font(.system(size: 10)).foregroundStyle(Palette.muted)
        }
    }

    private var modelNote: some View {
        Text("Practice, not a solver. PokerEngine estimates equity against the opponent’s range. This simplified EV model assumes preflop raises are called. Postflop raises can take the pot with an estimated fold rate (by street, size and player type); called raises face the stronger hands that continue. It assumes a showdown with no future bets, and no rake. Accuracy measures these estimates, not guaranteed poker outcomes.")
            .font(.caption2).foregroundStyle(Palette.muted).lineSpacing(3)
    }

    private func playingCard(_ card: PokerEngine.Card) -> PlayingCard {
        PlayingCard(rank: card.rank.symbol, suit: card.suit.letter)
    }

    private func next() {
        evaluation = nil
        trainer.advance()
    }

    @MainActor private func loadEvaluation() async {
        evaluation = nil
        error = nil
        guard day.index < 5, answer == nil else { return }
        let identity = taskID
        let spot = trainer.spots[day.index]
        do {
            let worker = Task.detached(priority: .userInitiated) { try spot.evaluate() }
            let result = try await withTaskCancellationHandler {
                try await worker.value
            } onCancel: { worker.cancel() }
            guard !Task.isCancelled, identity == taskID else { return }
            evaluation = result
        } catch {
            guard !Task.isCancelled, identity == taskID else { return }
            self.error = "This spot couldn’t be prepared. Your progress is safe."
        }
    }
}
