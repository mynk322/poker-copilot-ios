import type { Analysis } from "./engine";
import { encode, evaluate } from "./evaluator";
import { toTable, withAssumedRanges } from "./live";
import type { LiveHand } from "./live";
import { RANKS, SUITS } from "./types";
import type { Card } from "./types";

/** Equity points (0–1) a next card must add or cost to colour it on the heatmap. */
export const SWING = 0.1;

export type Tone = "best" | "scare" | "neutral";
export interface Runout {
  card: Card;
  /** Hero's equity if this card comes next; undefined until the engine has it. */
  equity?: number;
  win?: number;
  tie?: number;
  /** Every matchup ties if this card comes next. */
  split: boolean;
  /** The card lifts Hero's hand category by more than the board's, or to winning quads or better. */
  out: boolean;
  /** Outs only: clean wins at least half the time, dirty improves but still trails or only splits. */
  kind?: "clean" | "dirty";
  tone: Tone;
  /** Moves Hero across 50% equity, in either direction; a guaranteed split never does. */
  flips: boolean;
}

const QUADS = 7;
const category = (cards: Card[]) => Math.floor(evaluate(cards.map(encode)) / 15 ** 5);

export function runouts(hero: Card[], board: Card[], result: Pick<Analysis, "equity" | "breakdown"> | null): Runout[] {
  if (hero.length !== 2 || (board.length !== 3 && board.length !== 4)) return [];
  const known = new Set([...hero, ...board]);
  const next = new Map(result?.breakdown.next.map((x) => [x.card, x]));
  const lift = category([...hero, ...board]) - category(board);
  return SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}`))
    .filter((card) => !known.has(card))
    .map((card) => {
      const made = category([...hero, ...board, card]);
      const shared = category([...board, card]);
      // Quads can rise in step with the board (full house to quads as the board two-pairs).
      const out = made > category([...hero, ...board]) && (made - shared > lift || (made >= QUADS && made > shared));
      const odds = next.get(card);
      if (!result || !odds) return { card, out, split: false, tone: "neutral", flips: false };
      const { equity, win, tie } = odds;
      const split = tie > 1 - 1e-9;
      const ahead = result.equity >= 0.5;
      const flips = !split && ahead !== equity >= 0.5;
      const change = equity - result.equity;
      const tone: Tone = (flips && !ahead) || change >= SWING ? "best" : flips || change <= -SWING ? "scare" : "neutral";
      return { card, equity, win, tie, split, out, kind: out ? (equity >= 0.5 && !split ? "clean" : "dirty") : undefined, tone, flips };
    });
}

/** Chance of at least one of `outs` cards appearing in `draws` cards from `unseen`. */
export function hitChance(outs: number, unseen: number, draws: 1 | 2) {
  if (draws === 1) return outs / unseen;
  return 1 - ((unseen - outs) * (unseen - outs - 1)) / (unseen * (unseen - 1));
}

export const percent = (x: number) => `${(x * 100).toFixed(1)}%`;

export const describeOdds = (win: number, tie: number) =>
  tie > 1 - 1e-9 ? "split pot" : tie >= 0.0005 ? `you win ${percent(win)} · split ${percent(tie)}` : `you win ${percent(win)}`;

export function describeRunout(x: Runout) {
  const parts = [x.win === undefined || x.tie === undefined ? "win chance not available" : describeOdds(x.win, x.tie)];
  if (x.out) parts.push(x.kind ? `${x.kind} out` : "out");
  if (x.flips) parts.push(x.tone === "best" ? "puts you ahead" : "flips you behind");
  return parts.join(" · ");
}

/** The table to analyse once Hero is all-in. A stack doesn't change who wins; a non-zero one gets past the betting-decision guard. */
export function allInTable(h: LiveHand, assume: boolean) {
  const table = { ...toTable(h), stack: h.config.bigBlind };
  return assume ? withAssumedRanges(table) : table;
}
