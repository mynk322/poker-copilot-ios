import SwiftUI

struct StartHomeGameView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var presetID: UUID?
    @State private var buyIn = ""
    @State private var showingSetup = false
    @State private var failed = false
    @FocusState private var enteringAmount: Bool

    private var preset: TablePreset? { store.tablePresets.first { $0.id == presetID } }
    private var amount: Decimal? {
        guard let preset, let value = MoneyEntry.parse(buyIn), preset.allowsHomeGameBuyIn(value) else { return nil }
        return value
    }

    var body: some View {
        NavigationStack {
            Form {
                if store.tablePresets.isEmpty {
                    Section {
                        Text("Save your usual blinds, currency, and seats as a table preset to start a home game.")
                            .foregroundStyle(Palette.muted)
                        Button("Open table setup", systemImage: "slider.horizontal.3") { showingSetup = true }
                    }
                } else {
                    Section {
                        Picker("Table preset", selection: $presetID) {
                            Text("Choose a preset").tag(nil as UUID?)
                            ForEach(store.tablePresets) { Text($0.name).tag(Optional($0.id)) }
                        }
                        if let preset {
                            LabeledContent("Stakes", value: "\(preset.smallBlind.formatted()) / \(preset.bigBlind.formatted()) · \(preset.currency)")
                            LabeledContent("Buy-in (\(preset.currency))") {
                                TextField("Amount", text: $buyIn).keyboardType(.decimalPad)
                                    .multilineTextAlignment(.trailing).focused($enteringAmount)
                                    .accessibilityLabel("Initial buy-in")
                            }
                        }
                    } footer: {
                        VStack(alignment: .leading, spacing: 6) {
                            if let preset {
                                Text("Enter more than \(preset.bigBlind.formatted(.currency(code: preset.currency))) to cover the big blind.")
                            }
                            Text("Starting loads this preset on the Live Table and starts a fresh hand. Hands you save in this currency while playing will be linked to the session.")
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden).background(Palette.canvas)
            .navigationTitle("Start home game").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Start") {
                        guard let preset, let amount else { return }
                        if store.startHomeGame(presetID: preset.id, buyIn: amount) != nil { dismiss() }
                        else { failed = true }
                    }.fontWeight(.semibold).disabled(preset == nil || amount == nil || store.liveSession != nil)
                }
                ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { enteringAmount = false } }
            }
            .onChange(of: presetID) {
                buyIn = preset.map { MoneyEntry.prefill($0.defaultStack) } ?? ""
            }
            .sheet(isPresented: $showingSetup) { TableSetupView() }
            .alert("Couldn’t start the session", isPresented: $failed) {
                Button("OK", role: .cancel) {}
            } message: { Text("Check that the preset is still saved and no other home game is live.") }
        }.tint(Palette.green)
    }
}

struct LiveHomeGamePanel: View {
    let session: PokerSession
    let onRebuy: () -> Void
    let onCashOut: () -> Void

    var body: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Label("LIVE HOME GAME", systemImage: "circle.fill").font(.caption2.bold()).tracking(1.1)
                        .foregroundStyle(Palette.green)
                    Spacer()
                    LiveHomeGameClock(session: session)
                }
                VStack(alignment: .leading, spacing: 5) {
                    Eyebrow(text: "Total invested")
                    Text(session.money(session.totalBuyIn)).font(.system(.largeTitle, design: .rounded).weight(.medium))
                        .foregroundStyle(Palette.ink).lineLimit(1).minimumScaleFactor(0.5)
                    Text("P&L and win rate are calculated at cash-out.").font(.subheadline).foregroundStyle(Palette.muted)
                }
                Divider()
                LabeledContent("Initial buy-in", value: session.money(session.buyIn))
                if let rebuys = session.homeGame?.rebuys, !rebuys.isEmpty {
                    ForEach(Array(rebuys.enumerated()), id: \.element.id) { index, rebuy in
                        LabeledContent("Rebuy \(index + 1)", value: session.money(rebuy.amount))
                    }
                }
                Button(action: onRebuy) {
                    Label("Add rebuy", systemImage: "plus.circle").fontWeight(.semibold)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }.buttonStyle(.bordered).tint(Palette.green)
                PrimaryButton(title: "Cash out", icon: "checkmark.circle", action: onCashOut)
            }
        }
    }
}

struct LiveHomeGameClock: View {
    let session: PokerSession

    var body: some View {
        TimelineView(.periodic(from: session.date, by: 1)) { context in
            Label(PokerSession.elapsedLabel(seconds: session.elapsed(at: context.date)), systemImage: "clock")
                .font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.muted)
        }
    }
}

struct HomeGameTransactionView: View {
    enum Transaction: String, Identifiable {
        case rebuy, cashOut
        var id: Self { self }
        var title: String { self == .rebuy ? "Add rebuy" : "Cash out" }
    }

    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var input = ""
    @State private var failed = false
    @FocusState private var enteringAmount: Bool
    let sessionID: UUID
    let transaction: Transaction

    private var session: PokerSession? { store.liveSession.flatMap { $0.id == sessionID ? $0 : nil } }
    private var amount: Decimal? {
        guard let session, let amount = MoneyEntry.parse(input) else { return nil }
        if transaction == .rebuy && (amount <= 0 || session.totalBuyIn + amount > MoneyEntry.maximum) { return nil }
        return amount
    }

    var body: some View {
        NavigationStack {
            Form {
                if let session {
                    Section {
                        LabeledContent("Total invested", value: session.money(session.totalBuyIn))
                        LabeledContent(transaction == .rebuy ? "Rebuy amount" : "Cash-out amount") {
                            TextField("Amount", text: $input).keyboardType(.decimalPad)
                                .multilineTextAlignment(.trailing).focused($enteringAmount)
                                .accessibilityLabel(transaction == .rebuy ? "Rebuy amount" : "Cash-out amount")
                        }
                        if transaction == .cashOut, let amount {
                            let net = amount - session.totalBuyIn
                            LabeledContent("Net P&L", value: session.money(net, signed: true))
                                .foregroundStyle(net < 0 ? Palette.red : Palette.green)
                        }
                    } header: { Text(session.currency) } footer: {
                        Text(transaction == .rebuy ? "Rebuys are added to your buy-in, not your winnings."
                             : "Enter 0 if you busted. Cashing out stops the clock and adds this result to your bankroll.")
                    }
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle(transaction.title).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(transaction == .rebuy ? "Add" : "Finish") {
                            guard let amount else { return }
                            let saved = transaction == .rebuy
                                ? store.recordRebuy(sessionID: sessionID, amount: amount)
                                : store.cashOutHomeGame(sessionID: sessionID, amount: amount)
                            if saved { dismiss() } else { failed = true }
                        }.fontWeight(.semibold).disabled(amount == nil)
                    }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { enteringAmount = false } }
                }
                .alert("Couldn’t save the amount", isPresented: $failed) { Button("OK", role: .cancel) {} }
        }.tint(Palette.green)
    }
}
