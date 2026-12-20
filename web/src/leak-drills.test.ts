import test from "node:test";
import assert from "node:assert/strict";
import {
  LEAK_DRILLS_KEY,
  STARTER_LEAK_SPOTS,
  acceptsLeakDrillAction,
  buildLeakDrillDeck,
  drillActionAvailable,
  drillActionTitle,
  drillRaiseTo,
  drillSpotLabels,
  evaluateLeakDrillSpot,
  isSpotMastered,
  leakDrillAccuracy,
  masteredCount,
  readLeakDrillProgress,
  recordLeakDrillAnswer,
  writeLeakDrillProgress,
} from "./leak-drills";
import { exampleTable } from "./types";
import type { ReviewAction, SavedHand, TableState } from "./types";

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function makeBaseTable(): TableState {
  const t = exampleTable();
  t.players = [
    {
      id: "p1",
      name: "Player 1",
      style: "Unknown",
      stack: 200,
      committed: 8,
      active: true,
      action: "bet",
    },
  ];
  t.dealer = 0;
  t.pot = 24;
  t.toCall = 8;
  t.stack = 200;
  t.smallBlind = 1;
  t.bigBlind = 2;
  t.minRaise = 16;
  t.committed = 0;
  return t;
}

function makeHand(
  id: string,
  isoTime: number,
  opts: {
    tags?: string[];
    actual?: ReviewAction;
    advice?: ReviewAction;
    table?: TableState;
  } = {},
): SavedHand {
  return {
    id,
    date: new Date(isoTime).toISOString(),
    table: opts.table ? structuredClone(opts.table) : makeBaseTable(),
    note: "",
    tags: opts.tags ?? [],
    actualAction: opts.actual,
    advice: opts.advice
      ? { action: opts.advice, amount: 8, reason: "Review" }
      : undefined,
  };
}

test("Starter Leak Pack provides 5 unique, evaluable spots with expected Fold/Raise bookends", () => {
  const starter = buildLeakDrillDeck([]);
  assert.equal(starter.isStarter, true);
  assert.equal(starter.spots.length, 5);
  assert.equal(new Set(starter.spots.map((s) => s.id)).size, 5);
  assert.equal(starter.topFocus, "Start with five common leak spots");

  const evaluations = starter.spots.map((s) => evaluateLeakDrillSpot(s));
  for (const ev of evaluations) {
    assert.deepEqual(
      ev.values.map((v) => v.action),
      ["Fold", "Call", "Raise"],
    );
    assert.ok(ev.equity >= 0 && ev.equity <= 1);
    assert.ok(ev.values.every((v) => Number.isFinite(v.value)));
  }
  assert.equal(evaluations[0].best, "Fold");
  assert.equal(evaluations[4].best, "Raise");
});

