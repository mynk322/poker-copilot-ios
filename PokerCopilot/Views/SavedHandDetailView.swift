import PokerEngine
import SwiftUI

struct SavedHandDetailView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.showTable) private var showTable
    let handID: UUID
    @State private var loading = true
    @State private var error: String?
    @State private var editing = false
    @State private var editingTags = false
    @State private var restoring = false
    @State private var share: HandSharePayload?
    @State private var shareError = false
    @State private var retryID = UUID()

    private var hand: SavedHand? { store.saved.first { $0.id == handID } }
    var body: some View {
        Group {
            if let hand {
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        HStack {
                            VStack(alignment: .leading, spacing: 7) {
                                Eyebrow(text: "\(hand.table.street.title) · \(hand.table.heroPosition)")
                                Text("A hand worth\nanother look.").font(.system(size: 32, design: .serif)).foregroundStyle(Palette.ink)
                            }
                            Spacer()
                            HStack(spacing: 6) {
                                ForEach(Array(hand.table.hero.enumerated()), id: \.offset) { _, card in PlayingCardView(card: card, width: 48) }
                            }
                        }
                        NavigationLink {
                            HandReplayerView(spots: ReplaySpot.timeline(for: hand))
                        } label: {
                            PaperPanel {
                                HStack(spacing: 14) {
                                    Image(systemName: "play.rectangle").font(.title3).foregroundStyle(Palette.green)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("Replay this hand").font(.system(.title2, design: .serif)).foregroundStyle(Palette.green)
                                        Text("Step through the streets and find the biggest swing.")
                                            .font(.subheadline).foregroundStyle(Palette.muted)
                                    }
                                    Spacer(minLength: 0)
                                    Image(systemName: "chevron.right").font(.caption).foregroundStyle(Palette.muted)
                                }
                            }
                        }.buttonStyle(.plain)
                        if let url = hand.challengeURL {
                            ShareLink(item: url) {
                                Label("Beat My Spot", systemImage: "square.and.arrow.up")
                                    .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                            }.font(.subheadline.weight(.semibold)).buttonStyle(.bordered).tint(Palette.green)
                        }
                        PaperPanel {
                            VStack(alignment: .leading, spacing: 12) {
                                HStack {
                                    Eyebrow(text: "Your tags")
                                    Spacer()
                                    Button(hand.tags.isEmpty ? "Add tags" : "Edit tags", systemImage: "tag") { editingTags = true }
                                        .font(.subheadline.weight(.semibold))
                                }
                                if hand.tags.isEmpty {
                                    Text("Keep the lesson easy to find.").font(.subheadline).foregroundStyle(Palette.muted)
                                } else { TagLabels(tags: hand.tags) }
                            }
                        }
                        PrimaryButton(title: "Share this hand", icon: "square.and.arrow.up") {
                            if let payload = HandSharePayload.make(hand: hand) { share = payload }
                            else { shareError = true }
                        }.disabled(loading || (hand.table.isReady && hand.advice == nil) || hand.replayURL == nil)
                        PaperPanel {
                            VStack(alignment: .leading, spacing: 15) {
                                Eyebrow(text: "The board")
                                if hand.table.street == .preflop { Text("Preflop · no community cards").foregroundStyle(Palette.muted).font(.subheadline) }
                                else {
                                    HStack(spacing: 7) {
                                        ForEach(Array(hand.table.board.prefix(hand.table.street.cardCount).enumerated()), id: \.offset) { _, card in PlayingCardView(card: card, width: 44) }
                                    }
                                }
                                HStack {
                                    Label("\(hand.table.money(hand.table.engineState?.pot ?? hand.table.pot)) pot", systemImage: "circle.stack")
                                    Spacer()
                                    Text("\(hand.table.money(hand.table.engineState?.toCall ?? hand.table.toCall)) to call")
                                }.font(.subheadline).foregroundStyle(Palette.green)
                            }.frame(maxWidth: .infinity, alignment: .leading)
                        }
                        VStack(alignment: .leading, spacing: 14) {
                            Eyebrow(text: "The decision review")
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text("YOUR PLAY").font(.caption2.weight(.bold)).foregroundStyle(Palette.muted)
                                    Text(hand.actualTitle).font(.system(size: 22, design: .serif)).foregroundStyle(Palette.ink)
                                }
                                Spacer()
                                Button(hand.actualAction == nil ? "Record play" : "Edit play") { editing = true }
                                    .font(.subheadline.weight(.semibold))
                            }
                            Divider()
                            Text("RIVER’S CALL").font(.caption2.weight(.bold)).foregroundStyle(Palette.muted)
                            if let advice = hand.advice {
                                Text(advice.title(at: hand.table)).font(.system(size: 27, design: .serif)).foregroundStyle(Palette.green)
                                Text(advice.reason).font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                                if let action = hand.actualAction {
                                    Label(action == advice.action ? "Same action. Review sizing and reads next." : "Different line. A useful spot to study.", systemImage: action == advice.action ? "checkmark.circle" : "arrow.triangle.branch")
                                        .font(.caption).foregroundStyle(Palette.green)
                                }
                            } else if loading {
                                ProgressView("Reviewing the saved spot…").font(.subheadline)
                            } else {
                                Text(error ?? "No active decision: everyone has folded.").font(.subheadline).foregroundStyle(Palette.muted)
                                if error != nil { Button("Try review again") { retryID = UUID() }.font(.subheadline) }
                            }
                            Text("River’s heuristic suggestion is a study prompt, not a solver verdict. Action differences do not measure money lost.")
                                .font(.caption2).foregroundStyle(Palette.muted)
                        }.padding(20).background(.white, in: RoundedRectangle(cornerRadius: 22))
                        NavigationLink {
                            WhatIfExplorerView(table: hand.table)
                        } label: {
                            PaperPanel {
                                HStack(spacing: 14) {
                                    Image(systemName: "slider.horizontal.3")
                                        .font(.title3).foregroundStyle(Palette.green)
                                        .padding(12).background(Palette.gold.opacity(0.25), in: Circle())
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("What if?").font(.system(.title2, design: .serif)).foregroundStyle(Palette.green)
                                        Text("Explore different ranges and sizing without changing this hand.")
                                            .font(.subheadline).foregroundStyle(Palette.muted)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.green)
                                }
                            }
                        }.buttonStyle(.plain)
                        Text("Ask “What would you do?” with a hand card and a link to play this spot. Session results and player names stay private.")
                            .font(.caption).foregroundStyle(Palette.muted).lineSpacing(3)
                        Button("Restore to table", systemImage: "arrow.up.left") { restoring = true }
                            .font(.subheadline.weight(.semibold))
                    }.padding(22).padding(.bottom, 100)
                }.background(Palette.canvas)
            } else { ContentUnavailableView("Hand no longer available", systemImage: "bookmark") }
        }.navigationTitle("Hand review").navigationBarTitleDisplayMode(.inline)
            .task(id: retryID) { await loadAdvice() }
            .sheet(isPresented: $editing) { if let hand { ActualPlayEditor(hand: hand) } }
            .sheet(isPresented: $editingTags) { if let hand { HandTagEditor(hand: hand) } }
            .sheet(item: $share) { HandActivitySheet(payload: $0) }
            .alert("Couldn’t create this card", isPresented: $shareError) { Button("OK", role: .cancel) {} } message: { Text("Try sharing this hand again.") }
            .confirmationDialog("Restore this hand?", isPresented: $restoring, titleVisibility: .visible) {
                Button("Restore to table") {
                    guard let hand else { return }
                    store.restoreHand(hand)
                    showTable()
                }
            } message: { Text("This replaces your current unsaved table. Saved hands are kept.") }
    }
    @MainActor private func loadAdvice() async {
        guard let hand, hand.advice == nil else { loading = false; return }
        error = nil
        guard hand.table.activeOpponents > 0 else { loading = false; return }
        guard let state = hand.table.engineState else {
            error = "This spot needs a complete board and a valid pot before River can review it. Restore it to the table to make corrections."
            loading = false
            return
        }
        loading = true
        do {
            let advice = try await Advisor.recommendAsync(state)
            try Task.checkCancellation()
            // Keep an actual-play edit made while the analysis was running.
            if var latest = self.hand { latest.advice = HandAdvice(advice); store.updateHand(latest) }
        } catch {
            guard !Task.isCancelled else { return }
            self.error = error.localizedDescription
        }
        loading = false
    }
}

