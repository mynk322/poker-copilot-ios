import { normalizedTable } from "./betting";
import {
  acceptsLeakDrillAction,
  drillActionTitle,
  evaluateLeakDrillSpot,
  isDrillDecision,
} from "./leak-drills";
import type { LeakDrillEvaluation, LeakDrillSpot } from "./leak-drills";
import type { LeakTarget } from "./leak-finder";
import { localDay, previousDay, seedOf, seeded } from "./spots";
import type { Choice, TrainerHistory } from "./spots";
import type { Player, Style, TableState } from "./types";

export const QUICK_DRILL_DURATION_SEC = 60;
export const QUICK_DRILL_HAND_COUNT = 5;
export const QUICK_DRILL_KEY = "river.web.quick-drill.v1";

export interface SprintHandResult {
  spotId: string;
  action: Choice;
  bestAction: Choice;
  isOptimal: boolean;
  chosenEV: number;
  bestEV: number;
  evDelta: number;
  nextStreak: number;
  multiplier: 1 | 2 | 3;
  points: number;
}

export function sprintVerdict(table: TableState, result: Pick<SprintHandResult, "action" | "isOptimal">): string {
  return result.isOptimal ? `Optimal ${drillActionTitle(table, result.action).toLowerCase()}` : "EV leak spotted";
}

export interface SprintSummary {
  score: number;
  optimalCount: number;
  answeredCount: number;
  totalHands: number;
  maxStreak: number;
  maxMultiplier: 1 | 2 | 3;
  totalEvDeltaBB: number;
  accuracyPct: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  completedInTime: boolean;
}

export interface QuickDrillStats {
  sprintsCompleted: number;
  totalHands: number;
  totalOptimal: number;
  bestScore: number;
  bestStreak: number;
  bestTimeSec: number | null;
  lastSprintDay: string | null;
}

interface SprintSpec {
  key: string;
  title: string;
  category: string;
  hole: [string, string];
  board: string[];
  pot: number;
  bet: number;
  stack: number;
  style: Style;
  range?: string;
}

