import SwiftUI
import PokerEngine

struct PreflopChartCard: View {
    var body: some View {
        NavigationLink {
            PreflopChartView()
        } label: {
            HStack(spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    Eyebrow(text: "169 hands. Find your range.")
                    Text("Preflop, with a plan.")
                        .font(.system(size: 25, design: .serif))
                        .foregroundStyle(Palette.green)
                    Text("Explore your position, then quiz yourself on its range.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                    Label("Range chart & position coach", systemImage: "arrow.up.right")
                        .font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.green)
                }
                Spacer(minLength: 0)
                VStack(spacing: 3) {
                    ForEach(0..<4) { row in
                        HStack(spacing: 3) {
                            ForEach(0..<4) { column in
                                RoundedRectangle(cornerRadius: 2)
                                    .fill(column >= row ? Palette.green : (column == row - 1 ? Palette.gold : Palette.line))
                                    .frame(width: 12, height: 12)
                            }
                        }
                    }
                }.accessibilityHidden(true)
            }
            .padding(18)
            .background(.white, in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(Palette.gold.opacity(0.6), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("preflop-chart-link")
    }
}

struct PreflopChartView: View {
    private typealias Chart = PreflopChart

    private struct Request: Hashable {
        let configuration: Chart.Configuration
        let live: GameState?
        /// nil keeps the reads on the live table.
        let style: PlayerStyle?

        var baseline: Request { .init(configuration: configuration, live: live, style: .unknown) }

        func entries() throws -> [Chart.Entry] {
            if let live { return try Chart.entries(at: live, style: style?.engineStyle) }
            return try Chart.entries(for: configuration, style: style?.engineStyle ?? .unknown)
        }
    }

    /// Opens on the live table's seat, facing action and reads.
    var startsAtTable = false
    @EnvironmentObject private var store: TableStore
    @Environment(\.showTable) private var showTable
    @Environment(\.dismiss) private var dismiss
    @State private var configuration = Chart.Configuration()
    @State private var usesTable = false
    @State private var tendency: PlayerStyle? = .unknown
    @State private var started = false
    @State private var loading: HandClass?
    @State private var cache: [Request: [Chart.Entry]] = [:]
    @State private var selected: Chart.Entry?
    @State private var loadError: String?
    @State private var enlarged = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var enlargedCellSize = 44.0
    @ScaledMetric(relativeTo: .body) private var cellLabelSize = 16.0

    private var liveSpot: GameState? {
        guard usesTable, var spot = store.table.preflopSpot else { return nil }
        // The hand held doesn't change the range, so a new one reuses the cached chart.
        spot.hero = HandClass.all[0].combos[0]
        return spot
    }
    private var request: Request { .init(configuration: configuration, live: liveSpot, style: tendency) }
    private var entries: [Chart.Entry]? { cache[request] }
    /// Hands whose play differs from the same spot against unknown players.
    private var shifted: Set<HandClass> {
        guard tendency != .unknown, let entries, let baseline = cache[request.baseline] else { return [] }
        return Set(zip(entries, baseline).filter { $0.play != $1.play }.map { $0.0.hand })
    }
    private var entriesByHand: [HandClass: Chart.Entry] {
        Dictionary(uniqueKeysWithValues: (entries ?? []).map { ($0.hand, $0) })
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 7) {
                    Eyebrow(text: "Your seat. Your starting point.")
                    Text("Build your range.")
                        .font(.system(size: 32, design: .serif)).foregroundStyle(Palette.green)
                    Text("A better preflop decision starts with position.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }
                spotPicker
                if liveSpot == nil { controls }
                tendencyPicker
                chartPanel
                if liveSpot == nil { positionCoach }
                Text("A no-ante study guide using River’s advice engine; study charts assume 100 BB. Equity is estimated; stack depth, sizing, reads and rake can change the play. Not a solver or a guarantee.")
                    .font(.footnote).foregroundStyle(Palette.muted).lineSpacing(3)
            }
            .padding(.horizontal, 16).padding(.vertical, 20)
            .frame(maxWidth: 600).frame(maxWidth: .infinity)
        }
        .background(Palette.canvas)
        .navigationTitle("Preflop ranges").navigationBarTitleDisplayMode(.inline)
        .task(id: request) { await loadChart() }
        .onAppear(perform: start)
        .onChange(of: typeSize, initial: true) { _, size in
            // Start with bigger targets for accessibility text, but let Fit remain a real choice.
            enlarged = size.isAccessibilitySize
        }
        .sheet(item: $selected, onDismiss: loadPending) { entry in
            PreflopHandDetail(entry: entry, configuration: configuration, live: liveSpot, style: tendency) {
                loading = entry.hand
                selected = nil
            }
        }
    }

    private func start() {
        guard !started else { return }
        started = true
        if startsAtTable { showTableSpot() }
    }

    private func showTableSpot() {
        usesTable = true
        configuration = store.table.studyConfiguration
        if store.table.preflopSpot != nil {
            tendency = nil
        } else {
            let styles = Set(store.table.players.filter(\.isInHand).map(\.style))
            tendency = styles.count == 1 ? styles.first : .unknown
        }
    }

    /// Waits for the hand sheet to close, so the chart can then be dismissed too.
    private func loadPending() {
        guard let hand = loading else { return }
        loading = nil
        if liveSpot != nil {
            store.apply(store.table.loading(hand, style: tendency))
        } else {
            store.apply(store.table.loading(hand, from: configuration, style: tendency ?? .unknown))
        }
        dismiss()
        showTable()
    }

    private var spotPicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker("Spot", selection: Binding(get: { usesTable }, set: { live in
                if live {
                    showTableSpot()
                } else {
                    usesTable = false
                    tendency = tendency ?? .unknown
                }
            })) {
                Text("My table").tag(true)
                Text("Study spots").tag(false)
            }.pickerStyle(.segmented).accessibilityIdentifier("range-spot")
            if usesTable {
                Text(store.table.preflopSpot != nil
                     ? "Live: your seat, the action, sizes and stacks on the Table."
                     : store.table.street != .preflop
                     ? "Your hand is past preflop: showing the closest study chart for your seat."
                     : "Finish the table setup for a live chart; showing the closest study chart.")
                    .font(.caption).foregroundStyle(Palette.muted)
            }
        }.tint(Palette.green)
    }

    private var tendencyPicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            Eyebrow(text: "Opponent tendency")
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: typeSize.isAccessibilitySize ? 2 : 3), spacing: 6) {
                if liveSpot != nil { tendencyChip(nil, "Table reads") }
                ForEach(PlayerStyle.allCases) { style in
                    tendencyChip(style, style == .nit ? "Nit · Tight" : style == .callingStation ? "Station" : style.rawValue)
                }
            }
            if let tendency, tendency != .unknown {
                Text(tendency == .nit ? "Tight-passive: \(tendency.detail.lowercased())." : "\(tendency.rawValue): \(tendency.detail.lowercased()).")
                    .font(.caption).foregroundStyle(Palette.muted)
            }
        }
    }

    private func tendencyChip(_ style: PlayerStyle?, _ title: String) -> some View {
        let chosen = tendency == style
        return Button { tendency = style } label: {
            Text(title).font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, minHeight: 44)
                .foregroundStyle(chosen ? .white : Palette.green)
                .background(chosen ? Palette.green : Color.white, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.line, lineWidth: chosen ? 0 : 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityIdentifier("range-tendency-\(style?.rawValue ?? "Table")")
    }

    @ViewBuilder private var shiftSummary: some View {
        if tendency != .unknown, let entries, let baseline = cache[request.baseline] {
            let resized = zip(entries, baseline).contains { $0.play == .raise && $1.play == .raise && $0.amount != $1.amount }
            let change = Chart.Play.allCases.map { play in
                let combos = { (list: [Chart.Entry]) in list.filter { $0.play == play }.reduce(0) { $0 + $1.hand.comboCount } }
                return "\(title(play)) \(String(format: "%+.1f", Double(combos(entries) - combos(baseline)) / 1326 * 100))"
            }.joined(separator: " · ")
            VStack(alignment: .leading, spacing: 3) {
                Text(shifted.isEmpty
                     ? "Same hands as vs unknown players\(resized ? ", different raise size" : "")."
                     : "\(shifted.count) hand\(shifted.count == 1 ? "" : "s") shift vs unknown players (dotted).")
                    .font(.caption.weight(.semibold))
                if !shifted.isEmpty { Text("\(change) points").font(.caption2) }
            }
            .foregroundStyle(Palette.green).frame(maxWidth: .infinity, alignment: .leading)
            .padding(10).background(Palette.green.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("range-shift")
        }
    }

    private func title(_ play: Chart.Play) -> String {
        play == .call && liveSpot?.normalized.toCall == 0 ? "Check" : play.rawValue
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: "Table size")
                Picker("Table size", selection: Binding(get: { configuration.table }, set: {
                    configuration = .init(table: $0, seat: configuration.seat, scenario: configuration.scenario)
                })) {
                    ForEach(Chart.TableSize.allCases) { Text($0.title).tag($0) }
                }.pickerStyle(.segmented).accessibilityIdentifier("range-table-size")
            }
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: "Scenario")
                if typeSize.isAccessibilitySize {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Chart.Scenario.allCases) { scenario in
                            let selected = configuration.scenario == scenario
                            Button {
                                chooseScenario(scenario)
                            } label: {
                                Label(scenario.rawValue, systemImage: selected ? "checkmark.circle.fill" : "circle")
                                    .font(.body)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                    .padding(.horizontal, 12)
                                    .background(Palette.green.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                            .foregroundStyle(Palette.green)
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }.accessibilityIdentifier("range-scenario")
                } else {
                    Picker("Scenario", selection: Binding(get: { configuration.scenario }, set: chooseScenario)) {
                        ForEach(Chart.Scenario.allCases) { Text($0.rawValue).tag($0) }
                    }.pickerStyle(.segmented).accessibilityIdentifier("range-scenario")
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Eyebrow(text: "Your position")
                    Spacer()
                    Text(configuration.table == .headsUp ? "Button = small blind" : configuration.position.displayName)
                        .font(.caption).foregroundStyle(Palette.muted)
                }
                let seats: [Chart.Seat] = configuration.table == .headsUp ? [.button, .bigBlind] : Chart.Seat.allCases
                let available = Chart.Configuration.availableSeats(table: configuration.table, scenario: configuration.scenario)
                HStack(spacing: 5) {
                    ForEach(seats) { seat in
                        Button {
                            configuration = .init(table: configuration.table, seat: seat, scenario: configuration.scenario)
                        } label: {
                            Text(configuration.table == .headsUp && seat == .button ? "BTN / SB" : seat.rawValue)
                                .font(.system(size: 13, weight: .semibold))
                                .frame(maxWidth: .infinity).frame(minHeight: 44)
                                .foregroundStyle(configuration.seat == seat ? .white : Palette.green)
                                .background(configuration.seat == seat ? Palette.green : Color.white, in: RoundedRectangle(cornerRadius: 12))
                                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.line, lineWidth: configuration.seat == seat ? 0 : 1))
                        }
                        .buttonStyle(.plain)
                        .disabled(!available.contains(seat)).opacity(available.contains(seat) ? 1 : 0.35)
                        .accessibilityLabel("\(seat.rawValue), \(seat.position(at: configuration.table).displayName)")
                        .accessibilityAddTraits(configuration.seat == seat ? .isSelected : [])
                        .accessibilityIdentifier("range-position-\(seat.rawValue)")
                    }
                }
                Text(configuration.scenario == .openRaise
                     ? "BB cannot open first in: the action is already closed."
                     : (configuration.table == .headsUp ? "Only BB can face a first open heads-up." : "UTG acts first, so there is no earlier open to face."))
                    .font(.caption2).foregroundStyle(Palette.muted)
            }
        }.tint(Palette.green)
    }

    private func chooseScenario(_ scenario: Chart.Scenario) {
        configuration = .init(table: configuration.table, seat: configuration.seat, scenario: scenario)
    }

    private var chartPanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    chartTitle.fixedSize()
                    Spacer()
                    zoomButton.fixedSize()
                }
                VStack(alignment: .leading, spacing: 8) {
                    chartTitle
                    zoomButton
                }
            }
            Text(liveSpot.map { liveContext($0) } ?? configuration.context).font(.caption).foregroundStyle(Palette.muted)
            shiftSummary
            if let entries, liveSpot == nil, tendency == .unknown {
                NavigationLink {
                    RangeTrainerView(configuration: configuration, entries: entries)
                } label: {
                    HStack {
                        Label("Train this range", systemImage: "target")
                        Spacer()
                        Image(systemName: "arrow.right")
                    }
                    .font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .background(Palette.green, in: RoundedRectangle(cornerRadius: 10))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("range-quiz-entry")
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { legendItems }.fixedSize(horizontal: true, vertical: false)
                VStack(alignment: .leading, spacing: 8) { legendItems }
            }
            GeometryReader { geometry in
                let width = enlarged ? max(geometry.size.width, 13 * max(44, enlargedCellSize) + 12 * 2) : geometry.size.width
                ScrollView([.horizontal, .vertical]) {
                    handGrid(width: width)
                }
                .scrollDisabled(!enlarged)
                .background(Palette.canvas, in: RoundedRectangle(cornerRadius: 8))
                .overlay {
                    if entries == nil {
                        VStack(spacing: 9) {
                            if let loadError {
                                Text(loadError).font(.subheadline).multilineTextAlignment(.center)
                                Button("Try again") { Task { await loadChart() } }
                            } else {
                                ProgressView().tint(Palette.green)
                                Text("Building your range…").font(.caption.weight(.medium))
                            }
                        }
                        .padding(20).foregroundStyle(Palette.green)
                        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
                        .accessibilityIdentifier("range-loading")
                    }
                }
            }
            .aspectRatio(1, contentMode: .fit)
            Text(enlarged
                 ? "Scroll to explore · tap a hand for its play"
                 : "Pairs ↘ diagonal · suited above · offsuit below")
                .font(.system(size: 10, weight: .medium)).foregroundStyle(Palette.muted)
            if let entries {
                HStack(spacing: 0) {
                    ForEach(Chart.Play.allCases, id: \.self) { play in
                        let combos = entries.filter { $0.play == play }.reduce(0) { $0 + $1.hand.comboCount }
                        let percentage = String(format: "%.1f", Double(combos) / 1326 * 100)
                        VStack(spacing: 3) {
                            Text("\(percentage)%")
                                .font(.system(size: 17, weight: .semibold, design: .rounded))
                            Text(title(play)).font(.caption2)
                        }.foregroundStyle(Palette.green).frame(maxWidth: .infinity)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(title(play)), \(percentage) percent of all card combinations")
                    }
                }
                .padding(.vertical, 10).background(Palette.canvas, in: RoundedRectangle(cornerRadius: 12))
            }
            Label("Tap any hand to see the why.", systemImage: "hand.tap")
                .font(.caption).foregroundStyle(Palette.green)
        }
        .padding(12).background(.white, in: RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).stroke(Palette.line, lineWidth: 1))
    }

    private var chartTitle: some View {
        Text(liveSpot.map { "\($0.heroPosition.shortName) · \($0.tableSize ?? 2)-handed" }
             ?? "\(configuration.seatTitle) · \(configuration.table.title)")
            .font(.system(size: 21, design: .serif)).foregroundStyle(Palette.ink)
    }

    private var zoomButton: some View {
        Button { enlarged.toggle() } label: {
            Label(enlarged ? "Fit" : "Enlarge", systemImage: enlarged ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                .font(.caption.weight(.semibold)).fixedSize(horizontal: true, vertical: false)
        }.foregroundStyle(Palette.green).accessibilityIdentifier("range-enlarge")
    }

    private var legendItems: some View {
        ForEach(Chart.Play.allCases, id: \.self) { play in
            HStack(spacing: 5) {
                RoundedRectangle(cornerRadius: 3).fill(play.fill).frame(width: 10, height: 10)
                Text(title(play)).font(.caption.weight(.medium))
            }.foregroundStyle(Palette.ink).fixedSize(horizontal: true, vertical: false)
        }
    }

    private func handGrid(width: CGFloat) -> some View {
        let cellSize = (width - 24) / 13
        let lookup = entriesByHand
        let shifted = shifted
        return VStack(spacing: 2) {
            ForEach(0..<13) { row in
                HStack(spacing: 2) {
                    ForEach(0..<13) { column in
                        let hand = HandClass.grid[row][column]
                        PreflopHandCell(hand: hand, entry: lookup[hand], isShifted: shifted.contains(hand),
                                        size: cellSize, labelSize: cellLabelSize) { selected = $0 }
                    }
                }
            }
        }
        .frame(width: width)
    }

    private var positionCoach: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Position coach", systemImage: "location.circle")
                .font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.green)
            Text(configuration.table == .headsUp && configuration.seat == .button ? "Button & small blind" : configuration.position.displayName)
                .font(.system(size: 24, design: .serif)).foregroundStyle(Palette.ink)
            Text(configuration.positionTip).font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(3)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(18)
        .background(Palette.green.opacity(0.06), in: RoundedRectangle(cornerRadius: 18))
    }

    private func liveContext(_ spot: GameState) -> String {
        let spot = spot.normalized
        let raisers = spot.opponents.filter { $0.preflopAction == .raised || $0.preflopAction == .threeBet }
        let limpers = spot.opponents.filter { $0.preflopAction == .limped }.count
        let action = raisers.contains { $0.preflopAction == .threeBet } ? "Facing a re-raise"
            : !raisers.isEmpty ? "Facing a raise from \(raisers[0].position?.shortName ?? "an opponent")"
            : limpers > 0 ? "\(limpers) limper\(limpers == 1 ? "" : "s")" : "Unraised pot"
        return "\(action) · \(String(format: "%g", (spot.toCall / spot.bigBlind * 100).rounded() / 100)) BB to call"
    }

    @MainActor private func loadChart() async {
        let requested = request
        loadError = nil
        do {
            for next in [requested, requested.baseline] where cache[next] == nil {
                let worker = Task.detached(priority: .userInitiated) { try next.entries() }
                let result = try await withTaskCancellationHandler {
                    try await worker.value
                } onCancel: { worker.cancel() }
                try Task.checkCancellation()
                cache[next] = result
            }
        } catch is CancellationError {
            // A new selection owns the screen now. Never show stale results.
        } catch {
            guard !Task.isCancelled else { return }
            loadError = "This range couldn’t load. Please try again."
        }
    }
}

