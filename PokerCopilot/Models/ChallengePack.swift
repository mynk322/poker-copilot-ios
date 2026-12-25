import Foundation

/// Public `?pack=1` contract: up to three spots, with each key suffixed by the spot number.
/// h hero, b visible board, p pot, c call, s stack, n players, t street, d dealer seat.
/// Optional: a actual play, m its amount, in hero committed, sb/bb (default 1/2), cur (default USD).
enum ChallengePack {
    static let limit = 3

    static func url(for hands: [SavedHand]) -> URL? {
        guard (1...limit).contains(hands.count), hands.allSatisfy(\.canChallenge) else { return nil }
        var components = URLComponents(string: "https://river.mynk322.in/")!
        components.queryItems = [.init(name: "pack", value: "1")] + hands.enumerated().flatMap { index, hand in
            items(for: hand).map { URLQueryItem(name: "\($0.name)\(index + 1)", value: $0.value) }
        }
        return components.url
    }

    /// Mistakes first (tagged, or played against River's advice), then spots facing a bet,
    /// then the biggest pots in big blinds, then the newest. Repeated spots appear once.
    static func toughest(_ hands: [SavedHand]) -> [SavedHand] {
        let ranked = hands.filter(\.canChallenge).map { hand in
            let table = hand.decisionSnapshot.table
            let mistake = hand.tags.contains { HandTags.key($0) == HandTags.key("Mistake") } ||
                (hand.actualAction != nil && hand.advice != nil && hand.actualAction != hand.advice?.action)
            return (hand: hand, mistake: mistake ? 1 : 0, facingBet: table.toCall > 0 ? 1 : 0,
                    pot: table.pot / max(table.bigBlind, .leastNonzeroMagnitude))
        }.sorted {
            if $0.mistake != $1.mistake { return $0.mistake > $1.mistake }
            if $0.facingBet != $1.facingBet { return $0.facingBet > $1.facingBet }
            if $0.pot != $1.pot { return $0.pot > $1.pot }
            if $0.hand.date != $1.hand.date { return $0.hand.date > $1.hand.date }
            return $0.hand.id.uuidString < $1.hand.id.uuidString
        }
        var seen = Set<[String]>()
        var picks: [SavedHand] = []
        for (hand, _, _, _) in ranked where picks.count < limit {
            // Hole cards and the flop are unordered; turn and river are not.
            let cards = hand.table.board.prefix(hand.table.street.cardCount).compactMap { $0?.id }
            let spot = hand.table.hero.compactMap { $0?.id }.sorted() + cards.prefix(3).sorted() + cards.dropFirst(3) +
                items(for: hand).filter { !["h", "b", "a", "m"].contains($0.name) }.compactMap(\.value)
            if seen.insert(spot).inserted { picks.append(hand) }
        }
        return picks
    }

    private static func items(for hand: SavedHand) -> [URLQueryItem] {
        let table = hand.decisionSnapshot.table
        func number(_ value: Double) -> String {
            let rounded = (value * 10_000).rounded() / 10_000
            return Int(exactly: rounded).map(String.init) ?? String(rounded)
        }
        var items: [URLQueryItem] = [
            .init(name: "h", value: table.hero.compactMap { $0?.id }.joined()),
            .init(name: "p", value: number(table.pot)), .init(name: "c", value: number(table.toCall)),
            .init(name: "s", value: number(table.heroStack)), .init(name: "n", value: String(table.players.count + 1)),
            .init(name: "t", value: table.street.title.lowercased()), .init(name: "d", value: String(table.dealerSeat))
        ]
        let board = table.board.prefix(table.street.cardCount).compactMap { $0?.id }.joined()
        if !board.isEmpty { items.append(.init(name: "b", value: board)) }
        if table.smallBlind != 1 || table.bigBlind != 2 {
            items += [.init(name: "sb", value: number(table.smallBlind)), .init(name: "bb", value: number(table.bigBlind))]
        }
        if table.currency != "USD" { items.append(.init(name: "cur", value: table.currency)) }
        if let committed = table.heroCommitted { items.append(.init(name: "in", value: number(committed))) }
        if let play = hand.sharedPlay {
            items.append(.init(name: "a", value: play.action.rawValue))
            if let amount = play.amount { items.append(.init(name: "m", value: number(amount))) }
        }
        return items
    }
}
