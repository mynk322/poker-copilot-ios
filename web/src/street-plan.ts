import type { Analysis } from "./engine";
import { heroSeat, pot, toCallFor } from "./live";
import type { LiveHand } from "./live";
import { runouts, SWING } from "./outs";
import type { Runout } from "./outs";
import type { Card } from "./types";

type Zone = "low" | "medium" | "deep";

const commitment: Record<Zone, string> = {
  low: "Little room before all-in",
  medium: "Room for a few bets",
  deep: "Plenty of chips behind",
};

const labels = ["Flop C-Bet", "Turn Barrel", "River Shove"];

export function streetSizing(h: LiveHand) {
  const opponentStack = Math.max(0, ...h.seats.filter((seat, i) => i !== heroSeat && !seat.folded).map((seat) => seat.stack));
  const effectiveStack = Math.min(h.seats[heroSeat].stack, opponentStack);
  const currentPot = pot(h);
  const spr = currentPot > 0 ? effectiveStack / currentPot : 0;
  const zone: Zone = spr < 3 ? "low" : spr <= 6 ? "medium" : "deep";
  const steps = [];
  const startStreet = h.stage === "deal" ? h.street + 1 : h.street;
  const streetsLeft = 4 - startStreet;
  const heroToCall = h.stage === "betting" ? toCallFor(h, heroSeat) : 0;
  const unmatched = h.stage === "betting" && h.seats.some((s, i) => !s.folded && toCallFor(h, i) > 0);
  const reason = h.street < 1 || startStreet > 3 ? "no-streets" :
    effectiveStack <= 0 ? "no-stack" : currentPot <= 0 ? "no-pot" : unmatched ? "unmatched" : null;
  let minBetFloored = false;
  if (!reason) {
    let runningPot = currentPot;
    let stackLeft = effectiveStack;
    for (let street = startStreet; street <= 3 && stackLeft > 0; street++) {
      const fraction = Math.expm1(Math.log1p(2 * stackLeft / runningPot) / (4 - street)) / 2;
      const geometricBet = street === 3 ? stackLeft : runningPot * fraction;
      const bet = Math.min(stackLeft, Math.max(h.config.bigBlind, geometricBet));
      minBetFloored ||= bet > geometricBet;
      const potFraction = bet / runningPot;
      runningPot += 2 * bet;
      stackLeft -= bet;
      steps.push({ label: streetsLeft === 1 ? "River Bet / Shove" : labels[street - 1], bet, potFraction, potAfterCall: runningPot, stackLeft });
    }
  }
  return { effectiveStack, pot: currentPot, spr, zone, commitment: commitment[zone], steps, reason, minBetFloored, heroToCall };
}

type EquityRunout = Runout & { equity: number };

function recommend(equity: number, shift: number, zone: Zone, river: boolean) {
  if (equity < 0.5) return "Check if you can. Facing a bet, compare equity with the price instead of forcing a barrel.";
  if (shift <= -SWING || equity < (zone === "deep" ? 0.7 : 0.6)) {
    return river
      ? "Consider checking for showdown or making a small value bet if worse hands will call."
      : "Check back or size down to keep the pot manageable; reassess before the next bet.";
  }
  return river
    ? "Look for a value bet if worse hands can call. Use the shove size only if those hands can pay it off."
    : "Consider the geometric barrel for value if worse hands can call; reassess on the next card.";
}

function summarize(cards: EquityRunout[], current: number, zone: Zone, scary: boolean, river: boolean) {
  const average = cards.length ? cards.reduce((sum, x) => sum + x.equity, 0) / cards.length : null;
  const shift = average === null ? null : average - current;
  return {
    count: cards.length,
    cleanOuts: cards.filter((x) => x.kind === "clean").length,
    dirtyOuts: cards.filter((x) => x.kind === "dirty").length,
    average,
    shift,
    sample: [...cards].sort((a, b) => scary ? a.equity - b.equity : b.equity - a.equity).slice(0, 3),
    recommendation: average === null ? null : recommend(average, average - current, zone, river),
  };
}

export function runoutPlan(hero: Card[], board: Card[], result: Analysis | null, zone: Zone) {
  if (!result || hero.length !== 2) return null;
  if (board.length === 5) return { kind: "river" as const, recommendation: recommend(result.equity, 0, zone, true) };
  const cards = runouts(hero, board, result);
  const evaluated = cards.filter((x): x is EquityRunout => x.equity !== undefined);
  if (!evaluated.length) return null;
  return {
    kind: "next" as const,
    clean: summarize(evaluated.filter((x) => x.tone !== "scare"), result.equity, zone, false, board.length === 4),
    scary: summarize(evaluated.filter((x) => x.tone === "scare"), result.equity, zone, true, board.length === 4),
    unscored: cards.length - evaluated.length,
  };
}
