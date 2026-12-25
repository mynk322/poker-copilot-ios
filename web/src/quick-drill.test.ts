import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_QUICK_DRILL_STATS,
  QUICK_DRILL_DURATION_SEC,
  QUICK_DRILL_HAND_COUNT,
  QUICK_DRILL_KEY,
  allSprintSpecsAsSpots,
  buildQuickDrillSprint,
  buildTargetedQuickDrillSprint,
  combinedStudyStreak,
  evDeltaBB,
  evaluateQuickDrillSpot,
  readQuickDrillStats,
  recordQuickDrillSprint,
  scoreSprintHand,
  sprintVerdict,
  streakMultiplier,
  summarizeSprint,
  writeQuickDrillStats,
} from "./quick-drill";
import { isDrillDecision, recordLeakDrillAnswer } from "./leak-drills";
import type { TrainerHistory } from "./spots";

function installMockStorage() {
  const map = new Map<string, string>();
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, String(v));
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
      clear: () => map.clear(),
    },
  });
  return {
    map,
    restore: () => {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: original,
      });
    },
  };
}

test("all Quick Drill Sprint pool spots are legal and evaluable without errors", () => {
  const spots = allSprintSpecsAsSpots();
  assert.ok(spots.length >= 12);
  for (const spot of spots) {
    assert.equal(isDrillDecision(spot.table), true, `${spot.id} should be legal`);
    const evaluation = evaluateQuickDrillSpot(spot, 600);
    assert.ok(evaluation.values.length >= 2);
    assert.ok(Number.isFinite(evaluation.equity));
  }
});

test("buildQuickDrillSprint yields 5 unique spots mixing preflop and postflop", () => {
  const sprint = buildQuickDrillSprint(42);
  assert.equal(sprint.length, QUICK_DRILL_HAND_COUNT);
  const ids = new Set(sprint.map((s) => s.id));
  assert.equal(ids.size, QUICK_DRILL_HAND_COUNT);
  const preflopCount = sprint.filter((s) => s.table.street === 0).length;
  const postflopCount = sprint.filter((s) => s.table.street > 0).length;
  assert.equal(preflopCount, 2);
  assert.equal(postflopCount, 3);
  // Deterministic for same seed
  assert.deepEqual(
    sprint.map((s) => s.id),
    buildQuickDrillSprint(42).map((s) => s.id),
  );
});

test("targeted fallback decisions teach the intended Fold, Call, or Raise on each street", () => {
  for (const street of [0, 1, 2, 3] as const) {
    for (const advised of ["Fold", "Call", "Raise"] as const) {
      const spots = buildTargetedQuickDrillSprint({ title: advised, street, advised }, 42);
      for (const spot of spots) {
        assert.equal(evaluateQuickDrillSpot(spot).best, advised, `street ${street}: ${spot.id}`);
      }
    }
  }
});

test("the sprint verdict names the chosen action shown to the player", () => {
  const [spot] = buildTargetedQuickDrillSprint({ title: "Raise", street: 0, advised: "Raise" }, 42);
  const result = scoreSprintHand(spot.id, evaluateQuickDrillSpot(spot), "Raise", 0);
  assert.equal(sprintVerdict(spot.table, result), "Optimal raise");
  assert.equal(sprintVerdict(spot.table, { action: "Call", isOptimal: true }), "Optimal call");
  assert.equal(sprintVerdict(spot.table, { action: "Fold", isOptimal: false }), "EV leak spotted");
});

