import { analyze } from "./engine";
import { bettingLimits, chipStep, inferredCommitment, normalizedTable } from "./betting";
import { tagKey } from "./journal";
import { assumeMissingRiverBettingRanges, localDay, seedOf, seeded } from "./spots";
import type { Choice } from "./spots";
import { BOARD_COUNT, STREETS, position, seatPosition, tableError } from "./types";
import type { Player, ReviewAction, SavedHand, Style, TableState } from "./types";

export const LEAK_DRILLS_KEY = "river.web.leak-drills.v1";
export const LEAK_STUDY_DAYS_KEY = "river.web.leak-drill-study-days.v1";

export function readLeakStudyDays(): Set<string> {
  try {
    const days: unknown = JSON.parse(localStorage.getItem(LEAK_STUDY_DAYS_KEY) || "[]");
    return new Set(Array.isArray(days) ? days.filter((day): day is string =>
      typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      localDay(new Date(`${day}T12:00:00`)) === day
    ) : []);
  } catch {
    return new Set();
  }
}

export function writeLeakStudyDays(days: Set<string>): boolean {
  try {
    localStorage.setItem(LEAK_STUDY_DAYS_KEY, JSON.stringify([...days]));
    return true;
  } catch {
    return false;
  }
}

export interface LeakDrillEV {
  action: Choice;
  value: number;
}

export interface LeakDrillEvaluation {
  values: LeakDrillEV[];
  best: Choice;
  equity: number;
  hand: string;
  explanation: string;
  assumedUniformRiver: boolean;
}

export interface LeakDrillSpot {
  id: string;
  isStarter: boolean;
  title: string;
  category: string;
  reason: string;
  table: TableState;
  seed: number;
  originalAction?: ReviewAction;
  advisedAction?: ReviewAction;
  sourceTags: string[];
}

export interface LeakDrillDeck {
  spots: LeakDrillSpot[];
  isStarter: boolean;
  topFocus: string;
}

export interface LeakSpotProgress {
  attempts: number;
  correct: number;
  streak: number;
  lastAction?: Choice;
}

export type LeakDrillProgressMap = Record<string, LeakSpotProgress>;

const CHOICES: readonly Choice[] = ["Fold", "Call", "Raise"];

export function formatBB(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(Number(rounded.toFixed(2)));
}

export function formatSignedBB(value: number): string {
  const rounded = Math.abs(value) < 0.005 ? 0 : value;
  const sign = rounded >= 0 ? "+" : "−";
  return `${sign}${Math.abs(rounded).toFixed(2)} BB`;
}

export function drillCallCost(table: TableState): number {
  const t = normalizedTable(table);
  return Math.min(t.toCall, t.stack);
}

export function drillRaiseTo(table: TableState): number {
  const t = normalizedTable(table);
  const limits = bettingLimits(t);
  const step = Math.max(0.01, chipStep(t.bigBlind));
  const target = Math.round((limits.current * 2.5) / step) * step;
  const rounded = Math.round(target * 100) / 100;
  return Math.min(limits.maximum, Math.max(limits.minimum, rounded));
}

export function drillActionAvailable(table: TableState, action: Choice): boolean {
  const t = normalizedTable(table);
  const callCost = Math.min(t.toCall, t.stack);
  if (action === "Fold") return callCost > 0;
  if (action === "Call") return true;
  return bettingLimits(t).canRaise;
}

export function drillActionTitle(table: TableState, action: Choice): string {
  const t = normalizedTable(table);
  const callCost = Math.min(t.toCall, t.stack);
  const currentBet = (t.committed || 0) + t.toCall;
  if (action === "Call" && callCost === 0) return "Check";
  if (action === "Raise" && currentBet === 0) return "Bet";
  return action;
}

