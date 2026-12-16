import XCTest
@testable import PokerEngine

final class AdvisorTests: XCTestCase {
    private let tag = PlayerProfile(style: .tightAggressive)
    private let rock = PlayerProfile(style: .rock)
    private let station = PlayerProfile(style: .callingStation)

    private func advise(_ hero: String, board: String = "", position: Position = .button, opponents: [Opponent],
                        pot: Double, toCall: Double, committed: Double = 0, stack: Double = 200, aggressor: Bool = false,
                        file: StaticString = #filePath, line: UInt = #line) throws -> Recommendation {
        let state = GameState(
            hero: try XCTUnwrap(HoleCards(hero), file: file, line: line),
            board: try XCTUnwrap(Card.parseList(board), file: file, line: line),
            heroPosition: position, opponents: opponents, pot: pot, toCall: toCall,
            heroCommitted: committed, heroStack: stack, bigBlind: 2, heroIsPreflopAggressor: aggressor
        )
        let r = try Advisor.recommend(state)
        print("[\(hero) | \(board.isEmpty ? "preflop" : board)] \(r.headline) — equity \(Int(r.equity.equity * 100))% — \(r.reasons.joined(separator: " "))")
        return r
    }

    private let blinds = [Opponent(profile: .unknown, position: .smallBlind), Opponent(profile: .unknown, position: .bigBlind)]

    // MARK: Preflop

    func testOpensPremiumAndFoldsTrashUnderTheGun() throws {
        let aa = try advise("AsAh", position: .utg, opponents: blinds, pot: 3, toCall: 2)
        XCTAssertEqual(aa.action, .raise)
        XCTAssertEqual(aa.raiseTo, 5, "2.5 big blinds")
        let trash = try advise("7d2c", position: .utg, opponents: blinds, pot: 3, toCall: 2)
        XCTAssertEqual(trash.action, .fold)
    }

    func testButtonOpensWiderThanUnderTheGun() throws {
        let utg = try advise("KcTd", position: .utg, opponents: blinds, pot: 3, toCall: 2)
        let btn = try advise("KcTd", position: .button, opponents: blinds, pot: 3, toCall: 2)
        XCTAssertEqual(utg.action, .fold)
        XCTAssertEqual(btn.action, .raise)
    }

    func testThreeBetsKingsAgainstARaise() throws {
        let raiser = Opponent(profile: tag, position: .cutoff, preflopAction: .raised)
        let r = try advise("KsKh", position: .button, opponents: [raiser], pot: 9, toCall: 6)
        XCTAssertEqual(r.action, .raise)
        XCTAssertEqual(r.raiseTo, 18, "3x the raise in position")
    }

    func testFoldsWeakAceToARockRaise() throws {
        let raiser = Opponent(profile: rock, position: .utg, preflopAction: .raised)
        let r = try advise("As7d", position: .hijack, opponents: [raiser], pot: 9, toCall: 6)
        XCTAssertEqual(r.action, .fold)
    }

    func testSetMinesSmallPairDeep() throws {
        let raiser = Opponent(profile: tag, position: .utg, preflopAction: .raised)
        let r = try advise("4s4h", position: .cutoff, opponents: [raiser], pot: 9, toCall: 6, stack: 300)
        XCTAssertEqual(r.action, .call)
    }

    func testBigBlindChecksOptionWithWeakHand() throws {
        let limper = Opponent(profile: station, position: .button, preflopAction: .limped)
        let r = try advise("8c3d", position: .bigBlind, opponents: [limper], pot: 5, toCall: 0, committed: 2)
        XCTAssertEqual(r.action, .check)
    }

    func testFourBetsAcesAgainstThreeBet() throws {
        let threeBettor = Opponent(profile: tag, position: .button, preflopAction: .threeBet)
        let r = try advise("AdAc", position: .cutoff, opponents: [threeBettor], pot: 27, toCall: 14, committed: 6, stack: 194)
        XCTAssertTrue([.raise, .allIn].contains(r.action))
    }

    // MARK: Postflop

    func testValueBetsTheNuts() throws {
        let villain = Opponent(profile: station, position: .bigBlind, preflopAction: .called, streetAction: .checked)
        let r = try advise("AhKh", board: "Qh7h2h", opponents: [villain], pot: 12, toCall: 0)
        XCTAssertEqual(r.action, .bet)
        XCTAssertGreaterThan(r.amount, 6)
    }

