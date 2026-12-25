import type { Card, TableState } from "./types";
import { BOARD_COUNT, isTendency, tableError } from "./types";
import { decision, opponentRange } from "./native-model";
import { callPrice, complexReraisers, normalizedTable } from "./betting";

import { encode, evaluate, handName } from "./evaluator";
export { encode, evaluate, handName } from "./evaluator";
export { estimateFoldEquity, postflopRaiseEV } from "./fold-equity";
const rankOf = (card: number) => Math.floor(card / 4) + 2;

export interface Analysis {
  equity: number;
  win: number;
  tie: number;
  trials: number;
  hand: string;
  required: number;
  callEV: number;
  foldEquity?: number;
  raiseEV?: number;
  raiseTo?: number;
  action: "Fold" | "Check" | "Call" | "Bet" | "Raise" | "All-in";
  amount: number;
  reason: string;
  exploit?: string;
  texture: string;
  opponents: number;
  breakdown: Breakdown;
}
/** How the win chance was produced, for the "how was this calculated" view. */
export interface Breakdown {
  method: "exact" | "simulation";
  samples: number; // weighted hands × runouts enumerated, or simulated deals
  runouts: number; // distinct board completions considered (exact only)
  combos: number; // opponent hands considered (sum over opponents)
  margin: number; // 95% margin of error on equity (0 when exact)
  win: number;
  tie: number;
  lose: number;
  categories: number[]; // share of finishes by hero hand category (HAND_NAMES order)
  next: { card: Card; equity: number; win: number; tie: number }[]; // equity, win and tie shares if this card comes next (flop/turn)
}
const CARD_NAMES = Array.from({ length: 52 }, (_, i) => `${"23456789TJQKA"[i >> 2]}${"shcd"[i % 4]}`);
type Tally = { eq: number; win: number; tie: number; n: number; cats: number[]; next: Map<number, { eq: number; win: number; tie: number; n: number }> };
const tally = (): Tally => ({ eq: 0, win: 0, tie: 0, n: 0, cats: Array(9).fill(0), next: new Map() });
function record(t: Tally, weight: number, share: number, heroScore: number, nextCard?: number) {
  t.n += weight;
  t.eq += weight * share;
  if (share === 1) t.win += weight;
  else if (share > 0) t.tie += weight;
  t.cats[Math.floor(heroScore / 15 ** 5)] += weight;
  if (nextCard !== undefined) {
    const x = t.next.get(nextCard) ?? { eq: 0, win: 0, tie: 0, n: 0 };
    x.eq += weight * share;
    if (share === 1) x.win += weight;
    else if (share > 0) x.tie += weight;
    x.n += weight;
    t.next.set(nextCard, x);
  }
}
/**
 * Two opponents on the turn or river: every runout × every non-overlapping pair of their
 * hands, weighted w1·w2 (the same joint distribution the simulation samples).
 */
