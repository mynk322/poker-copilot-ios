import type { Card, TableState } from "./types";
import { BOARD_COUNT, tableError } from "./types";
import { decision, opponentRange } from "./native-model";
import { callPrice, normalizedTable } from "./betting";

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

export interface Analysis {
  equity: number;
  win: number;
  tie: number;
  trials: number;
  hand: string;
  required: number;
  callEV: number;
  action: "Fold" | "Check" | "Call" | "Bet" | "Raise" | "All-in";
  amount: number;
  reason: string;
  texture: string;
  opponents: number;
}
export function analyze(
  table: TableState,
  trials = 4500,
  random: () => number = Math.random,
): Analysis {
  const error = tableError(table);
  if (error) throw new Error(error);
  if (table.stack === 0) throw new Error("You are already all-in. There is no betting decision; you can still save this hand.");
  table = normalizedTable(table);
  const hero = table.hero.filter((c): c is Card => !!c).map(encode);
  const board = table.board
    .slice(0, BOARD_COUNT[table.street])
    .filter((c): c is Card => !!c)
    .map(encode);
  const known = new Set([...hero, ...board]);
  const available = Array.from({ length: 52 }, (_, i) => i).filter(
    (c) => !known.has(c),
  );
  const opponents = table.players.filter((p) => p.active);
  const samplers = table.players.flatMap((p, i) => {
    if (!p.active) return [];
    const combos = opponentRange(p, i + 1, table, hero, board);
    let total = 0;
    const cumulative = combos.map((c) => (total += c.weight));
    return [{ combos, cumulative, total }];
  });
  if (samplers.some((s) => s.total === 0))
    throw new Error(
      "An opponent range has no available cards. Check your setup.",
    );
  let equity = 0,
    wins = 0,
    ties = 0;
  let completed = 0;
  for (let trial = 0; trial < trials; trial++) {
    let hands: number[][] = [],
      used = new Set<number>(),
      valid = false;
    // Restart the entire opponent deal on a collision: matches native joint range sampling.
    for (let attempt = 0; attempt < 1000; attempt++) {
      hands = [];
      used = new Set<number>();
      valid = true;
      for (const s of samplers) {
        const target = random() * s.total;
        let lo = 0,
          hi = s.combos.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (s.cumulative[mid] > target) hi = mid;
          else lo = mid + 1;
        }
        const { a, b } = s.combos[lo];
        if (used.has(a) || used.has(b)) {
          valid = false;
          break;
        }
        used.add(a);
        used.add(b);
        hands.push([a, b]);
      }
      if (valid) break;
    }
    if (!valid) continue;
    completed++;
    const deck = available.filter((c) => !used.has(c));
    const draw = () => deck.splice(Math.floor(random() * deck.length), 1)[0];
    const runout = [...board];
    while (runout.length < 5) runout.push(draw());
    const score = evaluate([...hero, ...runout]);
    let shared = 1,
      beaten = false;
    for (const hand of hands) {
      const theirs = evaluate([...hand, ...runout]);
      if (theirs > score) {
        beaten = true;
        break;
      }
      if (theirs === score) shared++;
    }
    if (!beaten) {
      equity += 1 / shared;
      if (shared === 1) wins++;
      else ties++;
    }
  }
  if (!completed)
    throw new Error(
      "These opponent ranges cannot share a valid deal. Widen a profile or change the actions.",
    );
  equity /= completed;
  const { call, pot, required } = callPrice(table);
  const callEV = equity * (pot + call) - call;
  const { action, amount, reason } = decision(table, equity, hero, board);
  const suits = board.map((c) => c % 4);
  const paired = new Set(board.map(rankOf)).size < board.length;
  const texture =
    board.length === 0
      ? "Preflop · position and starting range matter most."
      : paired
        ? "Paired board · watch for full houses and trips."
        : Math.max(
              0,
              ...suits.map((s) => suits.filter((x) => x === s).length),
            ) >= 3
          ? "Flush possible · pay attention to suited ranges."
          : suits.length >= 3 && new Set(suits).size === suits.length
            ? "Rainbow board · no immediate flush draw on the flop."
            : "Two-tone board · suited hands may have a flush draw.";
  return {
    equity,
    win: wins / completed,
    tie: ties / completed,
    trials: completed,
    hand: handName(
      [...table.hero, ...table.board.slice(0, BOARD_COUNT[table.street])].filter((c): c is Card => !!c),
    ),
    required,
    callEV,
    action,
    amount,
    reason,
    texture,
    opponents: opponents.length,
  };
}
