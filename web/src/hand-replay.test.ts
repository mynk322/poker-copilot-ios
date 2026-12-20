import test from "node:test";
import assert from "node:assert/strict";
import { changeReplayStreet, loadReplayDraft, replayDecision, replaySwings, replayTimeline, savedStreetSnapshots, streetDecision, updateReplayDraft } from "./hand-replay";
import type { ReplayDraft, ReplayResult } from "./hand-replay";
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

test("save only completed earlier streets; editing discards later snapshots", () => {
  const preflop = normalizedTable(moveStreet(flop, 0));
  const early = loadReplayDraft(preflop, []).earlierStreets;
  assert.equal("board" in early[0], false);
  const draft = loadReplayDraft(flop, early);
  const captured = savedStreetSnapshots(river, draft.earlierStreets);
  assert.deepEqual(captured.map(t => t.street), [0, 1]);
  assert.equal(captured[1].pot, 20);
  assert.equal("hero" in captured[1], false);
  const riverDraft = updateReplayDraft(loadReplayDraft(river, captured), { ...river, pot: 120 });
  assert.deepEqual(savedStreetSnapshots(river, riverDraft.earlierStreets), captured);
  const rewound = changeReplayStreet(riverDraft.table, riverDraft.earlierStreets, 1);
  assert.equal(rewound.earlierStreets, riverDraft.earlierStreets);
  assert.deepEqual(updateReplayDraft(rewound, { ...flop, pot: 22 }).earlierStreets.map(t => t.street), [0, 1]);
  assert.deepEqual(savedStreetSnapshots({ ...river, hero: ["As", null] }, draft.earlierStreets), []);
});

test("rewinding restores the recorded decision before saving or advancing again", () => {
  const early = loadReplayDraft(moveStreet(flop, 0), []).earlierStreets;
  const history = loadReplayDraft(river, loadReplayDraft(flop, early).earlierStreets).earlierStreets;
  const rewind = changeReplayStreet(river, history, 1);
  assert.deepEqual(streetDecision(rewind.table), streetDecision(flop));
  assert.equal(rewind.earlierStreets, history);
  const savedFlop = replayTimeline(rewind.table, rewind.earlierStreets)[1];
  assert.deepEqual([savedFlop.table.pot, savedFlop.table.stack, savedFlop.table.toCall], [20, 190, 5]);
  assert.deepEqual(savedFlop.table.board, ["Qh", "8c", "2s", null, null]);
  const roundTrip = changeReplayStreet(rewind.table, rewind.earlierStreets, 3);
  assert.deepEqual(roundTrip.earlierStreets, history);
  assert.deepEqual(streetDecision(roundTrip.table), streetDecision(river));
  const savedRiver = replayTimeline(roundTrip.table, roundTrip.earlierStreets)[3];
  assert.deepEqual([savedRiver.table.pot, savedRiver.table.stack, savedRiver.table.toCall], [100, 150, 15]);

  const corrected = { ...river, board: ["Qh", "8d", "2s", "Ks", "Js"] };
  assert.deepEqual(changeReplayStreet(corrected, history, 1).table.board, corrected.board);
});

test("no-op submissions retain later decisions; actual edits invalidate them", () => {
  const back = changeReplayStreet(river, loadReplayDraft(river, [flop]).earlierStreets, 1);
  const cases: [string, (table: TableState) => TableState, boolean][] = [
    ["open and cancel Player actions & ranges", t => normalizedTable({ ...t, bettingConfirmed: false, example: false }), true],
    ["confirm unchanged amounts or save unchanged setup", t => normalizedTable({ ...t, bettingConfirmed: true, example: false }), true],
    ["apply unchanged cards", t => ({ ...structuredClone(t), example: false }), true],
    ["edit pot", t => ({ ...t, pot: t.pot + 2 }), false],
    ["edit range", t => ({ ...t, players: [{ ...t.players[0], range: "AA" }] }), false],
    ["edit board", t => ({ ...t, board: ["Qh", "8d", "2s", "Ks", "Js"] }), false],
  ];
  for (const [name, edit, preservesRiver] of cases) {
    const submitted = updateReplayDraft(back, edit(back.table), !name.startsWith("open and cancel"));
    assert.equal(submitted.earlierStreets.some(t => t.street === 3), preservesRiver, name);
    if (preservesRiver) {
      const { table } = changeReplayStreet(submitted.table, submitted.earlierStreets, 3, submitted.estimated);
      assert.deepEqual([table.pot, table.stack, table.toCall], [100, 150, 15], name);
    }
  }
});