const SPRINT_SPECS: readonly SprintSpec[] = [
  // Preflop spots
  {
    key: "pf-btn-premium",
    title: "3-bet for value in position",
    category: "Preflop · Value 3-bet",
    hole: ["As", "Kd"],
    board: [],
    pot: 5.5,
    bet: 3,
    stack: 100,
    style: "Regular",
  },
  {
    key: "pf-bb-trash",
    title: "Discipline from the big blind",
    category: "Preflop · BB defense",
    hole: ["7s", "2d"],
    board: [],
    pot: 5.5,
    bet: 4,
    stack: 100,
    style: "Tight",
  },
  {
    key: "pf-suited-ace",
    title: "Suited ace facing a steal",
    category: "Preflop · Facing open",
    hole: ["Ah", "5h"],
    board: [],
    pot: 4,
    bet: 2.5,
    stack: 100,
    style: "Aggressive",
  },
  {
    key: "pf-pocket-queens",
    title: "Big pair vs early open",
    category: "Preflop · Premium pair",
    hole: ["Qh", "Qs"],
    board: [],
    pot: 4.5,
    bet: 3,
    stack: 100,
    style: "Regular",
  },
  {
    key: "pf-weak-offsuit",
    title: "Dominated king facing tight open",
    category: "Preflop · Dominated hand",
    hole: ["Kc", "6d"],
    board: [],
    pot: 5,
    bet: 3.5,
    stack: 100,
    style: "Tight",
  },
  // Flop spots
  {
    key: "fl-overpair",
    title: "Overpair on a dry jack-high flop",
    category: "Flop · Overpair value",
    hole: ["Qh", "Qs"],
    board: ["Jc", "7d", "2h"],
    pot: 18,
    bet: 6,
    stack: 90,
    style: "Regular",
  },
  {
    key: "fl-second-pair",
    title: "Second pair facing heavy pressure",
    category: "Flop · Under pressure",
    hole: ["Qs", "9d"],
    board: ["Kh", "9c", "2s"],
    pot: 24,
    bet: 10,
    stack: 85,
    style: "Tight",
  },
  {
    key: "fl-nut-flush-draw",
    title: "Nut flush draw with overcards",
    category: "Flop · Equity draw",
    hole: ["As", "Js"],
    board: ["Ks", "7s", "3d"],
    pot: 16,
    bet: 5,
    stack: 92,
    style: "Recreational",
  },
  {
    key: "fl-air-multi",
    title: "Missed connector vs pot-sized lead",
    category: "Flop · Fold equity",
    hole: ["8s", "7s"],
    board: ["Ac", "Kd", "2h"],
    pot: 20,
    bet: 14,
    stack: 80,
    style: "Tight",
  },
  // Turn spots
  {
    key: "tn-cheap-draw",
    title: "Nut flush draw at a great price",
    category: "Turn · Pot odds",
    hole: ["As", "Js"],
    board: ["Ks", "7s", "2d", "4h"],
    pot: 24,
    bet: 4,
    stack: 76,
    style: "Regular",
  },
  {
    key: "tn-top-two",
    title: "Top two pair on a wet turn",
    category: "Turn · Value protection",
    hole: ["Ah", "Qd"],
    board: ["Ac", "Qs", "8h", "5h"],
    pot: 28,
    bet: 10,
    stack: 82,
    style: "Aggressive",
  },
  {
    key: "tn-underpair-overbet",
    title: "Small pair facing a turn barrel",
    category: "Turn · Tough fold",
    hole: ["6c", "6d"],
    board: ["As", "Kh", "9c", "Jd"],
    pot: 30,
    bet: 18,
    stack: 70,
    style: "Tight",
  },
  // River spots (explicit opponent ranges so evaluation is always deterministic)
  {
    key: "rv-bluff-catch",
    title: "Top pair facing an aggressive river bet",
    category: "River · Bluff catching",
    hole: ["Ah", "Jd"],
    board: ["Ac", "9s", "7h", "4c", "2d"],
    pot: 40,
    bet: 8,
    stack: 60,
    style: "Aggressive",
    range:
      "AA,KK,QQ,JJ,TT,99,77,44,22,AK,AQ,AJ,AT,A9,A8,A7,A6,A5,A4,A3,A2,KQ,KJ,KT,K9,QJ,QT,Q9,JT,J9,T9,98,87,76,65,54,86,85,64",
  },
  {
    key: "rv-nut-flush",
    title: "Maximize value with the nuts",
    category: "River · Thin & thick value",
    hole: ["As", "Ks"],
    board: ["Qs", "Js", "Ts", "2d", "3c"],
    pot: 40,
    bet: 15,
    stack: 65,
    style: "Recreational",
    range:
      "AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AQ,AJ,AT,A9,A8,KQ,KJ,KT,K9,QJ,QT,Q9,JT,J9,T9,98,87,76,65,54",
  },
  {
    key: "rv-busted-draw",
    title: "Missed draw facing a river value bet",
    category: "River · Clean fold",
    hole: ["Th", "9h"],
    board: ["Kh", "7h", "2c", "Qd", "3s"],
    pot: 36,
    bet: 18,
    stack: 55,
    style: "Regular",
    range: "KK,QQ,77,AK,KQ,KJ,KT,AQ,QJ,JT,87",
  },
];

const SUITS = "shcd";

function rotateCard(card: string, offset: number): string {
  const suitIndex = SUITS.indexOf(card[1]);
  if (suitIndex < 0) return card;
  return `${card[0]}${SUITS[(suitIndex + offset) % 4]}`;
}