function enumerate2(hero: number[], board: number[], A: { a: number; b: number; weight: number }[], B: { a: number; b: number; weight: number }[], available: number[]): Tally {
  const t = tally();
  const runouts = board.length === 5 ? [[]] : available.map((c) => [c]);
  for (const r of runouts) {
    const full = [...board, ...r];
    const mine = evaluate([...hero, ...full]);
    const hit = (c: { a: number; b: number }) => r.includes(c.a) || r.includes(c.b);
    const sa = A.filter((c) => !hit(c)).map((c) => ({ ...c, s: evaluate([c.a, c.b, ...full]) }));
    const sb = B.filter((c) => !hit(c)).map((c) => ({ ...c, s: evaluate([c.a, c.b, ...full]) }));
    let n = 0, eq = 0, win = 0, tie = 0;
    for (const x of sa) {
      for (const y of sb) {
        if (x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b) continue;
        const w = x.weight * y.weight;
        n += w;
        if (x.s > mine || y.s > mine) continue;
        const shared = 1 + (x.s === mine ? 1 : 0) + (y.s === mine ? 1 : 0);
        eq += w / shared;
        if (shared === 1) win += w;
        else tie += w;
      }
    }
    if (!n) continue;
    t.n += n;
    t.eq += eq;
    t.win += win;
    t.tie += tie;
    t.cats[Math.floor(mine / 15 ** 5)] += n;
    if (r.length) t.next.set(r[0], { eq, win, tie, n });
  }
  return t;
}
/** Every turn/river completion against every weighted opponent hand: exact for one opponent. */
function enumerate(hero: number[], board: number[], combos: { a: number; b: number; weight: number }[], available: number[]): Tally {
  const t = tally();
  const need = 5 - board.length;
  const runouts: number[][] = [];
  if (need === 0) runouts.push([]);
  else if (need === 1) for (const c of available) runouts.push([c]);
  else for (let i = 0; i < available.length; i++) for (let j = i + 1; j < available.length; j++) runouts.push([available[i], available[j]]);
  const heroScores = runouts.map((r) => evaluate([...hero, ...board, ...r]));
  for (const { a, b, weight } of combos) {
    for (let k = 0; k < runouts.length; k++) {
      const r = runouts[k];
      if (r.includes(a) || r.includes(b)) continue;
      const mine = heroScores[k];
      const theirs = evaluate([a, b, ...board, ...r]);
      const share = theirs > mine ? 0 : theirs === mine ? 0.5 : 1;
      if (need === 0) record(t, weight, share, mine);
      else if (need === 1) record(t, weight, share, mine, r[0]);
      else {
        // Either card of an unordered pair can be the turn: credit both orders.
        record(t, weight / 2, share, mine, r[0]);
        record(t, weight / 2, share, mine, r[1]);
      }
    }
  }
  return t;
}
export function analyze(
  table: TableState,
  trials = 4500,
  random: () => number = Math.random,
  precise = false,
  raiseAllowed = true,
  assumeTendencyRange = false,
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
  const uncertain = complexReraisers(table).filter(p=>!p.range?.trim());
  if (uncertain.length) throw new Error(`Complex re-raise sequence: enter explicit ranges for ${uncertain.map(p=>p.name).join(', ')} in Betting context. A single action label cannot model a cold 4-bet or large squeeze.`);
  const labeledBettors = opponents.filter(p => ['bet','raised'].includes(p.action || ''));
  const possibleBettors = labeledBettors.length ? labeledBettors : opponents.filter(p => !['called','checked'].includes(p.action || ''));
  if (table.street === 3 && table.toCall > 0 && !possibleBettors.length) throw new Error('River betting action is incomplete. Mark the bettor or raiser in Betting context before reviewing a call.');
  const riverBettors = possibleBettors.filter(p => !p.range?.trim() &&
    !(assumeTendencyRange && isTendency(p.style) && labeledBettors.includes(p)));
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
  let t = tally();
  let method: Breakdown["method"] = "simulation";
  let runoutCount = 0;
  const comboCount = samplers.reduce((sum, x) => sum + x.combos.length, 0);
  const exactCost = samplers.length === 1 ? samplers[0].combos.length * (board.length === 5 ? 1 : board.length === 4 ? 46 : board.length === 3 ? 1081 : Infinity) : Infinity;
  const pairCost = samplers.length === 2 ? samplers[0].combos.length * samplers[1].combos.length * (board.length === 5 ? 1 : board.length === 4 ? 46 : Infinity) : Infinity;
  const exactTwo = precise && pairCost <= 9e7;
  const exact = (samplers.length === 1 && (board.length === 5 || (precise && exactCost <= 1.6e6))) || exactTwo;
  if (exact) {
    t = exactTwo ? enumerate2(hero, board, samplers[0].combos, samplers[1].combos, available) : enumerate(hero, board, samplers[0].combos, available);
    method = "exact";
    runoutCount = board.length === 5 ? 1 : board.length === 4 ? available.length : (available.length * (available.length - 1)) / 2;
    completed = t.n;
    equity = t.eq;
    wins = t.win;
    ties = t.tie;
  }
  const started = Date.now();
  const budget = precise ? 200000 : trials;
  for (let trial = 0; !exact && trial < budget; trial++) {
    // At least 40,000 deals (±0.5 points worst case at 95%), then refine while time allows.
    if (precise && trial >= Math.max(trials, 40000) && trial % 2000 === 0 && Date.now() - started > 1400) break;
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
    record(t, 1, beaten ? 0 : 1 / shared, score, board.length < 5 ? runout[board.length] : undefined);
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
  const recommendation = decision(table, equity, hero, board, raiseAllowed);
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
    trials: exact ? samplers.reduce((x, s) => x * s.combos.length, 1) : completed,
    breakdown: {
      method,
      samples: Math.round(exact ? samplers.reduce((x, s) => x * s.combos.length, 1) * Math.max(1, runoutCount) : completed),
      runouts: runoutCount,
      combos: comboCount,
      margin: exact ? 0 : 1.96 * Math.sqrt(Math.max(equity * (1 - equity), 1e-4) / completed),
      win: wins / completed,
      tie: ties / completed,
      lose: Math.max(0, 1 - (wins + ties) / completed),
      categories: t.cats.map((x) => x / (t.n || 1)),
      next: [...t.next].map(([c, x]) => ({ card: CARD_NAMES[c], equity: x.eq / (x.n || 1), win: x.win / (x.n || 1), tie: x.tie / (x.n || 1) })).sort((x, y) => y.equity - x.equity),
    },
    hand: handName(
      [...table.hero, ...table.board.slice(0, BOARD_COUNT[table.street])].filter((c): c is Card => !!c),
    ),
    required,
    callEV,
    ...recommendation,
    texture,
    opponents: opponents.length,
  };
}
