import PokerEngine
import SwiftUI

struct WhatIfExplorerView: View {
    let table: TableState

    var body: some View {
        Group {
            if let decision = table.engineDecision, decision.game.heroStack > 0 {
                WhatIfComparison(table: table, original: decision.game, foldedInvestment: decision.foldedInvestment)
            } else {
                ContentUnavailableView("No decision to explore", systemImage: "slider.horizontal.3",
                                       description: Text("A saved spot needs complete cards, an active opponent, chips behind and a valid pot for a comparison."))
            }
        }
        .background(Palette.canvas)
        .navigationTitle("What if?")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct WhatIfComparison: View {
    let table: TableState
    @State private var scenario: WhatIfScenario
    @State private var baseline: Result<WhatIfResult, Error>?
    @State private var experiment: (game: GameState, result: Result<WhatIfResult, Error>)?
    @State private var villain = 0
    @FocusState private var focusedField: Field?

    private enum Field { case pot, call, stack }
    private var opponents: [TablePlayer] { table.players.filter(\.isInHand) }

    init(table: TableState, original: GameState, foldedInvestment: Double) {
        self.table = table
        _scenario = State(initialValue: WhatIfScenario(original: original, foldedInvestment: foldedInvestment))
    }

    var body: some View {
        let draft = Result { try scenario.game() }
        let game = try? draft.get()
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 7) {
                    Eyebrow(text: "\(table.street.title)  ·  \(table.heroPosition)  /  Saved hand study")
                    Text("Change the read.\nReplay the decision.")
                        .font(.system(.largeTitle, design: .serif)).foregroundStyle(Palette.green)
                    Text("Test a new read or wager against the saved spot. Your hand stays untouched.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }
                comparison(draft, game: game)
                rangeControls
                amountControls
                Text("EV assumes a call (or a check when there’s no wager) followed by showdown, with no future betting. It does not value raises, folds or side pots.")
                    .font(.caption).foregroundStyle(Palette.muted)
            }.padding(20)
        }
        .tint(Palette.green)
        .scrollDismissesKeyboard(.interactively)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Reset") {
                    focusedField = nil
                    scenario.reset()
                    villain = 0
                }.accessibilityLabel("Reset to original")
            }
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { focusedField = nil }
            }
        }
        .task {
            do {
                let value = try await Advisor.recommendAsync(scenario.original)
                try Task.checkCancellation()
                baseline = .success(WhatIfResult(game: scenario.original, recommendation: value))
            } catch {
                if !Task.isCancelled { baseline = .failure(error) }
            }
        }
        .task(id: game) {
            guard let game, game != scenario.original else { return }
            do {
                try await Task.sleep(for: .milliseconds(250))
                let value = try await Advisor.recommendAsync(game)
                try Task.checkCancellation()
                experiment = (game, .success(WhatIfResult(game: game, recommendation: value)))
            } catch {
                if !Task.isCancelled { experiment = (game, .failure(error)) }
            }
        }
    }

    private func comparison(_ draft: Result<GameState, Error>, game: GameState?) -> some View {
        let current = game == scenario.original ? baseline : game == experiment?.game ? experiment?.result : nil
        return VStack(alignment: .leading, spacing: 12) {
            Text("DECISION COMPARISON")
                .font(.system(size: 10, weight: .bold, design: .rounded)).tracking(1.7).foregroundStyle(Palette.gold)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 10) {
                    resultCard("Original", result: baseline)
                    resultCard("What if?", result: current, invalid: game == nil)
                }
                VStack(spacing: 10) {
                    resultCard("Original", result: baseline)
                    resultCard("What if?", result: current, invalid: game == nil)
                }
            }
            if case let .failure(error) = draft {
                Label(error.localizedDescription, systemImage: "exclamationmark.circle").font(.caption).foregroundStyle(.white)
            } else if let original = try? baseline?.get(), let changed = try? current?.get() {
                let delta = changed.evDelta(from: original)
                HStack {
                    Text("EV delta").font(.subheadline.weight(.semibold))
                    Spacer()
                    Text((delta >= 0.005 ? "+" : "") + table.money(abs(delta) < 0.005 ? 0 : delta))
                        .font(.system(.title3, design: .rounded).weight(.semibold)).monospacedDigit()
                }.foregroundStyle(Palette.gold)
            }
        }.padding(14).background(Palette.green, in: RoundedRectangle(cornerRadius: 22))
    }

    private func resultCard(_ title: String, result: Result<WhatIfResult, Error>?, invalid: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Eyebrow(text: title)
            if let result {
                switch result {
                case let .success(value):
                    Text(HandAdvice(value.recommendation).title(at: table))
                        .font(.system(.title3, design: .serif)).foregroundStyle(Palette.green)
                    Text("Equity \(percent(value.recommendation.equity.equity))")
                    Text("EV \(table.money(value.continueEV))")
                    Text("Range \(percent(value.rangeCoverage[villain]))")
                case let .failure(error):
                    Text(error.localizedDescription)
                }
            } else if invalid {
                Text("Check inputs")
            } else {
                ProgressView("Analyzing…")
            }
        }
        .font(.caption).foregroundStyle(Palette.ink)
        .frame(minWidth: 108, maxWidth: .infinity, alignment: .leading)
        .padding(12).background(Palette.canvas, in: RoundedRectangle(cornerRadius: 13))
    }

    private var rangeControls: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 9) {
                Eyebrow(text: "Villain range")
                if opponents.count > 1 {
                    Picker("Opponent", selection: $villain) {
                        ForEach(opponents.indices, id: \.self) { index in
                            Text(opponents[index].name).tag(index)
                        }
                    }.pickerStyle(.menu)
                }
                Picker("Profile", selection: Binding(
                    get: { scenario.profiles[villain] },
                    set: { scenario.profiles[villain] = $0 }
                )) {
                    Text("Original · \(opponents[villain].style.rawValue)").tag(nil as WhatIfProfile?)
                    ForEach(WhatIfProfile.allCases) { profile in
                        Text(profile.rawValue).tag(Optional(profile))
                    }
                }.pickerStyle(.menu)
                Text("Range shows the selected opponent’s weighted share of unblocked hands.")
                    .font(.caption).foregroundStyle(Palette.muted)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var amountControls: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow(text: "Decision amounts · \(table.currency)")
                amountField("Pot (including wager)", amount: $scenario.pot, field: .pot)
                amountField("Amount to call", amount: $scenario.toCall, field: .call)
                amountField("Hero stack behind", amount: $scenario.heroStack, field: .stack)
            }
        }
    }

    private func amountField(_ title: String, amount: Binding<String>, field: Field) -> some View {
        HStack {
            Text(title).font(.subheadline).foregroundStyle(Palette.ink)
            Spacer()
            TextField(title, text: amount)
                .keyboardType(.decimalPad).focused($focusedField, equals: field)
                .multilineTextAlignment(.trailing).monospacedDigit()
                .padding(8).frame(width: 106)
                .foregroundStyle(Palette.ink)
                .background(Palette.canvas, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func percent(_ value: Double) -> String {
        value.formatted(.percent.precision(.fractionLength(1)))
    }
}
