import Foundation
import PokerEngine

enum QuickEntryError: LocalizedError {
    case noSeat(String, Int), sameSeat

    var errorDescription: String? {
        switch self {
        case let .noSeat(seat, players): "\(seat) isn’t a seat at this \(players)-player table."
        case .sameSeat: "You and your opponent can’t share a seat."
        }
    }
}

extension TableState {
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
        // With nobody funded, the first seat still needs to play.
        if !table.players.contains(where: \.isInHand) {
            table.players[0].stack = table.heroStack
            table.players[0].isInHand = true
        }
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

        let hasRead = spot.opponentStyle != nil || spot.opponentPosition != nil
        guard hasRead || table.activeOpponents == 1 else {
            // Nobody is named as the raiser, so their chips have to be counted in the pot here.
            if spot.pot == nil && table.street == .preflop && table.toCall + posted > bigBlind {
                table.pot = smallBlind + bigBlind + table.toCall + posted
            }
            return table
        }

        let villain: Int
        if hasRead {
            let wanted = try spot.opponentPosition.map(seat) ?? (heroSeat == .bigBlind ? .button : .bigBlind)
            guard wanted != heroSeat else { throw QuickEntryError.sameSeat }
            villain = table.players.indices.first { index in
                table.seatsAfterButton(index + 1).map { Position.position(seatsAfterButton: $0, players: count) } == wanted
            } ?? table.players.indices.first(where: { table.players[$0].isInHand })!
            for index in table.players.indices { table.players[index].isInHand = index == villain }
            if let style = spot.opponentStyle { table.players[villain].style = PlayerStyle(style) }
        } else {
            villain = table.players.indices.first(where: { table.players[$0].isInHand })!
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
