import Foundation
import PokerEngine

enum QuickEntryError: LocalizedError {
    case noSeat(String, Int), sameSeat, noOpponent

    var errorDescription: String? {
        switch self {
        case let .noSeat(seat, players): "\(seat) isn’t a seat at this \(players)-player table."
        case .sameSeat: "You and your opponent can’t share a seat."
        case .noOpponent: "No opponent has chips. Add a stack in Table setup."
        }
    }
}

extension TableState {
    func clampedPotNote(for spot: QuickSpot) -> String? {
        guard let enteredPot = spot.pot, let game = engineState, game.pot > enteredPot + 0.005 else { return nil }
        return "Pot raised from \(money(enteredPot)) to \(money(game.pot)), the legal minimum."
    }

    /// The table with a typed spot entered as a new decision. Stakes, names and stacks stay; a "vs" read
    /// leaves that one opponent in the hand.
    func applying(_ spot: QuickSpot) throws -> TableState {
        func playingCard(_ card: PokerEngine.Card) -> PlayingCard { PlayingCard(rank: card.rank.symbol, suit: card.suit.letter) }
        var table = self
        table.hero = [playingCard(spot.hero.first), playingCard(spot.hero.second)]
        table.board = spot.board.map(playingCard) + Array(repeating: nil, count: 5 - spot.board.count)
        table.street = Street(rawValue: PokerEngine.Street.allCases.firstIndex(of: spot.street)!)!
        table.pot = spot.pot ?? 0
        table.toCall = spot.toCall ?? 0
        table.heroStack = spot.stack ?? heroStack
        table.heroCommitted = nil
        table.heroWasPreflopAggressor = nil
        table.isExample = false
        for index in table.players.indices {
            table.players[index].isInHand = table.players[index].stack > 0
            table.players[index].preflopAction = nil
            table.players[index].streetAction = nil
            table.players[index].committed = nil
        }
        guard table.players.contains(where: \.isInHand) else { throw QuickEntryError.noOpponent }
        table.dealerSeat = table.effectiveDealerSeat
        let count = table.participatingSeats.count

        func seat(_ position: Position) throws -> Position {
            let seats = Position.positions(forPlayers: count)
            if seats.contains(position) { return position }
            // The same conventions as the preflop chart: the button is the small blind heads-up, and first to act is UTG.
            if count == 2 && position == .smallBlind { return .button }
            if position == .utg && count > 3 { return seats[0] }
            throw QuickEntryError.noSeat(position.shortName, count)
        }
        if let wanted = spot.position {
            let position = try seat(wanted)
            let offset = (0..<count).first { Position.position(seatsAfterButton: $0, players: count) == position }!
            let seats = table.participatingSeats
            table.dealerSeat = seats[(count - offset) % count]
        }
        let heroSeat = Position.position(seatsAfterButton: table.seatsAfterButton(0) ?? 0, players: count)

        let posted = heroSeat == .bigBlind ? bigBlind : heroSeat == .smallBlind || (count == 2 && heroSeat == .button) ? smallBlind : 0

        func player(at position: Position) -> Int? {
            table.players.indices.first { index in
                table.players[index].isInHand
                    && table.seatsAfterButton(index + 1).map { Position.position(seatsAfterButton: $0, players: count) } == position
            }
        }
        let hasRead = spot.opponentStyle != nil || spot.opponentPosition != nil
        let villain: Int
        if hasRead {
            let wanted = try spot.opponentPosition.map(seat) ?? (heroSeat == .bigBlind ? .button : .bigBlind)
            guard wanted != heroSeat else { throw QuickEntryError.sameSeat }
            villain = player(at: wanted) ?? table.players.indices.first(where: { table.players[$0].isInHand })!
            for index in table.players.indices { table.players[index].isInHand = index == villain }
            if let style = spot.opponentStyle { table.players[villain].style = PlayerStyle(style) }
        } else if table.activeOpponents == 1 {
            villain = table.players.indices.first(where: { table.players[$0].isInHand })!
        } else if table.toCall > 0 {
            // Someone made this bet, so it goes on a blind (the other one when hero has the big blind) or, after
            // the flop, the button. A blind's post is part of their raise, so the pot never counts it twice.
            let wanted = heroSeat != .bigBlind ? .bigBlind
                : table.street != .preflop ? .button : try seat(.smallBlind)
            villain = player(at: wanted) ?? table.players.indices.first(where: { table.players[$0].isInHand })!
        } else {
            return table
        }

        if spot.opponentChecked { table.players[villain].streetAction = "checked" }
        guard table.toCall > 0 else { return table }
        if table.street == .preflop {
            // A call above the big blind means they raised; anything less is left to the posted blinds.
            guard table.toCall + posted > bigBlind else { return table }
            table.players[villain].preflopAction = "raised"
            table.players[villain].committed = table.toCall + posted
        } else {
            table.players[villain].streetAction = "bet"
            table.players[villain].committed = table.toCall
        }
        return table
    }
}

private extension PlayerStyle {
    init(_ style: PokerEngine.PlayerStyle) {
        switch style {
        case .unknown: self = .unknown
        case .rock: self = .nit
        case .tightAggressive: self = .tag
        case .looseAggressive: self = .lag
        case .callingStation: self = .callingStation
        case .maniac: self = .maniac
        }
    }
}
