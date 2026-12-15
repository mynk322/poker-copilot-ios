import PokerEngine
import SwiftUI

struct EngineAdvicePanel: View {
    @EnvironmentObject private var store: TableStore
    @State private var recommendation: Recommendation?
    @State private var loading = false
    @State private var error: String?
    @State private var showDetails = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("THE NEXT MOVE").font(.system(size: 10, weight: .bold)).tracking(1.8)
                Spacer()
                Image(systemName: "sparkle").foregroundStyle(Palette.gold)
            }.foregroundStyle(.white.opacity(0.65))
            if !store.table.hasCompleteCards {
                Text("Complete the picture.").font(.system(size: 28, design: .serif)).foregroundStyle(.white)
                Text("Add your two cards and the board for this street to see your next move.").font(.system(size: 13)).foregroundStyle(.white.opacity(0.75)).lineSpacing(4)
            } else if store.table.activeOpponents == 0 {
                Text("Everyone has folded.").font(.system(size: 28, design: .serif)).foregroundStyle(.white)
                Text("No decision left to make. Save this hand, or start a new one.").font(.system(size: 13)).foregroundStyle(.white.opacity(0.75))
            } else if let issue = store.table.adviceIssue {
                Text("Check the action.").font(.system(size: 28, design: .serif)).foregroundStyle(.white)
                Text(issue).font(.system(size: 13)).foregroundStyle(.white.opacity(0.75)).lineSpacing(4)
            } else if loading {
                HStack(spacing: 14) { ProgressView().tint(.white); Text("Finding your next move…").font(.system(size: 20, design: .serif)).foregroundStyle(.white) }.padding(.vertical, 18)
            } else if let advice = recommendation {
                result(advice)
            } else if let error {
                Text("A little more context.").font(.system(size: 26, design: .serif)).foregroundStyle(.white)
                Text(error).font(.system(size: 13)).foregroundStyle(.white.opacity(0.75))
            }
        }
        .padding(23).frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 23))
        .task(id: store.table) {
            recommendation = nil
            error = nil
            loading = false
            let table = store.table
            guard table.isReady, table.adviceIssue == nil else { return }
            loading = true
            do {
                try await Task.sleep(for: .milliseconds(150))
                guard let game = table.engineState else {
                    error = "Check your cards and table amounts before continuing."
                    loading = false
                    return
                }
                let advice = try await Advisor.recommendAsync(game)
                try Task.checkCancellation()
                recommendation = advice
                loading = false
            } catch {
                guard !Task.isCancelled else { return }
                self.error = error.localizedDescription
                loading = false
            }
        }
    }

    private func result(_ advice: Recommendation) -> some View {
        VStack(alignment: .leading, spacing: 17) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(actionTitle(advice)).font(.system(size: 29, design: .serif)).foregroundStyle(.white)
                    if advice.amount > 0 {
                        Text(store.table.money(advice.raiseTo ?? advice.amount)).font(.system(size: 37, weight: .medium, design: .rounded)).foregroundStyle(.white).minimumScaleFactor(0.6).lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                Image(systemName: actionIcon(advice)).font(.system(size: 22, weight: .light)).foregroundStyle(Palette.gold).frame(width: 48, height: 48).background(.white.opacity(0.08), in: Circle())
            }
            if advice.action == .raise, let _ = advice.raiseTo {
                Text("Add \(store.table.money(advice.amount)) now, including the call.").font(.system(size: 12)).foregroundStyle(.white.opacity(0.75))
            }
            Rectangle().fill(.white.opacity(0.15)).frame(height: 1)
            HStack(alignment: .top) {
                metric("Equity", advice.equity.equity.formatted(.percent.precision(.fractionLength(0))))
                Spacer()
                if let needed = advice.requiredEquity { metric("To break even", needed.formatted(.percent.precision(.fractionLength(0)))) }
                else if let fraction = advice.potFraction { metric("Of the pot", fraction.formatted(.percent.precision(.fractionLength(0)))) }
                Spacer()
                metric("Method", advice.equity.isExact ? "Exact" : "Estimated")
            }
            Text(advice.hand.summary).font(.system(size: 15, weight: .medium)).foregroundStyle(.white)
            DisclosureGroup(isExpanded: $showDetails) {
                VStack(alignment: .leading, spacing: 11) {
                    ForEach(Array(advice.reasons.enumerated()), id: \.offset) { _, reason in Text(reason).font(.system(size: 13)).lineSpacing(3) }
                    if let ev = advice.callEV { Text("Call EV: \(store.table.money(ev)). Excludes future betting and rake.").font(.system(size: 11)) }
                    Text("Equity is your share of the pot at showdown against estimated ranges, not a prediction of this hand’s result.").font(.system(size: 11))
                    if !advice.equity.isExact { Text("\(advice.equity.trials.formatted()) samples · sampling error about ±\((advice.equity.standardError * 2).formatted(.percent.precision(.fractionLength(1)))) at 95% confidence. Range uncertainty is additional.").font(.system(size: 11)) }
                    Text("Heuristic strategy, not a solver. Opponent reads can be wrong; multiway all-ins and side pots need separate analysis.").font(.system(size: 11))
                }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 10).foregroundStyle(.white.opacity(0.75))
            } label: {
                Text("Why this move").font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.gold)
            }.tint(Palette.gold)
        }
    }
    private func metric(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title.uppercased()).font(.system(size: 8, weight: .medium)).tracking(0.7).foregroundStyle(.white.opacity(0.6))
            Text(value).font(.system(size: 17, weight: .medium, design: .rounded)).foregroundStyle(.white)
        }
    }
    private func actionTitle(_ advice: Recommendation) -> String {
        switch advice.action {
        case .raise: "Raise to"
        case .allIn: "Move all-in"
        case .bet: "Bet for your edge"
        case .call: "Make the call"
        case .fold: "Let this one go."
        case .check: "Check & stay patient."
        }
    }
    private func actionIcon(_ advice: Recommendation) -> String {
        switch advice.action {
        case .raise, .bet, .allIn: "arrow.up.right"
        case .call: "equal"
        case .fold: "arrow.down.right"
        case .check: "checkmark"
        }
    }
}

