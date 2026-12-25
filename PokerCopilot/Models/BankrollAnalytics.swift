import Foundation

struct BankrollPoint: Identifiable {
    let id: UUID
    let date: Date
    let title: String
    let sessionNet: Decimal
    let cumulativeNet: Decimal

    func accessibilityValue(currency: String, locale: Locale = .autoupdatingCurrent) -> String {
        let amount = (cumulativeNet > 0 ? "+" : "") + cumulativeNet.formatted(.currency(code: currency).locale(locale))
        return "\(title), \(amount) cumulative"
    }
}

struct BankrollSummary {
    struct LeakImprovement {
        let action: ReviewAction
        let differenceRateDrop: Double
    }

    let currency: String
    let points: [BankrollPoint]
    let hourlyRate: Decimal?
    let bbPerHour: Decimal?
    let bbPerHundred: Decimal?
    let adviceAlignmentRate: Double?
    let adviceAlignmentDelta: Double?
    let biggestLeakImproved: LeakImprovement?

    var totalNet: Decimal { points.last?.cumulativeNet ?? 0 }
    var sessionCount: Int { points.count }
    var averageNetPerSession: Decimal? { points.isEmpty ? nil : totalNet / Decimal(sessionCount) }

    func formattedWinRate(locale: Locale = .autoupdatingCurrent) -> String? {
        if let hourlyRate {
            let amount = hourlyRate.formatted(.currency(code: currency).locale(locale))
            return "\(hourlyRate > 0 ? "+" : "")\(amount)/hr"
        }
        return bbPerHundred.map {
            "\($0.formatted(.number.precision(.fractionLength(0...2)).rounded(rule: .toNearestOrAwayFromZero).sign(strategy: .always(includingZero: false)).locale(locale))) BB/100"
        }
    }
}

func formattedBBPerHour(_ value: Decimal, locale: Locale = .autoupdatingCurrent) -> String {
    "\(value.formatted(.number.precision(.fractionLength(0...2)).sign(strategy: .always(includingZero: false)).locale(locale))) BB/hr"
}

enum BankrollAnalytics {
    static func defaultCurrency(sessions: [PokerSession], fallback: String) -> String {
        sessions.lazy.filter { !$0.isLive }.map(\.currency).min() ??
            sessions.lazy.map(\.currency).min() ?? fallback
    }

    static func summarize(sessions: [PokerSession], hands: [SavedHand], currency: String) -> BankrollSummary {
        let ordered = sessions.filter { $0.currency == currency && !$0.isLive }.sorted {
            $0.date == $1.date ? $0.id.uuidString < $1.id.uuidString : $0.date < $1.date
        }
        var cumulative: Decimal = 0
        var timedNet: Decimal = 0
        var totalSeconds: Decimal = 0
        var timedNetInBB: Decimal = 0
        var totalSecondsWithBlinds: Decimal = 0
        var netInBB: Decimal = 0
        var totalHandsPlayed: Decimal = 0
        let points = ordered.map { session in
            cumulative += session.net
            if let duration = session.settledDurationSeconds, duration > 0 {
                timedNet += session.net
                totalSeconds += Decimal(duration)
                if let blinds = session.netBigBlinds {
                    timedNetInBB += blinds
                    totalSecondsWithBlinds += Decimal(duration)
                }
            }
            if let handsPlayed = session.handsPlayed, handsPlayed > 0,
               let bigBlind = session.bigBlind, !bigBlind.isNaN, bigBlind > 0 {
                netInBB += session.net / bigBlind
                totalHandsPlayed += Decimal(handsPlayed)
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
                     hourlyRate: totalSeconds > 0 ? timedNet * 3_600 / totalSeconds : nil,
                     bbPerHour: totalSecondsWithBlinds > 0 ? timedNetInBB * 3_600 / totalSecondsWithBlinds : nil,
                     bbPerHundred: totalHandsPlayed > 0 ? netInBB * 100 / totalHandsPlayed : nil,
                     adviceAlignmentRate: ActionBreakdown.summary(reviewed).matchRate,
                     adviceAlignmentDelta: delta, biggestLeakImproved: improvement)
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
    let topLeakPatched: String?
    var shareURL: URL { replayURL ?? URL(string: "https://river.mynk322.in")! }

    init(session: PokerSession, hands: [SavedHand], topLeakPatched: String? = nil) {
        self.session = session
        self.topLeakPatched = topLeakPatched
        let ids = Set(session.handIDs)
        let linked = hands.filter { ids.contains($0.id) && $0.table.currency == session.currency }
        let alignment = ActionBreakdown.summary(linked)
        reviewedCount = alignment.reviewed
        adviceMatchPercent = alignment.matchRate.map { Int(($0 * 100).rounded()) }

        let snapshots = linked.map(\.decisionSnapshot).filter { $0.table.pot.isFinite }
        let ranked = snapshots.sorted { first, second in
            if first.table.pot == second.table.pot { return first.id.uuidString < second.id.uuidString }
            return first.table.pot > second.table.pot
        }
        if let playable = ranked.lazy.compactMap({ snapshot -> (SavedHand, URL)? in
            guard snapshot.table.isReady, snapshot.table.heroStack > 0 else { return nil }
            return snapshot.replayURL.map { (snapshot, $0) }
        }).first {
            (biggestPotHand, replayURL) = playable
        } else {
            biggestPotHand = ranked.first
            replayURL = nil
        }
    }
}
