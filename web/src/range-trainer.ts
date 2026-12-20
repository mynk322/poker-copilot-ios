import type { LeakDrillProgressMap, LeakSpotProgress } from "./leak-drills";
import {
  HAND_CLASSES,
  POSITIONS,
  handCategory,
  handExplanation,
  normalizeSpot,
  recommendHand,
} from "./preflop";
import type { Position, RangeAction, RangeSpot } from "./preflop";
import { seeded } from "./spots";

export const RANGE_TRAINER_KEY = "river.web.range-trainer.v1";
export const RANGE_QUIZ_HAND_COUNT = 8;

export interface RangeDecisionResult {
  hand: string;
  guess: RangeAction;
  expected: RangeAction;
  correct: boolean;
  category: string;
  explanation: string;
}

export interface PositionAccuracy {
  attempts: number;
  correct: number;
}

export interface RangeTrainerStats {
  attempts: number;
  correct: number;
  currentStreak: number;
  bestStreak: number;
  roundsCompleted: number;
  byPosition: Partial<Record<Position, PositionAccuracy>>;
}

export function availableRangeActions(input: RangeSpot): RangeAction[] {
  const spot = normalizeSpot(input);
  if (spot.scenario === "open" || spot.position === "SB") {
    return ["Raise", "Fold"];
  }
  return ["Raise", "Call", "Fold"];
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Picks a balanced, educational set of starting-hand classes for the active
 * preflop spot, favoring borderline fold hands adjacent to the playable range.
 */
export function buildRangeQuizDeck(
  input: RangeSpot,
  count = RANGE_QUIZ_HAND_COUNT,
  seed = Date.now(),
): string[] {
  const spot = normalizeSpot(input);
  const rand = seeded(seed >>> 0);
  const actions = HAND_CLASSES.map((hand) => recommendHand(hand, spot));

  const raises: string[] = [];
  const calls: string[] = [];
  const borderlineFolds: string[] = [];
  const deepFolds: string[] = [];

  for (let index = 0; index < HAND_CLASSES.length; index++) {
    const hand = HAND_CLASSES[index];
    const action = actions[index];
    if (action === "Raise") {
      raises.push(hand);
    } else if (action === "Call") {
      calls.push(hand);
    } else {
      const row = Math.floor(index / 13);
      const col = index % 13;
      const neighbors = [
        row > 0 ? (row - 1) * 13 + col : -1,
        row < 12 ? (row + 1) * 13 + col : -1,
        col > 0 ? row * 13 + (col - 1) : -1,
        col < 12 ? row * 13 + (col + 1) : -1,
      ];
      const touchesPlayable = neighbors.some(
        (n) => n >= 0 && actions[n] !== "Fold",
      );
      if (touchesPlayable) borderlineFolds.push(hand);
      else deepFolds.push(hand);
    }
  }

  const targetCount = Math.max(1, Math.min(count, HAND_CLASSES.length));
  const picked: string[] = [];
  const pickFrom = (pool: string[], take: number) => {
    for (const h of shuffle(pool, rand).slice(0, take)) {
      if (picked.length < targetCount && !picked.includes(h)) picked.push(h);
    }
  };

  if (calls.length > 0) {
    const raiseTarget = Math.max(1, Math.round(targetCount * 0.3));
    const callTarget = Math.max(1, Math.round(targetCount * 0.35));
    const foldTarget = Math.max(1, targetCount - raiseTarget - callTarget);
    pickFrom(raises, raiseTarget);
    pickFrom(calls, callTarget);
    pickFrom(borderlineFolds, Math.ceil(foldTarget * 0.75));
    pickFrom(deepFolds, targetCount - picked.length);
  } else {
    const raiseTarget = Math.max(1, Math.ceil(targetCount * 0.5));
    const foldTarget = targetCount - raiseTarget;
    pickFrom(raises, raiseTarget);
    pickFrom(borderlineFolds, Math.ceil(foldTarget * 0.75));
    pickFrom(deepFolds, targetCount - picked.length);
  }

  // Fill any remainder from all remaining hands if a bucket was small
  if (picked.length < targetCount) {
    const remaining = HAND_CLASSES.filter((h) => !picked.includes(h));
    pickFrom(remaining, targetCount - picked.length);
  }

  return shuffle(picked, rand);
}

export function checkRangeDecision(
  hand: string,
  input: RangeSpot,
  guess: RangeAction,
): RangeDecisionResult {
  const spot = normalizeSpot(input);
  const expected = recommendHand(hand, spot);
  return {
    hand,
    guess,
    expected,
    correct: guess === expected,
    category: handCategory(hand),
    explanation: handExplanation(hand, spot),
  };
}

export function rangeSpotKey(input: RangeSpot, hand: string): string {
  const spot = normalizeSpot(input);
  return `range:${spot.size}:${spot.scenario}:${spot.position}:${spot.opener}:${hand}`;
}

export function recordRangeDecisionIntoLeakProgress(
  progress: LeakDrillProgressMap,
  input: RangeSpot,
  hand: string,
  guess: RangeAction,
): LeakDrillProgressMap {
  const spot = normalizeSpot(input);
  const expected = recommendHand(hand, spot);
  const isCorrect = guess === expected;
  const key = rangeSpotKey(spot, hand);
  const prev = progress[key] ?? { attempts: 0, correct: 0, streak: 0 };
  const next: LeakSpotProgress = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (isCorrect ? 1 : 0),
    streak: isCorrect ? prev.streak + 1 : 0,
    lastAction: guess,
  };
  return { ...progress, [key]: next };
}

