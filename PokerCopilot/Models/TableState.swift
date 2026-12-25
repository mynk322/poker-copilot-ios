import Foundation
import SwiftUI

struct PlayingCard: Codable, Hashable, Identifiable, Sendable {
    let rank: String
    let suit: String
    var id: String { rank + suit }
    var symbol: String { ["s": "♠", "h": "♥", "d": "♦", "c": "♣"][suit] ?? suit }
    var isRed: Bool { suit == "h" || suit == "d" }
    var spoken: String {
        let ranks = ["A": "Ace", "K": "King", "Q": "Queen", "J": "Jack", "T": "Ten"]
        let suits = ["s": "spades", "h": "hearts", "d": "diamonds", "c": "clubs"]
        return "\(ranks[rank] ?? rank) of \(suits[suit] ?? suit)"
    }
    static let ranks = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"]
}

enum PlayerStyle: String, Codable, CaseIterable, Identifiable, Sendable {
    case unknown = "Unknown", nit = "Nit", tag = "TAG", lag = "LAG", callingStation = "Calling Station", maniac = "Maniac"

    var id: String { rawValue }

    init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer().decode(String.self)
        switch value {
        case "Tight", "rock": self = .nit
        case "Regular", "tightAggressive": self = .tag
        case "Aggressive", "looseAggressive": self = .lag
        case "Recreational", "callingStation": self = .callingStation
        case "maniac": self = .maniac
        default: self = Self(rawValue: value) ?? .unknown
        }
    }

    var shortTag: String {
        switch self {
        case .unknown: ""
        case .callingStation: "Station"
        default: rawValue
        }
    }

    var detail: String {
        switch self {
        case .unknown: "Not enough information yet"
        case .nit: "Plays few hands and rarely bluffs"
        case .tag: "Plays a tight range aggressively"
        case .lag: "Plays a wide range aggressively"
        case .callingStation: "Calls often and rarely raises"
        case .maniac: "Raises and bluffs relentlessly"
        }
    }
}

struct TablePlayer: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    var name: String
    var style: PlayerStyle = .unknown
    var stack: Double = 200
    var isInHand = true
    var preflopAction: String? = nil
    var streetAction: String? = nil
    var committed: Double? = nil
    var note: String? = nil
    var regularID: UUID? = nil
}

enum Street: Int, Codable, CaseIterable, Identifiable, Sendable {
    case preflop, flop, turn, river
    var id: Int { rawValue }
    var title: String { ["Preflop", "Flop", "Turn", "River"][rawValue] }
    var cardCount: Int { [0, 3, 4, 5][rawValue] }
}

