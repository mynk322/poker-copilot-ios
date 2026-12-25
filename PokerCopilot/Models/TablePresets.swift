import Foundation

struct RegularPlayer: Codable, Identifiable, Hashable {
    static let nameLimit = 24
    static let noteLimit = 120

    let id: UUID
    let name: String
    let style: PlayerStyle
    let note: String?

    init(id: UUID = UUID(), name: String, style: PlayerStyle = .unknown, note: String? = nil) {
        self.id = id
        self.name = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.nameLimit))
        self.style = style
        let cleanedNote = String((note ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.noteLimit))
        self.note = cleanedNote.isEmpty ? nil : cleanedNote
    }

    func assign(to player: inout TablePlayer) {
        player.regularID = id
        player.name = name
        player.style = style
        player.note = note
    }
}

struct PresetSeatAssignment: Codable, Hashable {
    let seatIndex: Int
    let regularID: UUID?
    let name: String
    let style: PlayerStyle
    let note: String?

    func assign(to player: inout TablePlayer, regulars: [RegularPlayer]) {
        if let regular = regulars.first(where: { $0.id == regularID }) {
            regular.assign(to: &player)
        } else {
            player.regularID = regularID
            player.name = name
            player.style = style
            player.note = note
        }
    }
}

struct TablePreset: Codable, Identifiable, Hashable {
    let id: UUID
    let name: String
    let smallBlind: Double
    let bigBlind: Double
    let currency: String
    let playerCount: Int
    let defaultStack: Double
    let seatedRegulars: [PresetSeatAssignment]
    let createdAt: Date

    init(id: UUID = UUID(), name: String, smallBlind: Double, bigBlind: Double, currency: String,
         playerCount: Int, defaultStack: Double, seatedRegulars: [PresetSeatAssignment] = [], createdAt: Date = Date()) {
        self.id = id
        self.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        self.smallBlind = smallBlind
        self.bigBlind = bigBlind
        self.currency = currency
        self.playerCount = playerCount
        self.defaultStack = defaultStack
        self.seatedRegulars = seatedRegulars
        self.createdAt = createdAt
    }

    var regularsSummary: String {
        let count = seatedRegulars.count
        return count == 1 ? "1 regular" : "\(count) regulars"
    }

    func allowsHomeGameBuyIn(_ amount: Decimal) -> Bool {
        !amount.isNaN && amount <= MoneyEntry.maximum && NSDecimalNumber(decimal: amount).doubleValue > bigBlind
    }

    var isValid: Bool {
        !name.isEmpty && (2...9).contains(playerCount) && TableState.supportedCurrencies.contains(currency) &&
            smallBlind <= bigBlind && [smallBlind, bigBlind, defaultStack].allSatisfy { $0 > 0 && $0 <= 1_000_000_000 }
    }
}
