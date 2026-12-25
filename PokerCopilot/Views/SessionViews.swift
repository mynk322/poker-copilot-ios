import SwiftUI
import UIKit

struct SavedHandRow: View {
    let hand: SavedHand
    var body: some View {
        HStack(spacing: 14) {
            HStack(spacing: 4) {
                ForEach(Array(hand.table.hero.enumerated()), id: \.offset) { _, card in PlayingCardView(card: card, width: 32) }
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("\(hand.table.heroPosition) · \(hand.table.street.title)")
                    .font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.ink)
                Text("\(hand.startingHandType) · \(hand.table.money(hand.table.pot)) pot").font(.caption).foregroundStyle(Palette.muted)
                Text(hand.actualAction == nil ? "Record your play & review" : "You: \(hand.actualTitle)")
                    .font(.caption).foregroundStyle(Palette.muted)
                Text(hand.date, format: .dateTime.month(.abbreviated).day()).font(.caption2).foregroundStyle(Palette.muted)
                if !hand.tags.isEmpty {
                    Text(hand.tags.joined(separator: " · ")).font(.caption2.weight(.semibold)).foregroundStyle(Palette.green)
                        .lineLimit(2)
                }
            }
        }.padding(.vertical, 6)
    }
}

struct SessionLibraryView: View {
    @State private var startingHomeGame = false
    @State private var liveDestination: UUID?
    @EnvironmentObject private var store: TableStore
    @EnvironmentObject private var trainer: DailyTrainerStore
    @EnvironmentObject private var leakDrills: LeakDrillStore
    @State private var selectedCurrency: String?
    var onNew: () -> Void
    private var currencies: [String] { Array(Set(store.sessions.map(\.currency))).sorted() }
    private var currency: Binding<String> {
        Binding {
            if let selectedCurrency, currencies.contains(selectedCurrency) { return selectedCurrency }
            return BankrollAnalytics.defaultCurrency(sessions: store.sessions, fallback: store.table.currency)
        } set: { selectedCurrency = $0 }
    }

    var body: some View {
        let deck = LeakDrillDeck.build(from: store.saved)
        let digest = WeeklyProgressDigest(hands: store.saved, trainerDays: Set(trainer.days.values.filter(\.isComplete).map(\.id)),
                                          drillDays: leakDrills.allStudyDays,
                                          leakDrillsMastered: leakDrills.masteredCount(for: deck.spots) + leakDrills.practiceMastered,
                                          leakDrillsTotal: deck.spots.count + leakDrills.practiceTotal)
        let summary = BankrollAnalytics.summarize(sessions: store.sessions, hands: store.saved, currency: currency.wrappedValue)
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Eyebrow(text: "Your game, over time")
                    Text("Keep the lesson.\nNot just the result.").font(.system(size: 29, design: .serif)).foregroundStyle(Palette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if store.sessions.isEmpty {
                        Text("Log your buy-in and cash-out. Link the hands that stayed with you and leave with one thing to work on.")
                            .font(.subheadline).foregroundStyle(Palette.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let live = store.liveSession {
                        Button { liveDestination = live.id } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "circle.fill").font(.caption2).foregroundStyle(Palette.gold)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("LIVE HOME GAME").font(.caption2.bold()).tracking(1.1).foregroundStyle(Palette.gold)
                                    Text(live.title).font(.headline).foregroundStyle(.white)
                                    Text("\(live.stakes) · \(live.currency) · \(live.money(live.totalBuyIn)) invested")
                                        .font(.caption).foregroundStyle(.white.opacity(0.85))
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.white)
                            }.padding(16).frame(maxWidth: .infinity, alignment: .leading)
                                .background(Palette.green, in: RoundedRectangle(cornerRadius: 16))
                        }.buttonStyle(.plain)
                    } else {
                        PrimaryButton(title: "Start home game", icon: "play.fill") { startingHomeGame = true }
                    }
                    Button(action: onNew) { Label("Log a past session", systemImage: "plus").font(.subheadline.weight(.semibold)) }
                        .buttonStyle(.borderless).tint(Palette.green)
                }.padding(.vertical, 8)
                BankrollTrendCard(summary: summary, currencies: currencies, currency: currency)
                WeeklyProgressStrip(digest: digest)
            }.listRowBackground(Color.clear).listRowSeparator(.hidden)
            Section("Session journal") {
                if !store.sessions.contains(where: { !$0.isLive }) {
                    Label("Your next session starts a story.", systemImage: "chart.xyaxis.line")
                        .font(.subheadline).foregroundStyle(Palette.muted).padding(.vertical, 14)
                }
                ForEach(store.sessions.filter { !$0.isLive }.sorted { $0.date > $1.date }) { session in
                    NavigationLink { SessionDetailView(sessionID: session.id) } label: {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(session.title).font(.headline).foregroundStyle(Palette.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                                Spacer()
                                Text(session.money(session.net, signed: true)).font(.system(.headline, design: .rounded))
                                    .foregroundStyle(session.net < 0 ? Palette.red : Palette.green)
                            }
                            Text("\(session.stakes) · \(session.currency) · \(session.handIDs.count) linked hand\(session.handIDs.count == 1 ? "" : "s")").font(.caption).foregroundStyle(Palette.muted)
                                .fixedSize(horizontal: false, vertical: true)
                            Text(session.date, format: .dateTime.month(.abbreviated).day().year()).font(.caption2).foregroundStyle(Palette.muted)
                        }.padding(.vertical, 9)
                    }.listRowBackground(Color.white)
                }
            }
        }.scrollContentBackground(.hidden).contentMargins(.bottom, 100, for: .scrollContent)
            .sheet(isPresented: $startingHomeGame) { StartHomeGameView() }
            .navigationDestination(item: $liveDestination) { SessionDetailView(sessionID: $0) }
    }
}