function buildSpotFromSpec(spec: SprintSpec, suitOffset: number): LeakDrillSpot {
  const preflop = spec.board.length === 0;
  const street = preflop
    ? 0
    : spec.board.length === 3
      ? 1
      : spec.board.length === 4
        ? 2
        : 3;
  const posted = preflop ? 1 : 0;
  const villainIndex = preflop ? 3 : 1;
  const players: Player[] = Array.from({ length: 5 }, (_, i) => {
    const isVillain = i === villainIndex;
    return {
      id: `sprint-${spec.key}-${i}`,
      name: `Player ${i + 1}`,
      style: isVillain ? spec.style : "Unknown",
      stack: spec.stack,
      active: isVillain,
      preflop: isVillain ? (preflop ? "raised" : "called") : "unknown",
      action: isVillain ? (preflop ? "none" : "bet") : "none",
      committed: isVillain ? spec.bet : 0,
      range: isVillain ? spec.range : undefined,
    };
  });
  const rotatedBoard = spec.board.map((c) => rotateCard(c, suitOffset));
  const board: (string | null)[] = [
    ...rotatedBoard,
    ...Array(5 - rotatedBoard.length).fill(null),
  ];
  const table: TableState = {
    hero: [rotateCard(spec.hole[0], suitOffset), rotateCard(spec.hole[1], suitOffset)],
    board,
    street,
    players,
    dealer: preflop ? 4 : 0,
    smallBlind: 0.5,
    bigBlind: 1,
    pot: spec.pot,
    toCall: Math.max(0, spec.bet - posted),
    stack: spec.stack,
    currency: "USD",
    example: false,
    bettingConfirmed: true,
    minRaise: Math.max(1, spec.bet * 2),
    committed: posted,
    aggressor: false,
  };
  const id = `sprint:${spec.key}`;
  return {
    id,
    isStarter: true,
    title: spec.title,
    category: spec.category,
    reason: "60-Second Quick Drill Sprint spot.",
    table,
    seed: seedOf(`${id}:${suitOffset}`),
    sourceTags: [],
  };
}

function pickRandom<T>(items: readonly T[], count: number, rand: () => number): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/**
 * Builds a balanced 5-hand Quick Drill Sprint (2 preflop + 1 flop + 1 turn + 1 river),
 * shuffled with deterministic suit rotation so every sprint feels fresh and legal.
 */
export function buildQuickDrillSprint(seed = Date.now()): LeakDrillSpot[] {
  const rand = seeded(seed >>> 0);
  const suitOffset = Math.floor(rand() * 4);
  const preflopSpecs = SPRINT_SPECS.filter((s) => s.board.length === 0);
  const flopSpecs = SPRINT_SPECS.filter((s) => s.board.length === 3);
  const turnSpecs = SPRINT_SPECS.filter((s) => s.board.length === 4);
  const riverSpecs = SPRINT_SPECS.filter((s) => s.board.length === 5);

  const chosen = [
    ...pickRandom(preflopSpecs, 2, rand),
    ...pickRandom(flopSpecs, 1, rand),
    ...pickRandom(turnSpecs, 1, rand),
    ...pickRandom(riverSpecs, 1, rand),
  ];

  const shuffled = pickRandom(chosen, QUICK_DRILL_HAND_COUNT, rand);
  return shuffled.map((spec) => buildSpotFromSpec(spec, suitOffset));
}

const TARGET_PRACTICE = [
  ["pf-bb-trash", "pf-suited-ace", "pf-btn-premium"],
  ["fl-air-multi", "fl-nut-flush-draw", "fl-overpair"],
  ["tn-underpair-overbet", "tn-cheap-draw", "tn-top-two"],
  ["rv-busted-draw", "rv-bluff-catch", "rv-nut-flush"],
] as const;
const TARGET_CALL_RANGES = ["77-JJ,AT-AK", undefined, undefined, "KdQd,AdKh,AsQs"] as const;

function targetPracticeSpot(target: LeakTarget): LeakDrillSpot {
  const free = target.advised === "Check" || target.advised === "Bet";
  const idea = target.advised === "Fold" || target.advised === "Check" ? 0
    : target.advised === "Call" ? 1 : 2;
  const key = TARGET_PRACTICE[target.street][idea];
  const base = buildSpotFromSpec(SPRINT_SPECS.find((spec) => spec.key === key)!, 0);
  const range = target.advised === "Call" ? TARGET_CALL_RANGES[target.street] : undefined;
  if (range) {
    return {
      ...base, table: {
        ...base.table, players: base.table.players.map((p) => p.active ? { ...p, range } : p),
      },
    };
  }
  if (!free) return base;
  return {
    ...base, table: {
      ...base.table, toCall: 0, minRaise: base.table.bigBlind,
      players: base.table.players.map((p) => ({
        ...p, committed: 0, action: "checked", preflop: "limped",
      })),
    },
  };
}

function rotateRange(range: string | undefined, offset: number) {
  return range?.replace(/(^|[\s,])([2-9TJQKA][shcd])([2-9TJQKA][shcd])(?=[:\s,]|$)/g,
    (_, separator: string, a: string, b: string) => separator + rotateCard(a, offset) + rotateCard(b, offset));
}

