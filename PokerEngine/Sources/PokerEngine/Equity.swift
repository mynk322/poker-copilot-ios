import Foundation

public struct EquityResult: Sendable, Equatable {
    /// Hero's share of the pot at showdown (wins + split shares), 0...1.
    public let equity: Double
    /// Probability hero wins outright.
    public let win: Double
    /// Probability hero splits the pot with at least one opponent.
    public let tie: Double
    /// Boards (exact) or samples (Monte Carlo) evaluated.
    public let trials: Int
    public let isExact: Bool
    /// Standard error of `equity` (0 when exact).
    public let standardError: Double

    public var lose: Double { max(0, 1 - win - tie) }
}

public enum EquityError: Error, Equatable, LocalizedError {
    case duplicateCards
    case invalidBoard
    case noOpponents
    case emptyRange(opponent: Int)

    public var errorDescription: String? {
        switch self {
        case .duplicateCards: return "The same card was entered twice."
        case .invalidBoard: return "The board must have 0, 3, 4 or 5 cards."
        case .noOpponents: return "Add at least one opponent."
        case .emptyRange(let i): return "Opponent \(i + 1) has no possible hands left."
        }
    }
}

public struct EquityOptions: Sendable {
    /// Enumerate exactly when (opponent combos x board runouts) is at most this many.
    public var maxExactTrials: Int
    /// Monte Carlo samples when the exact space is too large.
    public var iterations: Int
    public var seed: UInt64
    public var parallel: Bool

    public init(maxExactTrials: Int = 2_000_000, iterations: Int = 100_000, seed: UInt64 = 0x5EED, parallel: Bool = true) {
        self.maxExactTrials = maxExactTrials
        self.iterations = iterations
        self.seed = seed
        self.parallel = parallel
    }

    public static let `default` = EquityOptions()
    /// Lighter settings for live UI updates while the user edits the table.
    public static let interactive = EquityOptions(maxExactTrials: 600_000, iterations: 30_000)
}

public enum EquityCalculator {
    /// Hero's all-in equity against one or more opponents, each holding a hand from a range.
    public static func equity(
        hero: HoleCards,
        board: [Card],
        opponents: [HandRange],
        dead: [Card] = [],
        options: EquityOptions = .default
    ) throws -> EquityResult {
        try withUnsafeCurrentTask { task in
            // GCD workers don't inherit the Swift task; all workers join before this scope ends.
            try equity(hero: hero, board: board, opponents: opponents, dead: dead, options: options,
                       isCancelled: { task?.isCancelled ?? false })
        }
    }

    static func equity(
        hero: HoleCards, board: [Card], opponents: [HandRange], dead: [Card], options: EquityOptions,
        isCancelled: @escaping () -> Bool
    ) throws -> EquityResult {
        if isCancelled() { throw CancellationError() }
        guard !opponents.isEmpty else { throw EquityError.noOpponents }
        guard [0, 3, 4, 5].contains(board.count) else { throw EquityError.invalidBoard }
        let known = hero.cards + board + dead
        guard Set(known).count == known.count else { throw EquityError.duplicateCards }

        let knownMask = CardSet(known).mask
        var ranges: [[WeightedCombo]] = []
        for (i, r) in opponents.enumerated() {
            let combos = r.combos(excluding: CardSet(mask: knownMask))
            guard !combos.isEmpty else { throw EquityError.emptyRange(opponent: i) }
            ranges.append(combos)
        }
        let setup = Setup(
            heroMask: hero.mask,
            boardMask: CardSet(board).mask,
            knownMask: knownMask,
            missing: 5 - board.count,
            ranges: ranges
        )

        let assignments = ranges.reduce(1.0) { $0 * Double($1.count) }
        let liveCards = 52 - known.count - 2 * opponents.count
        let runouts = binomial(liveCards, setup.missing)
        if assignments * runouts <= Double(options.maxExactTrials) {
            if let result = try exact(setup, parallel: options.parallel, isCancelled: isCancelled) { return result }
        }
        return try monteCarlo(setup, options: options, isCancelled: isCancelled)
    }

    /// Convenience for known hands: "AsAh" vs ["KsKh"].
    public static func equity(hero: HoleCards, board: [Card], villains: [HoleCards], options: EquityOptions = .default) throws -> EquityResult {
        try equity(hero: hero, board: board, opponents: villains.map { HandRange(hands: [$0]) }, options: options)
    }

    // MARK: - Internals

    struct Setup {
        let heroMask: UInt64
        let boardMask: UInt64
        let knownMask: UInt64
        let missing: Int
        let ranges: [[WeightedCombo]]
    }

    struct Tally {
        var weight = 0.0
        var share = 0.0
        var shareSquared = 0.0
        var wins = 0.0
        var ties = 0.0
        var trials = 0

