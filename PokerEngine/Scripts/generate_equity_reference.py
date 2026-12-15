"""Generates Tests/PokerEngineTests/Resources/equity_reference.json.

Every equity here is computed by exhaustive enumeration of all opponent hands and
board runouts with eval7, an independent C hand evaluator, so the Swift engine is
checked against a known-good equity calculator rather than against itself.

Usage: pip install eval7 && python3 generate_equity_reference.py
"""
import itertools
import json
import os
import eval7

CASES = [
    # name, hero, board, opponents (eval7/PokerStove range syntax or exact hands)
    ("AA vs KK same suits, preflop", "AsAh", "", ["KsKh"]),
    ("AA vs KK offsuit, preflop", "AhAd", "", ["KcKs"]),
    ("AKs vs QQ, preflop", "AsKs", "", ["QhQd"]),
    ("AKo vs 22, preflop", "AcKd", "", ["2s2h"]),
    ("76s vs AKo, preflop", "7h6h", "", ["AsKd"]),
    ("AA vs 76s, preflop", "AsAh", "", ["7c6c"]),
    ("Dominated AJ vs AK, preflop", "AhJd", "", ["AsKc"]),
    ("Three way AA KK QQ, preflop", "AsAh", "", ["KdKc", "QhQs"]),
    ("Three way AKs QQ JTs, preflop", "AhKh", "", ["QsQd", "JcTc"]),
    ("Flush draw vs overpair, flop", "AhKh", "Jh7h2c", ["QsQc"]),
    ("Combo draw vs aces, flop", "8s7s", "9s6d2s", ["AdAc"]),
    ("Set vs top pair, flop", "7c7d", "Ks7h2d", ["AsKh"]),
    ("Pair plus gutshot, turn", "QhJh", "Td9c2s3d", ["AsAc"]),
    ("Four way, flop", "AsKs", "Qs7d2c", ["QhQd", "Jc9c", "7h7c"]),
    ("Chop on the board, river", "2c3d", "AsKsQsJsTs", ["4h5h"]),
    ("Kicker battle, river", "AhQd", "As8c7d4h2s", ["AdJc"]),
    ("Overpair vs tight range, flop", "AsAd", "Kh8c3d", ["QQ+, AKs, AKo"]),
    ("Top pair vs any hand, flop", "KdQc", "Kh8c3d", ["22+, A2+, K2+, Q2+, J2+, T2+, 92+, 82+, 72+, 62+, 52+, 42+, 32"]),
    ("Middle set vs value range, turn", "8h8s", "Kh8c3d2s", ["TT+, AQs+, AQo+, KQs"]),
    ("Draw vs two ranges, turn", "AhQh", "Qd7h2h3c", ["JJ+, AK", "A5s-A2s, KQo, 77"]),
    ("AKs vs tight range, preflop", "AsKs", "", ["QQ+, AKs"]),
]


def parse(text):
    return [eval7.Card(text[i:i + 2]) for i in range(0, len(text), 2)]


def combos(range_text, dead):
    if len(range_text) == 4 and range_text[1] in "cdhs" and range_text[3] in "cdhs":
        hands = [((tuple(parse(range_text))), 1.0)]
    else:
        hands = eval7.HandRange(range_text).hands
    return [(h, w) for h, w in hands if not (set(map(str, h)) & dead)]


def exact(hero, board, opponents):
    known = set(map(str, hero + board))
    ranges = [combos(r, known) for r in opponents]
    deck = eval7.Deck().cards
    ev = eval7.evaluate
    total_w = share = win = tie = 0.0
    trials = 0
    for assignment in itertools.product(*ranges):
        cards = [c for h, _ in assignment for c in h]
        names = set(map(str, cards))
        if len(names) != len(cards) or names & known:
            continue
        weight = 1.0
        for _, w in assignment:
            weight *= w
        used = known | names
        live = [c for c in deck if str(c) not in used]
        hands = [list(h) for h, _ in assignment]
        for runout in itertools.combinations(live, 5 - len(board)):
            full = board + list(runout)
            hv = ev(hero + full)
            best = max(ev(h + full) for h in hands)
            trials += 1
            total_w += weight
            if hv > best:
                share += weight
                win += weight
            elif hv == best:
                tied = sum(1 for h in hands if ev(h + full) == best)
                share += weight / (tied + 1)
                tie += weight
    return {"equity": share / total_w, "win": win / total_w, "tie": tie / total_w, "trials": trials}


def main():
    out = []
    for name, hero, board, opponents in CASES:
        result = exact(parse(hero), parse(board), opponents)
        known = set(map(str, parse(hero) + parse(board)))
        result.update({
            "name": name,
            "hero": hero,
            "board": board,
            "opponents": opponents,
            "opponentCombos": [len(combos(r, set())) for r in opponents],
        })
        print(f"{name:40s} {result['equity']:.5f}  ({result['trials']} runouts)", flush=True)
        out.append(result)
    path = os.path.join(os.path.dirname(__file__), "..", "Tests", "PokerEngineTests", "Resources", "equity_reference.json")
    with open(path, "w") as f:
        json.dump(out, f, indent=2)


if __name__ == "__main__":
    main()
