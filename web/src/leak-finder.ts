import { normalizedTable } from "./betting";
import { acceptsLeakDrillAction, drillActionTitle, drillRaiseTo, evaluateLeakDrillSpot, isDrillDecision } from "./leak-drills";
import type { LeakDrillSpot } from "./leak-drills";
import { evDeltaBB } from "./quick-drill";
import { recommendedChoice, seedOf } from "./spots";
import { BOARD_COUNT, STREETS } from "./types";
import type { ReviewAction, SavedHand, TableState } from "./types";

export const LEAK_PREVIEW_LIMIT = 3;

export interface LeakTarget {
  title: string;
  street: TableState["street"];
  advised: ReviewAction;
  spot?: LeakDrillSpot;
}

export interface SessionLeak extends LeakTarget {
  id: string;
  actual: ReviewAction;
  mistakes: number;
  reviewed: number;
  estimatedBB: number;
  fallbackCount: number;
  hand: SavedHand;
}

function assessMistake(hand: SavedHand, actual: ReviewAction, advised: ReviewAction) {
  const table = { ...hand.table, board: hand.table.board.map((card, i) =>
    i < BOARD_COUNT[hand.table.street] ? card : null),
  };
  const id = `saved:${hand.id}`;
  const spot: LeakDrillSpot = {
    id, table, seed: seedOf(id), isStarter: false,
    title: `Replay your ${STREETS[table.street].toLowerCase()} decision`,
    category: `${actual} instead of ${advised}`,
    reason: "Your recorded action differed from River's saved advice.",
    originalAction: actual, advisedAction: advised, sourceTags: hand.tags,
  };
  if (!isDrillDecision(table)) return {};
  try {
    const evaluation = evaluateLeakDrillSpot(spot, { trials: 2500 });
    const amount = hand.actualAmount;
    const normalized = normalizedTable(table);
    const allIn = (normalized.committed || 0) + normalized.stack;
    const advisedChoice = recommendedChoice(normalized, {
      action: advised, amount: hand.advice?.amount ?? (advised === "All-in" ? allIn : 0),
    });
    const choice = recommendedChoice(normalized, {
      action: actual, amount: amount ?? (actual === "All-in" ? allIn : 0),
    });
    if (evaluation.best !== advisedChoice) return {};
    const matchesWager = choice !== "Raise" || amount === undefined || Math.abs(drillRaiseTo(table) -
      (actual === "All-in" ? allIn : amount)) < 0.01;
    const canPriceAction = evaluation.values.some((row) => row.action === choice)
      && (actual === "All-in" ? amount !== undefined : drillActionTitle(table, choice) === actual)
      && matchesWager;
    return {
      spot: acceptsLeakDrillAction(evaluation, choice) ? undefined : spot,
      loss: canPriceAction ? Math.max(0, -evDeltaBB(evaluation, choice)) : undefined,
    };
  } catch {
    return {};
  }
}

export function findSessionLeaks(hands: readonly SavedHand[]): SessionLeak[] {
  const opportunities = new Map<string, number>();
  const leaks = new Map<string, { leak: SessionLeak; representativeLoss: number }>();
  for (const hand of hands) {
    const actual = hand.actualAction, advised = hand.advice?.action;
    if (!actual || !advised) continue;
    const street = hand.table.street;
    const opportunity = `${street}:${advised}`;
    opportunities.set(opportunity, (opportunities.get(opportunity) ?? 0) + 1);
    if (actual === advised) continue;
    const table = normalizedTable(hand.table);
    if (table.toCall >= table.stack && (
      (actual === "Call" && advised === "All-in") || (actual === "All-in" && advised === "Call")
    )) continue;

    const id = `${opportunity}:${actual}`;
    const { spot, loss } = assessMistake(hand, actual, advised);
    const potBB = table.pot / table.bigBlind;
    const estimatedBB = loss ?? (Number.isFinite(potBB) && potBB > 0 ? Math.min(1, potBB) : 1);
    const existing = leaks.get(id);
    const leak = existing?.leak ?? {
      id, actual, advised, street, spot, title: `${actual} instead of ${advised}`,
      mistakes: 0, reviewed: 0, estimatedBB: 0, fallbackCount: 0, hand,
    };
    leak.mistakes++;
    leak.estimatedBB += estimatedBB;
    if (loss === undefined) leak.fallbackCount++;
    const replace = !existing || (spot && !leak.spot) ||
      (Boolean(spot) === Boolean(leak.spot) && (
        estimatedBB > existing.representativeLoss ||
        (estimatedBB === existing.representativeLoss && hand.id.localeCompare(leak.hand.id) < 0)
      ));
    if (replace) {
      leak.hand = hand;
      leak.spot = spot;
    }
    leaks.set(id, { leak, representativeLoss: replace ? estimatedBB : existing.representativeLoss });
  }
  return [...leaks.values()].map(({ leak }) => ({
    ...leak, reviewed: opportunities.get(`${leak.street}:${leak.advised}`)!,
  })).sort((a, b) => b.estimatedBB - a.estimatedBB || b.mistakes - a.mistakes || a.id.localeCompare(b.id));
}