test("navigation and canceling the actions editor never record an unedited street", () => {
  const original = { ...river, players: [{ ...river.players[0], range: "AA" }] };
  const paths = [
    { name: "preflop and back", stops: [0] },
    { name: "flop and back", stops: [1] },
    { name: "turn and back", stops: [2] },
    { name: "forward into a missing street", stops: [0, 1, 2] },
    { name: "open actions on missing street, then apply the same river card", stops: [2], autoAdvance: true },
  ];
  for (const { name, stops, autoAdvance } of paths) {
    const starting = loadReplayDraft(original, []);
    let draft: ReplayDraft = starting;
    for (const street of stops) {
      const moved = changeReplayStreet(draft.table, draft.earlierStreets, street, draft.estimated);
      const unchanged = updateReplayDraft(moved, normalizedTable({ ...moved.table, bettingConfirmed: false }), false);
      assert.equal(unchanged.estimated, true, name);
      assert.equal(unchanged.table.players[0].range, undefined, name);
      assert.equal(unchanged.earlierStreets, starting.earlierStreets, name);
      draft = unchanged;
    }
    const returned = autoAdvance ? updateReplayDraft(draft, moveStreet(structuredClone(draft.table), 3))
      : changeReplayStreet(draft.table, draft.earlierStreets, 3, draft.estimated);
    assert.deepEqual(savedStreetSnapshots(returned.table, returned.earlierStreets), [], name);
    if (!autoAdvance) assert.equal(returned.earlierStreets, starting.earlierStreets, name);
    const replay = replayTimeline(returned.table, returned.earlierStreets);
    assert.equal(replay[2].estimated, true, name);
    assert.equal(replay[2].table.players[0].range, undefined, name);
    assert.equal(replay[3].table.players[0].range, "AA", name);
  }
});

test("explicit submissions make a street recordable even when its decision inputs are unchanged", () => {
  const cases: [string, (table: TableState) => TableState][] = [
    ["confirm amounts", t => ({ ...t, bettingConfirmed: true, example: false })],
    ["save setup", t => normalizedTable({ ...structuredClone(t), bettingConfirmed: true, example: false })],
    ["apply cards", t => ({ ...structuredClone(t), example: false })],
  ];
  for (const [name, edit] of cases) {
    const turn = changeReplayStreet(flop, [], 2);
    const submitted = updateReplayDraft(turn, edit(turn.table));
    const next = changeReplayStreet(submitted.table, submitted.earlierStreets, 3, submitted.estimated);
    const replayed = replayTimeline({ ...next.table, pot: 100, stack: 150 }, next.earlierStreets)[2];
    assert.equal(replayed.estimated, false, name);
    assert.deepEqual([replayed.table.pot, replayed.table.stack], [20, 190], name);
  }
});

test("a real betting edit records the visited street, without inheriting the later custom range", () => {
  const turn = changeReplayStreet(river, [flop], 2);
  const edited = updateReplayDraft(turn, { ...turn.table, pot: 60 });
  const next = changeReplayStreet(edited.table, edited.earlierStreets, 3, edited.estimated);
  const replayedTurn = replayTimeline(next.table, next.earlierStreets)[2];
  assert.equal(replayedTurn.estimated, false);
  assert.equal(replayedTurn.table.pot, 60);
  assert.equal(replayedTurn.table.players[0].range, undefined);
});

test("rewinding restores betting amounts without undoing corrected table setup", () => {
  const history = loadReplayDraft(flop, []).earlierStreets;
  const corrected = normalizedTable({
    ...river, dealer: 0, smallBlind: 2, bigBlind: 4,
    players: [
      { ...river.players[0], name: "Corrected name", style: "Tight" },
      { ...river.players[0], id: "new-seat", active: false },
    ],
  });
  const updated = updateReplayDraft(loadReplayDraft(river, history), corrected);
  const { table } = changeReplayStreet(updated.table, updated.earlierStreets, 1);
  assert.deepEqual([table.smallBlind, table.bigBlind, table.dealer], [2, 4, 0]);
  assert.deepEqual([table.pot, table.stack, table.toCall], [20, 190, 5]);
  assert.equal(table.bettingConfirmed, false);
  assert.deepEqual(streetDecision(table).players[0], streetDecision(flop).players[0]);
  assert.deepEqual(table.players[1], moveStreet(corrected, 1).players[1]);
  for (const restored of [table, replayTimeline(updated.table, updated.earlierStreets)[1].table]) {
    assert.deepEqual([restored.smallBlind, restored.bigBlind, restored.dealer], [2, 4, 0]);
    assert.deepEqual([restored.players[0].name, restored.players[0].style], ["Corrected name", "Tight"]);
    assert.deepEqual(restored.hero, corrected.hero);
  }
});

