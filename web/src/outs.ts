import type { Analysis } from "./engine";
import { encode, evaluate } from "./evaluator";
import { RANKS, SUITS } from "./types";
import type { Card } from "./types";

/** Equity points (0–1) a next card must add or cost to colour it on the heatmap. */
export const SWING = 0.1;

export type Tone = "best" | "scare" | "neutral";
export interface Runout {
  card: Card;
  /** Hero's equity if this card comes next; undefined until the engine has it. */
  equity?: number;
  /** The card lifts Hero's hand category by more than the board's, or to winning quads or better. */
  out: boolean;
  /** Outs only: clean wins at least half the time, dirty improves but still trails. */
  kind?: "clean" | "dirty";
  tone: Tone;
  /** Moves Hero across 50% equity, in either direction. */
  flips: boolean;
}

const QUADS = 7;
const category = (cards: Card[]) => Math.floor(evaluate(cards.map(encode)) / 15 ** 5);

export function runouts(hero: Card[], board: Card[], result: Pick<Analysis, "equity" | "breakdown"> | null): Runout[] {
  if (hero.length !== 2 || (board.length !== 3 && board.length !== 4)) return [];
  const known = new Set([...hero, ...board]);
  const next = new Map(result?.breakdown.next.map((x) => [x.card, x.equity]));
  const lift = category([...hero, ...board]) - category(board);
  return SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}`))
    .filter((card) => !known.has(card))
    .map((card) => {
      const made = category([...hero, ...board, card]);
      const shared = category([...board, card]);
      // Quads can rise in step with the board (full house to quads as the board two-pairs).
      const out = made > category([...hero, ...board]) && (made - shared > lift || (made >= QUADS && made > shared));
      const equity = next.get(card);
      if (!result || equity === undefined) return { card, out, tone: "neutral", flips: false };
      const ahead = result.equity >= 0.5;
      const flips = ahead !== equity >= 0.5;
      const change = equity - result.equity;
      const tone: Tone = (flips && !ahead) || change >= SWING ? "best" : flips || change <= -SWING ? "scare" : "neutral";
      return { card, equity, out, kind: out ? (equity >= 0.5 ? "clean" : "dirty") : undefined, tone, flips };
    });
}

/** Chance of at least one of `outs` cards appearing in `draws` cards from `unseen`. */
export function hitChance(outs: number, unseen: number, draws: 1 | 2) {
  if (draws === 1) return outs / unseen;
  return 1 - ((unseen - outs) * (unseen - outs - 1)) / (unseen * (unseen - 1));
}