export const EMPTY_RANGE_TRAINER_STATS: RangeTrainerStats = {
  attempts: 0,
  correct: 0,
  currentStreak: 0,
  bestStreak: 0,
  roundsCompleted: 0,
  byPosition: {},
};

const nonNegInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

export function readRangeTrainerStats(): RangeTrainerStats {
  try {
    const raw = JSON.parse(localStorage.getItem(RANGE_TRAINER_KEY) || "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ...EMPTY_RANGE_TRAINER_STATS, byPosition: {} };
    }
    const r = raw as Record<string, unknown>;
    if (
      !nonNegInt(r.attempts) ||
      !nonNegInt(r.correct) ||
      r.correct > r.attempts ||
      !nonNegInt(r.currentStreak) ||
      !nonNegInt(r.bestStreak) ||
      !nonNegInt(r.roundsCompleted)
    ) {
      return { ...EMPTY_RANGE_TRAINER_STATS, byPosition: {} };
    }
    const byPosition: Partial<Record<Position, PositionAccuracy>> = {};
    if (r.byPosition && typeof r.byPosition === "object" && !Array.isArray(r.byPosition)) {
      for (const pos of POSITIONS) {
        const entry = (r.byPosition as Record<string, unknown>)[pos];
        if (entry && typeof entry === "object" && !Array.isArray(entry)) {
          const e = entry as Record<string, unknown>;
          if (nonNegInt(e.attempts) && nonNegInt(e.correct) && e.correct <= e.attempts) {
            byPosition[pos] = { attempts: e.attempts, correct: e.correct };
          }
        }
      }
    }
    return {
      attempts: r.attempts,
      correct: r.correct,
      currentStreak: r.currentStreak,
      bestStreak: r.bestStreak,
      roundsCompleted: r.roundsCompleted,
      byPosition,
    };
  } catch {
    return { ...EMPTY_RANGE_TRAINER_STATS, byPosition: {} };
  }
}

export function writeRangeTrainerStats(stats: RangeTrainerStats): boolean {
  try {
    localStorage.setItem(RANGE_TRAINER_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

export function recordRangeAnswer(
  prev: RangeTrainerStats,
  position: Position,
  correct: boolean,
): RangeTrainerStats {
  const nextStreak = correct ? prev.currentStreak + 1 : 0;
  const posPrev = prev.byPosition[position] ?? { attempts: 0, correct: 0 };
  return {
    ...prev,
    attempts: prev.attempts + 1,
    correct: prev.correct + (correct ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak, nextStreak),
    byPosition: {
      ...prev.byPosition,
      [position]: {
        attempts: posPrev.attempts + 1,
        correct: posPrev.correct + (correct ? 1 : 0),
      },
    },
  };
}

export function recordRangeRoundComplete(
  prev: RangeTrainerStats,
): RangeTrainerStats {
  return {
    ...prev,
    roundsCompleted: prev.roundsCompleted + 1,
  };
}

export function rangeAccuracyLabel(attempts: number, correct: number): string {
  if (attempts <= 0) return "—";
  return `${Math.round((correct / attempts) * 100)}%`;
}
