"""Ranks the 169 starting-hand classes by all-in equity against one random hand.

Uses eval7 (an independent C hand evaluator) so the ordering in
Sources/PokerEngine/PreflopRanking.swift does not depend on our own engine.
Usage: python3 preflop_ranking.py [iterations]
"""
import sys
import eval7

RANKS = "23456789TJQKA"
iterations = int(sys.argv[1]) if len(sys.argv) > 1 else 2_000_000
anything = eval7.HandRange("22+, A2+, K2+, Q2+, J2+, T2+, 92+, 82+, 72+, 62+, 52+, 42+, 32")
results = []
for hi in range(12, -1, -1):
    for lo in range(hi, -1, -1):
        kinds = ["pair"] if hi == lo else ["s", "o"]
        for kind in kinds:
            r1, r2 = RANKS[hi], RANKS[lo]
            if kind == "pair":
                name, cards = r1 + r2, [r1 + "s", r2 + "h"]
            elif kind == "s":
                name, cards = r1 + r2 + "s", [r1 + "s", r2 + "s"]
            else:
                name, cards = r1 + r2 + "o", [r1 + "s", r2 + "h"]
            hand = [eval7.Card(c) for c in cards]
            eq = eval7.py_hand_vs_range_monte_carlo(hand, anything, [], iterations)
            results.append((eq, name))
results.sort(reverse=True)
for eq, name in results:
    print(f"{name} {eq:.4f}")
