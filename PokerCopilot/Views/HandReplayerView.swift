import SwiftUI

struct HandReplayerView: View {
    let spots: [ReplaySpot]
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var street = Street.preflop
    @State private var analysis: [Street: ReplayAnalysis]?

    private var spot: ReplaySpot { spots.first { $0.id == street } ?? spots[0] }

    var body: some View {
        let swings = ReplaySwing.timeline(analysis ?? [:])
        let biggestEquity = ReplaySwing.biggest(in: swings, by: \.equity)
        let biggestEV = ReplaySwing.biggest(in: swings, by: \.ev)

        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Equity & EV timeline")
                    .font(.system(.title, design: .serif)).foregroundStyle(Palette.green)
                    .accessibilityAddTraits(.isHeader)
                timeline(highlighted: [biggestEquity, biggestEV].compactMap { $0 })
                if let biggestEquity, biggestEquity == biggestEV {
                    highlight("Biggest equity & EV swing", at: biggestEquity)
                } else {
                    if let biggestEquity { highlight("Biggest equity swing", at: biggestEquity) }
                    if let biggestEV { highlight("Biggest EV swing", at: biggestEV) }
                }
                board
                decision(swing: swings[street])
                jumps
                Text("EV estimates a call or check followed by showdown, without future betting. Swings compare adjacent streets and do not measure money won or lost.")
                    .font(.footnote).foregroundStyle(Palette.muted)
            }.padding(20)
        }
        .background(Palette.canvas)
        .navigationTitle("Hand replayer")
        .navigationBarTitleDisplayMode(.inline)
        .task { await analyze() }
    }

    private func timeline(highlighted: [Street]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 6) { streetButtons(highlighted: highlighted) }
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) { streetButtons(highlighted: highlighted) }.fixedSize(horizontal: true, vertical: false)
                    VStack(alignment: .leading, spacing: 6) { streetButtons(highlighted: highlighted) }
                }
            }
            if spots.count > 1 {
                Slider(value: Binding(get: { Double(street.rawValue) }, set: {
                    street = Street(rawValue: Int($0)) ?? .preflop
                }), in: 0...Double(spots.count - 1), step: 1)
                .tint(Palette.green)
                .accessibilityLabel("Replay street")
                .accessibilityValue(street.title)
            }
        }
    }

    private func streetButtons(highlighted: [Street]) -> some View {
        ForEach(spots) { item in
            Button {
                street = item.id
            } label: {
                VStack(spacing: 2) {
                    Text(item.id.title).font(.subheadline.weight(.semibold))
                    if let equity = analysis?[item.id]?.equity {
                        Text(equity.formatted(.percent.precision(.fractionLength(1))))
                            .font(.caption).monospacedDigit()
                    }
                }
                    .padding(.horizontal, 12).padding(.vertical, 5).frame(minHeight: 44)
                    .foregroundStyle(street == item.id ? .white : Palette.green)
                    .background(street == item.id ? Palette.green : .white, in: RoundedRectangle(cornerRadius: 12))
                    .overlay {
                        if highlighted.contains(item.id) {
                            RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.gold, lineWidth: 2)
                        }
                    }
            }.buttonStyle(.plain)
                .accessibilityAddTraits(street == item.id ? .isSelected : [])
        }
    }

    private func highlight(_ title: String, at target: Street) -> some View {
        Button {
            street = target
        } label: {
            Label(title + ": " + target.title, systemImage: "sparkle")
                .font(.subheadline.weight(.semibold))
                .multilineTextAlignment(.leading)
                .padding(12).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .foregroundStyle(Palette.green)
                .background(Palette.gold.opacity(0.32), in: RoundedRectangle(cornerRadius: 12))
        }.buttonStyle(.plain)
    }

    private var board: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(street.title) board")
                .font(.headline).foregroundStyle(.white).accessibilityAddTraits(.isHeader)
            if street == .preflop {
                Text("No community cards yet.").font(.subheadline).foregroundStyle(.white)
            } else {
                let cards = Array(spot.table.board.prefix(street.cardCount).enumerated())
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) {
                        ForEach(cards, id: \.offset) { _, card in PlayingCardView(card: card, width: 44) }
                    }
                    HStack(spacing: 5) {
                        ForEach(cards, id: \.offset) { _, card in PlayingCardView(card: card, width: 34) }
                    }
                }
            }
        }.padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: RoundedRectangle(cornerRadius: 22))
    }

    private func decision(swing: ReplaySwing?) -> some View {
        let table = spot.table
        let game = table.engineState
        return PaperPanel {
            VStack(alignment: .leading, spacing: 10) {
                Text(spot.isEstimated ? "Estimated context" : "Recorded context")
                    .font(.headline).accessibilityAddTraits(.isHeader)
                if spot.isEstimated {
                    Text("No usable decision was recorded for this street. This estimate uses the saved pot, stacks and opponents without later-street wagers.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }
                metric("Pot", table.money(game?.pot ?? table.pot))
                metric("Stack", table.money(table.heroStack))
                metric("To call", table.money(game?.toCall ?? table.toCall))
                Divider()
                if let result = analysis?[street] {
                    Text(result.advice.title(at: table))
                        .font(.system(.title2, design: .serif)).accessibilityLabel("River’s call: \(result.advice.title(at: table))")
                    metric("Equity", result.equity.formatted(.percent.precision(.fractionLength(1))))
                    metric("Continue EV", table.money(result.continueEV))
                    if let swing {
                        Divider()
                        Text("Change from previous street").font(.footnote).foregroundStyle(Palette.muted)
                        metric("Equity change", "\((swing.equity * 100).formatted(.number.precision(.fractionLength(1)).sign(strategy: .always()))) pp")
                        metric("EV change", (swing.ev > 0 ? "+" : "") + table.money(swing.ev))
                    }
                } else if analysis == nil && game != nil {
                    ProgressView("Analyzing streets…")
                } else {
                    Text("No PokerEngine advice for this spot. Check the cards, pot and active opponents.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                }
            }.foregroundStyle(Palette.green)
        }
    }

    private func metric(_ title: String, _ value: String) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack {
                Text(title)
                Spacer(minLength: 10)
                Text(value).fontWeight(.semibold).monospacedDigit()
            }.fixedSize(horizontal: true, vertical: false)
                .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                Text(value).fontWeight(.semibold).monospacedDigit()
            }
        }.font(.subheadline).accessibilityElement(children: .combine)
    }

    private var jumps: some View {
        VStack(alignment: .leading, spacing: 8) {
            NavigationLink {
                WhatIfExplorerView(table: spot.table)
            } label: {
                Label("What if?", systemImage: "slider.horizontal.3")
                    .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
            }
            if let url = spot.shareURL {
                ShareLink(item: url) {
                    Label("Share Spot", systemImage: "square.and.arrow.up")
                        .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                }
            } else {
                Label("Share Spot needs a playable decision.", systemImage: "square.and.arrow.up")
                    .font(.footnote).foregroundStyle(Palette.muted)
            }
            if let url = spot.challengeURL {
                ShareLink(item: url) {
                    Label("Beat My Spot", systemImage: "square.and.arrow.up")
                        .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                }
            }
        }.font(.subheadline.weight(.semibold)).buttonStyle(.bordered).tint(Palette.green)
    }

    private func analyze() async {
        guard analysis == nil else { return }
        let results = await withTaskGroup(of: (Street, ReplayAnalysis?).self) { group in
            for spot in spots {
                group.addTask { (spot.id, try? await ReplayAnalysis.evaluate(spot.table)) }
            }
            var results: [Street: ReplayAnalysis] = [:]
            for await (street, result) in group { results[street] = result }
            return results
        }
        if !Task.isCancelled { analysis = results }
    }
}
