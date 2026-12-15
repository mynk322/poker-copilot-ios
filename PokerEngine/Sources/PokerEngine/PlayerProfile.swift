import Foundation

/// How a player tends to play. Drives the hand range we put them on.
public enum PlayerStyle: String, CaseIterable, Codable, Sendable, Identifiable {
    case unknown, rock, tightAggressive, looseAggressive, callingStation, maniac

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .unknown: return "Unknown"
        case .rock: return "Rock"
        case .tightAggressive: return "Tight-aggressive"
        case .looseAggressive: return "Loose-aggressive"
        case .callingStation: return "Calling station"
        case .maniac: return "Maniac"
        }
    }

    public var blurb: String {
        switch self {
        case .unknown: return "No reads yet; assume an average player."
        case .rock: return "Plays very few hands and only bets with strength."
        case .tightAggressive: return "Selective but bets and raises when in."
        case .looseAggressive: return "Plays many hands and applies pressure."
        case .callingStation: return "Calls too much and rarely folds or raises."
        case .maniac: return "Raises and bluffs constantly."
        }
    }
}

/// How experienced a player is; a quick way to pick a style.
public enum ExperienceLevel: String, CaseIterable, Codable, Sendable, Identifiable {
    case beginner, casual, regular, professional

    public var id: String { rawValue }
    public var displayName: String { rawValue.capitalized }

    public var typicalStyle: PlayerStyle {
        switch self {
        case .beginner: return .callingStation
        case .casual: return .unknown
        case .regular: return .tightAggressive
        case .professional: return .looseAggressive
        }
    }
}

/// Tendencies used to estimate a player's range.
public struct PlayerProfile: Codable, Sendable, Equatable {
    public var style: PlayerStyle
    /// Share of hands voluntarily played preflop.
    public var vpip: Double
    /// Share of hands raised preflop.
    public var pfr: Double
    /// Share of hands that 3-bet preflop.
    public var threeBet: Double
    /// Share of their current range they bet or raise with postflop (strongest first).
    public var postflopBetFrequency: Double
    /// Share of their range that continues when facing a bet.
    public var continueFrequency: Double

    public init(style: PlayerStyle) {
        self.style = style
        switch style {
        case .rock: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.12, 0.09, 0.025, 0.28, 0.40)
        case .tightAggressive: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.21, 0.17, 0.06, 0.42, 0.55)
        case .looseAggressive: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.32, 0.25, 0.10, 0.55, 0.60)
        case .callingStation: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.48, 0.07, 0.02, 0.30, 0.85)
        case .maniac: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.60, 0.42, 0.18, 0.75, 0.70)
        case .unknown: (vpip, pfr, threeBet, postflopBetFrequency, continueFrequency) = (0.26, 0.16, 0.06, 0.45, 0.60)
        }
    }

    public init(experience: ExperienceLevel) { self.init(style: experience.typicalStyle) }

    public static let unknown = PlayerProfile(style: .unknown)

    /// Bluffs rarely and calls rarely: their bets mean strength.
    public var isTight: Bool { vpip <= 0.22 }
    /// Rarely folds: bluffing them is a losing play.
    public var callsTooMuch: Bool { continueFrequency >= 0.75 }
}
