import Foundation

@main
struct ChallengePackRegression {
    static func main() {
        urlEncoding()
        futureCards()
        compactBounds()
        toughestSpots()
        allInCall()
        print("Challenge pack regressions passed: 3-hand encoding, future-card exclusion, compact URL bounds, toughest spots")
    }

    static func query(_ url: URL) -> [String: String] {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!
        precondition(Set(items.map(\.name)).count == items.count, "No repeated keys")
        return Dictionary(uniqueKeysWithValues: items.map { ($0.name, $0.value!) })
    }

    static func hand(_ street: Street, pot: Double = 24) -> SavedHand {
        var table = TableState()
        table.street = street
        table.board = [("Q", "h"), ("8", "c"), ("2", "s"), ("K", "d"), ("J", "h")].map { PlayingCard(rank: $0.0, suit: $0.1) }
        if street == .preflop { table.toCall = 2; table.heroCommitted = 0 }
        table.pot = pot
        return SavedHand(table: table)
    }

    static func urlEncoding() {
        var preflop = hand(.preflop, pot: 3)
        preflop.table.players[0].name = "Private Pat"
        preflop.table.players[0].note = "secret read"
        preflop.tags = ["My tag"]
        var flop = hand(.flop)
        flop.actualAction = .allIn
        flop.actualAmount = 200
        var turn = hand(.turn, pot: 33.5)
        turn.table.currency = "EUR"
        turn.table.smallBlind = 0.5
        turn.table.bigBlind = 1
        turn.actualAction = .fold
        turn.actualAmount = 9

        let url = ChallengePack.url(for: [preflop, flop, turn])!
        precondition(url.absoluteString.hasPrefix("https://river.mynk322.in/?pack=1&"))
        let q = query(url)
        precondition(q["pack"] == "1")
        precondition(q["h1"] == "AsQs" && q["t1"] == "preflop" && q["p1"] == "3" && q["c1"] == "2" && q["s1"] == "200" && q["n1"] == "6" && q["d1"] == "3")
        precondition(q["b1"] == nil && q["a1"] == nil && q["m1"] == nil && q["in1"] == "0")
        precondition(q["t2"] == "flop" && q["b2"] == "Qh8c2s" && q["a2"] == "raise" && q["m2"] == "200")
        precondition(q["sb2"] == nil && q["bb2"] == nil && q["cur2"] == nil, "Defaults are omitted")
        precondition(q["t3"] == "turn" && q["p3"] == "33.5" && q["cur3"] == "EUR" && q["sb3"] == "0.5" && q["bb3"] == "1")
        precondition(q["a3"] == "fold" && q["m3"] == nil)
        let text = url.absoluteString
        precondition(!text.contains("Private") && !text.contains("secret") && !text.contains("tag") && !text.contains(flop.id.uuidString))

        let one = query(ChallengePack.url(for: [flop])!)
        precondition(one["h1"] != nil && one["h2"] == nil)
        precondition(ChallengePack.url(for: []) == nil)
        precondition(ChallengePack.url(for: [flop, flop, flop, flop]) == nil)
        var incomplete = flop
        incomplete.table.hero[0] = nil
        precondition(!incomplete.canChallenge && ChallengePack.url(for: [flop, incomplete]) == nil)
    }

    static func futureCards() {
        let visible: [Street: String] = [.preflop: "", .flop: "Qh8c2s", .turn: "Qh8c2sKd", .river: "Qh8c2sKdJh"]
        for street in Street.allCases {
            let url = ChallengePack.url(for: [hand(street), hand(street), hand(street)])!
            let q = query(url)
            for index in 1...3 { precondition((q["b\(index)"] ?? "") == visible[street]) }
            for future in ["Qh", "8c", "2s", "Kd", "Jh"] where !visible[street]!.contains(future) {
                precondition(!url.absoluteString.contains(future), "\(future) leaked on \(street.title)")
            }
        }
    }

    static func compactBounds() {
        var worst = hand(.river, pot: 999_999_999.9999)
        worst.table.toCall = 999_999_999.9999
        worst.table.heroStack = 999_999_999.9999
        worst.table.heroCommitted = 999_999_999.9999
        worst.table.smallBlind = 1_000_000.5
        worst.table.bigBlind = 2_000_000.5
        worst.table.currency = "INR"
        worst.table.setPlayerCount(10)
        worst.table.players = worst.table.players.map { var p = $0; p.note = String(repeating: "n", count: 5_000); return p }
        worst.actualAction = .raise
        worst.actualAmount = 999_999_999.9999
        let longest = ChallengePack.url(for: [worst, worst, worst])!.absoluteString
        precondition(longest.count < 600, "Worst case is \(longest.count) characters")

        let typical = ChallengePack.url(for: [hand(.flop), hand(.turn), hand(.river)])!.absoluteString
        precondition(typical.count < 250, "Typical pack is \(typical.count) characters")
    }

    static func allInCall() {
        var short = hand(.flop, pot: 100)
        short.table.toCall = 50
        short.table.heroStack = 40
        short.table.heroCommitted = 10
        short.actualAction = .allIn
        for (entered, shared) in [(40.0, "40"), (50.0, "40"), (33.0, "33")] {
            short.actualAmount = entered
            let q = query(ChallengePack.url(for: [short])!)
            precondition(q["a1"] == "call" && q["m1"] == shared, "A covering bet makes an all-in a call")
            let spot = query(short.challengeURL!)
            precondition(spot["actual"] == "call" && spot["actualAmt"] == "\(shared).0")
        }
        short.table.toCall = 40
        precondition(query(ChallengePack.url(for: [short])!)["a1"] == "call")
        short.table.heroStack = 200
        short.actualAmount = 210
        let q = query(ChallengePack.url(for: [short])!)
        precondition(q["a1"] == "raise" && q["m1"] == "210")
    }

    static func toughestSpots() {
        var mistake = hand(.flop, pot: 20)
        mistake.advice = HandAdvice(action: .fold, amount: 0, reason: "")
        mistake.actualAction = .call
        var tagged = hand(.turn, pot: 16)
        tagged.tags = ["mistake"]
        let big = hand(.river, pot: 300)
        let small = hand(.flop, pot: 30)
        var unopened = hand(.flop, pot: 900)
        unopened.table.toCall = 0
        var broken = hand(.flop, pot: 5_000)
        broken.table.hero[0] = nil

        precondition(ChallengePack.toughest([small, unopened, broken, big, tagged, mistake]).map(\.id) == [mistake.id, tagged.id, big.id])
        precondition(ChallengePack.toughest([unopened, small]).map(\.id) == [small.id, unopened.id])
        var duplicate = big
        duplicate.id = UUID()
        precondition(ChallengePack.toughest([big, duplicate, small]).count == 2, "The same spot is shared once")
        duplicate.table.hero.swapAt(0, 1)
        duplicate.table.board.swapAt(0, 2)
        precondition(ChallengePack.toughest([big, duplicate]).count == 1, "Hole and flop card order do not make a new spot")
        duplicate.table.board.swapAt(3, 4)
        precondition(ChallengePack.toughest([big, duplicate]).count == 2, "Turn and river order matter")
        precondition(ChallengePack.toughest([broken]).isEmpty && ChallengePack.toughest([]).isEmpty)
    }
}
