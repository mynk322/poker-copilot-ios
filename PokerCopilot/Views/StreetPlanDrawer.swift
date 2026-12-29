import PokerEngine
import SwiftUI

struct StreetPlanDrawer: View {
    let game: GameState
    let currency: String
    @State private var expanded = false

    var body: some View {
        if let plan = StreetPlan(game) {
            PaperPanel {
                VStack(alignment: .leading, spacing: 14) {
                    Button { expanded.toggle() } label: {
                        HStack {
                            Label("Street Plan", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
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
                    .accessibilityIdentifier("street-plan-toggle")

                    if expanded {
                        details(plan)
                    }
                }
            }
        }
    }

    private func details(_ plan: StreetPlan) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 5) {
                Eyebrow(text: "Stack-to-pot ratio")
                Text(plan.spr.map { $0.formatted(.number.precision(.fractionLength(0...2))) + "×" } ?? "—")
                    .font(.title2.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                if let commitment = plan.commitment {
                    Text(commitmentRead(commitment)).font(.footnote).foregroundStyle(Palette.muted)
                }
            }
            .accessibilityElement(children: .combine)

            Divider()
            switch plan.sizingStatus {
            case .noPot:
                Text("Enter a positive pot to plan bet sizes.").font(.footnote).foregroundStyle(Palette.muted)
            case .noMoreBetting:
                Text("No further bets can be called.").font(.footnote).foregroundStyle(Palette.muted)
            case .available:
                VStack(alignment: .leading, spacing: 7) {
                    Eyebrow(text: "Geometric sizing")
                    ForEach(plan.bets, id: \.street) { bet in
                        HStack(spacing: 8) {
                            Text(betTitle(bet.street)).foregroundStyle(Palette.ink)
                            Spacer(minLength: 4)
                            Text(bet.potFraction.formatted(.percent.precision(.fractionLength(0...1))) + " pot")
                                .foregroundStyle(Palette.muted)
                            Text(bet.amount, format: .currency(code: currency).precision(.fractionLength(bet.amount.rounded() == bet.amount ? 0 : 2)))
                                .fontWeight(.semibold).foregroundStyle(Palette.green)
                        }
                        .font(.subheadline.monospacedDigit())
                        .accessibilityElement(children: .combine)
                    }
                    Text("Same fraction of the growing pot with one caller per street, no raises. The final bet uses the remaining effective stack.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                    if plan.bets.last?.street != .river {
                        Text("Fewer streets keep non-all-in bets at or above the big blind.")
                            .font(.footnote).foregroundStyle(Palette.muted)
                    }
                    if plan.isFacingBet {
                        Text("SPR and sizes assume you call first. These are reference sizes, not a raise recommendation.")
                            .font(.footnote.weight(.semibold)).foregroundStyle(Palette.muted)
                    }
                }
                if plan.bets.count > 1 {
                    Divider()
                    StreetPlanRunouts(game: game, plan: plan)
                } else if plan.street == .river {
                    Text("River is the final street; there are no runouts left.").font(.footnote).foregroundStyle(Palette.muted)
                }
            }
        }
    }

    private func betTitle(_ street: PokerEngine.Street) -> String {
        if street == .flop { return game.heroIsPreflopAggressor ? "C-Bet" : "Flop bet" }
        return street.displayName + " barrel"
    }

    private func commitmentRead(_ commitment: StreetPlan.Commitment) -> String {
        switch commitment {
        case .low: "Low SPR · Strong made hands can commit more readily."
        case .medium: "Medium SPR · Reassess before building a stack-sized pot."
        case .high: "High SPR · Be selective about committing, especially with one pair."
        }
    }
}

private struct StreetPlanRunouts: View {
    let game: GameState
    let plan: StreetPlan
    @State private var analyzedGame: GameState?
    @State private var runouts: StreetPlan.RunoutPlan?

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Eyebrow(text: plan.street == .flop ? "On the turn" : "On the river")
            if analyzedGame != game {
                ProgressView("Analyzing runouts…").font(.footnote)
            } else if let runouts {
                scenario("Clean runout", cards: runouts.clean, tint: Palette.green,
                         advice: "Keep the planned barrel when your hand is strong enough for value.")
                scenario("Scary runout", cards: runouts.scary, tint: Palette.red,
                         advice: "Slow down: check when possible and reassess before calling or betting again.")
                Text("Examples come from Outs & Runouts and depend on estimated opponent ranges.")
                    .font(.caption).foregroundStyle(Palette.muted)
            } else {
                Text("Runout analysis is unavailable for this spot.").font(.footnote).foregroundStyle(Palette.muted)
            }
        }
        .task(id: game) {
            let result = try? await RunoutAnalyzer.analyzeAsync(game)
            guard !Task.isCancelled else { return }
            runouts = result.flatMap { plan.runoutPlan(from: $0) }
            analyzedGame = game
        }
    }

    private func scenario(_ title: String, cards: [RunoutCard], tint: Color, advice: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(tint)
            if cards.isEmpty {
                Text("No examples identified.").font(.footnote).foregroundStyle(Palette.muted)
            } else {
                Text(cards.prefix(3).map { $0.card.prettyDescription }.joined(separator: " · "))
                    .font(.footnote.weight(.semibold)).foregroundStyle(tint)
            }
            Text(advice).font(.footnote).foregroundStyle(Palette.ink)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tint.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .combine)
    }
}