struct SessionEditorView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var draft: PokerSession
    @State private var buyIn: String
    @State private var cashOut: String
    @State private var duration: String
    @State private var handsPlayed: String
    @State private var bigBlind: String
    private let isNew: Bool

    init(session: PokerSession, isNew: Bool = true) {
        _draft = State(initialValue: session)
        _buyIn = State(initialValue: NSDecimalNumber(decimal: session.buyIn).stringValue)
        _cashOut = State(initialValue: NSDecimalNumber(decimal: session.cashOut).stringValue)
        _duration = State(initialValue: session.durationMinutes.map(String.init) ?? "")
        _handsPlayed = State(initialValue: session.handsPlayed.map(String.init) ?? "")
        _bigBlind = State(initialValue: session.bigBlind.map { NSDecimalNumber(decimal: $0).stringValue } ?? "")
        self.isNew = isNew
    }
    private var valid: Bool {
        guard let buy = MoneyEntry.parse(buyIn), buy > 0, buy + draft.rebuysTotal <= MoneyEntry.maximum,
              MoneyEntry.parse(cashOut) != nil else { return false }
        return !draft.stakes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
            (duration.isEmpty || durationMinutes != nil) && (handsPlayed.isEmpty || handCount != nil) &&
            (bigBlind.isEmpty || blindAmount != nil)
    }
    private var durationMinutes: Int? {
        guard let minutes = Int(duration), minutes > 0 else { return nil }
        return minutes
    }
    private var selectedHandCount: Int {
        store.saved.filter { $0.table.currency == draft.currency && draft.handIDs.contains($0.id) }.count
    }
    private var handCount: Int? {
        guard let count = Int(handsPlayed), count > 0 else { return nil }
        return count
    }
    private var blindAmount: Decimal? {
        guard let amount = MoneyEntry.parse(bigBlind), amount > 0 else { return nil }
        return amount
    }
    var body: some View {
        NavigationStack {
            Form {
                Section("At the table") {
                    if draft.homeGame != nil {
                        LabeledContent("Preset", value: draft.title)
                        LabeledContent("Stakes", value: "\(draft.stakes) · \(draft.currency)")
                        if let duration = draft.durationLabel { LabeledContent("Duration", value: duration) }
                    } else {
                        TextField("Session name (optional)", text: $draft.name)
                        DatePicker("Date", selection: $draft.date, in: ...Date(), displayedComponents: .date)
                        TextField("Stakes, e.g. 1 / 2 NLH", text: $draft.stakes)
                        TextField("Duration in minutes (optional)", text: $duration).keyboardType(.numberPad)
                        Picker("Currency", selection: $draft.currency) {
                            ForEach(Array(Set(TableState.supportedCurrencies + [draft.currency])).sorted(), id: \.self) { Text($0).tag($0) }
                        }
                    }
                }
                Section {
                    TextField("Hands played (optional)", text: $handsPlayed).keyboardType(.numberPad)
                    if draft.homeGame == nil {
                        TextField("Big blind (\(draft.currency), optional)", text: $bigBlind).keyboardType(.decimalPad)
                    }
                } header: { Text("Win rate") } footer: {
                    Text(draft.homeGame == nil ? "Enter all hands played and the big blind for sessions at one blind level."
                         : "Enter the number of hands played to include this session in BB/100 as well as BB/hr.")
                }
                Section {
                    moneyField(draft.homeGame == nil ? "Total buy-in" : "Initial buy-in", text: $buyIn)
                    if draft.homeGame != nil { LabeledContent("Rebuys", value: draft.money(draft.rebuysTotal)) }
                    moneyField("Cash-out", text: $cashOut)
                    if let buy = MoneyEntry.parse(buyIn), let cash = MoneyEntry.parse(cashOut) {
                        let net = cash - buy - draft.rebuysTotal
                        HStack {
                            Text("Net P&L")
                            Spacer()
                            Text(draft.money(net, signed: true)).fontWeight(.semibold)
                                .foregroundStyle(net < 0 ? Palette.red : Palette.green)
                        }
                    }
                } header: { Text("The result · \(draft.currency)") } footer: {
                    Text(draft.homeGame == nil ? "Include all rebuys in your buy-in. Enter 0 cash-out if you lost the buy-in. Use up to two decimal places."
                         : "Your recorded rebuys are included automatically. Enter 0 cash-out if you busted.")
                }
                Section {
                    let hands = store.saved.filter { $0.table.currency == draft.currency }
                    if hands.isEmpty {
                        Text("Save a hand in \(draft.currency) from the Table tab, then link it here.").foregroundStyle(Palette.muted)
                    }
                    ForEach(hands) { hand in
                        Toggle(isOn: Binding(get: { draft.handIDs.contains(hand.id) }, set: { selected in
                            draft.handIDs.removeAll { $0 == hand.id }
                            if selected { draft.handIDs.append(hand.id) }
                        })) { SavedHandRow(hand: hand) }
                        .tint(Palette.green)
                    }
                } header: { Text("Link hands · \(selectedHandCount) selected") } footer: {
                    Text("Link the decisions worth studying. Record your actual action on each hand to unlock a leak review. Only hands in the session’s currency are shown.")
                }
                if !duration.isEmpty && durationMinutes == nil {
                    Text("Enter a positive whole number of minutes, or leave duration blank.")
                        .font(.caption).foregroundStyle(Palette.red)
                } else if (!handsPlayed.isEmpty && handCount == nil) || (draft.homeGame == nil && !bigBlind.isEmpty && blindAmount == nil) {
                    Text("Enter a positive whole number of hands and a big blind above zero, or leave either field blank.")
                        .font(.caption).foregroundStyle(Palette.red)
                } else if !valid {
                    Text("Enter a buy-in above zero, a non-negative cash-out, and your stakes.").font(.caption).foregroundStyle(Palette.red)
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .navigationTitle(isNew ? "Log session" : "Edit session").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            guard let buy = MoneyEntry.parse(buyIn), let cash = MoneyEntry.parse(cashOut) else { return }
                            draft.buyIn = buy; draft.cashOut = cash
                            draft.durationMinutes = durationMinutes
                            draft.handsPlayed = handCount
                            if draft.homeGame == nil { draft.bigBlind = blindAmount }
                            if store.saveSession(draft) { dismiss() }
                        }.fontWeight(.semibold).disabled(!valid)
                    }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { hideKeyboard() } }
                }
        }
    }
    private func moneyField(_ title: String, text: Binding<String>) -> some View {
        HStack {
            Text(title)
            TextField(title, text: text).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                .accessibilityLabel(title)
        }
    }
    private func hideKeyboard() { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
}