extension TableState {
    var adviceIssue: String? {
        if players.contains(where: { $0.isInHand && $0.stack == 0 }) {
            return "An opponent is all-in. This advisor does not model all-in eligibility or side pots, so no betting recommendation is shown. You can still save this hand."
        }
        if street == .preflop {
            if toCall == 0 && (heroPosition != "BB" || (heroCommitted ?? 0) < bigBlind) {
                return "A free preflop check is only available to the big blind after it is fully posted. Open Table setup and enter your amount to call and chips already in this street."
            }
            if toCall + (heroCommitted ?? 0) < bigBlind {
                return "The preflop wager is below the big blind. Open Table setup and enter the full amount to call, even if it exceeds your remaining stack."
            }
        }
        return nil
    }

    var engineState: GameState? {
        guard isReady, adviceIssue == nil, let hand = HoleCards(hero.compactMap { $0?.id }.joined()),
              let community = PokerEngine.Card.parseList(board.prefix(street.cardCount).compactMap { $0?.id }.joined()) else { return nil }
        let count = players.count + 1
        let opponents = players.enumerated().filter { $0.element.isInHand }.map { index, player in
            Opponent(profile: PlayerProfile(style: player.style.engineStyle),
                     position: Position.position(seatsAfterButton: (index + 1 - dealerSeat + count) % count, players: count),
                     preflopAction: PreflopAction(rawValue: player.preflopAction ?? "unknown") ?? .unknown,
                     streetAction: StreetAction(rawValue: player.streetAction ?? "none") ?? .none)
        }
        return GameState(hero: hand, board: community,
                         heroPosition: Position.position(seatsAfterButton: (count - dealerSeat) % count, players: count),
                         opponents: opponents, pot: pot, toCall: toCall,
                         heroCommitted: heroCommitted ?? 0, heroStack: heroStack, bigBlind: bigBlind,
                         heroIsPreflopAggressor: heroWasPreflopAggressor ?? false)
    }
}

private extension PlayerStyle {
    var engineStyle: PokerEngine.PlayerStyle {
        switch self {
        case .unknown: .unknown
        case .recreational: .callingStation
        case .regular: .tightAggressive
        case .tight: .rock
        case .aggressive: .looseAggressive
        }
    }
}
