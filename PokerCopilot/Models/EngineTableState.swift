import PokerEngine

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