    func testRaisesTheNutFlushOnTheRiver() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("AhKh", board: "Qh7h2h9c3s", opponents: [villain], pot: 60, toCall: 20, stack: 300)
        XCTAssertTrue([.raise, .allIn].contains(r.action))
    }

    func testFoldsAirToBigRiverBetFromRock() throws {
        let villain = Opponent(profile: rock, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("6c5c", board: "AsKd9h2s Jd", opponents: [villain], pot: 80, toCall: 60)
        XCTAssertEqual(r.action, .fold)
    }

    func testCallsFlushDrawWithGoodPrice() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("Jh9h", board: "Ah7h2c", opponents: [villain], pot: 16, toCall: 4)
        XCTAssertEqual(r.action, .call)
        XCTAssertEqual(r.hand.outs.count, 9)
        XCTAssertTrue(r.hand.flushDraw)
    }

    func testChecksWeakHandMultiway() throws {
        let villains = [
            Opponent(profile: tag, position: .smallBlind, preflopAction: .called, streetAction: .checked),
            Opponent(profile: station, position: .bigBlind, preflopAction: .called, streetAction: .checked),
        ]
        let r = try advise("8d7d", board: "KsQc3h", opponents: villains, pot: 18, toCall: 0)
        XCTAssertEqual(r.action, .check)
    }

    func testContinuationBetsDryBoardAsAggressor() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .checked)
        let r = try advise("AcQd", board: "Ks7d2c", opponents: [villain], pot: 13, toCall: 0, aggressor: true)
        XCTAssertEqual(r.action, .bet)
        XCTAssertEqual(r.potFraction ?? 0, 0.33, accuracy: 0.1)
    }

    func testShortStackCommitsAllIn() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("QsQd", board: "Qh8c3d", opponents: [villain], pot: 40, toCall: 15, stack: 30)
        XCTAssertEqual(r.action, .allIn)
        XCTAssertEqual(r.amount, 30)
    }

    func testCallingAllInForLessThanTheBet() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("AhAd", board: "Kc8c3d", opponents: [villain], pot: 200, toCall: 150, stack: 50)
        XCTAssertEqual(r.action, .allIn)
        XCTAssertEqual(r.amount, 50)
        XCTAssertEqual(r.requiredEquity ?? 0, 50.0 / 150.0, accuracy: 1e-9, "the unmatched 100 goes back to the bettor")
        XCTAssertEqual(r.callEV ?? 0, r.equity.equity * 150 - 50, accuracy: 1e-9)
    }

    // MARK: Legal actions and stacks

    func testNoPreflopCheckOutsideTheBigBlind() throws {
        let utg = try advise("7d2c", position: .utg, opponents: blinds, pot: 0, toCall: 0)
        XCTAssertEqual(utg.action, .fold, "UTG owes the big blind")
        let sb = try advise("Ah5h", position: .smallBlind, opponents: [Opponent(position: .bigBlind)], pot: 3, toCall: 0)
        XCTAssertNotEqual(sb.action, .check)
        XCTAssertEqual(sb.requiredEquity ?? 0, 1.0 / 4.0, accuracy: 1e-9, "the small blind owes 1 more")
        let bb = try advise("8c3d", position: .bigBlind, opponents: [Opponent(position: .button, preflopAction: .limped)], pot: 5, toCall: 0)
        XCTAssertEqual(bb.action, .check, "the big blind may check its option")
    }

    func testPostedSmallBlindIsCredited() {
        let state = GameState(hero: HoleCards("AsAh")!, heroPosition: .smallBlind, opponents: [Opponent(position: .bigBlind, committed: 2)],
                              pot: 3, toCall: 0, heroStack: 99, bigBlind: 2)
        XCTAssertEqual(state.normalized.toCall, 1)
        XCTAssertEqual(state.currentBet, 2)
    }

    func testLiveBigBlindStillOwedAfterAShortPost() {
        let shortUTG = Opponent(position: .utg, preflopAction: .limped, stack: 0, committed: 1.5)
        let state = GameState(hero: HoleCards("7d2c")!, heroPosition: .smallBlind, opponents: [shortUTG, Opponent(position: .bigBlind)],
                              pot: 4.5, toCall: 0, heroStack: 100, bigBlind: 2)
        XCTAssertEqual(state.normalized.toCall, 1, "the small blind still owes the live big blind's 2")
    }

    func testPreflopPotIncludesUnenteredBlinds() throws {
        let r = try advise("AsKd", position: .utg, opponents: blinds, pot: 0, toCall: 0)
        XCTAssertEqual(r.requiredEquity ?? 1, 2.0 / 5.0, accuracy: 1e-9, "a 2 call into the 3 chips of blinds")
    }

    func testUnenteredBettorDoesNotInflateThePot() {
        let bettor = Opponent(streetAction: .bet), raiser = Opponent(streetAction: .raised, committed: 30)
        let state = GameState(hero: HoleCards("AsAh")!, board: Card.parseList("Kd8c3h")!, heroPosition: .button,
                              opponents: [bettor, raiser], pot: 50, toCall: 30, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.normalized.pot, 50, "the bettor's 10 was entered in the pot, not a matched 30")
    }

    func testShortAllInBigBlindStillCostsAFullBlindToPlay() {
        let shortBB = Opponent(position: .bigBlind, stack: 0, committed: 0.5)
        let state = GameState(hero: HoleCards("7d2c")!, heroPosition: .button,
                              opponents: [shortBB, Opponent(position: .smallBlind), Opponent(position: .cutoff, preflopAction: .limped)],
                              pot: 3.5, toCall: 0, heroStack: 100, bigBlind: 2)
        XCTAssertEqual(state.normalized.toCall, 2, "funded players still face the full big blind")
    }

    func testRaiseAgainstAShortStackIsStillAFullRaise() throws {
        let villain = Opponent(profile: tag, streetAction: .bet, stack: 10)
        let state = GameState(hero: HoleCards("8s8h")!, board: Card.parseList("8d5c2h")!, heroPosition: .button,
                              opponents: [villain], pot: 100, toCall: 40, heroStack: 400, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 80, "a raise must be at least a full raise unless the hero is all-in")
        let r = try Advisor.recommend(state)
        XCTAssertEqual(r.raiseTo ?? r.amount, 80)
        XCTAssertTrue(r.reasons.contains { $0.contains("all-in") })
    }

    func testAmountsKeepTheirCents() {
        XCTAssertEqual(Advisor.format(0.85), "0.85")
        XCTAssertEqual(Advisor.format(2.5), "2.5")
        XCTAssertEqual(Advisor.format(12), "12")
    }

    func testRaiseLevelComesFromTheRaiseFaced() {
        // Hero bet 20 and was raised to 30 by a player with chips behind, so the last raise was 10.
        let villain = Opponent(position: .bigBlind, streetAction: .raised, stack: 10, committed: 30)
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c8hQsJs")!, heroPosition: .button,
            opponents: [villain], pot: 50, toCall: 10, heroCommitted: 20, heroStack: 200, bigBlind: 2, tableSize: 2)
        XCTAssertEqual(state.minimumRaiseTo, 40)
        XCTAssertEqual(state.maximumRaiseTo, 40)
        let unentered = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c8hQsJs")!, heroPosition: .button,
            opponents: [Opponent(position: .bigBlind, streetAction: .raised, stack: 10)],
            pot: 50, toCall: 10, heroCommitted: 20, heroStack: 200, bigBlind: 2, tableSize: 2)
        XCTAssertEqual(unentered.minimumRaiseTo, 40, "a lone raiser's raise was over the hero's bet")
        XCTAssertEqual(unentered.maximumRaiseTo, 40)

        // A short all-in between the bet and the raise still leaves a raise of at least the last full raise.
        let shortJam = Opponent(streetAction: .raised, stack: 0, committed: 14)
        let raiser = Opponent(streetAction: .raised, committed: 30)
        let multiway = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [shortJam, raiser], pot: 80, toCall: 20, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(multiway.minimumRaiseTo, 46)

        // A caller at the top level made no raise, so the bet before the short all-in sets the size.
        let caller = Opponent(streetAction: .called, committed: 14)
        let called = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [shortJam, caller], pot: 60, toCall: 4, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(called.minimumRaiseTo, 24)
    }

    func testUnenteredRaiseBeforeAShortAllInKeepsAFullRaise() {
        // Hero bet 10, a raise to 30 had no amount entered, a caller put in 30 and a short all-in made it 32.
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .raised), Opponent(streetAction: .called, committed: 30),
                        Opponent(streetAction: .raised, stack: 0, committed: 32)],
            pot: 120, toCall: 22, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 52, "the last full raise was 20")
    }

    func testRaiseLevelSurvivesCentRounding() {
        // 0.2 + 0.1 is 0.30000000000000004: the raise to 0.3 and the call of it are still the current bet.
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .raised, committed: 0.3), Opponent(streetAction: .called, committed: 0.3)],
            pot: 1.2, toCall: 0.1, heroCommitted: 0.2, heroStack: 20, bigBlind: 0.1)
        XCTAssertEqual(state.minimumRaiseTo, 0.4, accuracy: 1e-9, "the last raise was 0.1")
    }

    func testPreflopReraiseCountsTheBigBlindStep() {
        // Hero opened to 6 over the 2 blind, an all-in re-raised to 10 and a caller matched: the last raise was 4.
        let state = GameState(hero: HoleCards("AsKd")!, heroPosition: .utg,
            opponents: [Opponent(position: .button, preflopAction: .threeBet, stack: 0, committed: 10),
                        Opponent(position: .cutoff, preflopAction: .called, committed: 10)],
            pot: 29, toCall: 4, heroCommitted: 6, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 14)
    }

    func testShortCallDoesNotSplitTheOpeningRaise() {
        // At 1/2 the big blind posted 1 all-in, the open was to 6 and a short call for 5 came after it.
        let state = GameState(hero: HoleCards("AsAh")!, heroPosition: .button,
            opponents: [Opponent(position: .bigBlind, stack: 0, committed: 1),
                        Opponent(position: .utg, preflopAction: .raised, stack: 3, committed: 6),
                        Opponent(position: .cutoff, preflopAction: .called, stack: 0, committed: 5)],
            pot: 12, toCall: 6, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 10, "the open was a raise of 4")
    }

    func testFullAllInCallStaysARaiseLevel() {
        // Hero bet 10, an unentered raise to 30 was called all-in for 30, then a short shove made it 34.
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .raised), Opponent(streetAction: .called, stack: 0, committed: 30),
                        Opponent(streetAction: .raised, stack: 0, committed: 34)],
            pot: 140, toCall: 24, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 54, "the last full raise was 20")
    }

    func testCallingAnAllInDoesNotSayRaise() throws {
        let state = GameState(hero: HoleCards("AsTd")!, board: Card.parseList("Kh8cQdJs")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .bet, stack: 0, committed: 11)], pot: 32, toCall: 11,
            heroStack: 200, bigBlind: 2)
        let r = try Advisor.recommend(state)
        XCTAssertEqual(r.action, .call)
        XCTAssertFalse(r.reasons.contains { $0.contains("raise for value") }, "\(r.reasons)")
        XCTAssertTrue(r.reasons.contains { $0.contains("Nobody left can call a raise") })
    }

    func testShortCallDoesNotSplitTheOpeningBet() {
        // A bet of 10 and an all-in call for 4: the bet is the last full raise.
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .bet, committed: 10), Opponent(streetAction: .called, stack: 0, committed: 4)],
            pot: 34, toCall: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 20)
    }

    func testShortShoveOverARaiseKeepsTheRaiseStep() {
        // Hero bet 20, a funded player raised to 30 and a short shove made it 32: the last full raise was 10.
        let raiser = Opponent(streetAction: .raised, stack: 100, committed: 30)
        let state = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [raiser, Opponent(streetAction: .raised, stack: 0, committed: 32)],
            pot: 100, toCall: 12, heroCommitted: 20, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(state.minimumRaiseTo, 42)

        // A shove that is itself a full raise sets the step.
        let fullShove = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [raiser, Opponent(streetAction: .raised, stack: 0, committed: 60)],
            pot: 128, toCall: 40, heroCommitted: 20, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(fullShove.minimumRaiseTo, 90)

        // Hero bet 10, raised to 20, a full shove to 40 and an all-in call for 30: the shove's 20 is the step.
        let calledShove = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .raised, stack: 100, committed: 20),
                        Opponent(streetAction: .raised, stack: 0, committed: 40),
                        Opponent(streetAction: .called, stack: 0, committed: 30)],
            pot: 110, toCall: 30, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(calledShove.minimumRaiseTo, 60)

        // An unentered all-in to 30 called all-in for 30, then a shove to 40: the call marks the 30 level, so the step is 10.
        let unenteredShove = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .raised, stack: 100, committed: 20), Opponent(streetAction: .raised, stack: 0),
                        Opponent(streetAction: .called, stack: 0, committed: 30),
                        Opponent(streetAction: .raised, stack: 0, committed: 40)],
            pot: 140, toCall: 30, heroCommitted: 10, heroStack: 200, bigBlind: 2)
        XCTAssertEqual(unenteredShove.minimumRaiseTo, 50)

        // An unentered all-in opening bet, a raise to 30, a full shove to 70 and an all-in call for 50: the step is 40.
        let unenteredBet = GameState(hero: HoleCards("AsKd")!, board: Card.parseList("Kc8c2h")!, heroPosition: .button,
            opponents: [Opponent(streetAction: .bet, stack: 0), Opponent(streetAction: .raised, stack: 100, committed: 30),
                        Opponent(streetAction: .raised, stack: 0, committed: 70),
                        Opponent(streetAction: .called, stack: 0, committed: 50)],
            pot: 160, toCall: 70, heroStack: 300, bigBlind: 2)
        XCTAssertEqual(unenteredBet.minimumRaiseTo, 110)
    }

    func testShortAllInLimpDoesNotInflateThePot() {
        // The button limped all-in for 0.5; with no amount entered the 3.50 pot must stand.
        let state = GameState(hero: HoleCards("AsKd")!, heroPosition: .smallBlind,
            opponents: [Opponent(position: .button, preflopAction: .limped, stack: 0),
                        Opponent(position: .bigBlind, stack: 100, committed: 2)],
            pot: 3.5, toCall: 1, heroCommitted: 1, heroStack: 200, bigBlind: 2, tableSize: 3)
        XCTAssertEqual(state.normalized.pot, 3.5)
        XCTAssertEqual(state.normalized.toCall, 1)
    }

    func testShortBlindDoesNotInflateThePot() throws {
        let shortBB = Opponent(position: .bigBlind, stack: 0, committed: 0.4)
        let state = GameState(hero: HoleCards("7d2c")!, heroPosition: .button, opponents: [shortBB],
                              pot: 1.4, toCall: 0.4, heroCommitted: 0, heroStack: 100, bigBlind: 2)
        XCTAssertEqual(state.normalized.pot, 1.4, accuracy: 1e-9)
        XCTAssertEqual(state.normalized.toCall, 0.4, accuracy: 1e-9)
    }

    func testBigBlindRaiseCountsThePostedBlind() throws {
        let limpers = [Opponent(position: .button, preflopAction: .limped), Opponent(position: .cutoff, preflopAction: .limped)]
        let r = try advise("AsAh", position: .bigBlind, opponents: limpers, pot: 7, toCall: 0)
        XCTAssertEqual(r.action, .raise)
        XCTAssertEqual(r.amount, (r.raiseTo ?? 0) - 2)
    }

    func testBetsNeverGoBelowTheMinimum() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .limped, streetAction: .checked)
        let state = GameState(hero: HoleCards("7s7d")!, board: Card.parseList("7hKc2d")!, heroPosition: .button,
                              opponents: [villain], pot: 14, toCall: 0, heroStack: 700, bigBlind: 7)
        let r = try Advisor.recommend(state)
        XCTAssertEqual(r.action, .bet)
        XCTAssertGreaterThanOrEqual(r.amount, 7)
        XCTAssertEqual(r.amount, r.amount.rounded(), "whole chips at a 7 big blind")
        let cents = GameState(hero: HoleCards("7s7d")!, board: Card.parseList("7hKc2d")!, heroPosition: .button,
                              opponents: [villain], pot: 0.2, toCall: 0, heroStack: 10, bigBlind: 0.25)
        let small = try Advisor.recommend(cents)
        XCTAssertGreaterThanOrEqual(small.amount, 0.25 - 1e-9)
    }

    func testMinimumRaiseFollowsTheLastRaise() {
        let a = Opponent(streetAction: .bet, committed: 10), b = Opponent(streetAction: .raised, committed: 30)
        let state = GameState(hero: HoleCards("AsAh")!, board: Card.parseList("Kd8c3h")!, heroPosition: .button,
                              opponents: [a, b], pot: 60, toCall: 30, heroStack: 300, bigBlind: 2)
        XCTAssertEqual(state.currentBet, 30)
        XCTAssertEqual(state.minimumRaiseTo, 50)
        var shortJam = state
        shortJam.opponents.append(Opponent(streetAction: .raised, stack: 0, committed: 35))
        XCTAssertEqual(shortJam.minimumRaiseTo, 55, "a short all-in to 35 does not reopen a smaller raise")
        let preflop = GameState(hero: HoleCards("AsAh")!, heroPosition: .utg, opponents: blinds, pot: 3, toCall: 2, heroStack: 300, bigBlind: 2)
        XCTAssertEqual(preflop.minimumRaiseTo, 4)
    }

    func testOnlyCallsAnAllInOpponent() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet, stack: 0, committed: 20)
        let r = try advise("AhKh", board: "Qh7h2h9c3s", opponents: [villain], pot: 60, toCall: 20, stack: 300)
        XCTAssertEqual(r.action, .call)
        XCTAssertEqual(r.amount, 20)
    }

    func testFoldsADrawThatCannotRaiseAnAllIn() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet, stack: 0, committed: 200)
        let r = try advise("6h5h", board: "Kh8h4c", opponents: [villain], pot: 230, toCall: 200, stack: 1000)
        XCTAssertEqual(r.action, .fold, "a draw facing a big all-in needs pot odds, not fold equity")
    }

    func testNoSetMiningAgainstAnAllIn() throws {
        let jam = Opponent(profile: tag, position: .cutoff, preflopAction: .raised, stack: 0, committed: 8)
        let r = try advise("4c4d", position: .button, opponents: [jam], pot: 11, toCall: 8, stack: 400)
        XCTAssertEqual(r.action, .fold, "an all-in opponent leaves no implied odds")
        let deep = Opponent(profile: tag, position: .cutoff, preflopAction: .raised, committed: 8)
        XCTAssertEqual(try advise("4c4d", position: .button, opponents: [deep], pot: 11, toCall: 8, stack: 400).action, .call)
    }

    func testRoundingGapIsNotRaisable() {
        // 0.1 + (0.45 - 0.1) is 0.44999999999999996 in floating point.
        let villain = Opponent(streetAction: .raised, stack: 0, committed: 0.45)
        let state = GameState(hero: HoleCards("AsAh")!, board: Card.parseList("Kd8c3h")!, heroPosition: .button,
                              opponents: [villain], pot: 1.2, toCall: 0, heroCommitted: 0.1, heroStack: 10, bigBlind: 0.1)
        XCTAssertFalse(state.canRaise)
    }

    func testChecksWhenEveryOpponentIsAllIn() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .raised, stack: 0)
        let r = try advise("AhKh", board: "Qh7h2h", opponents: [villain], pot: 60, toCall: 0, stack: 300)
        XCTAssertEqual(r.action, .check)
    }

    func testRaiseCappedAtTheCoveringStack() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet, stack: 30, committed: 20)
        let r = try advise("AhKh", board: "Qh7h2h9c3s", opponents: [villain], pot: 60, toCall: 20, stack: 500)
        XCTAssertEqual(r.action, .raise)
        XCTAssertEqual(r.raiseTo, 50, "their 20 plus 30 behind")
    }

    func testBetCappedAtTheShortStack() throws {
        let villain = Opponent(profile: station, position: .bigBlind, preflopAction: .called, streetAction: .checked, stack: 10)
        let r = try advise("AhKh", board: "Qh7h2h", opponents: [villain], pot: 100, toCall: 0, stack: 500)
        XCTAssertEqual(r.action, .bet)
        XCTAssertEqual(r.amount, 10)
    }

    func testCommittedChipsImplyTheCall() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet, committed: 40)
        let r = try advise("6c5c", board: "AsKd9h2sJd", opponents: [villain], pot: 80, toCall: 0)
        XCTAssertEqual(r.action, .fold, "a 40 bet is owed even if the call amount was left at 0")
    }

    func testRejectsNegativeOpponentStacks() {
        let state = GameState(hero: HoleCards("AsAh")!, heroPosition: .button, opponents: [Opponent(stack: -1)],
                              pot: 3, toCall: 2, heroStack: 100, bigBlind: 2)
        XCTAssertThrowsError(try Advisor.recommend(state)) { XCTAssertEqual($0 as? AdvisorError, .invalidAmounts) }
    }

    // MARK: Pro audit spots

    private let lag = PlayerProfile(style: .looseAggressive)

    func testCallsAShortJamWithTheRightPrice() throws {
        let jam = Opponent(profile: tag, position: .bigBlind, preflopAction: .threeBet, stack: 0, committed: 24)
        let r = try advise("AhKh", position: .button, opponents: [jam], pot: 30, toCall: 19, committed: 5, stack: 19)
        XCTAssertEqual(r.action, .allIn, "AKs needs 38.8% against a 12 BB jam")
    }

    func testFoldsQueensToA3BetAndCold4Bet() throws {
        let sb = Opponent(profile: tag, position: .smallBlind, preflopAction: .threeBet, committed: 20)
        let bb = Opponent(profile: rock, position: .bigBlind, preflopAction: .threeBet, committed: 45)
        let r = try advise("QsQd", position: .button, opponents: [sb, bb], pot: 70, toCall: 40, committed: 5, stack: 195)
        XCTAssertEqual(r.action, .fold)
    }

    func testCallsAnOpenJamInsteadOfRaising() throws {
        let jam = Opponent(profile: tag, position: .cutoff, preflopAction: .raised, stack: 0, committed: 20)
        let r = try advise("QcQh", position: .button, opponents: [jam], pot: 23, toCall: 20)
        XCTAssertEqual(r.action, .call)
    }

    func testRiverBetsIncludeBluffs() throws {
        let potBet = Opponent(profile: lag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let big = try advise("As5d", board: "Kc9s8d4h2c", opponents: [potBet], pot: 80, toCall: 40)
        XCTAssertGreaterThan(big.equity.equity, 0.1, "an aggressive river bettor is not always value")
        let small = try advise("As5d", board: "Kc9s8d4h2c", opponents: [potBet], pot: 50, toCall: 10)
        XCTAssertEqual(small.action, .call, "a quarter-pot bet needs 16.7%")
    }

    func testBluffsStayWithinTheirShare() throws {
        let board = Card.parseList("Kc9s8d4h2c")!, hero = HoleCards("As5d")!
        let value = try HandRange(parsing: "KK")
        let combined = Advisor.adding(bluffs: .any, share: 0.1, to: value, board: board, hero: hero, dead: [])
        let dead = CardSet(board + hero.cards)
        let total = combined.combos(excluding: dead).reduce(0) { $0 + $1.weight }
        let valueWeight = value.combos(excluding: dead).reduce(0) { $0 + $1.weight }
        XCTAssertEqual((total - valueWeight) / total, 0.1, accuracy: 1e-9)
    }

    func testUncalledOverbetLeavesThePot() throws {
        let overbet = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("AsJd", board: "Jh9d6s4c2h", opponents: [overbet], pot: 140, toCall: 100, stack: 20)
        XCTAssertEqual(r.requiredEquity ?? 0, 0.25, accuracy: 1e-9, "80 of the 100 bet goes back")
    }

    func testOpensPlayableSuitedHands() throws {
        XCTAssertEqual(try advise("9s8s", position: .cutoff, opponents: [Opponent(position: .button)] + blinds, pot: 3, toCall: 2).action, .raise)
        XCTAssertEqual(try advise("JsTs", position: .utg2, opponents: [Opponent(position: .cutoff)] + blinds, pot: 3, toCall: 2).action, .raise)
    }

    func testHeadsUpButtonOpensWide() throws {
        let bb = Opponent(profile: station, position: .bigBlind)
        let r = try advise("Ts8s", position: .button, opponents: [bb], pot: 3, toCall: 1, committed: 1)
        XCTAssertEqual(r.action, .raise)
    }

    func testButtonOpenIsHeadsUpOnlyAtATwoPlayerTable() {
        let open = Opponent(profile: tag, position: .button, preflopAction: .raised)
        func state(_ size: Int?) -> GameState {
            GameState(hero: HoleCards("7s6s")!, heroPosition: .bigBlind, opponents: [open], pot: 8, toCall: 3,
                      heroStack: 200, bigBlind: 2, tableSize: size)
        }
        let sixMax = Advisor.estimatedRange(for: open, state: state(6)).fraction
        XCTAssertEqual(Advisor.estimatedRange(for: open, state: state(nil)).fraction, sixMax, accuracy: 1e-9)
        XCTAssertGreaterThan(Advisor.estimatedRange(for: open, state: state(2)).fraction, sixMax + 0.1)
    }

    func testBigBlindDefendsSuitedConnectorsOnPrice() throws {
        let huOpen = Opponent(profile: tag, position: .button, preflopAction: .raised, committed: 5)
        XCTAssertEqual(try advise("7s6s", position: .bigBlind, opponents: [huOpen], pot: 7, toCall: 3, committed: 2).action, .call)
        let btnOpen = Opponent(profile: tag, position: .button, preflopAction: .raised, committed: 5)
        XCTAssertEqual(try advise("7s6s", position: .bigBlind, opponents: [btnOpen], pot: 8, toCall: 3, committed: 2).action, .call)
    }

    func testDrawOutsCountOnlyCompletions() throws {
        XCTAssertEqual(HandAnalysis(hero: HoleCards("AsJs")!, board: Card.parseList("Ks8s2d")!).outs.count, 9)
        XCTAssertEqual(HandAnalysis(hero: HoleCards("JsTs")!, board: Card.parseList("9s8s2d")!).outs.count, 15)
        let bettor = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let nfd = try advise("AsJs", board: "Ks8s2d", opponents: [bettor], pot: 17, toCall: 7)
        XCTAssertEqual(nfd.action, .call, "a nine-out flush draw calls rather than auto-raising")
    }

    func testRiverValueBetSizesForWorseHands() throws {
        let checker = Opponent(profile: station, position: .bigBlind, preflopAction: .called, streetAction: .checked)
        let r = try advise("AsJd", board: "Jh9d6s4c2h", opponents: [checker], pot: 32, toCall: 0)
        XCTAssertEqual(r.action, .bet)
        XCTAssertLessThanOrEqual(r.amount, 26)
        XCTAssertFalse(r.reasons.joined().contains("draws"), "no draws remain on the river")
        XCTAssertTrue(BoardTexture(board: Card.parseList("Kc9s8d4h2c")!).description.contains("no flush possible"))
    }

    // MARK: Outputs and validation

    func testRecommendationFieldsAreConsistent() throws {
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .bet)
        let r = try advise("Jh9h", board: "Ah7h2c", opponents: [villain], pot: 16, toCall: 4)
        XCTAssertEqual(r.requiredEquity ?? 0, 0.2, accuracy: 1e-9)
        XCTAssertEqual(r.callEV ?? 0, r.equity.equity * 20 - 4, accuracy: 1e-9)
        XCTAssertEqual(r.street, .flop)
        XCTAssertEqual(r.opponentRanges.count, 1)
        XCTAssertFalse(r.reasons.isEmpty)
        XCTAssert((0...1).contains(r.confidence))
    }

    func testRejectsBadInput() {
        let base = GameState(hero: HoleCards("AsAh")!, heroPosition: .button, opponents: blinds, pot: 3, toCall: 2, heroStack: 100, bigBlind: 2)
        var s = base; s.board = Card.parseList("AsKd")!
        XCTAssertThrowsError(try Advisor.recommend(s)) { XCTAssertEqual($0 as? AdvisorError, .invalidBoard) }
        s = base; s.board = Card.parseList("AsKdQc")!
        XCTAssertThrowsError(try Advisor.recommend(s)) { XCTAssertEqual($0 as? AdvisorError, .duplicateCards) }
        s = base; s.opponents = []
        XCTAssertThrowsError(try Advisor.recommend(s)) { XCTAssertEqual($0 as? AdvisorError, .noOpponents) }
        s = base; s.pot = -1
        XCTAssertThrowsError(try Advisor.recommend(s)) { XCTAssertEqual($0 as? AdvisorError, .invalidAmounts) }
    }

    func testRangesNarrowWithAggression() {
        let state = GameState(hero: HoleCards("AsAh")!, board: Card.parseList("Kd8c3h")!, heroPosition: .button,
                              opponents: [], pot: 10, toCall: 0, heroStack: 100, bigBlind: 2)
        let passive = Advisor.estimatedRange(for: Opponent(profile: tag, preflopAction: .called, streetAction: .checked), state: state)
        let betting = Advisor.estimatedRange(for: Opponent(profile: tag, preflopAction: .called, streetAction: .bet), state: state)
        let raising = Advisor.estimatedRange(for: Opponent(profile: tag, preflopAction: .called, streetAction: .raised), state: state)
        XCTAssertGreaterThan(passive.comboCount, betting.comboCount)
        XCTAssertGreaterThan(betting.comboCount, raising.comboCount)
        XCTAssertGreaterThan(HandRange.top(PlayerProfile(style: .maniac).pfr).comboCount, HandRange.top(rock.pfr).comboCount)
    }

    func testHandAnalysisDescriptions() {
        let a = HandAnalysis(hero: HoleCards("AsKd")!, board: Card.parseList("Kh8c3d")!)
        XCTAssertEqual(a.summary, "Top pair, Ace kicker")
        let b = HandAnalysis(hero: HoleCards("8s7s")!, board: Card.parseList("9s6d2s")!)
        XCTAssertTrue(b.flushDraw)
        XCTAssertFalse(b.nutFlushDraw)
        XCTAssertTrue(HandAnalysis(hero: HoleCards("Ah5h")!, board: Card.parseList("Kh8h2c")!).nutFlushDraw)
        XCTAssertTrue(HandAnalysis(hero: HoleCards("Kh5h")!, board: Card.parseList("Ah8h2c")!).nutFlushDraw)
        XCTAssertEqual(b.straightDraw, .openEnded)
        XCTAssertEqual(b.outs.count, 15, "9 flush + 6 straight outs")
        let c = HandAnalysis(hero: HoleCards("QsQd")!, board: Card.parseList("Jh7c2d")!)
        XCTAssertEqual(c.summary, "Overpair (Queens)")
        let d = HandAnalysis(hero: HoleCards("7c7d")!, board: Card.parseList("Ks7h2d")!)
        XCTAssertEqual(d.summary, "Set of Sevens")
        XCTAssertEqual(HandAnalysis(hero: HoleCards("AhKh")!, board: []).summary, "Ace-King suited")
    }

    func testPairedFlopsAndFourCardBoards() throws {
        XCTAssertEqual(HandEvaluator.evaluate(Card.parseList("8s8d3c3h")!).category, .twoPair)
        XCTAssertEqual(HandEvaluator.evaluate(Card.parseList("8s8d8c8h")!).category, .fourOfAKind)
        let villain = Opponent(profile: tag, position: .bigBlind, preflopAction: .called, streetAction: .checked)
        _ = try advise("AhKd", board: "8s8d3c", opponents: [villain], pot: 12, toCall: 0)
        _ = try advise("AhKd", board: "8s8d8c", opponents: [villain], pot: 12, toCall: 0)
    }

    func testBoardStraightDrawsAreNotHandDraws() {
        XCTAssertFalse(HandAnalysis.drawStrength(hand: HoleCards("KcQd")!, board: Card.parseList("5s6h7d8c")!))
        XCTAssertTrue(HandAnalysis.drawStrength(hand: HoleCards("9c8d")!, board: Card.parseList("6s7hKd")!))
    }

    func testNarrowingSkipsDeadCards() throws {
        let board = Card.parseList("AsKd7c")!
        let range = try HandRange(parsing: "AA, KK, 22")
        let dead = Card.parseList("Ah Ad Ac Kh Kc Ks")!
        let narrowed = Advisor.narrowed(range, board: board, hero: HoleCards("QsJs")!, dead: dead, keep: 0.3)
        XCTAssertFalse(narrowed.combos(excluding: CardSet(board + dead)).isEmpty)
    }

    func testShortBigBlindKeepsPotOddsBelowOne() throws {
        let shortBlind = Opponent(profile: .unknown, position: .bigBlind)
        let r = try advise("AsKs", position: .utg, opponents: [shortBlind], pot: 1.5, toCall: 2, stack: 0.4)
        XCTAssertEqual(r.action, .allIn)
        XCTAssertLessThanOrEqual(r.requiredEquity ?? 1, 0.5 + 1e-9)
    }

    func testPositionsForTableSizes() {
        XCTAssertEqual(Position.positions(forPlayers: 6), [.lojack, .hijack, .cutoff, .button, .smallBlind, .bigBlind])
        XCTAssertEqual(Position.positions(forPlayers: 9).count, 9)
        for n in 2...10 { XCTAssertEqual(Set(Position.positions(forPlayers: n)).count, min(n, 9)) }
        XCTAssertEqual(Position.position(seatsAfterButton: 0, players: 6), .button)
        XCTAssertEqual(Position.position(seatsAfterButton: 1, players: 6), .smallBlind)
        XCTAssertEqual(Position.position(seatsAfterButton: 3, players: 6), .lojack)
        XCTAssertEqual(Position.position(seatsAfterButton: 0, players: 2), .button)
        XCTAssertEqual(Position.position(seatsAfterButton: 1, players: 2), .bigBlind)
        for n in 2...9 {
            XCTAssertEqual((0..<n).map { Position.position(seatsAfterButton: $0, players: n) }.sorted { $0.postflopOrder < $1.postflopOrder },
                           Position.positions(forPlayers: n).sorted { $0.postflopOrder < $1.postflopOrder })
        }
        let ten = (0..<10).map { Position.position(seatsAfterButton: $0, players: 10) }
        XCTAssertEqual(ten.filter { $0 == .button }.count, 1)
        XCTAssertEqual(ten[9], .cutoff)
        let headsUp = GameState(hero: HoleCards("AsKs")!, board: Card.parseList("2c7d9h")!, heroPosition: .button,
                                opponents: [Opponent(position: .bigBlind)], pot: 4, toCall: 0, heroStack: 100, bigBlind: 2)
        XCTAssertTrue(headsUp.heroHasPosition)
    }

    func testAdviceIsFast() throws {
        let villains = (0..<5).map { _ in Opponent(profile: .unknown, preflopAction: .called, streetAction: .checked) }
        let start = Date()
        for board in ["", "Qd7h2h", "Qd7h2h5c", "Qd7h2h5c9s"] {
            _ = try advise("AhQh", board: board, position: .button, opponents: villains, pot: 30, toCall: 0)
        }
        #if DEBUG
        let budget = 1.0
        #else
        let budget = 0.25
        #endif
        XCTAssertLessThan(Date().timeIntervalSince(start) / 4, budget, "each recommendation stays interactive")
    }
}