test("unfinished street drafts survive navigation without becoming saved replay history", () => {
  const cases = [
    { name: "rewind to missing flop and return", stops: [1] },
    { name: "skip streets in both directions", stops: [0, 3, 1] },
    { name: "apply the missing card after rewind", stops: [1], applyCard: true },
  ];
  for (const { name, stops, applyCard } of cases) {
    const turn = changeReplayStreet({ ...flop, board: ["Qh", "8c", "2s", null, null] }, [], 2);
    const submitted = updateReplayDraft(turn, { ...turn.table, players: [{ ...turn.table.players[0], range: "AA" }] });
    let draft = submitted;
    for (const street of stops) {
      draft = changeReplayStreet(draft.table, draft.earlierStreets, street, draft.estimated);
      assert.equal(draft.earlierStreets, submitted.earlierStreets, name);
    }
    assert.deepEqual(savedStreetSnapshots(river, draft.earlierStreets), [], name);
    assert.equal(replayTimeline(river, draft.earlierStreets)[2].estimated, true, name);
    const returned = applyCard
      ? updateReplayDraft(draft, { ...moveStreet(draft.table, 2), board: ["Qh", "8c", "2s", "Ks", null] })
      : changeReplayStreet(draft.table, draft.earlierStreets, 2, draft.estimated);
    assert.equal(returned.table.players[0].range, "AA", name);
    assert.equal(returned.estimated, false, name);
    assert.equal(replayTimeline(river, returned.earlierStreets)[2].estimated, !applyCard, name);
  }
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
  const correctedBoard = { ...river, board: ["Qh", "8d", "2s", "Ks", "Js"] };
  assert.deepEqual(replayTimeline(correctedBoard, [streetDecision(flop)])[1].table.board, ["Qh", "8d", "2s", null, null]);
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
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [streetDecision(flop)] });
  assert.equal(persist("table", { ...flop, earlierStreets: [river] }), true);
  const rewound = readTableDraft();
  assert.deepEqual(streetDecision(changeReplayStreet(rewound.table, rewound.earlierStreets, 3).table), streetDecision(river));
  const visitedTurn = changeReplayStreet(river, loadReplayDraft(river, [flop]).earlierStreets, 2);
  assert.equal(persist("table", { ...visitedTurn.table, earlierStreets: visitedTurn.earlierStreets, estimated: visitedTurn.estimated }), true);
  const reloaded = readTableDraft();
  assert.equal(reloaded.estimated, true);
  assert.deepEqual(changeReplayStreet(reloaded.table, reloaded.earlierStreets, 3, reloaded.estimated).earlierStreets,
    visitedTurn.earlierStreets);
  const unfinished = loadReplayDraft({
    ...moveStreet(flop, 2), board: ["Qh", "8c", "2s", null, null],
    players: [{ ...flop.players[0], range: "AA" }],
  }, []);
  assert.equal(persist("table", { ...unfinished.table, earlierStreets: unfinished.earlierStreets, estimated: false }), true);
  const activeDraft = readTableDraft();
  assert.equal(activeDraft.estimated, false);
  assert.deepEqual(activeDraft.earlierStreets, unfinished.earlierStreets);
  assert.equal(loadReplayDraft(activeDraft.table, activeDraft.earlierStreets, activeDraft.estimated).earlierStreets, activeDraft.earlierStreets);
  assert.deepEqual(loadReplayDraft(activeDraft.table, [], activeDraft.estimated).earlierStreets, unfinished.earlierStreets);
  const rewoundDraft = changeReplayStreet(activeDraft.table, activeDraft.earlierStreets, 1);
  assert.equal(persist("table", { ...rewoundDraft.table, earlierStreets: rewoundDraft.earlierStreets, estimated: true }), true);
  const resumedDraft = readTableDraft();
  assert.equal(changeReplayStreet(resumedDraft.table, resumedDraft.earlierStreets, 2).table.players[0].range, "AA");
  assert.equal(persist("table", river), true);
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [] });

  const saved = { id: "hand", date: "2026-12-20", table: river };
  assert.equal(migrateHand(saved)?.earlierStreets, undefined);
  assert.deepEqual(migrateHand({ ...saved, earlierStreets: [null, flop, river] })?.earlierStreets, [streetDecision(flop)]);
});
