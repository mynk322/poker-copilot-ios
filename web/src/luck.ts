// Luck = chips actually won − chips expected from each player's win chance at the moment
// the last chips went in. Getting money in ahead and losing is bad luck; behind and winning is good luck.
import { encode, evaluate } from "./evaluator";
import type { LiveHand } from "./live";
import type { Card } from "./types";

export interface SessionHand {
  handNo: number;
  names: string[]; // seat names at the time
  pot: number;
  payouts: number[];
  invested: number[];
  contenders: number[]; // seats still in at the end
  equity: (number | null)[]; // win share when the last chips went in (null = unknown)
  estimated: boolean[]; // equity came from River's range estimate rather than shown cards
  street: number; // street the last chips went in
  showdown: boolean;
}

const DECK = Array.from({ length: 52 }, (_, i) => i);
const seededRandom = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);

/** Each known hand's share of the pot over every remaining board (exact from the flop; 40k deals preflop). */
export function showdownEquity(hands: Card[][], board: Card[]): number[] {
  const known = new Set([...hands.flat(), ...board].map(encode));
  const deck = DECK.filter((c) => !known.has(c));
  const hs = hands.map((h) => h.map(encode));
  const b = board.map(encode);
  const share = hs.map(() => 0);
  let n = 0;
  const score = (full: number[]) => {
    const s = hs.map((h) => evaluate([...h, ...full]));
    const best = Math.max(...s);
    const winners = s.filter((x) => x === best).length;
    s.forEach((x, i) => x === best && (share[i] += 1 / winners));
    n++;
  };
  const need = 5 - b.length;
  if (need === 0) score(b);
  else if (need === 1) for (const c of deck) score([...b, c]);
  else if (need === 2) for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) score([...b, deck[i], deck[j]]);
  else {
    const rnd = seededRandom(hs.flat().reduce((x, y) => x * 31 + y, 17) >>> 0);
    for (let t = 0; t < 40000; t++) {
      const d = [...deck];
      const full = [...b];
      while (full.length < 5) full.push(d.splice(Math.floor(rnd() * d.length), 1)[0]);
      score(full);
    }
  }
  return share.map((x) => x / n);
}

/** The street on which the last chips (bet, raise or call) went into the pot. */
export function decisiveStreet(h: LiveHand) {
  for (let i = h.log.length - 1; i >= 0; i--) if (["bet", "raise", "call"].includes(h.log[i].kind)) return h.log[i].street;
  return 0;
}

export function showdownScores(h: LiveHand, shown: (Card[] | null)[]) {
  const contenders = h.seats.flatMap((s, i) => (s.folded ? [] : [i]));
  if (contenders.some((i) => shown[i]?.length !== 2) || h.board.some((c) => !c)) return null;
  const board = (h.board as Card[]).map(encode);
  return new Map(contenders.map((i) => [i, evaluate([...shown[i]!.map(encode), ...board])]));
}

/** Who wins at showdown when every contender's cards are known. */
export function winnersFromCards(h: LiveHand, shown: (Card[] | null)[]): number[] | null {
  const scores = showdownScores(h, shown);
  if (!scores) return null;
  const best = Math.max(...scores.values());
  return [...scores.keys()].filter((i) => scores.get(i) === best);
}

/** Summarise a finished hand. `heroEquity` is River's estimate at the hero's last decision. */
export function summarise(h: LiveHand, shown: (Card[] | null)[], heroEquity?: number): SessionHand {
  const contenders = h.seats.flatMap((s, i) => (s.folded ? [] : [i]));
  const showdown = contenders.length > 1;
  const street = decisiveStreet(h);
  const board = h.board.slice(0, [0, 3, 4, 5][street]).filter((c): c is Card => !!c);
  const equity: (number | null)[] = h.seats.map(() => null);
  const estimated = h.seats.map(() => false);
  if (showdown) {
    const hands = contenders.map((i) => (i === 0 && h.hero.every(Boolean) ? (h.hero as Card[]) : shown[i]));
    if (hands.every((x) => x?.length === 2)) {
      showdownEquity(hands as Card[][], board).forEach((e, k) => (equity[contenders[k]] = e));
    } else if (contenders.includes(0) && heroEquity !== undefined) {
      equity[0] = heroEquity;
      estimated[0] = true;
    }
  }
  return {
    handNo: h.handNo,
    names: h.seats.map((s, i) => (i === 0 ? "You" : s.name)),
    pot: h.seats.reduce((x, s) => x + s.invested, 0),
    payouts: h.payouts ?? h.seats.map(() => 0),
    invested: h.seats.map((s) => s.invested),
    contenders,
    equity,
    estimated,
    street,
    showdown,
  };
}

export interface LuckRow {
  seat: number;
  name: string;
  luck: number; // chips above (+) or below (−) expectation
  expected: number;
  actual: number;
  showdowns: number;
  suckouts: number; // won with under 35% to win
  badBeats: number; // lost with over 65% to win
  estimated: boolean;
}

/** Luck per seat across the session, luckiest first. */
export function luckTable(hands: SessionHand[], seats: number): LuckRow[] {
  const rows: LuckRow[] = Array.from({ length: seats }, (_, seat) => ({ seat, name: "", luck: 0, expected: 0, actual: 0, showdowns: 0, suckouts: 0, badBeats: 0, estimated: false }));
  for (const hand of hands) {
    for (const seat of hand.contenders) {
      const eq = hand.equity[seat];
      if (eq === null || eq === undefined || seat >= seats) continue;
      const row = rows[seat];
      row.name = hand.names[seat];
      // Only chips that others could win are at stake: your own uncalled chips come back regardless.
      const contested = hand.pot;
      const expected = eq * contested;
      const actual = hand.payouts[seat] ?? 0;
      row.expected += expected;
      row.actual += actual;
      row.luck += actual - expected;
      row.showdowns += 1;
      const won = actual > hand.invested[seat] * 0.999;
      if (won && eq < 0.35) row.suckouts += 1;
      if (!won && eq > 0.65) row.badBeats += 1;
      row.estimated ||= hand.estimated[seat];
    }
  }
  hands.forEach((hd) => hd.names.forEach((n, i) => i < seats && !rows[i].name && (rows[i].name = n)));
  return rows.filter((r) => r.showdowns > 0).sort((a, b) => b.luck - a.luck);
}

/** One line about the hand just finished, for the end-of-hand panel. */
export function luckLine(hand: SessionHand, money: (n: number) => string): string | null {
  const notes = hand.contenders.flatMap((seat) => {
    const eq = hand.equity[seat];
    if (eq === null || eq === undefined) return [];
    const won = (hand.payouts[seat] ?? 0) > hand.invested[seat] * 0.999;
    const who = hand.names[seat];
    const at = ["before the flop", "on the flop", "on the turn", "on the river"][hand.street];
    if (won && eq < 0.35) return [{ s: 1 - eq, t: `${who === "You" ? "You" : who} got lucky: ${(eq * 100).toFixed(0)}% to win ${at} and still took ${money(hand.payouts[seat])}.` }];
    if (!won && eq > 0.65) return [{ s: eq, t: `Bad beat for ${who === "You" ? "you" : who}: ${(eq * 100).toFixed(0)}% to win ${at}, and lost.` }];
    return [];
  });
  return notes.sort((a, b) => b.s - a.s)[0]?.t ?? null;
}