export function drillSpotLabels(spot: LeakDrillSpot) {
  const t = normalizedTable(spot.table);
  const limits = bettingLimits(t);
  const callCost = Math.min(t.toCall, t.stack);
  const raiseTo = drillRaiseTo(t);
  const bb = (chips: number) => `${formatBB(chips / t.bigBlind)} BB`;
  const activeOpponents = t.players.filter((p) => p.active);
  const opponentSummary =
    activeOpponents.length === 1
      ? `${activeOpponents[0].style} opponent`
      : `${activeOpponents.length} opponents: ${activeOpponents.map((p) => p.style).join(", ")}`;
  return {
    street: STREETS[t.street],
    heroPosition: position(t),
    potLabel: bb(t.pot),
    stackLabel: bb(t.stack),
    toCallLabel: callCost === 0 ? "No bet to call" : `${bb(callCost)} to call`,
    raiseToLabel: limits.canRaise ? bb(raiseTo) : "Unavailable",
    opponentSummary,
  };
}

export function isDrillDecision(input: TableState): boolean {
  if (tableError(input)) return false;
  const t = normalizedTable(input);
  if (
    !Number.isFinite(t.bigBlind) ||
    t.bigBlind <= 0 ||
    !Number.isFinite(t.stack) ||
    t.stack <= 0 ||
    !Number.isFinite(t.pot) ||
    t.pot <= 0
  ) {
    return false;
  }
  const active = t.players.filter((p) => p.active);
  if (!active.length) return false;
  const currentBet = (t.committed || 0) + t.toCall;
  const amounts = [
    t.pot,
    t.toCall,
    t.stack,
    t.committed || 0,
    t.bigBlind,
    t.smallBlind,
    currentBet,
    ...active.flatMap((p) => [p.committed || 0, p.stack]),
  ];
  if (!amounts.every((a) => Number.isFinite(a) && a >= 0 && Number.isFinite(a / t.bigBlind))) {
    return false;
  }
  const limits = bettingLimits(t);
  if (!(t.toCall > 0 || limits.canRaise)) return false;
  const advanced = active.filter(
    (p) =>
      p.preflop === "fourBet" ||
      p.preflop === "squeeze" ||
      (p.preflop === "threeBet" &&
        (active.filter((o) => o.preflop === "threeBet").length > 1 ||
          (t.street === 0 && currentBet >= 20 * t.bigBlind && p.stack > 0))),
  );
  if (advanced.some((p) => !p.range?.trim())) return false;
  if (t.street === 3 && t.toCall > 0) {
    const labeledBettors = active.filter((p) =>
      ["bet", "raised"].includes(p.action || ""),
    );
    const possibleBettors = labeledBettors.length
      ? labeledBettors
      : active.filter((p) => !["called", "checked"].includes(p.action || ""));
    if (!possibleBettors.length) return false;
  }
  return true;
}

export function acceptsLeakDrillAction(evaluation: LeakDrillEvaluation, action: Choice): boolean {
  const bestRow = evaluation.values.find((v) => v.action === evaluation.best);
  const chosenRow = evaluation.values.find((v) => v.action === action);
  if (!bestRow || !chosenRow) return false;
  return bestRow.value - chosenRow.value <= 0.1;
}