private struct ActualPlayEditor: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    let hand: SavedHand
    @State private var action: ReviewAction
    @State private var amount: String
    @FocusState private var amountFocused: Bool
    init(hand: SavedHand) {
        self.hand = hand
        _action = State(initialValue: hand.actualAction ?? .check)
        _amount = State(initialValue: hand.actualAmount.map { NSDecimalNumber(value: $0).stringValue } ?? "")
    }
    private var valid: Bool { !action.hasAmount || amount.isEmpty || (MoneyEntry.parse(amount).map { $0 > 0 } ?? false) }
    var body: some View {
        NavigationStack {
            Form {
                Section("What did you actually do?") {
                    Picker("Your action", selection: $action) {
                        ForEach(ReviewAction.allCases) { Text($0.title).tag($0) }
                    }
                    if action.hasAmount {
                        TextField(action == .raise ? "Total raise-to (optional)" : "Amount (optional)", text: $amount).keyboardType(.decimalPad)
                            .focused($amountFocused)
                    }
                }
                Section {
                    Text("Record the action you took, not what you wish you had done. A different line is a reason to study, not proof of a mistake.").foregroundStyle(Palette.muted)
                    if !valid { Text("Enter a positive amount with up to two decimal places, or leave it blank.").foregroundStyle(Palette.red) }
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Your play").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            guard var latest = store.saved.first(where: { $0.id == hand.id }) else { return }
                            latest.actualAction = action
                            latest.actualAmount = action.hasAmount ? MoneyEntry.parse(amount).map { NSDecimalNumber(decimal: $0).doubleValue } : nil
                            store.updateHand(latest)
                            dismiss()
                        }.disabled(!valid)
                    }
                    ToolbarItemGroup(placement: .keyboard) {
                        Spacer()
                        Button("Done") { amountFocused = false }
                    }
                }
        }
    }
}
