import SwiftUI

struct TagLabels: View {
    let tags: [String]
    var body: some View {
        // An adaptive grid wraps long and custom tags without horizontal clipping.
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 125), alignment: .leading)], alignment: .leading, spacing: 8) {
            ForEach(tags, id: \.self) { tag in
                Text(tag).font(.caption.weight(.semibold)).foregroundStyle(Palette.green)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(Palette.gold.opacity(0.16), in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }
}

struct HandTagEditor: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    let handID: UUID
    @State private var tags: [String]
    @State private var custom = ""
    init(hand: SavedHand) {
        handID = hand.id
        _tags = State(initialValue: hand.tags)
    }
    private var available: [String] { HandTags.normalized(HandTags.available(in: store.saved) + tags) }
    private var newTag: String? { HandTags.normalized([custom]).first }
    private var canAdd: Bool { newTag.map { value in !tags.contains { HandTags.key($0) == HandTags.key(value) } } ?? false }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Name the spot. Keep the lesson.").font(.system(size: 25, design: .serif)).foregroundStyle(Palette.ink)
                    Text("Choose a quick tag or make your own. Tap a selected tag to remove it.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }.listRowBackground(Color.clear)
                Section("Quick tags & your collection") {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 125))], spacing: 10) {
                        ForEach(available, id: \.self) { tag in
                            let selected = tags.contains { HandTags.key($0) == HandTags.key(tag) }
                            Button {
                                if selected { tags.removeAll { HandTags.key($0) == HandTags.key(tag) } }
                                else { tags.append(tag) }
                            } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: selected ? "checkmark" : "plus")
                                    Text(tag).frame(maxWidth: .infinity, alignment: .leading)
                                }.font(.subheadline.weight(.medium)).padding(12)
                                    .foregroundStyle(selected ? Color.white : Palette.green)
                                    .background(selected ? Palette.green : Palette.canvas, in: RoundedRectangle(cornerRadius: 13))
                            }.buttonStyle(.plain).accessibilityLabel(tag)
                                .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }.padding(.vertical, 6)
                }
                Section {
                    HStack {
                        TextField("e.g. Missed river value", text: $custom).accessibilityLabel("Custom tag")
                            .onChange(of: custom) { _, value in custom = String(value.prefix(HandTags.maximumLength)) }
                            .submitLabel(.done).onSubmit(addCustom)
                        Button("Add", action: addCustom).disabled(!canAdd)
                    }
                } header: { Text("Custom tag") } footer: {
                    Text("Up to 32 characters. Tags stay on this iPhone and are never included in shared hands.")
                }
                if !tags.isEmpty {
                    Section("Selected · \(tags.count)") { TagLabels(tags: tags) }
                    Button("Remove all tags", role: .destructive) { tags = [] }
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Hand tags").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            if canAdd, let newTag { tags.append(newTag) }
                            store.updateTags(tags, for: handID)
                            dismiss()
                        }.fontWeight(.semibold)
                    }
                }
        }.tint(Palette.green)
    }
    private func addCustom() {
        guard canAdd, let newTag else { return }
        tags.append(newTag)
        custom = ""
    }
}

struct SavedHandFiltersView: View {
    @Binding var filter: SavedHandFilter
    let hands: [SavedHand]
    @Environment(\.dismiss) private var dismiss
    private var positions: [String] { Array(Set(hands.map { $0.table.heroPosition })).sorted() }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Tag", selection: $filter.tag) {
                        Text("All tags").tag(String?.none)
                        ForEach(HandTags.available(in: hands), id: \.self) { Text($0).tag(Optional($0)) }
                    }
                    Picker("Position", selection: $filter.position) {
                        Text("All positions").tag(String?.none)
                        ForEach(positions, id: \.self) { Text($0).tag(Optional($0)) }
                    }
                    Picker("Street", selection: $filter.street) {
                        Text("All streets").tag(Street?.none)
                        ForEach(Street.allCases) { Text($0.title).tag(Optional($0)) }
                    }
                } header: { Text("Find your spot") } footer: {
                    Text("Filters work together with search. Try As Qs, A♠, flop, or a tag name. Only cards visible at the saved street are searched.")
                }
                Section {
                    let count = filter.isActive ? hands.lazy.filter(filter.predicate()).count : hands.count
                    Text("\(count) matching \(count == 1 ? "hand" : "hands")").foregroundStyle(Palette.green)
                    Button("Clear search & filters") { filter = SavedHandFilter() }
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle("Filter hands").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }.tint(Palette.green)
    }
}