test("Deck prioritizes Mistake+differs, then Mistake, then differs, caps at 5, and never mutates saved hands", () => {
  const taggedDifference = makeHand("h-td", 1_000, {
    tags: ["mIsTaKe", "Value"],
    actual: "Fold",
    advice: "Call",
  });
  const recentTaggedDifference = makeHand("h-rtd", 2_000, {
    tags: ["Mistake"],
    actual: "Raise",
    advice: "Call",
  });
  const taggedOnly = makeHand("h-to", 3_000, {
    tags: ["Mistake"],
  });
  const difference = makeHand("h-diff", 4_000, {
    actual: "Fold",
    advice: "Call",
  });
  const olderDifference = makeHand("h-old", 500, {
    actual: "Fold",
    advice: "Call",
  });
  const outsideDeck = makeHand("h-out", 100, {
    actual: "Raise",
    advice: "Call",
  });
  const sameAction = makeHand("h-same", 5_000, {
    tags: ["Value"],
    actual: "Call",
    advice: "Call",
  });
  const unreviewed = makeHand("h-unrev", 6_000, {
    actual: "Call",
  });

  const incompleteTable = makeBaseTable();
  incompleteTable.hero[0] = null;
  const incomplete = makeHand("h-inc", 7_000, {
    tags: ["Mistake"],
    actual: "Raise",
    advice: "Call",
    table: incompleteTable,
  });

  const duplicateTable = makeBaseTable();
  duplicateTable.board[0] = duplicateTable.hero[0];
  const duplicate = makeHand("h-dup", 8_000, {
    tags: ["Mistake"],
    actual: "Raise",
    advice: "Call",
    table: duplicateTable,
  });

  const invalidAmountsTable = makeBaseTable();
  invalidAmountsTable.bigBlind = 0;
  const invalidAmounts = makeHand("h-bad", 9_000, {
    tags: ["Mistake"],
    actual: "Raise",
    advice: "Call",
    table: invalidAmountsTable,
  });

  const unrangedFourBetTable = makeBaseTable();
  unrangedFourBetTable.street = 0;
  unrangedFourBetTable.board = [null, null, null, null, null];
  unrangedFourBetTable.players[0].preflop = "fourBet";
  unrangedFourBetTable.players[0].range = undefined;
  const unrangedFourBet = makeHand("h-4bet", 9_500, {
    tags: ["Mistake"],
    actual: "Call",
    advice: "Fold",
    table: unrangedFourBetTable,
  });

  const invalidOnly = [
    sameAction,
    unreviewed,
    incomplete,
    duplicate,
    invalidAmounts,
    unrangedFourBet,
  ];
  assert.deepEqual(
    buildLeakDrillDeck(invalidOnly).spots.map((s) => s.id),
    STARTER_LEAK_SPOTS.map((s) => s.id),
  );

  const hands = [
    ...invalidOnly,
    difference,
    taggedOnly,
    taggedDifference,
    recentTaggedDifference,
    olderDifference,
    outsideDeck,
  ];
  const before = JSON.stringify(hands);
  const deck = buildLeakDrillDeck(hands);
  const expectedIds = [
    "saved:h-rtd",
    "saved:h-td",
    "saved:h-to",
    "saved:h-diff",
    "saved:h-old",
  ];
  assert.equal(deck.isStarter, false);
  assert.deepEqual(
    deck.spots.map((s) => s.id),
    expectedIds,
  );
  assert.deepEqual(
    buildLeakDrillDeck([...hands].reverse()).spots.map((s) => s.id),
    expectedIds,
  );
  assert.match(deck.topFocus, /Flop/);
  assert.match(deck.topFocus, /Tagged mistake/);

  const first = deck.spots[0];
  assert.equal(first.originalAction, "Raise");
  assert.equal(first.advisedAction, "Call");
  assert.deepEqual(first.sourceTags, ["Mistake"]);
  const labels = drillSpotLabels(first);
  assert.equal(labels.potLabel, "12 BB");
  assert.equal(labels.toCallLabel, "4 BB to call");

  const ev = evaluateLeakDrillSpot(first);
  assert.ok(ev.equity > 0 && ev.equity < 1);
  assert.equal(ev.values.length, 3);
  assert.equal(ev.values.find((v) => v.action === "Fold")?.value, 0);
  const expectedCall = ev.equity * 12 - (1 - ev.equity) * 4;
  assert.ok(
    Math.abs((ev.values.find((v) => v.action === "Call")?.value ?? 0) - expectedCall) <
      1e-9,
  );
  // Deterministic across repeated evaluations.
  const repeat = evaluateLeakDrillSpot(first);
  assert.deepEqual(
    repeat.values.map((v) => v.value),
    ev.values.map((v) => v.value),
  );
  // Saved hands are never mutated.
  assert.equal(JSON.stringify(hands), before);
});

