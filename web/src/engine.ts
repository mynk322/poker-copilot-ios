import type { Card, TableState } from "./types";
import { BOARD_COUNT, tableError } from "./types";
import { decision, opponentRange } from "./native-model";
import { callPrice, normalizedTable } from "./betting";

import { encode, evaluate, handName } from "./evaluator";
export { encode, evaluate, handName } from "./evaluator";
const rankOf = (card: number) => Math.floor(card / 4) + 2;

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
  const advanced = opponents.filter(p => p.preflop === 'fourBet' || p.preflop === 'squeeze' || (p.preflop === 'threeBet' && (opponents.filter(o=>o.preflop==='threeBet').length > 1 || (table.street === 0 && (table.committed || 0)+table.toCall >= 20*table.bigBlind && p.stack>0))));
  const uncertain = advanced.filter(p=>!p.range?.trim());
  if (uncertain.length) throw new Error(`Complex re-raise sequence: enter explicit ranges for ${uncertain.map(p=>p.name).join(', ')} in Betting context. A single action label cannot model a cold 4-bet or large squeeze.`);
  const labeledBettors = opponents.filter(p => ['bet','raised'].includes(p.action || ''));
  const possibleBettors = labeledBettors.length ? labeledBettors : opponents.filter(p => !['called','checked'].includes(p.action || ''));
  if (table.street === 3 && table.toCall > 0 && !possibleBettors.length) throw new Error('River betting action is incomplete. Mark the bettor or raiser in Betting context before reviewing a call.');
  const riverBettors = possibleBettors.filter(p => !p.range?.trim());
  if (table.street === 3 && table.toCall>0 && riverBettors.length) throw new Error(`River value/bluff range needed for ${riverBettors.map(p=>p.name).join(', ')}. Add hands in Betting context; a profile alone cannot infer a polarized river line. A bluff catcher must beat at least ${(callPrice(table).required*100).toFixed(1)}% of the weighted betting range.`);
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
  const exact = board.length===5 && samplers.length===1;
  if (exact) {
    const score=evaluate([...hero,...board]);
    for (const {a,b,weight} of samplers[0].combos) {
      const theirs=evaluate([a,b,...board]); completed+=weight;
      if(theirs===score) {equity+=weight/2; ties+=weight;}
      else if(theirs<score) {equity+=weight; wins+=weight;}
    }
  }
  for (let trial = 0; !exact && trial < trials; trial++) {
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
    throw new Error(`Conflicting ranges for ${opponents.map(p=>p.name).join(', ')} cannot produce a shared deal. Review each entered range and the action sequence; do not change actual history to force advice.`);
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
          : board.length===5 ? 'No flush is possible on this completed river.'
            : suits.length >= 3 && new Set(suits).size === suits.length
              ? `Rainbow ${table.street===1 ? 'flop' : 'turn'} · no immediate flush draw.`
              : 'Two-tone board · suited hands may have a flush draw.';
  return {
    equity,
    win: wins / completed,
    tie: ties / completed,
    trials: exact ? samplers[0].combos.length : completed,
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
