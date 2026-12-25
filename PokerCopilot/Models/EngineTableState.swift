import PokerEngine

extension HandAdvice {
    init(_ advice: Recommendation) {
        action = ReviewAction(rawValue: advice.action.rawValue)!
        amount = advice.raiseTo ?? advice.amount
        reason = advice.reasons.first ?? advice.hand.summary
    }
}

extension TableState {
    var engineState: GameState? { engineDecision?.game }

    private func blind(for position: Position, playerCount: Int) -> Double {
        position == .smallBlind || (playerCount == 2 && position == .button) ? smallBlind : position == .bigBlind ? bigBlind : 0
    }

    mutating func setStartingHeroStack(_ buyIn: Double) {
        let count = participatingSeats.count
        let position = Position.position(seatsAfterButton: seatsAfterButton(0) ?? 0, players: count)
        let posted = min(buyIn, blind(for: position, playerCount: count))
        heroCommitted = posted > 0 ? posted : nil
        heroStack = buyIn - posted
    }

    var engineDecision: (game: GameState, foldedInvestment: Double)? {
        guard isReady, let hand = HoleCards(hero.compactMap { $0?.id }.joined()),
              let community = PokerEngine.Card.parseList(board.prefix(street.cardCount).compactMap { $0?.id }.joined()) else { return nil }
        let count = participatingSeats.count
        let position = Position.position(seatsAfterButton: seatsAfterButton(0) ?? 0, players: count)
        let enteredInvestment = heroCommitted ?? 0
        let investment = street == .preflop && enteredInvestment == 0 ? blind(for: position, playerCount: count) : enteredInvestment
        let seats = players.enumerated().map { index, player in
            let opponentPosition = seatsAfterButton(index + 1).map { Position.position(seatsAfterButton: $0, players: count) }
            let preflopAction = PreflopAction(rawValue: player.preflopAction ?? "unknown") ?? .unknown
            let entered = player.committed ?? 0
            let posted = opponentPosition.map { blind(for: $0, playerCount: count) } ?? 0
            let committed = street == .preflop && entered == 0 && player.stack > 0 && preflopAction == .unknown ? posted : entered
            let opponent = Opponent(profile: PlayerProfile(style: player.style.engineStyle),
                     position: opponentPosition,
                     preflopAction: preflopAction,
                     streetAction: StreetAction(rawValue: player.streetAction ?? "none") ?? .none,
                     stack: player.stack, committed: committed)
            let minimumInvestment = committed > 0 ? committed : street == .preflop && player.stack > 0 ? posted : 0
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

extension PlayerStyle {
    var engineStyle: PokerEngine.PlayerStyle {
        switch self {
        case .unknown: .unknown
        case .nit: .rock
        case .tag: .tightAggressive
        case .lag: .looseAggressive
        case .callingStation: .callingStation
        case .maniac: .maniac
        }
    }
}

extension TableState {
    /// The preflop decision on the table, whatever hand is held; nil on later streets or without opponents.
    var preflopSpot: GameState? {
        guard street == .preflop else { return nil }
        var table = self
        table.hero = [PlayingCard(rank: "A", suit: "s"), PlayingCard(rank: "K", suit: "s")]
        table.board = Array(repeating: nil, count: 5)
        return table.engineState
    }

    /// The closest study chart to the hero's seat and the preflop action recorded so far.
    var studyConfiguration: PreflopChart.Configuration {
        let count = participatingSeats.count
        let size: PreflopChart.TableSize = count <= 2 ? .headsUp : count <= 6 ? .sixMax : .nineMax
        let seat: PreflopChart.Seat
        switch Position.position(seatsAfterButton: seatsAfterButton(0) ?? 0, players: count) {
        case .utg, .utg1, .utg2: seat = .utg
        case .lojack: seat = size == .sixMax ? .utg : .hijack
        case .hijack: seat = .hijack
        case .cutoff: seat = .cutoff
        case .button: seat = .button
        case .smallBlind: seat = .smallBlind
        case .bigBlind: seat = .bigBlind
        }
        let raised = players.contains { $0.isInHand && ["raised", "threeBet"].contains($0.preflopAction) }
        return .init(table: size, seat: seat, scenario: raised ? .facingOpen : .openRaise)
    }

    /// The live preflop spot with a new hand in it; a chosen read is applied to everyone still in.
    func loading(_ hand: HandClass, style: PlayerStyle?) -> TableState {
        var table = self
        table.setHero(hand)
        if let style {
            for index in table.players.indices where table.players[index].isInHand { table.players[index].style = style }
        }
        return table
    }

    /// A study chart's 100 BB spot set up on the table with `hand`, keeping stakes, currency and names.
    func loading(_ hand: HandClass, from chart: PreflopChart.Configuration, style: PlayerStyle) -> TableState {
        var table = self
        let count = chart.table.rawValue
        table.setPlayerCount(max(count, players.count + 1))
        // Extra seats sit out, so their names and notes survive a smaller spot.
        for index in table.players.indices { table.players[index].stack = index < count - 1 ? 100 * bigBlind : 0 }
        table.resetHand()
        table.setHero(hand)
        let offset = (0..<count).first { Position.position(seatsAfterButton: $0, players: count) == chart.position }!
        table.dealerSeat = (count - offset) % count
        func blind(_ position: Position) -> Double {
            position == .bigBlind ? bigBlind : position == .smallBlind || (count == 2 && position == .button) ? bigBlind / 2 : 0
        }
        let opponents = chart.state(for: hand).opponents
        var pot = blind(chart.position)
        for index in 0..<(count - 1) {
            let position = Position.position(seatsAfterButton: table.seatsAfterButton(index + 1)!, players: count)
            let opens = position == chart.opener
            let committed = opens ? 2.5 * bigBlind : blind(position)
            pot += committed
            table.players[index].isInHand = opponents.contains { $0.position == position }
            table.players[index].stack -= committed
            table.players[index].committed = committed > 0 ? committed : nil
            table.players[index].preflopAction = opens ? "raised" : nil
            if table.players[index].isInHand { table.players[index].style = style }
        }
        let committed = blind(chart.position)
        table.heroCommitted = committed > 0 ? committed : nil
        table.heroStack = 100 * bigBlind - committed
        table.toCall = (chart.opener == nil ? bigBlind : 2.5 * bigBlind) - committed
        table.pot = pot
        return table
    }

    private mutating func setHero(_ hand: HandClass) {
        let combos: [[PlayingCard?]] = hand.combos.map { $0.cards.map { PlayingCard(rank: $0.rank.symbol, suit: $0.suit.letter) } }
        hero = combos.first { cards in !board.contains { $0 != nil && cards.contains($0) } } ?? combos[0]
        board = board.map { hero.contains($0) ? nil : $0 }
        isExample = false
    }
}