private struct PreflopHandCell: View {
    let hand: HandClass
    let entry: PreflopChart.Entry?
    let isShifted: Bool
    let size: CGFloat
    let labelSize: CGFloat
    let onSelect: (PreflopChart.Entry) -> Void

    private var face: some View {
        Text(hand.description)
            .font(.system(size: min(labelSize, size * 0.43), weight: .semibold, design: .rounded))
            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
            .frame(width: size, height: size)
            .foregroundStyle(entry?.play.ink ?? Palette.muted)
            .background(entry?.play.fill ?? Palette.line.opacity(0.4), in: RoundedRectangle(cornerRadius: 3))
            .overlay {
                if hand.kind == .pair {
                    RoundedRectangle(cornerRadius: 3).strokeBorder(Palette.gold, lineWidth: 1)
                }
            }
            .overlay(alignment: .topTrailing) {
                if isShifted {
                    Circle().fill(.red).frame(width: size * 0.18, height: size * 0.18).padding(1.5)
                }
            }
    }

    var body: some View {
        // A completed tap, rather than a scroll-view button press, prevents
        // vertical/diagonal panning from activating the hand under the finger.
        face.contentShape(Rectangle())
            .onTapGesture { activate() }
            .allowsHitTesting(entry != nil)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel("\(hand.spokenName), \(entry.map { $0.play == .call && $0.amount == 0 ? "Check" : $0.play.rawValue } ?? "loading")\(isShifted ? ", shifted" : "")")
            .accessibilityHint("Shows recommended play and position tip")
            .accessibilityAction { activate() }
            .accessibilityHidden(entry == nil)
            .accessibilityIdentifier("range-hand-\(hand.description)")
    }