export function buildTargetedQuickDrillSprint(target: LeakTarget, seed = Date.now()): LeakDrillSpot[] {
  const exact = target.spot && isDrillDecision(target.spot.table) ? target.spot : undefined;
  const base = exact ?? targetPracticeSpot(target);
  const table = normalizedTable(base.table);
  const rand = seeded(seed >>> 0);
  const rotations = pickRandom([1, 2, 3, 0], 4, rand);
  const spots = exact ? [exact] : [];
  const prefix = exact?.id ?? `practice:${target.street}:${target.title}`;
  while (spots.length < QUICK_DRILL_HAND_COUNT) {
    const i = spots.length;
    const offset = rotations[i % rotations.length];
    const id = `${prefix}:variation:${i + 1}`;
    spots.push({
      id, isStarter: !exact, category: target.title,
      title: "Practice the same decision",
      reason: exact ? "Same spot with a different price and suits." : "Similar practice spot; the saved hand could not be replayed.",
      seed: seedOf(`${id}:${seed}`), sourceTags: [],
      table: {
        ...table,
        pot: table.pot + (i + 1) * Math.max(table.bigBlind * 0.25, table.pot * 0.025),
        hero: [table.hero[0] && rotateCard(table.hero[0], offset), table.hero[1] && rotateCard(table.hero[1], offset)],
        board: table.board.map((card) => card && rotateCard(card, offset)),
        players: table.players.map((p) => ({ ...p, range: rotateRange(p.range, offset) })),
      },
    });
  }
  return spots;
}

export function allSprintSpecsAsSpots(): LeakDrillSpot[] {
  return SPRINT_SPECS.map((spec) => buildSpotFromSpec(spec, 0));
}

export function evaluateQuickDrillSpot(
  spot: LeakDrillSpot,
  trials = 2500,
): LeakDrillEvaluation {
  if (!isDrillDecision(spot.table)) {
    throw new Error("Sprint spot is not a legal decision.");
  }
  return evaluateLeakDrillSpot(spot, { trials });
}

export function streakMultiplier(consecutiveOptimal: number): 1 | 2 | 3 {
  if (consecutiveOptimal >= 3) return 3;
  if (consecutiveOptimal === 2) return 2;
  return 1;
}

export function evDeltaBB(
  evaluation: LeakDrillEvaluation,
  action: Choice,
): number {
  const bestRow = evaluation.values.find((v) => v.action === evaluation.best);
  const chosenRow = evaluation.values.find((v) => v.action === action);
  if (!bestRow || !chosenRow) return 0;
  const diff = chosenRow.value - bestRow.value;
  return Math.abs(diff) < 0.005 ? 0 : diff;
}

export function scoreSprintHand(
  spotId: string,
  evaluation: LeakDrillEvaluation,
  action: Choice,
  currentStreak: number,
): SprintHandResult {
  const bestRow = evaluation.values.find((v) => v.action === evaluation.best)!;
  const chosenRow = evaluation.values.find((v) => v.action === action)!;
  const isOptimal = acceptsLeakDrillAction(evaluation, action);
  const nextStreak = isOptimal ? currentStreak + 1 : 0;
  const multiplier = isOptimal ? streakMultiplier(nextStreak) : 1;
  const points = isOptimal ? 100 * multiplier : 0;
  return {
    spotId,
    action,
    bestAction: evaluation.best,
    isOptimal,
    chosenEV: chosenRow.value,
    bestEV: bestRow.value,
    evDelta: evDeltaBB(evaluation, action),
    nextStreak,
    multiplier,
    points,
  };
}

export function summarizeSprint(
  results: readonly SprintHandResult[],
  elapsedSeconds: number,
  durationSeconds = QUICK_DRILL_DURATION_SEC,
): SprintSummary {
  const clampedElapsed = Math.max(0, Math.min(durationSeconds, elapsedSeconds));
  const score = results.reduce((sum, r) => sum + r.points, 0);
  const optimalCount = results.filter((r) => r.isOptimal).length;
  const answeredCount = results.length;
  const maxStreak = results.reduce((max, r) => Math.max(max, r.nextStreak), 0);
  const maxMultiplier = maxStreak > 0 ? streakMultiplier(maxStreak) : 1;
  const totalEvDeltaBB = results.reduce((sum, r) => sum + r.evDelta, 0);
  const accuracyPct =
    answeredCount > 0 ? Math.round((optimalCount / answeredCount) * 100) : 0;
  return {
    score,
    optimalCount,
    answeredCount,
    totalHands: QUICK_DRILL_HAND_COUNT,
    maxStreak,
    maxMultiplier,
    totalEvDeltaBB: Math.abs(totalEvDeltaBB) < 0.005 ? 0 : totalEvDeltaBB,
    accuracyPct,
    elapsedSeconds: Math.round(clampedElapsed * 10) / 10,
    remainingSeconds: Math.round(Math.max(0, durationSeconds - clampedElapsed) * 10) / 10,
    completedInTime:
      answeredCount >= QUICK_DRILL_HAND_COUNT && clampedElapsed < durationSeconds,
  };
}