export function evaluateLeakDrillSpot(
  spot: LeakDrillSpot,
  options?: { assumeUniformRiver?: boolean; trials?: number },
): LeakDrillEvaluation {
  const assumeUniformRiver = Boolean(options?.assumeUniformRiver);
  const rawTable = assumeUniformRiver
    ? assumeMissingRiverBettingRanges(spot.table)
    : spot.table;
  const t = normalizedTable(rawTable);
  const analysis = analyze(t, options?.trials ?? 4500, seeded(spot.seed));
  const equity = analysis.equity;
  const limits = bettingLimits(t);
  const callCost = Math.min(t.toCall, t.stack);
  const activeOpponents = t.players.flatMap((p, i) =>
    p.active ? [{ p, seat: i + 1 }] : [],
  );
  const gap = 1e-6 * Math.max(1, t.bigBlind);
  const oppCommitments = activeOpponents.map(({ p, seat }) =>
    inferredCommitment(t, p, seat, limits.current),
  );
  if (
    t.toCall > 0 &&
    activeOpponents.length > 0 &&
    oppCommitments.every((c) => c < limits.current - gap)
  ) {
    if (activeOpponents.length === 1) {
      oppCommitments[0] = Math.max(oppCommitments[0], limits.current);
    } else {
      const unrecordedIdx = activeOpponents.findIndex(({ p }) => {
        if ((p.committed || 0) > 0) return false;
        const act = t.street === 0 ? p.preflop || "unknown" : p.action || "unknown";
        return act === "unknown" || act === "none";
      });
      if (unrecordedIdx >= 0) {
        oppCommitments[unrecordedIdx] = Math.max(
          oppCommitments[unrecordedIdx],
          limits.current,
        );
      }
    }
  }
  const heroTotal = (t.committed || 0) + callCost;
  const excessFromOpponents = oppCommitments.reduce((sum, c, idx) => {
    const p = activeOpponents[idx].p;
    const isCall =
      t.street === 0
        ? ["called", "limped"].includes(p.preflop || "")
        : p.action === "called";
    if (!(p.committed || 0) && p.stack === 0 && isCall) return sum;
    return sum + Math.max(0, c - heroTotal);
  }, 0);
  const unmatched = Math.max(t.toCall - callCost, excessFromOpponents);
  const potBB = Math.max(0, t.pot - unmatched) / t.bigBlind;

  const values: LeakDrillEV[] = [];
  if (callCost > 0) {
    values.push({ action: "Fold", value: 0 });
  }
  values.push({
    action: "Call",
    value: equity * potBB - (1 - equity) * (callCost / t.bigBlind),
  });
  if (limits.canRaise) {
    const raiseTo = drillRaiseTo(t);
    const heroCommitted = t.committed || 0;
    let opponentExtra = 0;
    let matchedTarget = heroCommitted;
    for (let idx = 0; idx < activeOpponents.length; idx++) {
      const { p } = activeOpponents[idx];
      const committed = oppCommitments[idx];
      const extra = Math.max(0, raiseTo - committed);
      const matched = Math.min(p.stack, extra);
      opponentExtra += matched / t.bigBlind;
      matchedTarget = Math.max(matchedTarget, Math.min(raiseTo, committed + matched));
    }
    const cost = (matchedTarget - heroCommitted) / t.bigBlind;
    values.push({
      action: "Raise",
      value: equity * (potBB + opponentExtra) - (1 - equity) * cost,
    });
  }

  if (!Number.isFinite(equity) || !values.every((v) => Number.isFinite(v.value))) {
    throw new Error("This spot could not be evaluated.");
  }

  const best = values.reduce((a, b) => (b.value > a.value ? b : a)).action;
  const share = `${Math.round(equity * 100)}%`;
  let explanation: string;
  if (best === "Fold") {
    explanation = `Your estimated ${share} equity is too low for the price of continuing. Folding avoids investing more.`;
  } else if (best === "Call" && callCost === 0) {
    explanation = `Checking realizes your estimated ${share} equity without putting in more chips.`;
  } else if (best === "Call") {
    explanation = `At ${share} estimated equity, calling gives you a better return than the other available choices.`;
  } else {
    explanation = `With ${share} estimated equity, putting in more at this size has the highest estimated return if called.`;
  }

  return {
    values,
    best,
    equity,
    hand: analysis.hand,
    explanation,
    assumedUniformRiver: assumeUniformRiver && t.street === 3 && t.players.some((p) => p.range === "*"),
  };
}