struct SessionDetailView: View {
    @EnvironmentObject private var store: TableStore
    @EnvironmentObject private var leakDrills: LeakDrillStore
    @Environment(\.dismiss) private var dismiss
    let sessionID: UUID
    @State private var editing: PokerSession?
    @State private var deleting = false
    @State private var sharing: SessionSharePayload?
    @State private var transaction: HomeGameTransactionView.Transaction?
    @State private var leakResult: (hands: [SavedHand], analysis: PostSessionLeakAnalysis)?

    var body: some View {
        Group {
            if let session = store.sessions.first(where: { $0.id == sessionID }), session.isLive {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        Eyebrow(text: "\(session.stakes) · \(session.currency)")
                        LiveHomeGamePanel(session: session, onRebuy: { transaction = .rebuy }, onCashOut: { transaction = .cashOut })
                        Label("\(session.handIDs.count) linked hand\(session.handIDs.count == 1 ? "" : "s")", systemImage: "suit.spade")
                            .font(.subheadline).foregroundStyle(Palette.muted)
                    }.padding(22).padding(.bottom, 100)
                }.background(Palette.canvas).navigationTitle(session.title).navigationBarTitleDisplayMode(.inline)
            } else if let session = store.sessions.first(where: { $0.id == sessionID }) {
                let hands = store.saved.filter { session.handIDs.contains($0.id) }
                let reviewHands = hands.filter { $0.table.currency == session.currency }
                let analysis = leakResult?.hands == reviewHands ? leakResult?.analysis : nil
                let takeaway = LeakTakeaway.summarize(hands)
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        VStack(alignment: .leading, spacing: 12) {
                            Eyebrow(text: "\(session.stakes) · \(session.currency)")
                            Text(session.money(session.net, signed: true)).font(.system(size: 46, weight: .medium, design: .rounded))
                                .foregroundStyle(session.net < 0 ? Palette.red : Palette.green).minimumScaleFactor(0.5).lineLimit(1)
                            Text("Net P&L · \(session.date.formatted(date: .abbreviated, time: .omitted))").font(.subheadline).foregroundStyle(Palette.muted)
                            HStack(spacing: 16) {
                                if let duration = session.durationLabel { Label(duration, systemImage: "clock") }
                                if let rate = session.bbPerHour { Label(formattedBBPerHour(rate), systemImage: "chart.line.uptrend.xyaxis") }
                            }.font(.subheadline).foregroundStyle(Palette.muted)
                            if session.homeGame != nil {
                                let count = session.homeGame?.rebuys.count ?? 0
                                Text("\(session.money(session.buyIn)) initial · \(count) rebuy\(count == 1 ? "" : "s") totaling \(session.money(session.rebuysTotal))")
                                    .font(.caption).foregroundStyle(Palette.muted)
                            }
                            HStack {
                                resultAmount(session.homeGame == nil ? "BUY-IN" : "TOTAL INVESTED", session.money(session.totalBuyIn))
                                Spacer()
                                resultAmount("CASH-OUT", session.money(session.cashOut))
                            }.padding(.top, 8)
                        }
                        PrimaryButton(title: session.homeGame == nil ? "Share recap" : "Share Session Result + Top Hand", icon: "square.and.arrow.up") {
                            shareRecap(session, hands: hands, analysis: analysis)
                        }.disabled(session.homeGame == nil && !reviewHands.isEmpty && analysis == nil)
                        leakFinder(analysis: analysis, hasHands: !reviewHands.isEmpty)
                        ToughestPackLink(hands: hands)
                        VStack(alignment: .leading, spacing: 12) {
                            Label("TOP STUDY FOCUS", systemImage: "sparkle").font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundStyle(Palette.gold)
                            Text(takeaway.title).font(.system(size: 28, design: .serif))
                            Text(takeaway.detail).font(.subheadline).lineSpacing(4)
                            Text("\(takeaway.reviewedCount) reviewed · \(takeaway.differenceCount) action difference\(takeaway.differenceCount == 1 ? "" : "s")")
                                .font(.caption).foregroundStyle(.white.opacity(0.7))
                            Text("Study prompts, not proven mistakes or lost-profit estimates. River uses heuristic advice, not a solver.").font(.caption2).foregroundStyle(.white.opacity(0.65))
                        }.foregroundStyle(.white).padding(22).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Palette.green, in: RoundedRectangle(cornerRadius: 22))
                        HStack {
                            Eyebrow(text: "Hands to learn from")
                            Spacer()
                            Button("Link hands") { editing = session }.font(.subheadline.weight(.semibold))
                        }
                        if hands.isEmpty { Text("Link a saved hand to turn this result into a useful review.").foregroundStyle(Palette.muted).font(.subheadline) }
                        ForEach(hands) { hand in
                            NavigationLink { SavedHandDetailView(handID: hand.id) } label: {
                                PaperPanel { HStack { SavedHandRow(hand: hand); Spacer(); Image(systemName: "chevron.right").font(.caption) } }
                            }.buttonStyle(.plain)
                        }
                    }.padding(22).padding(.bottom, 100)
                }.background(Palette.canvas).navigationTitle(session.title).navigationBarTitleDisplayMode(.inline)
                    .task(id: reviewHands) { await analyzeLeaks(in: reviewHands) }
                    .toolbar {
                        Button {
                            shareRecap(session, hands: hands, analysis: analysis)
                        } label: { Label("Share recap", systemImage: "square.and.arrow.up") }
                            .disabled(session.homeGame == nil && !reviewHands.isEmpty && analysis == nil)
                        Menu {
                            Button("Edit session", systemImage: "pencil") { editing = session }
                            Button("Delete session", systemImage: "trash", role: .destructive) { deleting = true }
                        } label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel("Session options")
                    }
                    .alert("Delete this session?", isPresented: $deleting) {
                        Button("Delete", role: .destructive) { store.sessions.removeAll { $0.id == sessionID }; dismiss() }
                        Button("Cancel", role: .cancel) {}
                    } message: { Text("Your saved hands and their reviews will be kept.") }
            } else { ContentUnavailableView("Session no longer available", systemImage: "chart.xyaxis.line") }
        }.sheet(item: $editing) { SessionEditorView(session: $0, isNew: false) }
            .sheet(item: $sharing) { SessionActivitySheet(payload: $0) }
            .sheet(item: $transaction) { HomeGameTransactionView(sessionID: sessionID, transaction: $0) }
    }

    private func analyzeLeaks(in hands: [SavedHand]) async {
        let worker = Task.detached(priority: .userInitiated) { PostSessionLeakAnalysis.analyze(hands) }
        let analysis = await withTaskCancellationHandler { await worker.value } onCancel: { worker.cancel() }
        guard !Task.isCancelled else { return }
        leakResult = (hands, analysis)
    }

    private func shareRecap(_ session: PokerSession, hands: [SavedHand], analysis: PostSessionLeakAnalysis?) {
        let patched = analysis?.leaks.first { leakDrills.isLeakPatched($0.id) }
        sharing = .make(session: session, hands: hands, topLeakPatched: patched?.title)
    }

    private func leakFinder(analysis: PostSessionLeakAnalysis?, hasHands: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Post-Session Leak Finder").font(.system(.title2, design: .serif))
                .foregroundStyle(Palette.green).accessibilityAddTraits(.isHeader)
            if !hasHands {
                Text("Link saved hands in this session’s currency to find spots to practice.")
                    .font(.subheadline).foregroundStyle(Palette.muted)
            } else if let analysis {
                HStack(alignment: .top) {
                    resultAmount("River accuracy", analysis.riverAccuracyPercent.map { "\($0)%" } ?? "Not reviewed")
                    Spacer()
                    resultAmount("Est. EV saved", evLabel(analysis.totalEstimatedEVSavedBB))
                }
                if analysis.leaks.isEmpty {
                    Text(analysis.reviewedCount == 0 ? "Review your linked hands to find spots to practice." :
                            "No drillable leaks found in your reviewed hands.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                } else {
                    ForEach(Array(analysis.leaks.enumerated()), id: \.element.id) { index, leak in
                        PaperPanel {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack(alignment: .firstTextBaseline) {
                                    Text(leak.title).font(.headline)
                                    Spacer()
                                    if leakDrills.isLeakPatched(leak.id) {
                                        Label("Patched", systemImage: "checkmark.seal.fill").font(.caption.weight(.semibold))
                                            .foregroundStyle(Palette.green)
                                    }
                                }
                                Text(leak.spotSummary).font(.subheadline).foregroundStyle(Palette.muted)
                                Text("\(evLabel(leak.estimatedEVSavedBB)) est. EV saved")
                                    .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
                                NavigationLink {
                                    QuickSprintView(targetedLeak: leak)
                                } label: {
                                    Label("Drill This Leak Now", systemImage: "bolt.fill")
                                        .font(.subheadline.weight(.semibold))
                                }.accessibilityIdentifier("drill-leak-now-\(index)")
                            }.frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    Text("Estimates compare modeled choices, not money recovered or guaranteed future results.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }
            } else {
                ProgressView("Analyzing reviewed hands…").font(.subheadline)
            }
        }
    }

    private func evLabel(_ value: Double) -> String {
        "+\(value.formatted(.number.precision(.fractionLength(1)))) BB"
    }

    private func resultAmount(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 6) { Eyebrow(text: label); Text(value).font(.system(.title3, design: .rounded)).foregroundStyle(Palette.ink) }
    }
}
