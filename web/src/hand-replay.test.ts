import test from "node:test";
import assert from "node:assert/strict";
import { changeReplayStreet, replayDecision, replaySwings, replayTimeline, recordStreet } from "./hand-replay";
import type { ReplayResult } from "./hand-replay";
import { normalizedTable } from "./betting";
import { readSpot, spotURL } from "./spots";
import { migrateHand, persist, readTableDraft } from "./storage";
import { BOARD_COUNT, exampleTable, moveStreet } from "./types";
import type { TableState } from "./types";
import { buildWhatIf, initialWhatIf } from "./what-if";

const river: TableState = {
  ...exampleTable(), street: 3, board: ["Qh", "8c", "2s", "Ks", "Js"],
  pot: 100, toCall: 15, stack: 150, dealer: 1, committed: 5,
  players: [
    { id: "opponent", name: "Opponent", stack: 135, style: "Unknown", active: true, action: "bet", committed: 20, range: "*" },
  ],
};
const flop: TableState = {
  ...moveStreet(river, 1), pot: 20, toCall: 5, stack: 190, bettingConfirmed: true,
  players: [{ ...river.players[0], action: "bet", committed: 5 }],
};

test("capture only completed streets when leaving them; editing discards later snapshots", () => {
  const preflop = normalizedTable(moveStreet(flop, 0));
  const early = recordStreet([], preflop, flop);
  assert.deepEqual(early[0].board, [null, null, null, null, null]);
  const captured = recordStreet(early, flop, river);
  assert.deepEqual(captured.map(t => t.street), [0, 1]);
  assert.equal(captured[1].pot, 20);
  assert.deepEqual(captured[1].board, ["Qh", "8c", "2s", null, null]);
  assert.equal(recordStreet(captured, river, { ...river, pot: 120 }), captured);
  const rewound = recordStreet(captured, river, flop);
  assert.deepEqual(rewound.map(t => t.street), [0, 3]);
  assert.deepEqual(recordStreet(rewound, flop, { ...flop, pot: 22 }), early);
  assert.deepEqual(recordStreet([], { ...flop, hero: ["As", null] }, river), []);
});

test("rewinding restores the recorded decision before saving or advancing again", () => {
  const early = recordStreet([], moveStreet(flop, 0), flop);
  const history = recordStreet(early, flop, river);
  const rewind = changeReplayStreet(river, history, 1);
  assert.deepEqual(rewind.table, flop);
  assert.deepEqual(rewind.earlierStreets, [...early, river]);
  const savedFlop = replayTimeline(rewind.table, rewind.earlierStreets)[1];
  assert.deepEqual([savedFlop.table.pot, savedFlop.table.stack, savedFlop.table.toCall], [20, 190, 5]);
  assert.deepEqual(savedFlop.table.board, ["Qh", "8c", "2s", null, null]);
  const roundTrip = changeReplayStreet(rewind.table, rewind.earlierStreets, 3);
  assert.deepEqual(roundTrip.earlierStreets, history);
  assert.deepEqual(roundTrip.table, { ...river, example: false });
  const savedRiver = replayTimeline(roundTrip.table, roundTrip.earlierStreets)[3];
  assert.deepEqual([savedRiver.table.pot, savedRiver.table.stack, savedRiver.table.toCall], [100, 150, 15]);

  const corrected = { ...river, board: ["Qh", "8d", "2s", "Ks", "Js"] };
  assert.deepEqual(changeReplayStreet(corrected, history, 1).table, moveStreet(corrected, 1));
});

test("no-op submissions retain later decisions; actual edits invalidate them", () => {
  const back = changeReplayStreet(river, [flop], 1);
  const cases: [string, (table: TableState) => TableState, boolean][] = [
    ["open and cancel Player actions & ranges", t => normalizedTable({ ...t, bettingConfirmed: false, example: false }), true],
    ["confirm unchanged amounts or save unchanged setup", t => normalizedTable({ ...t, bettingConfirmed: true, example: false }), true],
    ["apply unchanged cards", t => ({ ...structuredClone(t), example: false }), true],
    ["edit pot", t => ({ ...t, pot: t.pot + 2 }), false],
    ["edit range", t => ({ ...t, players: [{ ...t.players[0], range: "AA" }] }), false],
    ["edit board", t => ({ ...t, board: ["Qh", "8d", "2s", "Ks", "Js"] }), false],
  ];
  for (const [name, edit, preservesRiver] of cases) {
    const submitted = edit(back.table);
    const history = recordStreet(back.earlierStreets, back.table, submitted);
    assert.equal(history.some(t => t.street === 3), preservesRiver, name);
    if (preservesRiver) {
      const { table } = changeReplayStreet(submitted, history, 3);
      assert.deepEqual([table.pot, table.stack, table.toCall], [100, 150, 15], name);
    }
  }
});

