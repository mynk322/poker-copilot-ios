import Foundation

/// Public `?pack=1` contract shared with the web app (`web/src/pack.ts`): exactly three `s` values,
/// each the query of a single-spot challenge link.
enum ChallengePack {
    static let limit = 3

    static func url(for hands: [SavedHand]) -> URL? {
        let spots = hands.compactMap { hand in
            hand.challengeURL.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.percentEncodedQuery }
        }
        guard hands.count == limit, spots.count == limit else { return nil }
        var components = URLComponents(string: "https://river.mynk322.in/")!
        components.queryItems = [.init(name: "pack", value: "1")] + spots.map { URLQueryItem(name: "s", value: $0) }
        // The web app rejects longer pack links.
        return components.url.flatMap { $0.absoluteString.count <= 12_000 ? $0 : nil }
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
            let table = hand.decisionSnapshot.table
            let cards = table.board.prefix(table.street.cardCount).compactMap { $0?.id }
            var spot = table.hero.compactMap { $0?.id }.sorted() + cards.prefix(3).sorted() + cards.dropFirst(3)
            spot += [table.pot, table.toCall, table.heroStack, table.smallBlind, table.bigBlind].map { String($0) }
            spot += [String(table.participatingSeats.count), String(table.seatsAfterButton(0) ?? 0), table.street.title, table.currency,
                     table.heroCommitted.map { String($0) } ?? ""]
            if seen.insert(spot).inserted { picks.append(hand) }
        }
        return picks
    }
}
