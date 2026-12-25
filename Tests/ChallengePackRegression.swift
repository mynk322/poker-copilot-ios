import Foundation

@main
struct ChallengePackRegression {
    static func main() {
        urlEncoding()
        futureCards()
        compactBounds()
        toughestSpots()
        allInCall()
        bustedSeats()
        minimumRaise()
        print("Challenge pack regressions passed: 3-hand encoding, future-card exclusion, compact URL bounds, toughest spots")
    }

    static func query(_ url: URL) -> [String: String] {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!
        precondition(Set(items.map(\.name)).count == items.count, "No repeated keys")
        return Dictionary(uniqueKeysWithValues: items.map { ($0.name, $0.value!) })
    }

    static func spots(_ url: URL) -> [[String: String]] {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!
        precondition(items.map(\.name) == ["pack", "s", "s", "s"] && items[0].value == "1")
        return items.dropFirst().map { query(URL(string: "https://river.mynk322.in/?\($0.value!)")!) }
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
        precondition(url.absoluteString.hasPrefix("https://river.mynk322.in/?pack=1&s="))
        let q = spots(url)
        precondition(q.allSatisfy { $0["spot"] == "1" && $0["challenge"] == "1" })
        precondition(q[0]["hero"] == "AsQs" && q[0]["street"] == "preflop" && q[0]["pot"] == "3.0" && q[0]["call"] == "2.0")
        precondition(q[0]["stack"] == "200.0" && q[0]["players"] == "6" && q[0]["board"] == "" && q[0]["actual"] == nil)
        precondition(q[1]["street"] == "flop" && q[1]["board"] == "Qh8c2s" && q[1]["actual"] == "raise" && q[1]["actualAmt"] == "200.0")
        precondition(q[2]["street"] == "turn" && q[2]["pot"] == "33.5" && q[2]["currency"] == "EUR")
        precondition(q[2]["actual"] == "fold" && q[2]["actualAmt"] == nil)
        let text = url.absoluteString.removingPercentEncoding!.removingPercentEncoding!
        precondition(!text.contains("Private") && !text.contains("secret") && !text.contains("My tag") && !text.contains(flop.id.uuidString))

        precondition(ChallengePack.url(for: []) == nil)
        precondition(ChallengePack.url(for: [flop, turn]) == nil)
        precondition(ChallengePack.url(for: [flop, flop, flop, flop]) == nil)
        var incomplete = flop
        incomplete.table.hero[0] = nil
        precondition(!incomplete.canChallenge && ChallengePack.url(for: [flop, turn, incomplete]) == nil)
    }

    static func futureCards() {
        let visible: [Street: String] = [.preflop: "", .flop: "Qh8c2s", .turn: "Qh8c2sKd", .river: "Qh8c2sKdJh"]
        for street in Street.allCases {
            let url = ChallengePack.url(for: [hand(street), hand(street), hand(street)])!
            for spot in spots(url) {
                precondition(spot["board"] == visible[street])
                for future in ["Qh", "8c", "2s", "Kd", "Jh"] where !visible[street]!.contains(future) {
                    precondition(!spot.values.contains { $0.contains(future) }, "\(future) leaked on \(street.title)")
                }
            }
        }
    }

    static func compactBounds() {
        var worst = hand(.river, pot: 999_999_999.9999)
        worst.table.toCall = 999_999_999.9999
        worst.table.heroStack = 999_999_999.9999
        worst.table.heroCommitted = 999_999_999.9999
        worst.table.currency = "INR"
        worst.table.setPlayerCount(10)
        worst.table.players = worst.table.players.map {
            var p = $0
            p.note = String(repeating: "n", count: 5_000)
            p.preflopAction = "threeBet"
            p.streetAction = "checked"
            p.committed = 999_999_999.9999
            return p
        }
        worst.actualAction = .raise
        worst.actualAmount = 999_999_999.9999
        let longest = ChallengePack.url(for: [worst, worst, worst])!.absoluteString
        precondition(longest.count <= 12_000, "Worst case is \(longest.count) characters")

        let typical = ChallengePack.url(for: [hand(.flop), hand(.turn), hand(.river)])!.absoluteString
        precondition(typical.count < 4_000, "Typical pack is \(typical.count) characters")

        var oversized = worst
        oversized.table.players[0].preflopAction = String(repeating: "x", count: 12_000)
        precondition(ChallengePack.url(for: [oversized, worst, worst]) == nil)
    }

    static func allInCall() {
        var short = hand(.flop, pot: 100)
        short.table.toCall = 50
        short.table.heroStack = 40
        short.table.heroCommitted = 10
        short.actualAction = .allIn
        for (entered, shared) in [(40.0, "40.0"), (50.0, "40.0"), (33.0, "33.0")] {
            short.actualAmount = entered
            for spot in spots(ChallengePack.url(for: [short, short, short])!) {
                precondition(spot["actual"] == "call" && spot["actualAmt"] == shared, "A covering bet makes an all-in a call")
            }
        }
        short.table.toCall = 40
        precondition(query(short.challengeURL!)["actual"] == "call")
        short.table.heroStack = 200
        for entered in [200.0, 210.0] {
            short.actualAmount = entered
            let q = query(short.challengeURL!)
            precondition(q["actual"] == "raise" && q["actualAmt"] == "210.0", "A raising all-in is shared as the street total")
        }
    }

    static func bustedSeats() {
        var spot = hand(.preflop, pot: 3)
        for index in [1, 2] {
            spot.table.players[index].stack = 0
            spot.table.players[index].isInHand = false
        }
        spot.table.players[3].style = .nit
        let q = query(spot.challengeURL!)
        precondition(q["players"] == "4" && q["dealer"] == "2", "Busted seats take no position")
        let opponents = try! JSONSerialization.jsonObject(with: Data(q["opponents"]!.utf8)) as! [[String: Any]]
        precondition(opponents.map { $0["style"] as! String } == ["Unknown", "Tight", "Unknown"])
    }

    static func minimumRaise() {
        var spot = hand(.flop, pot: 250)
        spot.table.toCall = 150
        spot.table.heroStack = 500
        spot.table.players[0].streetAction = "bet"
        spot.table.players[0].committed = 100
        spot.table.players[1].stack = 0
        spot.table.players[1].committed = 150
        precondition(query(spot.challengeURL!)["minRaise"] == "250.0", "A short all-in does not reopen with a bigger minimum")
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