test("rewinding restores betting amounts without undoing corrected table setup", () => {
  const history = recordStreet([], flop, river);
  const corrected = normalizedTable({
    ...river, dealer: 0, smallBlind: 2, bigBlind: 4,
    players: [
      { ...river.players[0], name: "Corrected name", style: "Tight" },
      { ...river.players[0], id: "new-seat", active: false },
    ],
  });
  const updated = recordStreet(history, river, corrected);
  const { table } = changeReplayStreet(corrected, updated, 1);
  assert.deepEqual([table.smallBlind, table.bigBlind, table.dealer], [2, 4, 0]);
  assert.deepEqual([table.pot, table.stack, table.toCall], [20, 190, 5]);
  assert.equal(table.bettingConfirmed, false);
  assert.deepEqual(table.players[0], { ...flop.players[0], name: "Corrected name", style: "Tight" });
  assert.deepEqual(table.players[1], moveStreet(corrected, 1).players[1]);
});

test("replay prefers matching recorded context, otherwise estimates without later-street wagers or ranges", () => {
  const timeline = replayTimeline(river, [flop]);
  assert.deepEqual(timeline.map(s => s.estimated), [true, false, true, false]);
  assert.deepEqual(timeline.map(({ table }) => [table.pot, table.stack, table.toCall]), [
    [100, 150, 0], [20, 190, 5], [100, 150, 0], [100, 150, 15],
  ]);
  assert.equal(timeline[1].table.players[0].committed, 5);
  assert.equal(timeline[2].table.players[0].committed, 0);
  assert.equal(timeline[2].table.players[0].action, "none");
  assert.equal(timeline[2].table.players[0].range, undefined);
  assert.equal(replayTimeline(river, [{ ...flop, board: ["Qh", "8d", "2s", null, null] }])[1].estimated, true);
  assert.equal(replayTimeline(river, [{ ...flop, pot: 0, toCall: 0, players: [{ ...flop.players[0], committed: 0 }] }])[1].estimated, true);
  assert.equal(replayTimeline(river, [{ ...flop, players: [{ ...flop.players[0], active: false }] }])[1].estimated, true);
  assert.deepEqual(replayTimeline(flop).map(({ table }) => table.street), [0, 1]);
});

test("each street feeds an exact canonical Share Spot link and a sanitized What-if baseline", () => {
  for (const { table } of replayTimeline(river, [flop])) {
    const cards = river.board.slice(0, BOARD_COUNT[table.street]);
    const url = new URL(spotURL(table));
    assert.equal(url.origin, "https://river.mynk322.in");
    assert.equal(url.searchParams.get("spot"), "1");
    assert.equal(url.searchParams.get("board") ?? "", cards.join(""));
    const spot = readSpot(url.search);
    assert.ok(spot?.table, spot?.error);
    assert.deepEqual(spot.table.board, [...cards, ...Array(5 - cards.length).fill(null)]);
    assert.deepEqual([spot.table.street, spot.table.pot, spot.table.stack, spot.table.toCall],
      [table.street, table.pot, table.stack, table.toCall]);

    const whatIf = buildWhatIf(table, initialWhatIf(table)).table;
    assert.deepEqual(whatIf.board, spot.table.board);
    assert.equal(whatIf.street, table.street);
    assert.equal(whatIf.pot, table.pot);
    assert.equal(whatIf.toCall, table.toCall);
  }
});

test("River analyzes each available street deterministically and preserves unknown reads as unavailable", () => {
  const timeline = replayTimeline(river, [flop]);
  const results = timeline.map(({ table }) => replayDecision(table));
  assert.deepEqual(results, timeline.map(({ table }) => replayDecision(table)));
  for (const result of results) {
    assert.ok(result.decision, result.error);
    assert.ok(result.decision.equity >= 0 && result.decision.equity <= 1);
    assert.ok(Number.isFinite(result.decision.ev));
    assert.ok(result.decision.action);
  }
  assert.equal(replaySwings(results).swings.filter(Boolean).length, 3);
  assert.match(replayDecision({ ...river, players: [{ ...river.players[0], range: undefined }] }).error ?? "", /River value\/bluff range needed/);
});

test("swing peaks compare adjacent streets, favor the earliest tie, and ignore zero movement", () => {
  const result = (equity: number, ev: number): ReplayResult => ({ decision: { equity, ev, action: "Check", amount: 0 } });
  const results = [result(.5, 0), result(.625, 20), result(.375, 15), result(.625, 18)];
  assert.deepEqual(replaySwings(results).biggest, { equity: 2, ev: 1 });
  assert.deepEqual(replaySwings(results).swings[2], { equity: -.25, ev: -5 });
  assert.deepEqual(replaySwings([results[0], results[0], { error: "Unavailable" }, results[3]]).biggest, {});
});

test("live drafts and migrated saved hands preserve valid snapshots without requiring them on legacy hands", () => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) },
  });
  assert.equal(persist("table", { ...river, earlierStreets: [flop] }), true);
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [flop] });
  assert.equal(persist("table", { ...flop, earlierStreets: [river] }), true);
  const rewound = readTableDraft();
  assert.deepEqual(changeReplayStreet(rewound.table, rewound.earlierStreets, 3).table, { ...river, example: false });
  assert.equal(persist("table", river), true);
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [] });

  const saved = { id: "hand", date: "2026-12-20", table: river };
  assert.equal(migrateHand(saved)?.earlierStreets, undefined);
  assert.deepEqual(migrateHand({ ...saved, earlierStreets: [null, flop, river] })?.earlierStreets, [flop]);
});