test("streak multipliers scale 1x -> 2x -> 3x on consecutive optimal calls and reset on a miss", () => {
  assert.equal(streakMultiplier(0), 1);
  assert.equal(streakMultiplier(1), 1);
  assert.equal(streakMultiplier(2), 2);
  assert.equal(streakMultiplier(3), 3);
  assert.equal(streakMultiplier(5), 3);

  const mockEval = {
    values: [
      { action: "Fold" as const, value: 0 },
      { action: "Call" as const, value: 1.5 },
      { action: "Raise" as const, value: 3.2 },
    ],
    best: "Raise" as const,
    equity: 0.7,
    hand: "Top pair",
    explanation: "Value raise.",
    assumedUniformRiver: false,
  };

  const r1 = scoreSprintHand("s1", mockEval, "Raise", 0);
  assert.equal(r1.isOptimal, true);
  assert.equal(r1.evDelta, 0);
  assert.equal(r1.nextStreak, 1);
  assert.equal(r1.multiplier, 1);
  assert.equal(r1.points, 100);

  const r2 = scoreSprintHand("s2", mockEval, "Raise", r1.nextStreak);
  assert.equal(r2.nextStreak, 2);
  assert.equal(r2.multiplier, 2);
  assert.equal(r2.points, 200);

  const r3 = scoreSprintHand("s3", mockEval, "Raise", r2.nextStreak);
  assert.equal(r3.nextStreak, 3);
  assert.equal(r3.multiplier, 3);
  assert.equal(r3.points, 300);

  const r4 = scoreSprintHand("s4", mockEval, "Fold", r3.nextStreak);
  assert.equal(r4.isOptimal, false);
  assert.equal(r4.evDelta, -3.2);
  assert.equal(evDeltaBB(mockEval, "Fold"), -3.2);
  assert.equal(r4.nextStreak, 0);
  assert.equal(r4.multiplier, 1);
  assert.equal(r4.points, 0);

  const summary = summarizeSprint([r1, r2, r3, r4, r1], 24.4, QUICK_DRILL_DURATION_SEC);
  assert.equal(summary.score, 700);
  assert.equal(summary.optimalCount, 4);
  assert.equal(summary.answeredCount, 5);
  assert.equal(summary.maxStreak, 3);
  assert.equal(summary.maxMultiplier, 3);
  assert.equal(summary.totalEvDeltaBB, -3.2);
  assert.equal(summary.accuracyPct, 80);
  assert.equal(summary.completedInTime, true);
  assert.equal(summary.remainingSeconds, 35.6);
});

test("Quick Drill stats persist safely, recover from corrupt storage, and feed Leak Tracker + Daily Streak", () => {
  const storage = installMockStorage();
  try {
    assert.deepEqual(readQuickDrillStats(), EMPTY_QUICK_DRILL_STATS);

    const summary = summarizeSprint(
      [
        {
          spotId: "sprint:pf-btn-premium",
          action: "Raise",
          bestAction: "Raise",
          isOptimal: true,
          chosenEV: 2.4,
          bestEV: 2.4,
          evDelta: 0,
          nextStreak: 1,
          multiplier: 1,
          points: 100,
        },
      ],
      18.2,
    );
    const updated = recordQuickDrillSprint(EMPTY_QUICK_DRILL_STATS, summary, "2026-12-20");
    assert.equal(writeQuickDrillStats(updated), true);
    const loaded = readQuickDrillStats();
    assert.equal(loaded.sprintsCompleted, 1);
    assert.equal(loaded.bestScore, 100);
    assert.equal(loaded.lastSprintDay, "2026-12-20");

    // Corrupt storage falls back safely
    storage.map.set(QUICK_DRILL_KEY, "{not-json");
    assert.deepEqual(readQuickDrillStats(), EMPTY_QUICK_DRILL_STATS);
    storage.map.set(
      QUICK_DRILL_KEY,
      JSON.stringify({ sprintsCompleted: 1, totalHands: 1, totalOptimal: 5, bestScore: 0, bestStreak: 0 }),
    );
    assert.deepEqual(readQuickDrillStats(), EMPTY_QUICK_DRILL_STATS);

    // Combined streak counts completed Daily Trainer days + Quick Drill / Leak / Range study days
    const history: TrainerHistory = {
      "2026-12-18": { choices: ["Fold", "Call", "Raise", "Call", "Fold"], correct: [true, true, true, true, true] },
    };
    const studyDays = new Set<string>(["2026-12-19", "2026-12-20"]);
    assert.equal(combinedStudyStreak(history, studyDays, "2026-12-20"), 3);

    // Feeding sprint answers into Leak Tracker progress works without touching saved hands
    const sprint = buildQuickDrillSprint(7);
    const evaluation = evaluateQuickDrillSpot(sprint[0], 400);
    const nextLeak = recordLeakDrillAnswer({}, sprint[0].id, evaluation.best, evaluation);
    assert.equal(nextLeak[sprint[0].id].attempts, 1);
    assert.equal(nextLeak[sprint[0].id].correct, 1);
  } finally {
    storage.restore();
  }
});