function starterSpot(
  key: string,
  title: string,
  category: string,
  hole: [string, string],
  boardCards: string[],
  pot: number,
  bet: number,
  style: Style,
  range?: string,
): LeakDrillSpot {
  const preflop = boardCards.length === 0;
  const street = preflop ? 0 : boardCards.length === 3 ? 1 : boardCards.length === 4 ? 2 : 3;
  const posted = preflop ? 1 : 0;
  const villainIndex = preflop ? 3 : 1; // 6-max: dealer=4 -> seat 4 (idx 3) is BTN, hero (seat 0) is BB; dealer=0 -> hero is BTN, seat 2 (idx 1) is BB.
  const players: Player[] = Array.from({ length: 5 }, (_, i) => {
    const isVillain = i === villainIndex;
    return {
      id: `starter-${key}-${i}`,
      name: `Player ${i + 1}`,
      style: isVillain ? style : "Unknown",
      stack: 100,
      active: isVillain,
      preflop: isVillain ? (preflop ? "raised" : "called") : "unknown",
      action: isVillain ? (preflop ? "none" : "bet") : "none",
      committed: isVillain ? bet : 0,
      range: isVillain ? range : undefined,
    };
  });
  const board: (string | null)[] = [
    ...boardCards,
    ...Array(5 - boardCards.length).fill(null),
  ];
  const table: TableState = {
    hero: [...hole],
    board,
    street,
    players,
    dealer: preflop ? 4 : 0,
    smallBlind: 0.5,
    bigBlind: 1,
    pot,
    toCall: bet - posted,
    stack: 100,
    currency: "USD",
    example: false,
    bettingConfirmed: true,
    minRaise: Math.max(1, bet * 2),
    committed: posted,
    aggressor: false,
  };
  const id = `starter:${key}`;
  return {
    id,
    isStarter: true,
    title,
    category,
    reason: "A common decision from the Starter Leak Pack.",
    table,
    seed: seedOf(id),
    sourceTags: [],
  };
}

export const STARTER_LEAK_SPOTS: LeakDrillSpot[] = [
  starterSpot("loose-defend", "Choose what to defend", "Loose preflop calls", ["7s", "2d"], [], 5.5, 4, "Tight"),
  starterSpot("weak-pair", "A pair under pressure", "Overcalling with one pair", ["Qs", "9d"], ["Kh", "9c", "2s"], 24, 10, "Tight"),
  starterSpot("draw-price", "Price out the draw", "Mispricing draws", ["As", "Js"], ["Ks", "7s", "2d", "4h"], 24, 4, "Regular"),
  starterSpot(
    "river-catch",
    "Catch it or let it go?",
    "River bluff-catching",
    ["Ah", "Jd"],
    ["Ac", "9s", "7h", "4c", "2d"],
    40,
    8,
    "Aggressive",
    "AA,KK,QQ,JJ,TT,99,77,44,22,AK,AQ,AJ,AT,A9,A8,A7,A6,A5,A4,A3,A2,KQ,KJ,KT,K9,QJ,QT,Q9,JT,J9,T9,98,87,76,65,54,86,85,64",
  ),
  starterSpot(
    "missed-value",
    "Get paid with your best",
    "Missed river value",
    ["As", "Ks"],
    ["Qs", "Js", "Ts", "2d", "3c"],
    40,
    15,
    "Recreational",
    "AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AQ,AJ,AT,A9,A8,KQ,KJ,KT,K9,QJ,QT,Q9,JT,J9,T9,98,87,76,65,54",
  ),
];

