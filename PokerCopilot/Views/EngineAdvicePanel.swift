import PokerEngine
import SwiftUI

extension HandAdvice {
    init(_ advice: Recommendation) {
        action = ReviewAction(rawValue: advice.action.rawValue)!
        amount = advice.raiseTo ?? advice.amount
        reason = advice.reasons.first ?? advice.hand.summary
    }
}

extension SavedHand {
    /// Use the same inferred blinds/wagers as advice, without changing the saved inputs.
    var decisionSnapshot: SavedHand {
        guard let game = table.engineState else { return self }
        var hand = self
        hand.table.pot = game.pot
        hand.table.toCall = game.toCall
        return hand
    }
}

struct EngineAdvicePanel: View {
    var onSetup: () -> Void = {}
    @EnvironmentObject private var store: TableStore
    @State private var outcome: (input: GameState, result: Result<Recommendation, Error>)?
    @State private var showDetails = false

    var body: some View {
        let input = store.table.engineState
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
            } else if store.table.needsPot {
                Text("What’s in the pot?").font(.system(size: 28, design: .serif)).foregroundStyle(.white)
                Text("Enter the total pot, including blinds, earlier streets, and the bet you face, before getting advice.").font(.system(size: 13)).foregroundStyle(.white.opacity(0.75))
                Button("Set pot", action: onSetup).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.green)
                    .padding(.horizontal, 18).padding(.vertical, 11).background(.white, in: Capsule())
            } else if let input {
                if let outcome, outcome.input == input {
                    switch outcome.result {
                    case let .success(advice): result(advice)
                    case let .failure(error): adviceError(error.localizedDescription)
                    }
                } else {
                    HStack(spacing: 14) { ProgressView().tint(.white); Text("Finding your next move…").font(.system(size: 20, design: .serif)).foregroundStyle(.white) }.padding(.vertical, 18)
                }
            } else {
                adviceError("Check your cards and table amounts before continuing.")
            }
        }
        .padding(23).frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 23))
        .task(id: input) {
            guard let input, outcome?.input != input else { return }
            do {
                let advice = try await Advisor.recommendAsync(input)
                try Task.checkCancellation()
                outcome = (input, .success(advice))
            } catch {
                guard !Task.isCancelled else { return }
                outcome = (input, .failure(error))
            }
        }
    }

    private func adviceError(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("A little more context.").font(.system(size: 26, design: .serif)).foregroundStyle(.white)
            Text(message).font(.system(size: 13)).foregroundStyle(.white.opacity(0.75))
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
                    if store.table.street == .preflop { Text("Required blinds are inferred for players with chips behind. Enter each all-in investment or confirm the total pot.").font(.system(size: 11)) }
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
    var engineState: GameState? { engineDecision?.game }

    var engineDecision: (game: GameState, foldedInvestment: Double)? {
        guard isReady, let hand = HoleCards(hero.compactMap { $0?.id }.joined()),
              let community = PokerEngine.Card.parseList(board.prefix(street.cardCount).compactMap { $0?.id }.joined()) else { return nil }
        let count = participatingSeats.count
        func blind(_ seat: Position) -> Double {
            seat == .smallBlind || (count == 2 && seat == .button) ? smallBlind : seat == .bigBlind ? bigBlind : 0
        }
        let position = Position.position(seatsAfterButton: seatsAfterButton(0) ?? 0, players: count)
        let enteredInvestment = heroCommitted ?? 0
        let investment = street == .preflop && enteredInvestment == 0 ? blind(position) : enteredInvestment
        let seats = players.enumerated().map { index, player in
            let opponentPosition = seatsAfterButton(index + 1).map { Position.position(seatsAfterButton: $0, players: count) }
            let preflopAction = PreflopAction(rawValue: player.preflopAction ?? "unknown") ?? .unknown
            let entered = player.committed ?? 0
            let committed = street == .preflop && entered == 0 && player.stack > 0 && preflopAction == .unknown ? opponentPosition.map(blind) ?? 0 : entered
            let opponent = Opponent(profile: PlayerProfile(style: player.style.engineStyle),
                     position: opponentPosition,
                     preflopAction: preflopAction,
                     streetAction: StreetAction(rawValue: player.streetAction ?? "none") ?? .none,
                     stack: player.stack, committed: committed)
            let minimumInvestment = committed > 0 ? committed : street == .preflop && player.stack > 0 ? opponentPosition.map(blind) ?? 0 : 0
            return (isInHand: player.isInHand, opponent: opponent, minimumInvestment: minimumInvestment)
        }
        let minimumPot = investment + seats.reduce(0) { $0 + $1.minimumInvestment }
        let foldedInvestment = seats.filter { !$0.isInHand }.reduce(0) { $0 + $1.minimumInvestment }
        let game = GameState(hero: hand, board: community,
                         heroPosition: position,
                         opponents: seats.filter(\.isInHand).map(\.opponent), pot: max(pot, minimumPot), toCall: toCall,
                         heroCommitted: investment, heroStack: heroStack, bigBlind: bigBlind,
                         smallBlind: smallBlind, tableSize: count, heroIsPreflopAggressor: heroWasPreflopAggressor ?? false).normalized
        return (game, foldedInvestment)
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