    private func activate() {
        if let entry { onSelect(entry) }
    }
}

private struct PreflopHandDetail: View {
    let entry: PreflopChart.Entry
    let configuration: PreflopChart.Configuration
    let live: GameState?
    let style: PlayerStyle?
    let onLoad: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack(alignment: .center, spacing: 18) {
                        Text(entry.hand.description)
                            .font(.system(size: 42, weight: .medium, design: .serif))
                            .foregroundStyle(entry.play.ink).padding(20)
                            .background(entry.play.fill, in: RoundedRectangle(cornerRadius: 18))
                        VStack(alignment: .leading, spacing: 6) {
                            Eyebrow(text: live.map { "\($0.heroPosition.shortName) · your table" }
                                    ?? "\(configuration.seatTitle) · \(configuration.table.title)")
                            Text(playTitle).font(.system(size: 27, design: .serif)).foregroundStyle(Palette.green)
                            Text("\(entry.hand.category) · \(entry.hand.comboCount) combinations")
                                .font(.subheadline).foregroundStyle(Palette.muted)
                        }
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        Eyebrow(text: "The recommendation")
                        ForEach(entry.reasons, id: \.self) { Text($0).font(.body).foregroundStyle(Palette.ink).lineSpacing(3) }
                        if live == nil { Text(configuration.context).font(.subheadline).foregroundStyle(Palette.muted) }
                    }
                    if live == nil {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("Position tip", systemImage: "location.circle").font(.headline).foregroundStyle(Palette.green)
                            Text(configuration.positionTip).font(.body).foregroundStyle(Palette.ink).lineSpacing(3)
                        }.padding(18).background(Palette.green.opacity(0.06), in: RoundedRectangle(cornerRadius: 18))
                    }
                    Text(live == nil
                         ? "100 BB · no antes. A study baseline, not a solver. Loading replaces the Table hand with this spot."
                         : "A study guide, not a solver. Loading swaps your cards on the Table and keeps the action.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }.padding(22)
            }
            .background(Palette.canvas)
            .safeAreaInset(edge: .bottom) {
                Button(action: onLoad) {
                    Label("Load Combo into Live Table", systemImage: "suit.spade.fill")
                        .font(.headline).frame(maxWidth: .infinity, minHeight: 52)
                        .foregroundStyle(.white).background(Palette.green, in: RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain).padding(.horizontal, 22).padding(.vertical, 10)
                .background(Palette.canvas)
                .accessibilityIdentifier("range-load-combo")
            }
            .navigationTitle(entry.hand.spokenName).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.tint(Palette.green) } }
        }
        .presentationDetents([.large]).presentationDragIndicator(.visible)
    }

    private var playTitle: String {
        guard let amount = entry.amount else { return "Fold" }
        if entry.play == .call && amount == 0 { return "Check" }
        let size = String(format: "%g", (amount * 100).rounded() / 100)
        let raisers = live?.opponents.filter { $0.preflopAction == .raised || $0.preflopAction == .threeBet } ?? []
        let threeBet = live == nil ? configuration.scenario == .facingOpen
            : raisers.count == 1 && raisers[0].preflopAction == .raised
        return entry.play == .raise ? "\(threeBet ? "3-bet" : "Raise") to \(size) BB" : "Call \(size) BB"
    }
}

private extension PreflopChart.Play {
    var fill: Color {
        switch self {
        case .raise: return Palette.green
        case .call: return Palette.gold
        case .fold: return Palette.canvas
        }
    }
    var ink: Color { self == .raise ? .white : Palette.ink }
}

extension HandClass {
    var category: String {
        switch kind {
        case .pair: return "Pocket pair"
        case .suited: return "Suited"
        case .offsuit: return "Offsuit"
        }
    }
    var spokenName: String {
        kind == .pair ? "Pocket \(high.pluralName)" : "\(high.name) \(low.name) \(category.lowercased())"
    }
}
