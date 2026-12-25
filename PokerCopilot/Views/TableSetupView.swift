import SwiftUI

struct TableSetupView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var draft = TableState()
    @State private var playerCount = 6
    @State private var loadedPresetID: UUID?
    @State private var showingPresetName = false
    @State private var presetName = ""

    private var hasValidPresetSettings: Bool {
        [draft.heroStack, draft.smallBlind, draft.bigBlind].allSatisfy { $0 > 0 && $0 <= 1_000_000_000 } &&
            draft.smallBlind <= draft.bigBlind
    }

    private var isValid: Bool {
        hasValidPresetSettings &&
            [draft.pot, draft.toCall, draft.heroCommitted ?? 0].allSatisfy { $0 >= 0 && $0 <= 1_000_000_000 } && draft.toCall <= draft.pot
    }
    var body: some View {
        NavigationStack {
            Form {
                presetsSection
                Section {
                    NavigationLink {
                        RegularsRosterView()
                    } label: {
                        HStack {
                            Label("Regulars roster", systemImage: "person.2")
                            Spacer()
                            Text(store.regulars.count.formatted()).foregroundStyle(Palette.muted)
                        }
                        .foregroundStyle(Palette.green)
                    }
                }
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
                .alert("Save table preset", isPresented: $showingPresetName) {
                    TextField("Friday $1/$2 6-Max", text: $presetName)
                    Button("Cancel", role: .cancel) {}
                    Button("Save") {
                        var snapshot = draft
                        snapshot.setPlayerCount(playerCount)
                        store.saveTablePreset(name: presetName, from: snapshot)
                    }.disabled(presetName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                } message: {
                    Text("Saves the blinds, table size, seated regulars, and your stack as the default for every seat.")
                }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("Save") { save() }.fontWeight(.semibold).disabled(!isValid) }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) } }
                }
        }.task {
            draft = store.table
            playerCount = draft.players.count + 1
        }
            .onChange(of: playerCount) { _, value in draft.dealerSeat = min(draft.dealerSeat, value - 1) }
    }

    private var presetsSection: some View {
        Section {
            ForEach(store.tablePresets) { preset in
                Button {
                    draft = store.tableApplyingPreset(preset, to: draft)
                    playerCount = draft.players.count + 1
                    loadedPresetID = preset.id
                } label: {
                    TablePresetRow(preset: preset, isLoaded: loadedPresetID == preset.id)
                }
                .buttonStyle(.plain)
                .swipeActions {
                    Button("Delete", systemImage: "trash", role: .destructive) {
                        store.deleteTablePreset(id: preset.id)
                    }
                }
            }
            Button {
                presetName = ""
                showingPresetName = true
            } label: {
                Label("Save current as preset", systemImage: "plus.circle")
                    .foregroundStyle(Palette.green)
            }
            .disabled(!hasValidPresetSettings)
        } header: {
            Text("Table presets")
        } footer: {
            Text(store.tablePresets.isEmpty
                 ? "Save your usual table to set it up in one tap next time."
                 : "Tap a preset to start a fresh hand with that setup. Swipe to delete.")
        }
    }

    private func save() {
        guard isValid else { return }
        draft.isExample = false
        draft.setPlayerCount(playerCount)
        store.saveTableSetup(draft, startsNewHand: loadedPresetID != nil)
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
    @State private var lastSavedRegular: RegularPlayer?

    private var name: Binding<String> {
        Binding(get: { draft.name }, set: {
            draft.name = String($0.prefix(RegularPlayer.nameLimit))
            draft.regularID = nil
        })
    }

    private var note: Binding<String> {
        Binding(get: { draft.note ?? "" }, set: { draft.note = String($0.prefix(RegularPlayer.noteLimit)) })
    }

    private var regularsSection: some View {
        Section("Regulars roster") {
            if !store.regulars.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(store.regulars) { regular in
                            let selected = draft.regularID == regular.id
                            Button {
                                regular.assign(to: &draft)
                                lastSavedRegular = nil
                            } label: {
                                Label(regular.name, systemImage: selected ? "checkmark" : "person")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Palette.green)
                                    .padding(.horizontal, 12)
                                    .frame(minHeight: 44)
                                    .background(selected ? Palette.gold.opacity(0.28) : Palette.green.opacity(0.08), in: Capsule())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            let candidate = RegularPlayer(id: draft.regularID ?? UUID(), name: draft.name, style: draft.style, note: draft.note)
            let didSave = lastSavedRegular == candidate
            Button {
                store.upsertRegular(candidate)
                candidate.assign(to: &draft)
                lastSavedRegular = candidate
            } label: {
                Label(didSave ? "Saved to regulars" : "Save to regulars", systemImage: didSave ? "checkmark.circle.fill" : "person.badge.plus")
                    .foregroundStyle(Palette.green)
            }
            .disabled(candidate.name.isEmpty || didSave)
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                regularsSection
                Section("Player profile") {
                    TextField("Name", text: name)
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
                Section("Opponent tendency") { OpponentTendencyPicker(selection: $draft.style) }
                Section("Seat note") {
                    TextField("Quick read (e.g. folds to 3-bets)", text: note)
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Edit player").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            guard store.table.players.indices.contains(index) else { dismiss(); return }
                            draft.name = draft.name.trimmingCharacters(in: .whitespacesAndNewlines)
                            let trimmedNote = draft.note?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                            draft.note = trimmedNote.isEmpty ? nil : trimmedNote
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
