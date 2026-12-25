import PokerEngine
import SwiftUI

struct LeakDrillsCard: View {
    @EnvironmentObject private var table: TableStore
    @EnvironmentObject private var drills: LeakDrillStore

    var body: some View {
        let deck = LeakDrillDeck.build(from: table.saved)
        NavigationLink {
            LeakDrillsView(deck: deck)
        } label: {
            PaperPanel {
                VStack(alignment: .leading, spacing: 11) {
                    HStack {
                        Image(systemName: "scope").foregroundStyle(Palette.gold)
                        Eyebrow(text: deck.isStarter ? "Starter Leak Pack" : "From your saved hands")
                        Spacer()
                        Image(systemName: "arrow.up.right").foregroundStyle(Palette.green)
                    }
                    Text("Personalized Leak Drills").font(.system(.title2, design: .serif)).foregroundStyle(Palette.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text(deck.isStarter ? "Practice five common leaks while you build your hand journal." : "Replay your toughest decisions before revealing the advice.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                    Label("\(drills.masteredCount(for: deck.spots))/\(deck.spots.count) mastered", systemImage: "checkmark.seal")
                        .font(.caption.weight(.semibold)).foregroundStyle(Palette.green)
                    if drills.practiceTotal > 0 {
                        Text("Playbook practice · \(drills.practiceMastered)/\(drills.practiceTotal) mastered · \(drills.accuracy) overall accuracy")
                            .font(.caption).foregroundStyle(Palette.muted)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
            }
        }.buttonStyle(.plain).accessibilityIdentifier("leak-drills-entry")
    }
}

struct SavedHandsLeakDrillLink: View {
    let deck: LeakDrillDeck
    @EnvironmentObject private var drills: LeakDrillStore

    var body: some View {
        NavigationLink {
            LeakDrillsView(deck: deck)
        } label: {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: "scope").font(.title3).foregroundStyle(Palette.green)
                    .padding(8).background(Palette.gold.opacity(0.28), in: Circle())
                VStack(alignment: .leading, spacing: 4) {
                    Eyebrow(text: "Top study focus")
                    Text(deck.topFocus).font(.subheadline.weight(.semibold))
                    Text("Practice leak drills · \(drills.masteredCount(for: deck.spots))/\(deck.spots.count) mastered")
                        .font(.caption).foregroundStyle(Palette.muted)
                }.multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }.foregroundStyle(Palette.green).padding(12)
                .background(Palette.canvas, in: RoundedRectangle(cornerRadius: 14))
        }.buttonStyle(.plain).accessibilityIdentifier("saved-hands-leak-drill-entry")
    }
}

struct LeakDrillsView: View {
    let deck: LeakDrillDeck
    @EnvironmentObject private var drills: LeakDrillStore
    @State private var index = 0
    @State private var correct = 0
    @State private var skipped = 0
    @State private var choice: TrainerAction?
    @State private var evaluation: TrainerEvaluation?
    @State private var failed = false
    @State private var retry = 0

    private var taskID: String { "\(index)-\(retry)" }
    private var mastery: String { "\(drills.masteredCount(for: deck.spots))/\(deck.spots.count) mastered" }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if deck.spots.indices.contains(index) {
                        let drill = deck.spots[index]
                        progress
                        situation(drill)
                        if let choice, let evaluation {
                            feedback(drill, evaluation: evaluation, chosen: choice).id("leak-feedback")
                            PrimaryButton(title: index + 1 == deck.spots.count ? "See my progress" : "Next spot", action: next)
                                .accessibilityIdentifier("leak-drill-next")
                        } else {
                            choices(drill)
                        }
                    } else {
                        completion
                    }
                }.padding(22).frame(maxWidth: 600).frame(maxWidth: .infinity, alignment: .top).id("leak-top")
            }
            .onChange(of: choice) { _, value in
                if value != nil { withAnimation { proxy.scrollTo("leak-feedback", anchor: .top) } }
            }
            .onChange(of: index) { _, _ in proxy.scrollTo("leak-top", anchor: .top) }
        }
        .background(Palette.canvas).foregroundStyle(Palette.ink)
        .navigationTitle("Leak drills").navigationBarTitleDisplayMode(.inline)
        .task(id: taskID) { await loadEvaluation() }
    }

    private var progress: some View {
        VStack(alignment: .leading, spacing: 8) {
            Eyebrow(text: deck.isStarter ? "Starter Leak Pack" : "Personalized practice")
            HStack {
                Text("Spot \(index + 1) of \(deck.spots.count)").font(.subheadline.weight(.semibold))
                Spacer()
                Label(mastery, systemImage: "checkmark.seal").font(.caption.weight(.semibold)).foregroundStyle(Palette.green)
            }
            ProgressView(value: Double(index + (choice == nil ? 0 : 1)), total: Double(deck.spots.count)).tint(Palette.green)
                .accessibilityLabel("Round progress")
        }
    }

    private func situation(_ drill: LeakDrillSpot) -> some View {
        let spot = drill.spot
        let opponents = spot.state.opponents
        return VStack(alignment: .leading, spacing: 12) {
            Text(spot.title).font(.system(.largeTitle, design: .serif)).accessibilityAddTraits(.isHeader)
            Text("\(spot.street) · You act from \(spot.state.heroPosition.phrase)")
                .font(.subheadline).foregroundStyle(Palette.muted)
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Label("IN THE POT", systemImage: "suit.spade.fill")
                    Spacer()
                    Text(drill.potLabel).monospacedDigit()
                }.font(.caption.weight(.semibold)).foregroundStyle(Palette.gold)
                if !spot.state.board.isEmpty {
                    Text("THE BOARD").font(.caption2.bold()).foregroundStyle(.white.opacity(0.85))
                    cards(spot.state.board)
                }
                Rectangle().fill(.white.opacity(0.2)).frame(height: 1)
                HStack {
                    cards(spot.state.hero.cards)
                    Spacer(minLength: 8)
                    VStack(alignment: .trailing, spacing: 6) {
                        Text("YOUR HAND").font(.caption2.bold()).foregroundStyle(Palette.gold)
                        Text("\(drill.stackLabel) behind").font(.caption).foregroundStyle(.white)
                    }
                }
            }.padding(16)
                .background(LinearGradient(colors: [Palette.green, Palette.felt], startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 22))
            Text(opponents.count == 1 ? "\(spot.opponent) opponent" : "\(opponents.count) opponents: \(opponents.map(\.profile.style.displayName).joined(separator: ", "))")
                .font(.caption).foregroundStyle(Palette.muted)
            Label(drill.toCallLabel, systemImage: "circle.stack")
                .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
        }
    }

    private func cards(_ cards: [PokerEngine.Card]) -> some View {
        HStack(spacing: 6) {
            ForEach(cards, id: \.index) { card in
                PlayingCardView(card: PlayingCard(rank: card.rank.symbol, suit: card.suit.letter), width: 39)
            }
        }
    }

    private func choices(_ drill: LeakDrillSpot) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow(text: "What would you do?")
            if failed {
                Text("This spot couldn’t be prepared. Your progress is safe.").font(.subheadline).foregroundStyle(Palette.muted)
                HStack(spacing: 12) {
                    PrimaryButton(title: "Try again", icon: "arrow.clockwise") { failed = false; retry += 1 }
                    Button("Skip spot", action: skip)
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
                        .padding(.horizontal, 12).frame(minHeight: 44)
                        .accessibilityIdentifier("leak-drill-skip")
                }
            } else {
                if evaluation == nil {
                    ProgressView("Preparing this spot…").font(.caption).tint(Palette.green)
                }
                ForEach(TrainerAction.allCases) { action in
                    let available = drill.isAvailable(action)
                    Button { answer(action, drill: drill) } label: {
                        HStack {
                            Text(drill.title(for: action)).font(.subheadline.weight(.semibold))
                            Spacer()
                            if !available {
                                Text("Unavailable").font(.caption)
                            } else if action == .raise {
                                Text(drill.title(for: action) == "Bet" ? drill.raiseToLabel : "To \(drill.raiseToLabel)").font(.caption)
                            }
                        }.foregroundStyle(available ? Palette.green : Palette.muted).padding(13)
                            .background(.white, in: RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.line))
                    }.buttonStyle(.plain).disabled(evaluation == nil || !available)
                        .accessibilityIdentifier("leak-drill-\(action.rawValue)")
                }
            }
        }
    }

    private func feedback(_ drill: LeakDrillSpot, evaluation: TrainerEvaluation, chosen: TrainerAction) -> some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow(text: "Expected value · Big blinds")
                Text(evaluation.accepts(chosen) ? "Good decision." : "A better line was available.")
                    .font(.system(.title2, design: .serif)).accessibilityAddTraits(.isHeader)
                evRows(drill, evaluation: evaluation, chosen: chosen)
                Text(evaluation.hand).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
                Text(evaluation.explanation).font(.subheadline)
                if evaluation.accepts(chosen) && chosen != evaluation.best {
                    Text("Within 0.1 BB of the best estimate counts as correct.").font(.caption).foregroundStyle(Palette.muted)
                }
                Divider()
                Label(drills.isMastered(drill.id) ? "Spot mastered" : "\(drills.progress[drill.id]?.correct ?? 0)/2 correct to master",
                      systemImage: "checkmark.seal").font(.caption.weight(.semibold)).foregroundStyle(Palette.green)
                if !drill.isStarter {
                    Eyebrow(text: "From your journal")
                    Text("You played: \(drill.originalAction?.title ?? "Not recorded") · Saved advice: \(drill.advisedAction?.title ?? "Not recorded")")
                        .font(.subheadline.weight(.medium)).accessibilityIdentifier("leak-drill-original")
                }
                Text(drill.reason).font(.caption).foregroundStyle(Palette.muted)
                Text("Estimates assume a showdown, called raises preflop, an estimated fold rate for postflop bets and raises with stronger hands continuing, no future bets or rake, and one shared pot rather than separate side pots.")
                    .font(.caption2).foregroundStyle(Palette.muted)
            }
        }.accessibilityIdentifier("leak-drill-feedback")
    }

    private func evRows(_ drill: LeakDrillSpot, evaluation: TrainerEvaluation, chosen: TrainerAction) -> some View {
        ForEach(evaluation.values, id: \.action) { row in
            HStack(spacing: 6) {
                Text(drill.title(for: row.action)).font(.subheadline.weight(.medium))
                if row.action == chosen { Text("YOU").font(.caption2.bold()).foregroundStyle(Palette.muted) }
                if row.action == evaluation.best { Text("BEST").font(.caption2.bold()).foregroundStyle(Palette.green) }
                Spacer(minLength: 4)
                Text(String(format: "%+.2f BB", row.value)).font(.subheadline.monospacedDigit())
            }.padding(10).background(row.action == evaluation.best ? Palette.green.opacity(0.08) : Palette.canvas,
                                      in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private var completion: some View {
        VStack(alignment: .leading, spacing: 14) {
            Image(systemName: "checkmark.seal.fill").font(.largeTitle).foregroundStyle(Palette.gold)
            Eyebrow(text: "Practice complete")
            Text("A little sharper.").font(.system(.largeTitle, design: .serif)).accessibilityAddTraits(.isHeader)
            PaperPanel {
                VStack(alignment: .leading, spacing: 8) {
                    if index == skipped {
                        Text("No spots answered this round").font(.headline)
                    } else {
                        Text("\(correct)/\(index - skipped) correct this round").font(.headline)
                    }
                    if skipped > 0 {
                        Text("\(skipped) skipped").font(.subheadline).foregroundStyle(Palette.muted)
                    }
                    Text("\(mastery) · \(drills.accuracy) all-time accuracy").font(.subheadline).foregroundStyle(Palette.green)
                    Text("Master a spot with two correct answers. Your progress is saved separately from your hand journal.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            PrimaryButton(title: "Drill again", icon: "arrow.clockwise") {
                correct = 0
                skipped = 0
                resetSpot()
                index = 0
            }.accessibilityIdentifier("leak-drill-again")
        }.accessibilityIdentifier("leak-drill-summary")
    }

    private func answer(_ action: TrainerAction, drill: LeakDrillSpot) {
        guard choice == nil, let evaluation, drill.isAvailable(action) else { return }
        drills.recordAnswer(spotID: drill.id, action: action, evaluation: evaluation)
        if evaluation.accepts(action) { correct += 1 }
        choice = action
    }

    private func next() {
        resetSpot()
        index += 1
    }

    private func skip() {
        guard failed else { return }
        skipped += 1
        next()
    }

    private func resetSpot() {
        choice = nil
        evaluation = nil
        failed = false
    }

    @MainActor private func loadEvaluation() async {
        guard deck.spots.indices.contains(index), choice == nil else { return }
        let identity = taskID
        let drill = deck.spots[index]
        let worker = Task.detached(priority: .userInitiated) { try drill.evaluate() }
        do {
            let result = try await withTaskCancellationHandler {
                try await worker.value
            } onCancel: { worker.cancel() }
            guard !Task.isCancelled, identity == taskID else { return }
            evaluation = result
        } catch {
            guard !Task.isCancelled, identity == taskID else { return }
            failed = true
        }
    }
}
