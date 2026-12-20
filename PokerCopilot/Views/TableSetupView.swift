import SwiftUI

struct TableSetupView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var draft = TableState()
    @State private var playerCount = 6
    private var isValid: Bool {
        [draft.pot, draft.toCall, draft.heroStack, draft.smallBlind, draft.bigBlind, draft.heroCommitted ?? 0].allSatisfy { $0.isFinite && $0 >= 0 && $0 <= 1_000_000_000 } && draft.bigBlind > 0 && draft.smallBlind > 0 && draft.smallBlind <= draft.bigBlind && draft.heroStack > 0 && draft.toCall <= draft.pot
    }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Stepper(value: $playerCount, in: 2...9) {
                        HStack { Text("Players at the table"); Spacer(); Text("\(playerCount)").fontWeight(.semibold).foregroundStyle(Palette.green) }
                    }
                    Picker("Dealer button", selection: $draft.dealerSeat) {
                        Text("You").tag(0)
                        ForEach(1..<playerCount, id: \.self) { index in Text(draft.players.indices.contains(index - 1) ? draft.players[index - 1].name : "Player \(index)").tag(index) }
                    }
                    Picker("Currency", selection: $draft.currency) {
                        ForEach(TableState.supportedCurrencies, id: \.self) { currency in
                            Text("\(Locale.current.localizedString(forCurrencyCode: currency) ?? currency) · \(currency)").tag(currency)
                        }
                    }
                } header: { Text("The table") } footer: { Text("Player count includes you. Tap a seat on the table to set experience, stack, or folded status.") }
                Section("Stakes") {
                    AmountField(title: "Small blind", value: $draft.smallBlind, currency: draft.currency)
                    AmountField(title: "Big blind", value: $draft.bigBlind, currency: draft.currency)
                }
                Section {
                    AmountField(title: "Pot", value: $draft.pot, currency: draft.currency)
                    AmountField(title: "Amount to call", value: $draft.toCall, currency: draft.currency)
                    AmountField(title: "Your remaining stack", value: $draft.heroStack, currency: draft.currency)
                    AmountField(title: "Already in this street", value: Binding(get: { draft.heroCommitted ?? 0 }, set: { draft.heroCommitted = $0 }), currency: draft.currency)
                    Toggle("I was the last preflop raiser", isOn: Binding(get: { draft.heroWasPreflopAggressor ?? false }, set: { draft.heroWasPreflopAggressor = $0 }))
                } header: { Text("This decision") } footer: { Text("Pot includes all chips already on the table, including the bet you face. Amount to call is the extra you need to put in. Preflop, blind postings and the minimum pot are inferred when left at zero. Advancing clears the call amount, street investments, and street actions. Going back restores recorded wagers when available. Check the pot and stacks for the selected street.") }
                if !isValid {
                    Section { Text("Use positive blinds and stack, a small blind no larger than the big blind, and nonnegative amounts up to 1 billion. The amount to call cannot exceed the pot.").font(.footnote).foregroundStyle(Palette.red) }
                }
                Section {
                    Text("Everything stays on your device. Your table is remembered between sessions.").font(.footnote).foregroundStyle(Palette.muted)
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Table setup").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("Save") { save() }.fontWeight(.semibold).disabled(!isValid) }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) } }
                }
        }.onAppear { draft = store.table; playerCount = draft.players.count + 1 }
            .onChange(of: playerCount) { _, value in draft.dealerSeat = min(draft.dealerSeat, value - 1) }
    }
    private func save() {
        guard isValid else { return }
        draft.isExample = false
        draft.setPlayerCount(playerCount)
        store.table = draft
        dismiss()
    }
}

struct AmountField: View {
    let title: String
    @Binding var value: Double
    let currency: String
    var body: some View {
        HStack {
            Text(title)
            Spacer()
            Text(currency).font(.caption).foregroundStyle(Palette.muted)
            TextField(title, value: $value, format: .number.precision(.fractionLength(0...2)))
                .keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(maxWidth: 120).accessibilityLabel(title)
        }
    }
}

struct PlayerEditorView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    let index: Int
    @State private var draft = TablePlayer(name: "Player")
    var body: some View {
        NavigationStack {
            Form {
                Section("Player profile") {
                    TextField("Name", text: $draft.name).onChange(of: draft.name) { _, value in draft.name = String(value.prefix(24)) }
                    AmountField(title: "Remaining stack", value: $draft.stack, currency: store.table.currency)
                    AmountField(title: "Already in this street", value: Binding(get: { draft.committed ?? 0 }, set: { draft.committed = $0 }), currency: store.table.currency)
                    Toggle("Still in this hand", isOn: $draft.isInHand)
                }
                Section {
                    Picker("Preflop action", selection: Binding(get: { draft.preflopAction ?? "unknown" }, set: { draft.preflopAction = $0 })) {
                        Text("Unknown").tag("unknown")
                        Text("Limped").tag("limped")
                        Text("Called a raise").tag("called")
                        Text("Raised").tag("raised")
                        Text("Re-raised / 3-bet").tag("threeBet")
                    }
                    Picker("This street", selection: Binding(get: { draft.streetAction ?? "none" }, set: { draft.streetAction = $0 })) {
                        Text("Unknown / not acted").tag("none")
                        Text("Checked").tag("checked")
                        Text("Called").tag("called")
                        Text("Bet").tag("bet")
                        Text("Raised").tag("raised")
                    }
                } header: { Text("Actions before your decision") } footer: { Text("Known actions refine the estimated range. Street investment includes posted blinds; leave 0 when unknown. A remaining stack of 0 means all-in while still in the hand.") }
                Section {
                    ForEach(PlayerStyle.allCases) { style in
                        Button { draft.style = style } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(style.rawValue).foregroundStyle(Palette.ink)
                                    Text(style.detail).font(.caption).foregroundStyle(Palette.muted)
                                }
                                Spacer()
                                Image(systemName: draft.style == style ? "checkmark.circle.fill" : "circle").foregroundStyle(draft.style == style ? Palette.green : Palette.line)
                            }.padding(.vertical, 3)
                        }
                    }
                } header: { Text("Playing experience & style") } footer: { Text("A starting assumption, not a certainty. Update it as you learn more about this player.") }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Edit player").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            guard store.table.players.indices.contains(index) else { dismiss(); return }
                            draft.name = draft.name.trimmingCharacters(in: .whitespacesAndNewlines)
                            store.updateTable {
                                $0.players[index] = draft
                                $0.isExample = false
                            }
                            dismiss()
                        }.disabled(draft.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || ![draft.stack, draft.committed ?? 0].allSatisfy { $0.isFinite && $0 >= 0 && $0 <= 1_000_000_000 })
                    }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) } }
                }
        }.onAppear { if store.table.players.indices.contains(index) { draft = store.table.players[index] } }
    }
}