struct PerformanceBreakdownCard: View {
    @EnvironmentObject private var store: TableStore
    let hands: [SavedHand]
    let sessions: [PokerSession]
    var isFiltered: Bool
    @State private var expanded = false
    @State private var dimension = BreakdownDimension.position
    var body: some View {
        let summary = ActionBreakdown.summary(hands)
        PaperPanel {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 7) {
                        Eyebrow(text: "Your game, a little clearer")
                        Text("Performance &\nLeak Breakdown").font(.system(size: 25, design: .serif)).foregroundStyle(Palette.ink)
                            .lineLimit(nil).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chart.bar.xaxis").font(.title2).foregroundStyle(Palette.gold).padding(.top, 6)
                }
                SavedHandsLeakDrillLink(deck: LeakDrillDeck.build(from: store.saved))
                VStack(alignment: .leading, spacing: 8) {
                    Text("SESSION P&L · ALL LOGGED SESSIONS").font(.system(size: 10, weight: .bold)).foregroundStyle(Palette.muted)
                    if sessions.isEmpty {
                        Text("Log a session to track your results.").font(.subheadline).foregroundStyle(Palette.muted)
                    }
                    ForEach(CurrencyPerformance.totals(sessions)) { total in
                        HStack(alignment: .firstTextBaseline) {
                            Text("\(total.currency) · \(total.sessionCount) session\(total.sessionCount == 1 ? "" : "s")").font(.caption)
                            Spacer()
                            Text(total.formatted).font(.system(.title3, design: .rounded, weight: .semibold))
                        }.foregroundStyle(total.net < 0 ? Palette.red : Palette.green)
                    }
                }
                Divider()
                HStack(spacing: 18) {
                    metric("Advice match", rate: summary.matchRate, count: summary.matched)
                    metric("Action differs", rate: summary.differenceRate, count: summary.different)
                }
                Text("\(summary.reviewed) of \(summary.total) \(isFiltered ? "matching" : "saved") hands reviewed · action only, not sizing")
                    .font(.caption2).foregroundStyle(Palette.muted)
                Button { withAnimation { expanded.toggle() } } label: {
                    HStack {
                        Text(expanded ? "Hide breakdown" : "Explore breakdown").font(.subheadline.weight(.semibold))
                        Spacer()
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                    }.foregroundStyle(Palette.green)
                }.buttonStyle(.plain).accessibilityIdentifier("breakdownToggle")
                if expanded {
                    Picker("Breakdown by", selection: $dimension) {
                        ForEach(BreakdownDimension.allCases) { Text($0.rawValue).tag($0) }
                    }.pickerStyle(.segmented)
                    let rows = ActionBreakdown.rows(hands, by: dimension)
                    if rows.isEmpty {
                        Text("No hands in this view yet.").font(.subheadline).foregroundStyle(Palette.muted)
                    } else {
                        HStack {
                            Text(dimension == .handType ? "Starting hand" : dimension.rawValue)
                            Spacer()
                            Text("Match / differs")
                        }.font(.caption.weight(.semibold)).foregroundStyle(Palette.muted)
                        ForEach(rows) { row in
                            VStack(alignment: .leading, spacing: 6) {
                                HStack(alignment: .firstTextBaseline) {
                                    Text(row.title).font(.subheadline.weight(.semibold))
                                    Spacer()
                                    Text("\(rateText(row.matchRate)) / \(rateText(row.differenceRate))").font(.subheadline.monospacedDigit())
                                }.foregroundStyle(Palette.green)
                                Text("\(row.reviewed) reviewed / \(row.total) saved · \(row.matched) match, \(row.different) differ")
                                    .font(.caption2).foregroundStyle(Palette.muted)
                                if let rate = row.matchRate {
                                    GeometryReader { geometry in
                                        Capsule().fill(Palette.gold.opacity(0.3))
                                        Capsule().fill(Palette.green).frame(width: geometry.size.width * rate)
                                    }.frame(height: 4).accessibilityHidden(true)
                                }
                            }.padding(.vertical, 4)
                        }
                    }
                    Text("Only hands with saved advice and a recorded action count toward rates. Unreviewed groups show —. Differences are study prompts, not proven mistakes or money lost. Session P&L is not assigned to positions, streets, or hand types.")
                        .font(.caption2).foregroundStyle(Palette.muted).lineSpacing(3)
                }
            }
        }
    }
    private func rateText(_ rate: Double?) -> String { rate.map { $0.formatted(.percent.precision(.fractionLength(0))) } ?? "—" }
    private func metric(_ title: String, rate: Double?, count: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(rateText(rate)).font(.system(size: 28, weight: .medium, design: .rounded)).foregroundStyle(Palette.green)
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(Palette.ink)
            Text("\(count) \(count == 1 ? "hand" : "hands")").font(.caption2).foregroundStyle(Palette.muted)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
