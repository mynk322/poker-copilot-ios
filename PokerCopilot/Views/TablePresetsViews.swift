import SwiftUI

struct TablePresetRow: View {
    let preset: TablePreset
    let isLoaded: Bool

    private func money(_ amount: Double) -> String {
        amount.formatted(.currency(code: preset.currency).precision(.fractionLength(amount.rounded() == amount ? 0 : 2)))
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "tablecells")
                .foregroundStyle(Palette.green)
                .frame(width: 36, height: 36)
                .background(Palette.gold.opacity(0.26), in: RoundedRectangle(cornerRadius: 10))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(preset.name).fontWeight(.semibold).foregroundStyle(Palette.ink)
                Text("\(money(preset.smallBlind))/\(money(preset.bigBlind)) · \(preset.playerCount)-max")
                Text("\(money(preset.defaultStack)) stack · \(preset.regularsSummary)")
            }
            .font(.subheadline)
            .foregroundStyle(Palette.muted)
            Spacer(minLength: 0)
            if isLoaded {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(Palette.green)
                    .accessibilityLabel("Loaded")
            }
        }
        .padding(.vertical, 4)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isLoaded ? .isSelected : [])
    }
}

struct RegularsRosterView: View {
    @EnvironmentObject private var store: TableStore
    @State private var editing: RegularPlayer?

    var body: some View {
        Form {
            Section {
                if store.regulars.isEmpty {
                    Text("No regulars yet. Add a player to seat them again without retyping their reads.")
                        .font(.subheadline)
                        .foregroundStyle(Palette.muted)
                }
                ForEach(store.regulars) { regular in
                    Button { editing = regular } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(regular.name).fontWeight(.semibold).foregroundStyle(Palette.ink)
                                Text(regular.style.rawValue).font(.subheadline).foregroundStyle(Palette.green)
                                if let note = regular.note {
                                    Text(note).font(.caption).foregroundStyle(Palette.muted)
                                }
                            }
                            Spacer()
                            Image(systemName: "pencil").foregroundStyle(Palette.muted)
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .swipeActions {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            store.deleteRegular(id: regular.id)
                        }
                    }
                }
                Button {
                    editing = RegularPlayer(name: "")
                } label: {
                    Label("Add regular", systemImage: "person.badge.plus").foregroundStyle(Palette.green)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Palette.canvas)
        .navigationTitle("Regulars roster")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $editing) { regular in
            RegularEditorView(regular: regular)
        }
    }
}

private struct RegularEditorView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    let regular: RegularPlayer
    @State private var name: String
    @State private var style: PlayerStyle
    @State private var note: String

    init(regular: RegularPlayer) {
        self.regular = regular
        _name = State(initialValue: regular.name)
        _style = State(initialValue: regular.style)
        _note = State(initialValue: regular.note ?? "")
    }

    var body: some View {
        let updated = RegularPlayer(id: regular.id, name: name, style: style, note: note)
        NavigationStack {
            Form {
                Section("Player profile") {
                    TextField("Name", text: $name)
                        .onChange(of: name) { _, value in name = String(value.prefix(RegularPlayer.nameLimit)) }
                }
                Section("Opponent tendency") { OpponentTendencyPicker(selection: $style) }
                Section("Seat note") {
                    TextField("Quick read (e.g. folds to 3-bets)", text: $note)
                        .onChange(of: note) { _, value in note = String(value.prefix(RegularPlayer.noteLimit)) }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Palette.canvas)
            .navigationTitle(regular.name.isEmpty ? "Add regular" : "Edit regular")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        store.upsertRegular(updated)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                    .disabled(updated.name.isEmpty)
                }
            }
        }
    }
}

struct OpponentTendencyPicker: View {
    @Binding var selection: PlayerStyle

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 128), spacing: 8)], spacing: 8) {
            ForEach(PlayerStyle.allCases) { style in
                let selected = selection == style
                Button { selection = style } label: {
                    Text(style.rawValue)
                        .font(.subheadline.weight(.semibold))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 6).padding(.vertical, 8)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(selected ? .white : Palette.green)
                        .background(selected ? Palette.green : Palette.green.opacity(0.08), in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        Text(selection.detail).font(.caption).foregroundStyle(Palette.muted)
    }
}