        mutating func add(_ other: Tally) {
            weight += other.weight; share += other.share; shareSquared += other.shareSquared
            wins += other.wins; ties += other.ties; trials += other.trials
        }

        @inline(__always)
        mutating func record(heroValue: UInt32, best: UInt32, tiedOpponents: Int, weight w: Double) {
            weight += w
            trials += 1
            if heroValue > best {
                share += w; shareSquared += w; wins += w
            } else if heroValue == best {
                let s = 1.0 / Double(tiedOpponents + 1)
                share += s * w; shareSquared += s * s * w; ties += w
            }
        }
    }

    @inline(__always)
    static func showdown(_ board: UInt64, hero: UInt64, opponents: UnsafeBufferPointer<UInt64>, weight: Double, into tally: inout Tally) {
        let heroValue = HandEvaluator.evaluate(mask: board | hero)
        var best: UInt32 = 0
        var tied = 0
        for opp in opponents {
            let v = HandEvaluator.evaluate(mask: board | opp)
            if v > best { best = v; tied = 1 } else if v == best { tied += 1 }
        }
        tally.record(heroValue: heroValue, best: best, tiedOpponents: tied, weight: weight)
    }

    static func exact(_ setup: Setup, parallel: Bool, isCancelled: @escaping () -> Bool) throws -> EquityResult? {
        // Every non-conflicting combination of opponent hands, with its joint weight.
        var assignments: [(masks: [UInt64], weight: Double)] = []
        func assign(_ i: Int, _ used: UInt64, _ masks: [UInt64], _ weight: Double) throws {
            if isCancelled() { throw CancellationError() }
            if i == setup.ranges.count { assignments.append((masks, weight)); return }
            for c in setup.ranges[i] where c.hand.mask & used == 0 {
                try assign(i + 1, used | c.hand.mask, masks + [c.hand.mask], weight * c.weight)
            }
        }
        try assign(0, setup.knownMask, [], 1)
        guard !assignments.isEmpty else { return nil }

        let work: (Int) -> Tally = { index in
            if isCancelled() { return Tally() }
            let (masks, weight) = assignments[index]
            let used = masks.reduce(setup.knownMask, |)
            var deck: [UInt64] = []
            for i in 0..<52 where used & (1 << UInt64(i)) == 0 { deck.append(1 << UInt64(i)) }
            var tally = Tally()
            masks.withUnsafeBufferPointer { opps in
                enumerateBoards(deck: deck, missing: setup.missing, base: setup.boardMask) { board in
                    if isCancelled() { return false }
                    showdown(board, hero: setup.heroMask, opponents: opps, weight: weight, into: &tally)
                    return true
                }
            }
            return tally
        }

        var total = Tally()
        if parallel && assignments.count > 1 {
            total = parallelSum(count: assignments.count, work)
        } else if parallel && setup.missing >= 4 {
            // A single matchup (e.g. AA vs KK preflop): split the runouts by their first card.
            let (masks, weight) = assignments[0]
            let used = masks.reduce(setup.knownMask, |)
            var deck: [UInt64] = []
            for i in 0..<52 where used & (1 << UInt64(i)) == 0 { deck.append(1 << UInt64(i)) }
            total = parallelSum(count: deck.count) { first in
                var tally = Tally()
                let rest = Array(deck[(first + 1)...])
                masks.withUnsafeBufferPointer { opps in
                    enumerateBoards(deck: rest, missing: setup.missing - 1, base: setup.boardMask | deck[first]) { board in
                        if isCancelled() { return false }
                        showdown(board, hero: setup.heroMask, opponents: opps, weight: weight, into: &tally)
                        return true
                    }
                }
                return tally
            }
        } else {
            for i in 0..<assignments.count {
                if isCancelled() { throw CancellationError() }
                total.add(work(i))
            }
        }
        if isCancelled() { throw CancellationError() }
        guard total.weight > 0 else { return nil }
        return EquityResult(
            equity: total.share / total.weight,
            win: total.wins / total.weight,
            tie: total.ties / total.weight,
            trials: total.trials,
            isExact: true,
            standardError: 0
        )
    }

