import CoreGraphics

public enum Rank: String, CaseIterable, Sendable {
    case ace = "A", king = "K", queen = "Q", jack = "J", ten = "T"
    case nine = "9", eight = "8", seven = "7", six = "6", five = "5"
    case four = "4", three = "3", two = "2"
}

public enum Suit: String, CaseIterable, Sendable {
    case clubs = "c", diamonds = "d", hearts = "h", spades = "s"

    var symbol: String {
        switch self {
        case .clubs: return "♣"
        case .diamonds: return "♦"
        case .hearts: return "♥"
        case .spades: return "♠"
        }
    }

    var isRed: Bool { self == .diamonds || self == .hearts }
}

public struct Card: Hashable, Sendable {
    public let rank: Rank
    public let suit: Suit

    public init(rank: Rank, suit: Suit) {
        self.rank = rank
        self.suit = suit
    }

    public var code: String { rank.rawValue + suit.rawValue }
}

public enum CardIssue: Equatable, Sendable {
    case unreadableIndex
    case lowConfidence
    case conflictingCorners
    case duplicateCard
}

public struct CardDetection: Equatable, Sendable {
    public let card: Card?
    public let confidence: Float
    /// Unit rectangle in the orientation-corrected photo, with origin at bottom left.
    public let boundingBox: CGRect
    public let issue: CardIssue?
}

public enum ScanWarning: Equatable, Sendable {
    case noCardsDetected
    case uncertainCards
    case ambiguousLayout
    case playerCountUnavailable
    case playerCountNeedsConfirmation
}

public struct PlayerEstimate: Equatable, Sendable {
    /// Number of visible people, not necessarily the number seated or in the hand.
    public let count: Int
    public let confidence: Float
}

public struct ScanResult: Equatable, Sendable {
    public let holeCards: [CardDetection]
    public let board: [CardDetection]
    /// Includes detections with unreadable identities or unclear positions.
    public let unassignedCards: [CardDetection]
    public let playerCount: PlayerEstimate?
    public let warnings: [ScanWarning]
}

public enum ScanError: Error, Sendable {
    case invalidImage
    case imagePreparationFailed
}
