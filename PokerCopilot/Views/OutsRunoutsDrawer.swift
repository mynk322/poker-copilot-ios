import PokerEngine
import SwiftUI

struct OutsRunoutsDrawer: View {
    let game: GameState
    @State private var expanded = false

    var body: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 14) {
                Button { expanded.toggle() } label: {
                    HStack {
                        Label("Outs & Runouts", systemImage: "square.grid.3x3")
                            .font(.headline).foregroundStyle(Palette.green)
                        Spacer(minLength: 8)
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                            .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(expanded ? "Expanded" : "Collapsed")
                .accessibilityIdentifier("outs-runouts-toggle")

                if expanded {
                    OutsRunoutsContent(game: game)
                }
            }
        }
    }
}

private struct OutsRunoutsContent: View {
    let game: GameState
    @State private var analyzedGame: GameState?
    @State private var result: Result<RunoutAnalysis, Error>?

    var body: some View {
        Group {
            if analyzedGame == game, let result {
                switch result {
                case .success(let analysis):
                    RunoutDetails(analysis: analysis).id(game)
                case .failure(let error):
                    Label(error.localizedDescription, systemImage: "exclamationmark.circle")
                        .font(.footnote).foregroundStyle(Palette.red)
                }
            } else {
                ProgressView("Analyzing runouts…").font(.footnote)
            }
        }
        .task(id: game) {
            do {
                let analysis = try await RunoutAnalyzer.analyzeAsync(game)
                guard !Task.isCancelled else { return }
                result = .success(analysis)
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled else { return }
                result = .failure(error)
            }
            analyzedGame = game
        }
    }
}

private struct RunoutDetails: View {
    let analysis: RunoutAnalysis
    @State private var selectedCard: PokerEngine.Card?

    private let columns = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 3), count: 14)

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top, spacing: 8) {
                    metric("Clean outs", "\(analysis.cleanOuts.count)", color: Palette.green)
                    metric("Dirty outs", "\(analysis.dirtyOuts.count)", color: Palette.red)
                    if analysis.street == .flop {
                        hitMetric("Turn hit", clean: analysis.cleanTurnHitProbability, total: analysis.totalTurnHitProbability)
                    }
                    hitMetric(analysis.street == .flop ? "By river" : "River hit",
                              clean: analysis.cleanByRiverHitProbability, total: analysis.totalByRiverHitProbability)
                }
                Text("Hit rates use the current outs. Clean and dirty are relative to the estimated opponent ranges.")
                    .font(.caption2).foregroundStyle(Palette.muted)
            }

            cards("Clean outs", runouts: analysis.cleanOuts, tint: Palette.green)
            cards("Dirty outs", runouts: analysis.dirtyOuts, tint: Palette.red)
            cards("Best runouts", runouts: Array(analysis.bestRunouts.prefix(3)), tint: Palette.green)
            cards("Scare runouts", runouts: Array(analysis.scareRunouts.prefix(3)), tint: Palette.red)

            heatmap
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func hitMetric(_ title: String, clean: Double, total: Double) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            metric(title, percentage(clean), color: Palette.green)
            Text("\(percentage(total)) any").font(.caption2).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title): \(percentage(clean)) clean, \(percentage(total)) including dirty outs")
    }

    private func metric(_ title: String, _ value: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption2.weight(.semibold)).foregroundStyle(Palette.muted)
            Text(value).font(.callout.weight(.bold).monospacedDigit()).foregroundStyle(color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func cards(_ title: String, runouts: [RunoutCard], tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).font(.footnote.weight(.semibold)).foregroundStyle(tint)
            if runouts.isEmpty {
                Text("None").font(.caption2).foregroundStyle(Palette.muted)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 70), spacing: 5)], alignment: .leading, spacing: 5) {
                    ForEach(runouts, id: \.card) { runout in
                        Text("\(runout.card.prettyDescription) \(delta(runout.delta))")
                            .font(.caption2.weight(.semibold).monospacedDigit())
                            .lineLimit(1).minimumScaleFactor(0.75)
                            .padding(.horizontal, 5).padding(.vertical, 5)
                            .frame(maxWidth: .infinity)
                            .foregroundStyle(tint).background(tint.opacity(0.1), in: Capsule())
                    }
                }
            }
        }
    }

    private var heatmap: some View {
        let runouts = Dictionary(uniqueKeysWithValues: analysis.allRunouts.map { ($0.card, $0) })
        return VStack(alignment: .leading, spacing: 7) {
            Text("Runout heatmap").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink)
            Text("Green helps Hero · Red hurts Hero · Dimmed unavailable")
                .font(.caption2).foregroundStyle(Palette.muted)
            if let selectedCard, let runout = runouts[selectedCard] {
                Text("\(runout.card.prettyDescription) · \(percentage(runout.equity)) equity · \(delta(runout.delta))")
                    .font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                    .accessibilityIdentifier("runout-selection")
            } else {
                Text("Tap a card to inspect its equity · Current \(percentage(analysis.baseEquity))")
                    .font(.caption).foregroundStyle(Palette.muted)
            }

            LazyVGrid(columns: columns, spacing: 3) {
                Color.clear.frame(height: 16).accessibilityHidden(true)
                ForEach(Rank.allCases.reversed(), id: \.self) { rank in
                    Text(rank.symbol).font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.muted)
                        .accessibilityHidden(true)
                }
                ForEach(Suit.allCases.reversed(), id: \.self) { suit in
                    Text(suit.symbol).font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.muted)
                        .accessibilityHidden(true)
                    ForEach(Rank.allCases.reversed(), id: \.self) { rank in
                        let card = PokerEngine.Card(rank, suit)
                        heatmapCell(card, runout: runouts[card])
                    }
                }
            }
            .accessibilityIdentifier("runout-heatmap")
        }
    }

    @ViewBuilder
    private func heatmapCell(_ card: PokerEngine.Card, runout: RunoutCard?) -> some View {
        if let runout, !runout.isBlocked {
            let color = switch runout.impact {
            case .best: Palette.green
            case .favorable: Palette.green.opacity(0.74)
            case .scare: Palette.red
            case .neutral: Palette.line
            }
            Button { selectedCard = card } label: {
                RoundedRectangle(cornerRadius: 4).fill(color)
                    .overlay {
                        if selectedCard == card {
                            RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.gold, lineWidth: 2)
                        }
                    }
                    .frame(height: 27)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(card.prettyDescription), \(percentage(runout.equity)) equity, \(delta(runout.delta))")
            .accessibilityAddTraits(selectedCard == card ? .isSelected : [])
            .accessibilityIdentifier("runout-\(card.description)")
        } else {
            RoundedRectangle(cornerRadius: 4)
                .strokeBorder(Palette.line, style: StrokeStyle(lineWidth: 1, dash: [2, 2]))
                .frame(height: 27)
                .accessibilityHidden(true)
        }
    }

    private func percentage(_ value: Double) -> String {
        value.formatted(.percent.precision(.fractionLength(1)))
    }

    private func delta(_ value: Double) -> String {
        "\((value * 100).formatted(.number.precision(.fractionLength(1)).sign(strategy: .always(includingZero: false)))) pp"
    }
}