struct TableState: Codable, Hashable, Sendable {
    static let supportedCurrencies = ["USD", "INR", "EUR", "GBP", "CAD", "AUD"]
    var hero: [PlayingCard?] = [PlayingCard(rank: "A", suit: "s"), PlayingCard(rank: "Q", suit: "s")]
    var board: [PlayingCard?] = [PlayingCard(rank: "Q", suit: "h"), PlayingCard(rank: "8", suit: "c"), PlayingCard(rank: "2", suit: "s"), nil, nil]
    var street: Street = .flop
    var players = (1...5).map { TablePlayer(name: "Player \($0)") }
    var dealerSeat = 3
    var smallBlind = 1.0
    var bigBlind = 2.0
    var pot = 24.0
    var toCall = 8.0
    var heroStack = 200.0
    var currency = "USD"
    var isExample = true
    var heroCommitted: Double? = nil
    var heroWasPreflopAggressor: Bool? = nil
    var participatingSeats: [Int] {
        [0] + players.enumerated().compactMap { $0.element.stack > 0 || $0.element.isInHand ? $0.offset + 1 : nil }
    }
    var effectiveDealerSeat: Int { participatingSeats.first(where: { $0 >= dealerSeat }) ?? 0 }
    func seatsAfterButton(_ seat: Int) -> Int? {
        let seats = participatingSeats
        guard let index = seats.firstIndex(of: seat), let dealer = seats.firstIndex(of: effectiveDealerSeat) else { return nil }
        return (index - dealer + seats.count) % seats.count
    }
    var heroPosition: String {
        let count = participatingSeats.count
        let distance = seatsAfterButton(0) ?? 0
        if count == 1 { return "BTN" }
        if count == 2 { return distance == 0 ? "BTN / SB" : "BB" }
        let positions: [String]
        switch count {
        case 3: positions = ["BTN", "SB", "BB"]
        case 4: positions = ["BTN", "SB", "BB", "CO"]
        case 5: positions = ["BTN", "SB", "BB", "HJ", "CO"]
        case 6: positions = ["BTN", "SB", "BB", "LJ", "HJ", "CO"]
        case 7: positions = ["BTN", "SB", "BB", "UTG", "LJ", "HJ", "CO"]
        case 8: positions = ["BTN", "SB", "BB", "UTG", "UTG+1", "LJ", "HJ", "CO"]
        default: positions = ["BTN", "SB", "BB", "UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO"]
        }
        return positions[distance]
    }
    var activeOpponents: Int { players.filter(\.isInHand).count }
    var allCards: [PlayingCard] { hero.compactMap { $0 } + board.compactMap { $0 } }
    var hasCompleteCards: Bool { hero.compactMap { $0 }.count == 2 && board.prefix(street.cardCount).compactMap { $0 }.count == street.cardCount }
    var needsPot: Bool {
        let unknownAllIn = players.contains { $0.isInHand && $0.stack == 0 && ($0.committed ?? 0) == 0 }
        return (street != .preflop || unknownAllIn) && (!pot.isFinite || pot <= 0)
    }
    var isReady: Bool { hasCompleteCards && activeOpponents > 0 && !needsPot }
    func money(_ amount: Double) -> String {
        amount.formatted(.currency(code: currency).precision(.fractionLength(amount.rounded() == amount ? 0 : 2)))
    }

    mutating func setStreet(_ street: Street) {
        guard self.street != street else { return }
        self.street = street
        heroCommitted = nil
        toCall = 0
        for index in players.indices {
            players[index].streetAction = nil
            players[index].committed = nil
        }
    }

    mutating func setBoard(_ cards: [PlayingCard?]) {
        guard cards.count == 5 else { return }
        board = cards
        if let last = cards.lastIndex(where: { $0 != nil }) {
            let required: Street = last == 4 ? .river : last == 3 ? .turn : .flop
            if required.rawValue > street.rawValue { setStreet(required) }
        }
    }

    mutating func setPlayerCount(_ total: Int) {
        let opponents = max(1, min(8, total - 1))
        while players.count < opponents { players.append(TablePlayer(name: "Player \(players.count + 1)", stack: heroStack)) }
        players = Array(players.prefix(opponents))
        dealerSeat = min(dealerSeat, opponents)
    }

    mutating func resetHand() {
        hero = [nil, nil]
        board = Array(repeating: nil, count: 5)
        street = .preflop
        pot = 0
        toCall = 0
        heroCommitted = nil
        heroWasPreflopAggressor = nil
        isExample = false
        for index in players.indices {
            players[index].isInHand = players[index].stack > 0
            players[index].preflopAction = nil
            players[index].streetAction = nil
            players[index].committed = nil
        }
        dealerSeat = effectiveDealerSeat
    }

    mutating func syncRegular(_ regular: RegularPlayer) {
        for index in players.indices where players[index].regularID == regular.id {
            regular.assign(to: &players[index])
        }
    }
}

struct SavedHand: Codable, Identifiable, Equatable, Sendable {
    var id = UUID()
    var date = Date()
    var table: TableState
    // Optional fields preserve the original v1 saved-hand library.
    var advice: HandAdvice? = nil
    var actualAction: ReviewAction? = nil
    var actualAmount: Double? = nil
    var reviewedAt: Date? = nil
    var tags: [String] = []
    var earlierStreets: [TableState] = []

    enum CodingKeys: String, CodingKey { case id, date, table, advice, actualAction, actualAmount, reviewedAt, tags, earlierStreets }