    @inline(__always)
    static func enumerateBoards(deck: [UInt64], missing: Int, base: UInt64, _ body: (UInt64) -> Bool) {
        let n = deck.count
        deck.withUnsafeBufferPointer { d in
            switch missing {
            case 0:
                _ = body(base)
            case 1:
                for a in 0..<n { if !body(base | d[a]) { return } }
            case 2:
                for a in 0..<n { let m1 = base | d[a]
                    for b in (a + 1)..<n { if !body(m1 | d[b]) { return } } }
            case 3:
                for a in 0..<n { let m1 = base | d[a]
                    for b in (a + 1)..<n { let m2 = m1 | d[b]
                        for c in (b + 1)..<n { if !body(m2 | d[c]) { return } } } }
            case 4:
                for a in 0..<n { let m1 = base | d[a]
                    for b in (a + 1)..<n { let m2 = m1 | d[b]
                        for c in (b + 1)..<n { let m3 = m2 | d[c]
                            for e in (c + 1)..<n { if !body(m3 | d[e]) { return } } } } }
            default:
                for a in 0..<n { let m1 = base | d[a]
                    for b in (a + 1)..<n { let m2 = m1 | d[b]
                        for c in (b + 1)..<n { let m3 = m2 | d[c]
                            for e in (c + 1)..<n { let m4 = m3 | d[e]
                                for f in (e + 1)..<n { if !body(m4 | d[f]) { return } } } } } }
            }
        }
    }

    static func monteCarlo(_ setup: Setup, options: EquityOptions, isCancelled: @escaping () -> Bool) throws -> EquityResult {
        let chunks = 8
        let perChunk = max(1, options.iterations / chunks)
        let samplers = setup.ranges.map(Sampler.init)

        let work: (Int) -> Tally = { chunk in
            var rng = Xoshiro256(seed: options.seed &+ UInt64(chunk) &* 0x9E37_79B9)
            var tally = Tally()
            var opps = [UInt64](repeating: 0, count: samplers.count)
            for _ in 0..<perChunk {
                if isCancelled() { break }
                var used: UInt64 = 0
                var ok = false
                for _ in 0..<1000 {
                    used = setup.knownMask
                    ok = true
                    for (i, s) in samplers.enumerated() {
                        let m = s.sample(&rng)
                        if m & used != 0 { ok = false; break }
                        opps[i] = m
                        used |= m
                    }
                    if ok { break }
                }
                guard ok else { continue }
                var board = setup.boardMask
                var need = setup.missing
                while need > 0 {
                    let card: UInt64 = 1 << UInt64(rng.below(52))
                    if card & used == 0 { used |= card; board |= card; need -= 1 }
                }
                opps.withUnsafeBufferPointer { showdown(board, hero: setup.heroMask, opponents: $0, weight: 1, into: &tally) }
            }
            return tally
        }

        let total = options.parallel ? parallelSum(count: chunks, work) : (0..<chunks).reduce(into: Tally()) { $0.add(work($1)) }
        if isCancelled() { throw CancellationError() }
        guard total.weight > 0 else { throw EquityError.emptyRange(opponent: 0) }
        let mean = total.share / total.weight
        let variance = max(0, total.shareSquared / total.weight - mean * mean)
        return EquityResult(
            equity: mean,
            win: total.wins / total.weight,
            tie: total.ties / total.weight,
            trials: total.trials,
            isExact: false,
            standardError: (variance / total.weight).squareRoot()
        )
    }

    /// Weighted sampling of a combo mask via cumulative weights and binary search.
    struct Sampler {
        let masks: [UInt64]
        let cumulative: [Double]

        init(_ combos: [WeightedCombo]) {
            masks = combos.map(\.hand.mask)
            var running = 0.0
            cumulative = combos.map { running += $0.weight; return running }
        }

        @inline(__always)
        func sample(_ rng: inout Xoshiro256) -> UInt64 {
            let target = rng.unit() * cumulative[cumulative.count - 1]
            var lo = 0, hi = cumulative.count - 1
            while lo < hi {
                let mid = (lo + hi) / 2
                if cumulative[mid] > target { hi = mid } else { lo = mid + 1 }
            }
            return masks[lo]
        }
    }

    static func parallelSum(count: Int, _ work: (Int) -> Tally) -> Tally {
        var partials = [Tally](repeating: Tally(), count: count)
        partials.withUnsafeMutableBufferPointer { buffer in
            let base = buffer.baseAddress!
            DispatchQueue.concurrentPerform(iterations: count) { i in base[i] = work(i) }
        }
        return partials.reduce(into: Tally()) { $0.add($1) }
    }

    static func binomial(_ n: Int, _ k: Int) -> Double {
        guard k >= 0, k <= n else { return 0 }
        var r = 1.0
        for i in 0..<k { r = r * Double(n - i) / Double(i + 1) }
        return r
    }
}

extension EquityCalculator {
    /// Runs `work` for 0..<count concurrently and returns the results in order.
    static func parallelCounts<T>(count: Int, _ work: (Int) -> T) -> [T] {
        var results = [T?](repeating: nil, count: count)
        results.withUnsafeMutableBufferPointer { buffer in
            let base = buffer.baseAddress!
            DispatchQueue.concurrentPerform(iterations: count) { i in base[i] = work(i) }
        }
        return results.map { $0! }
    }
}