export function buildLeakDrillDeck(hands: SavedHand[]): LeakDrillDeck {
  const mistakeKey = tagKey("Mistake");
  const ranked = hands
    .flatMap((hand) => {
      const tagged = hand.tags.some((t) => tagKey(t) === mistakeKey);
      const differs = Boolean(
        hand.actualAction && hand.advice && hand.actualAction !== hand.advice.action,
      );
      if (!tagged && !differs) return [];
      const priority = tagged ? (differs ? 0 : 1) : 2;
      return [{ hand, priority, time: Date.parse(hand.date) || 0 }];
    })
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.time !== b.time) return b.time - a.time;
      return a.hand.id.localeCompare(b.hand.id);
    });

  const spots: LeakDrillSpot[] = [];
  for (const item of ranked) {
    if (spots.length >= 5) break;
    const clonedTable = structuredClone(item.hand.table);
    // Strip future hidden board cards from the drill snapshot just in case.
    for (let i = BOARD_COUNT[clonedTable.street]; i < 5; i++) {
      clonedTable.board[i] = null;
    }
    if (!isDrillDecision(clonedTable)) continue;
    const id = `saved:${item.hand.id}`;
    const focus = item.priority === 2 ? "Action differed" : "Tagged mistake";
    const streetTitle = STREETS[clonedTable.street];
    const heroPos = position(clonedTable);
    spots.push({
      id,
      isStarter: false,
      title: `Replay your ${streetTitle.toLowerCase()} decision`,
      category: `${streetTitle} · ${heroPos} · ${focus}`,
      reason:
        item.priority === 0
          ? "Tagged Mistake, and your recorded action differed from the saved advice."
          : item.priority === 1
            ? "You tagged this hand Mistake."
            : "Your recorded action differed from the saved advice.",
      table: clonedTable,
      seed: seedOf(id),
      originalAction: item.hand.actualAction,
      advisedAction: item.hand.advice?.action,
      sourceTags: [...item.hand.tags],
    });
  }

  if (spots.length === 0) {
    return {
      spots: STARTER_LEAK_SPOTS,
      isStarter: true,
      topFocus: "Start with five common leak spots",
    };
  }
  return {
    spots,
    isStarter: false,
    topFocus: spots[0].category,
  };
}

export function isSpotMastered(record?: LeakSpotProgress): boolean {
  return Boolean(record && (record.streak >= 2 || record.correct >= 2));
}

export function masteredCount(
  progress: LeakDrillProgressMap,
  spots: LeakDrillSpot[],
): number {
  return spots.filter((s) => isSpotMastered(progress[s.id])).length;
}

export function leakDrillAccuracy(progress: LeakDrillProgressMap): string {
  const entries = Object.values(progress);
  const attempts = entries.reduce((sum, r) => sum + r.attempts, 0);
  if (attempts <= 0) return "—";
  const correct = entries.reduce((sum, r) => sum + r.correct, 0);
  return `${Math.round((correct / attempts) * 100)}%`;
}

export function recordLeakDrillAnswer(
  progress: LeakDrillProgressMap,
  spotId: string,
  action: Choice,
  evaluation: LeakDrillEvaluation,
): LeakDrillProgressMap {
  if (!evaluation.values.some((v) => v.action === action)) {
    return progress;
  }
  const prev = progress[spotId] ?? { attempts: 0, correct: 0, streak: 0 };
  const isCorrect = acceptsLeakDrillAction(evaluation, action);
  const next: LeakSpotProgress = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (isCorrect ? 1 : 0),
    streak: isCorrect ? prev.streak + 1 : 0,
    lastAction: action,
  };
  return { ...progress, [spotId]: next };
}

function validSpotProgress(value: unknown): value is LeakSpotProgress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  const nonNegInt = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 0;
  return (
    nonNegInt(r.attempts) &&
    nonNegInt(r.correct) &&
    r.correct <= r.attempts &&
    nonNegInt(r.streak) &&
    r.streak <= r.correct &&
    (r.lastAction === undefined || CHOICES.includes(r.lastAction as Choice))
  );
}

export function readLeakDrillProgress(): LeakDrillProgressMap {
  try {
    const raw = JSON.parse(localStorage.getItem(LEAK_DRILLS_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        (entry): entry is [string, LeakSpotProgress] =>
          typeof entry[0] === "string" &&
          entry[0].length > 0 &&
          validSpotProgress(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

export function writeLeakDrillProgress(progress: LeakDrillProgressMap): boolean {
  try {
    localStorage.setItem(LEAK_DRILLS_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function drillHeroPositionPhrase(table: TableState): string {
  const pos = seatPosition(table);
  const labels: Record<string, string> = {
    UTG: "under the gun",
    "UTG+1": "UTG+1",
    "UTG+2": "UTG+2",
    "UTG+3": "UTG+3",
    LJ: "the lojack",
    HJ: "the hijack",
    CO: "the cutoff",
    BTN: table.players.length === 1 ? "the button / small blind" : "the button",
    SB: "the small blind",
    BB: "the big blind",
  };
  return labels[pos] ?? pos;
}