    init(table: TableState, earlierStreets: [TableState] = []) {
        self.table = table
        self.earlierStreets = earlierStreets
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(UUID.self, forKey: .id)
        date = try values.decode(Date.self, forKey: .date)
        table = try values.decode(TableState.self, forKey: .table)
        advice = try values.decodeIfPresent(HandAdvice.self, forKey: .advice)
        actualAction = try values.decodeIfPresent(ReviewAction.self, forKey: .actualAction)
        actualAmount = try values.decodeIfPresent(Double.self, forKey: .actualAmount)
        reviewedAt = try values.decodeIfPresent(Date.self, forKey: .reviewedAt)
        tags = HandTags.normalized(try values.decodeIfPresent([String].self, forKey: .tags) ?? [])
        earlierStreets = try values.decodeIfPresent([TableState].self, forKey: .earlierStreets) ?? []
    }
}

@MainActor
final class TableStore: ObservableObject {
    @Published var table: TableState {
        didSet {
            if table.street != oldValue.street {
                earlierStreets.removeAll { $0.street.rawValue >= min(oldValue.street.rawValue, table.street.rawValue) }
                if table.street.rawValue > oldValue.street.rawValue && oldValue.hasCompleteCards {
                    earlierStreets.append(oldValue)
                }
                persist(earlierStreets, key: "river.table.streets.v1")
            }
            persist(table, key: "river.table.v1")
        }
    }
    @Published var saved: [SavedHand] { didSet { persist(saved, key: "river.hands.v1") } }
    @Published var sessions: [PokerSession] { didSet { persist(sessions, key: "river.sessions.v1") } }
    @Published private(set) var regulars: [RegularPlayer] { didSet { persist(regulars, key: "river.regulars.v1") } }
    @Published private(set) var tablePresets: [TablePreset] { didSet { persist(tablePresets, key: "river.tablePresets.v1") } }
    private let defaults: UserDefaults
    private var earlierStreets: [TableState]

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        earlierStreets = defaults.data(forKey: "river.table.streets.v1").flatMap { try? JSONDecoder().decode([TableState].self, from: $0) } ?? []
        table = defaults.data(forKey: "river.table.v1").flatMap { try? JSONDecoder().decode(TableState.self, from: $0) } ?? TableState()
        saved = defaults.data(forKey: "river.hands.v1").flatMap { try? JSONDecoder().decode([SavedHand].self, from: $0) } ?? []
        sessions = defaults.data(forKey: "river.sessions.v1").flatMap { try? JSONDecoder().decode([PokerSession].self, from: $0) } ?? []
        regulars = defaults.data(forKey: "river.regulars.v1").flatMap { try? JSONDecoder().decode([RegularPlayer].self, from: $0) } ?? []
        tablePresets = defaults.data(forKey: "river.tablePresets.v1").flatMap { try? JSONDecoder().decode([TablePreset].self, from: $0) } ?? []
    }
    private func persist(_ value: some Encodable, key: String) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: key) }
    }
    func updateTable(_ update: (inout TableState) -> Void) {
        var draft = table
        update(&draft)
        if draft != table { table = draft }
    }
    func setStreet(_ street: Street) {
        let recorded = street.rawValue < table.street.rawValue ? earlierStreets.last(where: {
            $0.street == street && $0.hero == table.hero && $0.currency == table.currency &&
                $0.board.prefix(street.cardCount).elementsEqual(table.board.prefix(street.cardCount))
        }) : nil
        updateTable { draft in
            draft.setStreet(street)
            guard let recorded else { return }
            draft.pot = recorded.pot
            draft.toCall = recorded.toCall
            draft.heroCommitted = recorded.heroCommitted
            for index in draft.players.indices {
                guard let player = recorded.players.first(where: { $0.id == draft.players[index].id }) else { continue }
                draft.players[index].isInHand = player.isInHand
                draft.players[index].streetAction = player.streetAction
                draft.players[index].committed = player.committed
            }
        }
    }
    func setBoard(_ cards: [PlayingCard?]) { updateTable { $0.setBoard(cards) } }
    func setPlayerCount(_ total: Int) { updateTable { $0.setPlayerCount(total) } }
    func newHand() {
        updateTable { $0.resetHand() }
        clearEarlierStreets()
    }
    /// Replaces the table with a different hand, so the previous hand's earlier streets no longer apply.
    func apply(_ draft: TableState) {
        table = draft
        clearEarlierStreets()
    }
    func upsertRegular(_ regular: RegularPlayer) {
        guard !regular.name.isEmpty else { return }
        guard let index = regulars.firstIndex(where: { $0.id == regular.id }) else {
            regulars.append(regular)
            return
        }
        regulars[index] = regular
        updateTable { $0.syncRegular(regular) }
    }
    func deleteRegular(id: UUID) { regulars.removeAll { $0.id == id } }
    func assignRegular(_ regular: RegularPlayer, toSeat index: Int) {
        guard table.players.indices.contains(index), !regular.name.isEmpty else { return }
        updateTable {
            regular.assign(to: &$0.players[index])
            $0.isExample = false
        }
    }
    func regularID(for player: TablePlayer) -> UUID? {
        let name = player.name.trimmingCharacters(in: .whitespacesAndNewlines)
        return regulars.first { $0.id == player.regularID && $0.name == name }?.id
    }
    func savePlayer(_ player: TablePlayer, toSeat index: Int) {
        guard table.players.indices.contains(index) else { return }
        var player = player
        player.name = player.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !player.name.isEmpty else { return }
        let note = player.note?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        player.note = note.isEmpty ? nil : note
        let existing = table.players[index]
        let existingName = existing.name.trimmingCharacters(in: .whitespacesAndNewlines)
        player.regularID = regularID(for: player) ?? (player.name == existingName ? existing.regularID : nil)
        updateTable {
            $0.players[index] = player
            $0.isExample = false
        }
    }
    func saveTablePreset(name: String, from table: TableState, defaultStack: Double? = nil) {
        let seats = table.players.enumerated().compactMap { index, player -> PresetSeatAssignment? in
            guard let regularID = player.regularID else { return nil }
            return PresetSeatAssignment(seatIndex: index, regularID: regularID, name: player.name, style: player.style, note: player.note)
        }
        upsertTablePreset(TablePreset(
            name: name, smallBlind: table.smallBlind, bigBlind: table.bigBlind, currency: table.currency,
            playerCount: table.players.count + 1, defaultStack: defaultStack ?? table.heroStack, seatedRegulars: seats
        ))
    }
    func upsertTablePreset(_ preset: TablePreset) {
        guard preset.isValid else { return }
        if let index = tablePresets.firstIndex(where: { $0.id == preset.id }) { tablePresets[index] = preset }
        else { tablePresets.append(preset) }
    }
    func deleteTablePreset(id: UUID) { tablePresets.removeAll { $0.id == id } }
    func tableApplyingPreset(_ preset: TablePreset, to source: TableState) -> TableState {
        guard preset.isValid else { return source }
        var draft = source
        draft.smallBlind = preset.smallBlind
        draft.bigBlind = preset.bigBlind
        draft.currency = preset.currency
        draft.heroStack = preset.defaultStack
        draft.setPlayerCount(preset.playerCount)
        for index in draft.players.indices {
            draft.players[index] = TablePlayer(id: draft.players[index].id, name: "Player \(index + 1)", stack: preset.defaultStack)
        }
        draft.resetHand()
        for seat in preset.seatedRegulars where draft.players.indices.contains(seat.seatIndex) {
            seat.assign(to: &draft.players[seat.seatIndex], regulars: regulars)
        }
        return draft
    }
    func applyTablePreset(_ preset: TablePreset) {
        guard preset.isValid else { return }
        saveTableSetup(tableApplyingPreset(preset, to: table), startsNewHand: true)
    }
    func saveTableSetup(_ draft: TableState, startsNewHand: Bool) {
        updateTable { $0 = draft }
        if startsNewHand { clearEarlierStreets() }
    }
    func restoreHand(_ hand: SavedHand) {
        table = hand.table
        earlierStreets = hand.earlierStreets
        persist(earlierStreets, key: "river.table.streets.v1")
    }
    private func clearEarlierStreets() {
        earlierStreets = []
        defaults.removeObject(forKey: "river.table.streets.v1")
    }
    func saveHand() {
        let hand = SavedHand(table: table, earlierStreets: earlierStreets)
        saved.insert(hand, at: 0)
        if var session = liveSession, session.currency == hand.table.currency {
            session.handIDs.append(hand.id)
            saveSession(session)
        }
    }
    func updateHand(_ hand: SavedHand, now: Date = Date()) {
        guard let index = saved.firstIndex(where: { $0.id == hand.id }) else { return }
        var hand = hand
        if hand.actualAction != nil && saved[index].actualAction == nil { hand.reviewedAt = now }
        hand.tags = HandTags.normalized(hand.tags)
        saved[index] = hand
    }
    func updateTags(_ tags: [String], for handID: UUID) {
        guard var hand = saved.first(where: { $0.id == handID }) else { return }
        hand.tags = tags
        updateHand(hand)
    }
    func deleteHands(ids: Set<UUID>) {
        guard !ids.isEmpty else { return }
        saved.removeAll { ids.contains($0.id) }
        var updated = sessions
        for index in updated.indices { updated[index].handIDs.removeAll { ids.contains($0) } }
        if !updated.map(\.handIDs).elementsEqual(sessions.map(\.handIDs)) { sessions = updated }
    }
    func deleteHands(at offsets: IndexSet) {
        let ids = Set(offsets.map { saved[$0].id })
        deleteHands(ids: ids)
    }
    var liveSession: PokerSession? { sessions.first(where: \.isLive) }

    func startHomeGame(presetID: UUID, buyIn: Decimal, now: Date = Date()) -> PokerSession? {
        guard liveSession == nil,
              let preset = tablePresets.first(where: { $0.id == presetID && $0.isValid }),
              preset.allowsHomeGameBuyIn(buyIn),
              let smallBlind = Decimal(string: String(preset.smallBlind), locale: Locale(identifier: "en_US_POSIX")),
              let bigBlind = Decimal(string: String(preset.bigBlind), locale: Locale(identifier: "en_US_POSIX")) else { return nil }
        let small = smallBlind.formatted(.number.precision(.fractionLength(0...6)))
        let big = bigBlind.formatted(.number.precision(.fractionLength(0...6)))
        let session = PokerSession(date: now, name: preset.name, stakes: "\(small) / \(big)", currency: preset.currency,
                                   buyIn: buyIn, cashOut: 0, bigBlind: bigBlind,
                                   homeGame: HomeGameLedger(presetID: preset.id))
        guard saveSession(session) else { return nil }
        var draft = tableApplyingPreset(preset, to: table)
        draft.setStartingHeroStack(NSDecimalNumber(decimal: buyIn).doubleValue)
        saveTableSetup(draft, startsNewHand: true)
        return session
    }

    @discardableResult
    func recordRebuy(sessionID: UUID, amount: Decimal, now: Date = Date()) -> Bool {
        guard var session = liveSession, session.id == sessionID else { return false }
        session.homeGame?.rebuys.append(.init(id: UUID(), amount: amount, date: now))
        return saveSession(session)
    }

    @discardableResult
    func cashOutHomeGame(sessionID: UUID, amount: Decimal, now: Date = Date()) -> Bool {
        guard var session = liveSession, session.id == sessionID else { return false }
        session.cashOut = amount
        session.homeGame?.endedAt = max(now, session.date)
        return saveSession(session)
    }

    @discardableResult
    func saveSession(_ session: PokerSession) -> Bool {
        guard session.isValid else { return false }
        if session.isLive, let active = liveSession, active.id != session.id { return false }
        var session = session
        let existing = Set(saved.filter { $0.table.currency == session.currency }.map(\.id))
        session.handIDs = Array(Set(session.handIDs).intersection(existing))
        if let index = sessions.firstIndex(where: { $0.id == session.id }) { sessions[index] = session }
        else { sessions.insert(session, at: 0) }
        return true
    }
}
