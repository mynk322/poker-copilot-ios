import { bettingLimits, inferredCommitment, normalizedTable } from "./betting";
import type { Style, TableState } from "./types";

const streetBaseline = [0, 0.32, 0.26, 0.20];
const styleFactor: Record<Style, number> = {
  Unknown: 1, Regular: 1, LAG: 1,
  Nit: 1.45, Tight: 1.28, TAG: 1.16,
  "Calling Station": 0.45, Maniac: 0.60, Loose: 0.66, Newbie: 0.70,
  Recreational: 0.88, Passive: 0.85, Aggressive: 1,
};
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function raiseScenario(table: TableState, raiseTotal: number) {
  table = normalizedTable(table);
  const { current, canRaise, effectiveStack } = bettingLimits(table);
  if (!table.street || !table.toCall || !canRaise || !(raiseTotal > current)) return null;
  const committed = table.committed ?? 0;
  const raiseCost = Math.min(raiseTotal - committed, effectiveStack);
  const effectiveTotal = committed + raiseCost;
  const pressure = (effectiveTotal - current) / Math.max(table.bigBlind, table.pot + table.toCall);
  const sizingFactor = 0.55 + 0.95 * pressure / (pressure + 0.6);
  const active = table.players.flatMap((player, i) => player.active
    ? [{ player, committed: inferredCommitment(table, player, i + 1, current) }]
    : []);
  // An all-in opponent cannot fold; the pot cannot be won uncontested.
  const foldEquity = active.some(({ player }) => player.stack === 0) ? 0
    : clamp(active.reduce((chance, { player }) =>
        chance * clamp(streetBaseline[table.street] * sizingFactor * styleFactor[player.style], 0.02, 0.72), 1), 0.02, 0.72);
  // Use one covering caller in the continue branch, not an assumed multiway side pot.
  const caller = active.reduce<{ committed: number; stack: number } | null>((best, seat) =>
    !best || seat.committed + seat.player.stack > best.committed + best.stack ||
    (seat.committed + seat.player.stack === best.committed + best.stack && seat.committed > best.committed)
      ? { committed: seat.committed, stack: seat.player.stack } : best, null);
  const villainCall = caller ? clamp(effectiveTotal - caller.committed, 0, caller.stack) : 0;
  return { pot: table.pot, foldEquity, raiseCost, villainCall };
}

/** Estimate the chance all active opponents fold to a raise-to total. */
export function estimateFoldEquity(table: TableState, raiseTotal: number) {
  return raiseScenario(table, raiseTotal)?.foldEquity ?? 0;
}

/** Net EV from this decision, with one covering caller and no future betting. */
export function postflopRaiseEV(table: TableState, equity: number, raiseTotal: number) {
  const scenario = raiseScenario(table, raiseTotal);
  if (!scenario) return 0;
  const { pot, foldEquity, raiseCost, villainCall } = scenario;
  const showdownEquity = clamp(equity, 0, 1);
  const equityWhenCalled = showdownEquity - 0.4 * foldEquity * showdownEquity * (1 - showdownEquity);
  const called = equityWhenCalled * (pot + raiseCost + villainCall) - raiseCost;
  return foldEquity * pot + (1 - foldEquity) * called;
}