export const EMPTY_QUICK_DRILL_STATS: QuickDrillStats = {
  sprintsCompleted: 0,
  totalHands: 0,
  totalOptimal: 0,
  bestScore: 0,
  bestStreak: 0,
  bestTimeSec: null,
  lastSprintDay: null,
};

export function readQuickDrillStats(): QuickDrillStats {
  try {
    const raw = JSON.parse(localStorage.getItem(QUICK_DRILL_KEY) || "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ...EMPTY_QUICK_DRILL_STATS };
    }
    const r = raw as Record<string, unknown>;
    const nonNegInt = (v: unknown): v is number =>
      typeof v === "number" && Number.isInteger(v) && v >= 0;
    if (
      !nonNegInt(r.sprintsCompleted) ||
      !nonNegInt(r.totalHands) ||
      !nonNegInt(r.totalOptimal) ||
      r.totalOptimal > r.totalHands ||
      !nonNegInt(r.bestScore) ||
      !nonNegInt(r.bestStreak)
    ) {
      return { ...EMPTY_QUICK_DRILL_STATS };
    }
    const bestTimeSec =
      r.bestTimeSec === null || r.bestTimeSec === undefined
        ? null
        : typeof r.bestTimeSec === "number" &&
            Number.isFinite(r.bestTimeSec) &&
            r.bestTimeSec > 0 &&
            r.bestTimeSec <= QUICK_DRILL_DURATION_SEC
          ? r.bestTimeSec
          : null;
    const lastSprintDay =
      typeof r.lastSprintDay === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.lastSprintDay) &&
      localDay(new Date(`${r.lastSprintDay}T12:00:00`)) === r.lastSprintDay
        ? r.lastSprintDay
        : null;
    return {
      sprintsCompleted: r.sprintsCompleted,
      totalHands: r.totalHands,
      totalOptimal: r.totalOptimal,
      bestScore: r.bestScore,
      bestStreak: r.bestStreak,
      bestTimeSec,
      lastSprintDay,
    };
  } catch {
    return { ...EMPTY_QUICK_DRILL_STATS };
  }
}

export function writeQuickDrillStats(stats: QuickDrillStats): boolean {
  try {
    localStorage.setItem(QUICK_DRILL_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

export function recordQuickDrillSprint(
  prev: QuickDrillStats,
  summary: SprintSummary,
  day = localDay(),
): QuickDrillStats {
  const nextBestTime =
    summary.completedInTime && summary.elapsedSeconds > 0
      ? prev.bestTimeSec === null
        ? summary.elapsedSeconds
        : Math.min(prev.bestTimeSec, summary.elapsedSeconds)
      : prev.bestTimeSec;
  return {
    sprintsCompleted: prev.sprintsCompleted + 1,
    totalHands: prev.totalHands + summary.answeredCount,
    totalOptimal: prev.totalOptimal + summary.optimalCount,
    bestScore: Math.max(prev.bestScore, summary.score),
    bestStreak: Math.max(prev.bestStreak, summary.maxStreak),
    bestTimeSec: nextBestTime,
    lastSprintDay: day,
  };
}

/**
 * Combined study streak across Daily Spot Trainer (5/5 days) and all study days
 * recorded by Leak Drills, Quick Drill Sprints, and Range Trainer.
 */
export function combinedStudyStreak(
  history: TrainerHistory,
  studyDays: Set<string>,
  today: string,
): number {
  const days = new Set<string>(studyDays);
  for (const [day, run] of Object.entries(history)) {
    if (run.choices.length === 5) days.add(day);
  }
  let day = days.has(today) ? today : previousDay(today);
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day = previousDay(day);
  }
  return streak;
}
