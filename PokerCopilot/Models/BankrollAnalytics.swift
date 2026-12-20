import Foundation

struct BankrollPoint: Identifiable {
    let id: UUID
    let date: Date
    let title: String
    let sessionNet: Decimal
    let cumulativeNet: Decimal
}

struct BankrollSummary {
    struct LeakImprovement {
        let action: ReviewAction
        let differenceRateDrop: Double
    }

    let currency: String
    let points: [BankrollPoint]
    let hourlyRate: Decimal?
    let linkedHandsBBPer100: Double?
    let adviceAlignmentRate: Double?
    let adviceAlignmentDelta: Double?
    let biggestLeakImproved: LeakImprovement?

    var totalNet: Decimal { points.last?.cumulativeNet ?? 0 }
    var sessionCount: Int { points.count }
}

enum BankrollAnalytics {
    static func summarize(sessions: [PokerSession], hands: [SavedHand], currency: String) -> BankrollSummary {
        let ordered = sessions.filter { $0.currency == currency }.sorted {
            $0.date == $1.date ? $0.id.uuidString < $1.id.uuidString : $0.date < $1.date
        }
        let handIDs = Set(hands.lazy.filter { $0.table.currency == currency }.map(\.id))
        var cumulative: Decimal = 0
        var timedNet: Decimal = 0
        var totalMinutes: Decimal = 0
        var totalBB: Decimal = 0
        var linkedCount = 0
        let points = ordered.map { session in
            cumulative += session.net
            if let duration = session.durationMinutes, duration > 0 {
                timedNet += session.net
                totalMinutes += Decimal(duration)
            }
            let count = handIDs.intersection(session.handIDs).count
            if count > 0, let blind = bigBlind(in: session.stakes) {
                totalBB += session.net / blind
                linkedCount += count
            }
            return BankrollPoint(id: session.id, date: session.date, title: session.title,
                                 sessionNet: session.net, cumulativeNet: cumulative)
        }
        let reviewed = hands.filter { $0.advice != nil && $0.actualAction != nil }.sorted {
            let first = $0.reviewedAt ?? $0.date
            let second = $1.reviewedAt ?? $1.date
            return first == second ? $0.id.uuidString < $1.id.uuidString : first < second
        }
        let earlier = Array(reviewed.prefix(reviewed.count / 2))
        let recent = Array(reviewed.dropFirst(earlier.count))
        let oldRate = ActionBreakdown.summary(earlier).matchRate
        let newRate = ActionBreakdown.summary(recent).matchRate
        let delta = oldRate.flatMap { old in newRate.map { $0 - old } }
        let improvement = ReviewAction.allCases.compactMap { action -> BankrollSummary.LeakImprovement? in
            let before = ActionBreakdown.summary(earlier.filter { $0.advice?.action == action })
            let after = ActionBreakdown.summary(recent.filter { $0.advice?.action == action })
            guard let old = before.differenceRate, let new = after.differenceRate, old > new else { return nil }
            return .init(action: action, differenceRateDrop: old - new)
        }.max { $0.differenceRateDrop < $1.differenceRateDrop }

        return .init(currency: currency, points: points,
                     hourlyRate: totalMinutes > 0 ? timedNet * 60 / totalMinutes : nil,
                     linkedHandsBBPer100: linkedCount > 0 ? NSDecimalNumber(decimal: totalBB * 100 / Decimal(linkedCount)).doubleValue : nil,
                     adviceAlignmentRate: ActionBreakdown.summary(reviewed).matchRate,
                     adviceAlignmentDelta: delta, biggestLeakImproved: improvement)
    }

    private static func bigBlind(in stakes: String) -> Decimal? {
        let parts = stakes.split(separator: "/", maxSplits: 1)
        let amount = #"^[\s\p{Sc}]*([0-9]+(?:[.,][0-9]{1,2})?)(?=\s|$)"#
        guard parts.count == 2, let range = parts[1].range(of: amount, options: .regularExpression) else { return nil }
        let raw = parts[1][range].trimmingCharacters(in: .whitespaces.union(.symbols))
        guard let value = MoneyEntry.parse(raw), value > 0 else { return nil }
        return value
    }
}

struct WeeklyProgressDigest {
    let studyStreakDays: Int
    let leakDrillsMastered: Int
    let leakDrillsTotal: Int
    let handsReviewedThisWeek: Int

    init(hands: [SavedHand], trainerDays: Set<String>, drillDays: Set<String>, leakDrillsMastered: Int,
         leakDrillsTotal: Int, now: Date = Date(), calendar: Calendar = .autoupdatingCurrent) {
        let studyDays = trainerDays.union(drillDays)
        var day = calendar.startOfDay(for: now)
        if !studyDays.contains(DailyTrainerStore.dayKey(day, calendar: calendar)) {
            day = calendar.date(byAdding: .day, value: -1, to: day) ?? day
        }
        var streak = 0
        while studyDays.contains(DailyTrainerStore.dayKey(day, calendar: calendar)) {
            streak += 1
            guard let previous = calendar.date(byAdding: .day, value: -1, to: day) else { break }
            day = previous
        }
        studyStreakDays = streak
        self.leakDrillsMastered = leakDrillsMastered
        self.leakDrillsTotal = leakDrillsTotal
        let week = calendar.dateInterval(of: .weekOfYear, for: now)
        handsReviewedThisWeek = hands.filter { hand in
            let reviewed = hand.reviewedAt ?? hand.date
            return hand.actualAction != nil && reviewed <= now && week?.contains(reviewed) == true
        }.count
    }
}

struct SessionRecapSummary {
    let session: PokerSession
    let adviceMatchPercent: Int?
    let reviewedCount: Int
    let biggestPotHand: SavedHand?
    let replayURL: URL?

    init(session: PokerSession, hands: [SavedHand]) {
        self.session = session
        let ids = Set(session.handIDs)
        let linked = hands.filter { ids.contains($0.id) && $0.table.currency == session.currency }
        let alignment = ActionBreakdown.summary(linked)
        reviewedCount = alignment.reviewed
        adviceMatchPercent = alignment.matchRate.map { Int(($0 * 100).rounded()) }

        let ranked = linked.filter { $0.table.pot.isFinite }.sorted {
            $0.table.pot == $1.table.pot ? $0.id.uuidString < $1.id.uuidString : $0.table.pot > $1.table.pot
        }
        if let playable = ranked.lazy.compactMap({ hand -> (SavedHand, URL)? in
            guard hand.table.isReady, hand.table.heroStack > 0 else { return nil }
            let snapshot = hand.decisionSnapshot
            return snapshot.replayURL.map { (snapshot, $0) }
        }).first {
            (biggestPotHand, replayURL) = playable
        } else {
            biggestPotHand = ranked.first
            replayURL = nil
        }
    }
}
