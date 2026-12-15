import type { Card } from "./types";
const rankOf = (card: number) => Math.floor(card / 4) + 2;
export const encode = (c: Card) =>
  "23456789TJQKA".indexOf(c[0]) * 4 + "shcd".indexOf(c[1]);
const pack = (category: number, ranks: number[]) =>
  ranks
    .slice(0, 5)
    .reduce((n, r, i) => n + r * 15 ** (4 - i), category * 15 ** 5);
function straight(ranks: number[]) {
  const set = new Set(ranks);
  if (set.has(14)) set.add(1);
  for (let top = 14; top >= 5; top--)
    if ([0, 1, 2, 3, 4].every((d) => set.has(top - d))) return top;
  return 0;
}
/** Exact five-to-seven-card ranking; larger numbers win. No Monte Carlo here. */
export function evaluate(cards: number[]): number {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const groups = new Map<number, number>();
  for (const r of ranks) groups.set(r, (groups.get(r) || 0) + 1);
  const byCount = [...groups].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = [0, 1, 2, 3]
    .map((s) =>
      cards
        .filter((c) => c % 4 === s)
        .map(rankOf)
        .sort((a, b) => b - a),
    )
    .find((rs) => rs.length >= 5);
  const sf = flush && straight(flush);
  if (sf) return pack(8, [sf]);
  if (byCount[0][1] === 4)
    return pack(7, [
      byCount[0][0],
      ...ranks.filter((r) => r !== byCount[0][0]).slice(0, 1),
    ]);
  if (byCount[0][1] === 3 && byCount[1]?.[1] >= 2)
    return pack(6, [byCount[0][0], byCount[1][0]]);
  if (flush) return pack(5, flush);
  const run = straight(ranks);
  if (run) return pack(4, [run]);
  if (byCount[0][1] === 3)
    return pack(3, [
      byCount[0][0],
      ...ranks.filter((r) => r !== byCount[0][0]).slice(0, 2),
    ]);
  const pairs = byCount
    .filter((g) => g[1] === 2)
    .map((g) => g[0])
    .sort((a, b) => b - a);
  if (pairs.length >= 2)
    return pack(2, [
      pairs[0],
      pairs[1],
      ...ranks.filter((r) => !pairs.slice(0, 2).includes(r)).slice(0, 1),
    ]);
  if (pairs.length)
    return pack(1, [
      pairs[0],
      ...ranks.filter((r) => r !== pairs[0]).slice(0, 3),
    ]);
  return pack(0, ranks);
}
export const HAND_NAMES = [
  "High card",
  "One pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
];
export const handName = (cards: Card[]) =>
  cards.length >= 5
    ? HAND_NAMES[Math.floor(evaluate(cards.map(encode)) / 15 ** 5)]
    : cards.length === 2
      ? cards[0][0] === cards[1][0]
        ? "Pocket pair"
        : cards[0][1] === cards[1][1]
          ? "Suited"
          : "Offsuit"
      : "Your hand";
