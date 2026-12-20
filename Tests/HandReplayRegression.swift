import Foundation
import PokerEngine

@main
struct HandReplayRegression {
    static func main() async throws {
        var flop = TableState()
        flop.players = [TablePlayer(name: "Private opponent name", streetAction: "bet", committed: 8)]
        flop.heroStack = 180
        var river = flop
        river.setStreet(.river)
        river.board[3] = PlayingCard(rank: "K", suit: "d")
        river.board[4] = PlayingCard(rank: "J", suit: "h")
        river.pot = 80
        river.heroStack = 120
        river.toCall = 20
        var read = river
        let shareStyles: [(PlayerStyle, String)] = [(.nit, "Tight"), (.tag, "Regular"), (.lag, "Aggressive"),
                                                    (.callingStation, "Recreational"), (.maniac, "Unknown")]
        for (style, wireStyle) in shareStyles {
            read.players[0].style = style
            read.players[0].note = "Never shared"
            let url = SavedHand(table: read).replayURL!
            let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!.first { $0.name == "opponents" }!.value!
            let opponents = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as! [[String: Any]]
            precondition(opponents[0]["style"] as? String == wireStyle && opponents[0]["note"] == nil)
        }

        let spots = ReplaySpot.timeline(for: SavedHand(table: river, earlierStreets: [flop]))
        precondition(spots.map(\.id) == Street.allCases)
        precondition(spots.map(\.isEstimated) == [true, false, true, false])
        precondition(spots.map { $0.table.pot } == [80, 24, 80, 80])
        precondition(spots.map { $0.table.heroStack } == [120, 180, 120, 120])
        precondition(spots.map { $0.table.toCall } == [0, 8, 0, 20])
        precondition(spots[0].table.players[0].committed == nil && spots[0].table.players[0].streetAction == nil)
        precondition(ReplaySpot.timeline(for: SavedHand(table: flop)).map(\.id) == [.preflop, .flop])
        var corrected = river
        corrected.board[0] = PlayingCard(rank: "9", suit: "s")
        precondition(ReplaySpot.timeline(for: SavedHand(table: corrected, earlierStreets: [flop]))[1].isEstimated)
        var folded = river
        folded.players[0].isInHand = false
        precondition(ReplaySpot.timeline(for: SavedHand(table: folded)).last?.shareURL == nil, "Do not share a link the spot explorer will reject")
        var noPotFlop = flop
        noPotFlop.pot = 0
        var fundedTurn = river
        fundedTurn.setStreet(.turn)
        let fallbackTimeline = ReplaySpot.timeline(for: SavedHand(table: fundedTurn, earlierStreets: [noPotFlop]))
        let fallbackFlop = fallbackTimeline[1]
        precondition(fallbackFlop.isEstimated && fallbackFlop.table.pot == fundedTurn.pot &&
                     fallbackFlop.table.engineState != nil, "A zero-pot historical flop must use playable estimated context")
        precondition(fallbackFlop.table.toCall == 0 && fallbackFlop.table.board[3] == nil)
        var fallbackResults: [Street: ReplayAnalysis] = [:]
        for spot in fallbackTimeline.dropFirst() {
            fallbackResults[spot.id] = try await ReplayAnalysis.evaluate(spot.table,
                                                                        options: EquityOptions(maxExactTrials: 0, iterations: 500))
        }
        precondition(ReplaySwing.timeline(fallbackResults)[.turn] != nil, "Fallback analysis must restore the flop-to-turn swing")

        let expectedBoards = ["", "Qh8c2s", "Qh8c2sKd", "Qh8c2sKdJh"]
        var results: [Street: ReplayAnalysis] = [:]
        for (spot, expectedBoard) in zip(spots, expectedBoards) {
            let game = spot.table.engineState!
            precondition(spot.table.board.compactMap { $0?.id }.joined() == expectedBoard)
            precondition(game.board.map(\.description).joined() == expectedBoard, "What-if must receive only cards visible on the selected street")
            let url = spot.shareURL!
            let params = Dictionary(uniqueKeysWithValues: URLComponents(url: url, resolvingAgainstBaseURL: false)!
                .queryItems!.map { ($0.name, $0.value ?? "") })
            precondition(url.absoluteString.hasPrefix("https://river.mynk322.in/?"))
            precondition(url.query?.hasPrefix("spot=1&") == true)
            precondition(params["street"] == spot.id.title.lowercased() && params["board"] == expectedBoard,
                         "Share Spot must serialize the exact street without future cards")
            precondition(params["pot"] == String(game.pot) && params["call"] == String(game.toCall))
            precondition(!url.absoluteString.contains("Private"))
            let options = EquityOptions(maxExactTrials: 0, iterations: 500)
            let analysis = try await ReplayAnalysis.evaluate(spot.table, options: options)!
            let advice = try await Advisor.recommendAsync(game, options: options)
            precondition(analysis.equity == advice.equity.equity && analysis.advice.action.rawValue == advice.action.rawValue)
            precondition(analysis.continueEV == (advice.callEV ?? advice.equity.equity * game.pot))
            results[spot.id] = analysis
        }
        precondition(ReplaySwing.timeline(results).count == 3)
        results[.turn] = nil
        precondition(ReplaySwing.timeline(results).keys.sorted { $0.rawValue < $1.rawValue } == [.flop])

        let swings = [
            Street.flop: ReplaySwing(equity: 0.10, ev: 20),
            .turn: ReplaySwing(equity: -0.25, ev: -5),
            .river: ReplaySwing(equity: 0.25, ev: 3)
        ]
        precondition(ReplaySwing.biggest(in: swings, by: \.equity) == .turn, "Select the largest absolute move and break ties in street order")
        precondition(ReplaySwing.biggest(in: swings, by: \.ev) == .flop)
        precondition(ReplaySwing.biggest(in: [.flop: ReplaySwing(equity: 0, ev: 0)], by: \.equity) == nil)
        print("Hand replay regressions passed: recorded/estimated context, exact board and spot URL, PokerEngine advice and EV, and adjacent swing highlights")
    }
}