test("Free-check, short-stack all-in call, multiway, and capped short-opponent raise EV math", () => {
  // Free check spot
  const freeTable = makeBaseTable();
  freeTable.toCall = 0;
  freeTable.players[0].committed = undefined;
  freeTable.players[0].action = "checked";
  const freeHand = makeHand("h-free", 10_000, {
    tags: ["Mistake"],
    table: freeTable,
  });
  const freeSpot = buildLeakDrillDeck([freeHand]).spots[0];
  assert.equal(drillActionTitle(freeSpot.table, "Call"), "Check");
  assert.equal(drillActionTitle(freeSpot.table, "Raise"), "Bet");
  assert.equal(drillActionAvailable(freeSpot.table, "Fold"), false);
  const freeEV = evaluateLeakDrillSpot(freeSpot);
  assert.deepEqual(
    freeEV.values.map((v) => v.action),
    ["Call", "Raise"],
  );

  // Short-stack all-in call (cannot raise)
  const shortTable = makeBaseTable();
  shortTable.stack = 2;
  const shortHand = makeHand("h-short", 11_000, {
    tags: ["Mistake"],
    table: shortTable,
  });
  const shortSpot = buildLeakDrillDeck([shortHand]).spots[0];
  const shortLabels = drillSpotLabels(shortSpot);
  assert.equal(shortLabels.toCallLabel, "1 BB to call");
  assert.equal(shortLabels.raiseToLabel, "Unavailable");
  assert.equal(drillActionAvailable(shortSpot.table, "Raise"), false);
  const shortEV = evaluateLeakDrillSpot(shortSpot);
  assert.deepEqual(
    shortEV.values.map((v) => v.action),
    ["Fold", "Call"],
  );
  const expectedShortCall = shortEV.equity * 9 - (1 - shortEV.equity) * 1;
  assert.ok(
    Math.abs(
      (shortEV.values.find((v) => v.action === "Call")?.value ?? 0) -
        expectedShortCall,
    ) < 1e-9,
  );

  // Multiway spot with one short opponent
  const multiTable = makeBaseTable();
  multiTable.players.push({
    id: "p2",
    name: "Player 2",
    style: "Unknown",
    stack: 5,
    committed: 8,
    active: true,
    action: "called",
  });
  const multiHand = makeHand("h-multi", 12_000, {
    tags: ["Mistake"],
    table: multiTable,
  });
  const multiSpot = buildLeakDrillDeck([multiHand]).spots[0];
  const multiEV = evaluateLeakDrillSpot(multiSpot);
  const target = drillRaiseTo(multiSpot.table);
  const expectedMultiRaise =
    (multiEV.equity * (24 + (target - 8) + 5)) / 2 -
    ((1 - multiEV.equity) * target) / 2;
  assert.ok(
    Math.abs(
      (multiEV.values.find((v) => v.action === "Raise")?.value ?? 0) -
        expectedMultiRaise,
    ) < 1e-9,
  );

  // Short opponent: uncalled hero raise chips are excluded from raise EV cost
  const shortOppTable = makeBaseTable();
  shortOppTable.players[0].stack = 2; // 8 committed + 2 behind = 10 max matched
  const shortOppHand = makeHand("h-short-opp", 13_000, {
    tags: ["Mistake"],
    table: shortOppTable,
  });
  const shortOppSpot = buildLeakDrillDeck([shortOppHand]).spots[0];
  assert.equal(drillActionAvailable(shortOppSpot.table, "Raise"), true);
  assert.equal(drillRaiseTo(shortOppSpot.table), 16);
  const shortOppEV = evaluateLeakDrillSpot(shortOppSpot);
  const coveredRaiseEV = shortOppEV.equity * 13 - (1 - shortOppEV.equity) * 5;
  assert.ok(
    Math.abs(
      (shortOppEV.values.find((v) => v.action === "Raise")?.value ?? 0) -
        coveredRaiseEV,
    ) < 1e-9,
  );

  // Heads-up bet without recorded action or commitment does not double-count the bet in Raise EV
  const unrecordedTable = makeBaseTable();
  unrecordedTable.players[0].action = undefined;
  unrecordedTable.players[0].committed = undefined;
  const unrecordedSpot = buildLeakDrillDeck([
    makeHand("h-unrec", 13_500, { tags: ["Mistake"], table: unrecordedTable }),
  ]).spots[0];
  const unrecordedEV = evaluateLeakDrillSpot(unrecordedSpot);
  const unrecordedRaise = drillRaiseTo(unrecordedSpot.table);
  const expectedUnrecordedRaise =
    unrecordedEV.equity * ((24 + (unrecordedRaise - 8)) / 2) -
    (1 - unrecordedEV.equity) * (unrecordedRaise / 2);
  assert.ok(
    Math.abs(
      (unrecordedEV.values.find((v) => v.action === "Raise")?.value ?? 0) -
        expectedUnrecordedRaise,
    ) < 1e-9,
  );

  // Multiway short-stack call excludes uncalled overbet chips Hero cannot win
  const multiShortTable = makeBaseTable();
  multiShortTable.stack = 10;
  multiShortTable.toCall = 50;
  multiShortTable.pot = 60;
  multiShortTable.players = [
    {
      id: "p1",
      name: "Player 1",
      style: "Unknown",
      stack: 0,
      committed: 10,
      active: true,
      action: "called",
    },
    {
      id: "p2",
      name: "Player 2",
      style: "Unknown",
      stack: 100,
      committed: 50,
      active: true,
      action: "bet",
    },
  ];
  const multiShortSpot = buildLeakDrillDeck([
    makeHand("h-multi-short", 13_600, { tags: ["Mistake"], table: multiShortTable }),
  ]).spots[0];
  const multiShortEV = evaluateLeakDrillSpot(multiShortSpot);
  // Hero can win only the 20-chip (10 BB) main pot, not the 40-chip uncalled overbet
  const expectedMultiShortCall =
    multiShortEV.equity * 10 - (1 - multiShortEV.equity) * 5;
  assert.ok(
    Math.abs(
      (multiShortEV.values.find((v) => v.action === "Call")?.value ?? 0) -
        expectedMultiShortCall,
    ) < 1e-9,
  );

  // Micro-stakes raise sizing rounds to legal cent increments (never 12.5 cents)
  const microTable = makeBaseTable();
  microTable.smallBlind = 0.01;
  microTable.bigBlind = 0.02;
  microTable.pot = 0.12;
  microTable.toCall = 0.05;
  microTable.minRaise = 0.1;
  microTable.stack = 2;
  microTable.players[0].stack = 2;
  microTable.players[0].committed = 0.05;
  assert.equal(drillRaiseTo(microTable), 0.13);

  // Multiway unrecorded raise is credited to the unrecorded seat, never an earlier caller
  const unrecRaiseTable = makeBaseTable();
  unrecRaiseTable.pot = 40;
  unrecRaiseTable.toCall = 20;
  unrecRaiseTable.minRaise = 40;
  unrecRaiseTable.players = [
    {
      id: "p1",
      name: "Player 1",
      style: "Unknown",
      stack: 190,
      committed: 10,
      active: true,
      action: "called",
    },
    {
      id: "p2",
      name: "Player 2",
      style: "Unknown",
      stack: 180,
      committed: undefined,
      active: true,
      action: undefined,
    },
  ];
  const unrecRaiseSpot = buildLeakDrillDeck([
    makeHand("h-unrec-raise", 13_700, { tags: ["Mistake"], table: unrecRaiseTable }),
  ]).spots[0];
  const unrecRaiseEV = evaluateLeakDrillSpot(unrecRaiseSpot);
  const unrecRaiseTo = drillRaiseTo(unrecRaiseSpot.table); // 50
  // Opp1 pays (50 - 10) = 40; Opp2 (credited the 20 raise) pays (50 - 20) = 30
  const expectedUnrecRaiseEV =
    unrecRaiseEV.equity * ((40 + (unrecRaiseTo - 10) + (unrecRaiseTo - 20)) / 2) -
    (1 - unrecRaiseEV.equity) * (unrecRaiseTo / 2);
  assert.ok(
    Math.abs(
      (unrecRaiseEV.values.find((v) => v.action === "Raise")?.value ?? 0) -
        expectedUnrecRaiseEV,
    ) < 1e-9,
  );

  // Short all-in caller with missing committed amount does not erase winnable main-pot chips
  const shortAllInCallerTable = makeBaseTable();
  shortAllInCallerTable.stack = 10;
  shortAllInCallerTable.toCall = 50;
  shortAllInCallerTable.pot = 60;
  shortAllInCallerTable.players = [
    {
      id: "p1",
      name: "Player 1",
      style: "Unknown",
      stack: 0,
      committed: undefined,
      active: true,
      action: "called",
    },
    {
      id: "p2",
      name: "Player 2",
      style: "Unknown",
      stack: 100,
      committed: 50,
      active: true,
      action: "bet",
    },
  ];
  const shortAllInCallerSpot = buildLeakDrillDeck([
    makeHand("h-short-allin-caller", 13_800, {
      tags: ["Mistake"],
      table: shortAllInCallerTable,
    }),
  ]).spots[0];
  const shortAllInCallerEV = evaluateLeakDrillSpot(shortAllInCallerSpot);
  // Only Opp2's verified 40-chip excess is subtracted; the 20-chip (10 BB) main pot remains winnable
  const expectedShortAllInCallerCall =
    shortAllInCallerEV.equity * 10 - (1 - shortAllInCallerEV.equity) * 5;
  assert.ok(
    Math.abs(
      (shortAllInCallerEV.values.find((v) => v.action === "Call")?.value ?? 0) -
        expectedShortAllInCallerCall,
    ) < 1e-9,
  );
});

