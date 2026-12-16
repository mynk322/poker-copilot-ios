import Foundation

/// Seat relative to the button, in preflop action order.
public enum Position: String, CaseIterable, Codable, Sendable, Identifiable {
    case utg, utg1, utg2, lojack, hijack, cutoff, button, smallBlind, bigBlind

    public var id: String { rawValue }

    public var shortName: String {
        switch self {
        case .utg: return "UTG"
        case .utg1: return "UTG+1"
        case .utg2: return "UTG+2"
        case .lojack: return "LJ"
        case .hijack: return "HJ"
        case .cutoff: return "CO"
        case .button: return "BTN"
        case .smallBlind: return "SB"
        case .bigBlind: return "BB"
        }
    }

    public var displayName: String {
        switch self {
        case .utg: return "Under the gun"
        case .utg1: return "UTG+1"
        case .utg2: return "UTG+2"
        case .lojack: return "Lojack"
        case .hijack: return "Hijack"
        case .cutoff: return "Cutoff"
        case .button: return "Button"
        case .smallBlind: return "Small blind"
        case .bigBlind: return "Big blind"
        }
    }

    /// Reads naturally after "from": "under the gun", "the button".
    public var phrase: String {
        switch self {
        case .utg: return "under the gun"
        case .utg1, .utg2: return displayName
        default: return "the " + displayName.lowercased()
        }
    }

    /// Positions in use at a table of `players` (2...9; larger tables use the 9-handed set), in preflop action order.
    public static func positions(forPlayers players: Int) -> [Position] {
        switch max(2, min(players, 9)) {
        case 2: return [.button, .bigBlind] // heads-up: the button posts the small blind and acts last postflop
        case 3: return [.button, .smallBlind, .bigBlind]
        case 4: return [.cutoff, .button, .smallBlind, .bigBlind]
        case 5: return [.hijack, .cutoff, .button, .smallBlind, .bigBlind]
        case 6: return [.lojack, .hijack, .cutoff, .button, .smallBlind, .bigBlind]
        case 7: return [.utg, .hijack, .cutoff, .button, .smallBlind, .bigBlind].inserting(.lojack, at: 1)
        case 8: return [.utg, .utg1, .lojack, .hijack, .cutoff, .button, .smallBlind, .bigBlind]
        default: return [.utg, .utg1, .utg2, .lojack, .hijack, .cutoff, .button, .smallBlind, .bigBlind]
        }
    }

    /// Position of the seat `seatsAfterButton` places clockwise from the button (0 = button).
    /// Early seats beyond the nine named positions are all under the gun.
    public static func position(seatsAfterButton offset: Int, players: Int) -> Position {
        let players = max(2, players)
        let seat = (offset % players + players) % players
        if players == 2 { return seat == 0 ? .button : .bigBlind }
        if seat == 1 { return .smallBlind }
        if seat == 2 { return .bigBlind }
        let order = positions(forPlayers: players)
        let index = order.count - 3 - (players - seat) % players
        return index >= 0 ? order[index] : .utg
    }

    /// Postflop acting order: blinds first, button last.
    public var postflopOrder: Int {
        switch self {
        case .smallBlind: return 0
        case .bigBlind: return 1
        case .utg: return 2
        case .utg1: return 3
        case .utg2: return 4
        case .lojack: return 5
        case .hijack: return 6
        case .cutoff: return 7
        case .button: return 8
        }
    }

    /// Share of hands to open-raise when folded to this seat.
    var openRaiseFraction: Double {
        switch self {
        case .utg: return 0.12
        case .utg1: return 0.14
        case .utg2: return 0.16
        case .lojack: return 0.19
        case .hijack: return 0.23
        case .cutoff: return 0.29
        case .button: return 0.45
        case .smallBlind: return 0.38
        case .bigBlind: return 1
        }
    }

    func openRaiseCutoff(headsUpButton: Bool, limpers: Int = 0, stackBB: Double = 100) -> Double {
        var cutoff = (headsUpButton ? 0.8 : openRaiseFraction) - 0.03 * Double(limpers)
        if stackBB < 25 { cutoff *= 0.8 }
        return max(0.06, cutoff)
    }
}

private extension Array {
    func inserting(_ element: Element, at index: Int) -> [Element] {
        var copy = self
        copy.insert(element, at: index)
        return copy
    }
}
