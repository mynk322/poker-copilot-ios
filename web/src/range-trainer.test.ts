import assert from "node:assert/strict";
import test from "node:test";
import { HAND_CLASSES, recommendHand } from "./preflop";
import type { RangeSpot } from "./preflop";
import {
  EMPTY_RANGE_TRAINER_STATS,
  RANGE_QUIZ_HAND_COUNT,
  RANGE_TRAINER_KEY,
  availableRangeActions,
  buildRangeQuizDeck,
  checkRangeDecision,
  rangeAccuracyLabel,
  rangeSpotKey,
  readRangeTrainerStats,
  recordRangeAnswer,
  recordRangeDecisionIntoLeakProgress,
  recordRangeRoundComplete,
  writeRangeTrainerStats,
} from "./range-trainer";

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

test("availableRangeActions restricts Call when opening or defending from SB", () => {
  assert.deepEqual(
    availableRangeActions({ size: 6, position: "BTN", scenario: "open", opener: "CO" }),
    ["Raise", "Fold"],
  );
  assert.deepEqual(
    availableRangeActions({ size: 6, position: "SB", scenario: "facing", opener: "BTN" }),
    ["Raise", "Fold"],
  );
  assert.deepEqual(
    availableRangeActions({ size: 6, position: "BB", scenario: "facing", opener: "BTN" }),
    ["Raise", "Call", "Fold"],
  );
});

test("buildRangeQuizDeck returns unique valid hand classes balanced across active actions", () => {
  const openSpot: RangeSpot = { size: 6, position: "UTG", scenario: "open", opener: "UTG" };
  const openDeck = buildRangeQuizDeck(openSpot, RANGE_QUIZ_HAND_COUNT, 123);
  assert.equal(openDeck.length, RANGE_QUIZ_HAND_COUNT);
  assert.equal(new Set(openDeck).size, RANGE_QUIZ_HAND_COUNT);
  for (const h of openDeck) {
    assert.ok(HAND_CLASSES.includes(h));
  }
  assert.ok(openDeck.some((h) => recommendHand(h, openSpot) === "Raise"));
  assert.ok(openDeck.some((h) => recommendHand(h, openSpot) === "Fold"));

  const facingSpot: RangeSpot = { size: 6, position: "BB", scenario: "facing", opener: "CO" };
  const facingDeck = buildRangeQuizDeck(facingSpot, RANGE_QUIZ_HAND_COUNT, 456);
  assert.ok(facingDeck.some((h) => recommendHand(h, facingSpot) === "Raise"));
  assert.ok(facingDeck.some((h) => recommendHand(h, facingSpot) === "Call"));
  assert.ok(facingDeck.some((h) => recommendHand(h, facingSpot) === "Fold"));
});

test("checkRangeDecision and Leak Tracker integration match preflop presets", () => {
  const spot: RangeSpot = { size: 6, position: "BTN", scenario: "open", opener: "CO" };
  const hit = checkRangeDecision("AKs", spot, "Raise");
  assert.equal(hit.correct, true);
  assert.equal(hit.expected, "Raise");

  const miss = checkRangeDecision("72o", spot, "Raise");
  assert.equal(miss.correct, false);
  assert.equal(miss.expected, "Fold");

  let progress = recordRangeDecisionIntoLeakProgress({}, spot, "AKs", "Raise");
  progress = recordRangeDecisionIntoLeakProgress(progress, spot, "72o", "Raise");
  const akKey = rangeSpotKey(spot, "AKs");
  const trashKey = rangeSpotKey(spot, "72o");
  assert.equal(progress[akKey].attempts, 1);
  assert.equal(progress[akKey].correct, 1);
  assert.equal(progress[trashKey].attempts, 1);
  assert.equal(progress[trashKey].correct, 0);
});

test("Range Trainer stats persist accurately and recover from corrupt localStorage", () => {
  const storage = installMockStorage();
  try {
    assert.deepEqual(readRangeTrainerStats(), EMPTY_RANGE_TRAINER_STATS);
    assert.equal(rangeAccuracyLabel(0, 0), "—");

    let stats = recordRangeAnswer(EMPTY_RANGE_TRAINER_STATS, "BTN", true);
    stats = recordRangeAnswer(stats, "BTN", true);
    stats = recordRangeAnswer(stats, "BB", false);
    stats = recordRangeRoundComplete(stats);
    assert.equal(writeRangeTrainerStats(stats), true);

    const restored = readRangeTrainerStats();
    assert.equal(restored.attempts, 3);
    assert.equal(restored.correct, 2);
    assert.equal(restored.currentStreak, 0);
    assert.equal(restored.bestStreak, 2);
    assert.equal(restored.roundsCompleted, 1);
    assert.deepEqual(restored.byPosition.BTN, { attempts: 2, correct: 2 });
    assert.deepEqual(restored.byPosition.BB, { attempts: 1, correct: 0 });
    assert.equal(rangeAccuracyLabel(restored.attempts, restored.correct), "67%");

    storage.map.set(RANGE_TRAINER_KEY, "corrupt{{{");
    assert.deepEqual(readRangeTrainerStats(), EMPTY_RANGE_TRAINER_STATS);
  } finally {
    storage.restore();
  }
});