test("Mastery persistence tracks accuracy, rejects unavailable actions, and recovers from corrupt storage", () => {
  const prevStorage = globalThis.localStorage;
  const storage = makeStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });

  try {
    const starter = buildLeakDrillDeck([]);
    let progress = readLeakDrillProgress();
    assert.equal(leakDrillAccuracy(progress), "—");
    assert.equal(masteredCount(progress, starter.spots), 0);

    // Reject unavailable action
    const shortTable = makeBaseTable();
    shortTable.stack = 2;
    const shortSpot = buildLeakDrillDeck([
      makeHand("h-short", 11_000, { tags: ["Mistake"], table: shortTable }),
    ]).spots[0];
    const shortEV = evaluateLeakDrillSpot(shortSpot);
    progress = recordLeakDrillAnswer(progress, shortSpot.id, "Raise", shortEV);
    assert.equal(progress[shortSpot.id], undefined);

    // Record 1 correct, 1 wrong, 1 correct -> mastered (2 correct)
    const firstSpot = starter.spots[0];
    const firstEV = evaluateLeakDrillSpot(firstSpot);
    progress = recordLeakDrillAnswer(progress, firstSpot.id, "Fold", firstEV);
    assert.equal(isSpotMastered(progress[firstSpot.id]), false);
    assert.equal(progress[firstSpot.id].streak, 1);

    progress = recordLeakDrillAnswer(progress, firstSpot.id, "Call", firstEV);
    assert.equal(progress[firstSpot.id].streak, 0);

    progress = recordLeakDrillAnswer(progress, firstSpot.id, "Fold", firstEV);
    assert.equal(writeLeakDrillProgress(progress), true);

    const restored = readLeakDrillProgress();
    assert.equal(isSpotMastered(restored[firstSpot.id]), true);
    assert.equal(masteredCount(restored, starter.spots), 1);
    assert.equal(restored[firstSpot.id].attempts, 3);
    assert.equal(restored[firstSpot.id].correct, 2);
    assert.equal(restored[firstSpot.id].streak, 1);
    assert.equal(restored[firstSpot.id].lastAction, "Fold");
    assert.equal(leakDrillAccuracy(restored), "67%");

    // Near-equal acceptance within 0.1 BB
    assert.equal(
      acceptsLeakDrillAction(
        {
          values: [
            { action: "Fold", value: 0 },
            { action: "Call", value: -0.05 },
          ],
          best: "Fold",
          equity: 0.25,
          hand: "High card",
          explanation: "",
          assumedUniformRiver: false,
        },
        "Call",
      ),
      true,
    );

    // Corrupt localStorage recovers cleanly
    storage.setItem(LEAK_DRILLS_KEY, "{not-valid-json");
    assert.deepEqual(readLeakDrillProgress(), {});
    storage.setItem(
      LEAK_DRILLS_KEY,
      JSON.stringify({ bad: { attempts: -1, correct: 2, streak: 0 } }),
    );
    assert.deepEqual(readLeakDrillProgress(), {});
  } finally {
    Object.defineProperty(globalThis, "localStorage", {
      value: prevStorage,
      configurable: true,
      writable: true,
    });
  }
});
