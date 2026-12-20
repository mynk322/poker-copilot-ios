import test from "node:test";
import assert from "node:assert/strict";
import { replayDecision, replaySwings } from "./hand-replay";
import { changeReplayStreet, loadReplayDraft, replayTimeline, restoreSavedDraft, savedReplayContext, streetDecision, updateReplayDraft } from "./replay-draft";
import type { ReplayResult } from "./hand-replay";
import type { ReplayDraft } from "./replay-draft";
import { bettingLimits, normalizedTable, repositionTable } from "./betting";
import { readSpot, savedChallengeURL, spotURL } from "./spots";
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
const confirmed = (table: TableState, draft = loadReplayDraft(table, [])) =>
  updateReplayDraft(draft, { ...table, bettingConfirmed: true }, "confirm");

test("save only completed earlier streets; betting edits replace only their own snapshot", () => {
  const preflop = normalizedTable(moveStreet(flop, 0));
  const early = confirmed(preflop).earlierStreets;
  assert.equal("board" in early[0], false);
  const draft = confirmed(flop, loadReplayDraft(flop, early));
  const captured = savedReplayContext({ ...draft, table: river }).earlierStreets;
  assert.deepEqual(captured.map(t => t.street), [0, 1]);
  assert.equal(captured[1].pot, 20);
  assert.equal("hero" in captured[1], false);
  const riverDraft = confirmed({ ...river, pot: 120 }, loadReplayDraft(river, captured));
  assert.deepEqual(savedReplayContext(riverDraft).earlierStreets, captured);
  const rewound = changeReplayStreet(riverDraft, 1);
  assert.equal(rewound.earlierStreets, riverDraft.earlierStreets);
  assert.deepEqual(confirmed({ ...flop, pot: 22 }, rewound).earlierStreets.map(t => t.street), [0, 1, 3]);
  assert.deepEqual(savedReplayContext({ ...draft, table: { ...river, hero: ["As", null] } }).earlierStreets, []);
});

test("rewinding restores the recorded decision before saving or advancing again", () => {
  const early = confirmed(moveStreet(flop, 0)).earlierStreets;
  const history = confirmed(river, loadReplayDraft(river, confirmed(flop, loadReplayDraft(flop, early)).earlierStreets)).earlierStreets;
  const rewind = changeReplayStreet(loadReplayDraft(river, history), 1);
  assert.deepEqual(streetDecision(rewind.table), streetDecision(flop));
  assert.equal(rewind.earlierStreets, history);
  const savedFlop = replayTimeline(rewind.table, rewind.earlierStreets)[1];
  assert.deepEqual([savedFlop.table.pot, savedFlop.table.stack, savedFlop.table.toCall], [20, 190, 5]);
  assert.deepEqual(savedFlop.table.board, ["Qh", "8c", "2s", null, null]);
  const roundTrip = changeReplayStreet(rewind, 3);
  assert.deepEqual(roundTrip.earlierStreets, history);
  assert.deepEqual(streetDecision(roundTrip.table), streetDecision({ ...normalizedTable(river), bettingConfirmed: true }));
  const savedRiver = replayTimeline(roundTrip.table, roundTrip.earlierStreets)[3];
  assert.deepEqual([savedRiver.table.pot, savedRiver.table.stack, savedRiver.table.toCall], [100, 150, 15]);

  const corrected = { ...river, board: ["Qh", "8d", "2s", "Ks", "Js"] };
  assert.deepEqual(changeReplayStreet(loadReplayDraft(corrected, history), 1).table.board, corrected.board);
});

test("submissions and card corrections retain other streets’ decisions", () => {
  const back = changeReplayStreet(confirmed(river, loadReplayDraft(river, [streetDecision(flop)])), 1);
  const cases: [string, Parameters<typeof updateReplayDraft>[2], (table: TableState) => TableState, boolean][] = [
    ["open and cancel Player actions & ranges", "open-actions", t => normalizedTable({ ...t, bettingConfirmed: false, example: false }), true],
    ["confirm unchanged amounts", "confirm", t => normalizedTable({ ...t, bettingConfirmed: true, example: false }), true],
    ["save unchanged setup", "setup", t => normalizedTable({ ...t, bettingConfirmed: true, example: false }), true],
    ["apply unchanged cards", "cards", t => ({ ...structuredClone(t), example: false }), true],
    ["edit pot", "confirm", t => ({ ...t, pot: t.pot + 2 }), true],
    ["edit range", "setup", t => ({ ...t, players: [{ ...t.players[0], range: "AA" }] }), true],
    ["edit board", "cards", t => ({ ...t, board: ["Qh", "8d", "2s", "Ks", "Js"] }), true],
  ];
  for (const [name, operation, edit, preservesRiver] of cases) {
    const submitted = updateReplayDraft(back, edit(back.table), operation);
    assert.equal(submitted.earlierStreets.some(t => t.street === 3), preservesRiver, name);
    if (preservesRiver) {
      const { table } = changeReplayStreet(submitted, 3);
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
    const starting = confirmed(original);
    let draft: ReplayDraft = starting;
    for (const street of stops) {
      const moved = changeReplayStreet(draft, street);
      const unchanged = updateReplayDraft(moved, normalizedTable({ ...moved.table, bettingConfirmed: false }), "open-actions");
      assert.equal(unchanged.estimated, true, name);
      assert.equal(unchanged.table.players[0].range, undefined, name);
      assert.equal(unchanged.earlierStreets, starting.earlierStreets, name);
      draft = unchanged;
    }
    const returned = autoAdvance ? updateReplayDraft(draft, moveStreet(structuredClone(draft.table), 3), "cards")
      : changeReplayStreet(draft, 3);
    assert.deepEqual(savedReplayContext(returned).earlierStreets, [], name);
    assert.equal(returned.earlierStreets, starting.earlierStreets, name);
    const replay = replayTimeline(returned.table, returned.earlierStreets);
    assert.equal(replay[2].estimated, true, name);
    assert.equal(replay[2].table.players[0].range, undefined, name);
    assert.equal(replay[3].table.players[0].range, "AA", name);
  }
});

test("only explicit amount confirmation records a street, even when inputs are unchanged", () => {
  const cases: [Parameters<typeof updateReplayDraft>[2], (table: TableState) => TableState][] = [
    ["confirm", t => ({ ...t, bettingConfirmed: true, example: false })],
    ["setup", t => normalizedTable({ ...structuredClone(t), bettingConfirmed: true, example: false })],
    ["cards", t => ({ ...structuredClone(t), example: false })],
  ];
  for (const [operation, edit] of cases) {
    const turn = changeReplayStreet(loadReplayDraft(flop), 2);
    const submitted = updateReplayDraft(turn, edit(turn.table), operation);
    const next = changeReplayStreet(submitted, 3);
    const replayed = replayTimeline({ ...next.table, pot: 100, stack: 150 }, next.earlierStreets)[2];
    assert.equal(replayed.estimated, operation !== "confirm", operation);
    assert.deepEqual([replayed.table.pot, replayed.table.stack], operation === "confirm" ? [20, 190] : [100, 150], operation);
  }
});

test("a real betting edit records the visited street, without inheriting the later custom range", () => {
  const turn = changeReplayStreet(loadReplayDraft(river, [streetDecision(flop)]), 2);
  const edited = confirmed({ ...turn.table, pot: 60 }, turn);
  const next = changeReplayStreet(edited, 3);
  const replayedTurn = replayTimeline(next.table, next.earlierStreets)[2];
  assert.equal(replayedTurn.estimated, false);
  assert.equal(replayedTurn.table.pot, 60);
  assert.equal(replayedTurn.table.players[0].range, undefined);
});

test("replay reads corrected profiles without discarding their recorded wagers", () => {
  const history = confirmed(flop).earlierStreets;
  const corrected = normalizedTable({
    ...river,
    players: [
      { ...river.players[0], name: "Corrected name", style: "Tight" },
    ],
  });
  const updated = updateReplayDraft(loadReplayDraft(river, history), corrected, "setup");
  const { table } = changeReplayStreet(updated, 1);
  assert.deepEqual([table.smallBlind, table.bigBlind, table.dealer], [1, 2, 1]);
  assert.deepEqual([table.pot, table.stack, table.toCall], [20, 190, 5]);
  assert.equal(table.bettingConfirmed, true);
  assert.deepEqual(streetDecision(table).players[0], streetDecision(flop).players[0]);
  for (const restored of [table, replayTimeline(updated.table, updated.earlierStreets)[1].table]) {
    assert.deepEqual([restored.smallBlind, restored.bigBlind, restored.dealer], [1, 2, 1]);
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
    const turn = changeReplayStreet(loadReplayDraft({ ...flop, board: ["Qh", "8c", "2s", null, null] }), 2);
    const submitted = updateReplayDraft(turn, { ...turn.table, players: [{ ...turn.table.players[0], range: "AA" }] }, "setup");
    let draft = submitted;
    for (const street of stops) {
      draft = changeReplayStreet(draft, street);
      assert.equal(draft.earlierStreets, submitted.earlierStreets, name);
    }
    assert.deepEqual(savedReplayContext({ ...draft, table: { ...river, board: ["Qh", "8c", "2s", null, null] } }).earlierStreets, [], name);
    assert.equal(replayTimeline(river, savedReplayContext({ ...draft, table: { ...river, board: ["Qh", "8c", "2s", null, null] } }).earlierStreets)[2].estimated, true, name);
    const returned = applyCard
      ? updateReplayDraft(draft, { ...moveStreet(draft.table, 2), board: ["Qh", "8c", "2s", "Ks", null] }, "cards")
      : changeReplayStreet(draft, 2);
    assert.equal(returned.table.players[0].range, "AA", name);
    assert.equal(returned.estimated, false, name);
    const saved = savedReplayContext({ ...returned, table: { ...returned.table, street: 3 } });
    assert.equal(replayTimeline(river, saved.earlierStreets)[2].estimated, !applyCard, name);
  }
});

test("card-only advancement leaves the destination estimated, including when saved immediately", () => {
  for (const name of ["advance by a tab then enter a card", "auto-advance by entering a card"]) {
    const before = confirmed(flop);
    const draft = name.startsWith("auto") ? before : changeReplayStreet(before, 2);
    const edit = { ...moveStreet(draft.table, 2), board: ["Qh", "8c", "2s", "Ks", null] };
    const turn = updateReplayDraft(draft, edit, "cards");
    assert.equal(turn.earlierStreets, before.earlierStreets, name);
    const saved = savedReplayContext(turn).earlierStreets;
    assert.deepEqual(saved.map(t => t.street), [1], name);
    assert.equal(replayTimeline(turn.table, saved, false)[2].estimated, true, name);
    const replayedTurn = replayTimeline(river, saved)[2];
    assert.equal(replayedTurn.estimated, true, name);
    assert.deepEqual([replayedTurn.table.pot, replayedTurn.table.stack], [100, 150], name);
  }
});

test("a setup wager edit records call price, commitments and ranges without a second confirmation", () => {
  const draft = loadReplayDraft(flop);
  const edit = { ...draft.table, toCall: 7, players: [{ ...draft.table.players[0], committed: 6, range: "AA" }] };
  for (const operation of ["setup", "open-actions", "confirm"] as const) {
    const applied = updateReplayDraft(draft, edit, operation);
    const spot = replayTimeline(river, applied.earlierStreets)[1];
    assert.equal(spot.estimated, false, operation);
    assert.deepEqual([spot.table.toCall, spot.table.players[0].committed, spot.table.players[0].range], [7, 6, "AA"], operation);
  }
});

test("a roster mismatch never reuses removed opponents’ wagers", () => {
  const twoOpponents = { ...flop, players: [
    flop.players[0], { ...flop.players[0], id: "removed", committed: 15, range: "KK" },
  ] };
  const start = confirmed(twoOpponents);
  const later = changeReplayStreet(start, 3);
  const removed = updateReplayDraft(later, { ...later.table, players: later.table.players.slice(0, 1) }, "setup");
  assert.equal(removed.earlierStreets.find(t => t.street === 1), start.earlierStreets[0]);
  const visited = changeReplayStreet(removed, 1);
  const spot = replayTimeline(removed.table, savedReplayContext(removed).earlierStreets)[1];
  for (const view of [visited, spot]) {
    assert.equal(view.estimated, true);
    assert.deepEqual([view.table.toCall, view.table.players[0].committed, view.table.players[0].range], [0, 0, undefined]);
  }
});

test("a legacy saved street remains recorded on an unedited save/restore round trip", () => {
  const legacy = { table: { ...river, bettingConfirmed: true }, earlierStreets: [streetDecision(flop)] };
  const restored = restoreSavedDraft(legacy);
  const saved = savedReplayContext(restored);
  assert.equal(saved.streetConfirmed, true);
  assert.deepEqual(replayTimeline(restored.table, saved.earlierStreets, saved.streetConfirmed),
    replayTimeline(legacy.table, legacy.earlierStreets));
  const unflagged = restoreSavedDraft({ table: { ...legacy.table, bettingConfirmed: undefined } });
  assert.equal(savedReplayContext(unflagged).streetConfirmed, true);
  assert.equal(unflagged.table.toCall, 15);
  const provisional = restoreSavedDraft({ table: { ...legacy.table, bettingConfirmed: false } });
  assert.equal(provisional.table.bettingConfirmed, false);
  assert.equal(savedReplayContext(provisional).streetConfirmed, false);
  assert.equal(restoreSavedDraft({ ...legacy, streetConfirmed: false }).table.bettingConfirmed, false);
});

test("dealer corrections re-record reposted preflop wagers", () => {
  const preflop = normalizedTable({
    ...moveStreet(flop, 0), dealer: 0, pot: 3, stack: 199, committed: 1,
    players: [{ ...flop.players[0], stack: 198, committed: 2 }],
  });
  const draft = confirmed(preflop);
  const reposted = repositionTable(draft.table, 1);
  const corrected = updateReplayDraft(draft, reposted, "setup");
  assert.notEqual(corrected.table.stack, draft.table.stack);
  const later = changeReplayStreet(corrected, 1);
  for (const view of [changeReplayStreet(later, 0).table, replayTimeline(later.table, later.earlierStreets)[0].table]) {
    assert.deepEqual([view.dealer, view.toCall, view.stack, view.players[0].committed],
      [1, corrected.table.toCall, corrected.table.stack, corrected.table.players[0].committed]);
  }
  const laterCorrection = updateReplayDraft(later,
    { ...repositionTable(later.table, 0), bigBlind: 10, smallBlind: 5 }, "setup");
  const estimated = replayTimeline(laterCorrection.table, laterCorrection.earlierStreets)[0];
  assert.equal(estimated.estimated, true);
  assert.equal(estimated.table.bigBlind, 10);
  assert.equal(estimated.table.players[0].committed, 0);
  assert.equal(changeReplayStreet(laterCorrection, 0).estimated, true);
});

test("setup saves a new wager alongside seat addition", () => {
  const draft = loadReplayDraft({ ...moveStreet(river, 1), toCall: 0 });
  const added = { ...flop.players[0], id: "added", committed: 7, range: "AA" };
  const edited = updateReplayDraft(draft, { ...draft.table, players: [...draft.table.players, added] }, "setup");
  const later = changeReplayStreet(edited, 3);
  const spot = replayTimeline(later.table, later.earlierStreets)[1];
  assert.equal(spot.estimated, false);
  assert.deepEqual([spot.table.toCall, spot.table.players[1].committed, spot.table.players[1].range], [7, 7, "AA"]);
});

test("currency changes only the display and never confirm or hide wagers", () => {
  const source = changeReplayStreet(confirmed(flop), 2);
  for (const draft of [source, confirmed(source.table, source)]) {
    const edited = updateReplayDraft(draft, { ...draft.table, currency: "EUR", bettingConfirmed: true }, "setup");
    assert.equal(edited.table.currency, "EUR");
    assert.equal(edited.table.bettingConfirmed, draft.table.bettingConfirmed);
    assert.equal(edited.earlierStreets, draft.earlierStreets);
    const spot = replayTimeline(edited.table, edited.earlierStreets)[1];
    assert.deepEqual([spot.estimated, spot.table.currency, spot.table.toCall], [false, "EUR", 5]);
  }
});

test("position, blind and roster corrections alone do not confirm an unconfirmed street", () => {
  const draft = loadReplayDraft({ ...flop, bettingConfirmed: false });
  for (const edit of [
    repositionTable(draft.table, 0),
    { ...draft.table, bigBlind: 4 },
    repositionTable(draft.table, 1, [...draft.table.players, { ...draft.table.players[0], id: "new", committed: 0, range: undefined, action: "none" as const }]),
  ]) {
    const updated = updateReplayDraft(draft, { ...edit, bettingConfirmed: true }, "setup", false);
    assert.equal(updated.table.bettingConfirmed, false);
    assert.deepEqual(updated.earlierStreets, []);
  }
});

test("removing a bettor clamps unchanged call prices to the remaining active wagers", () => {
  const bettor = { ...flop.players[0], id: "removed", committed: 12, preflop: "raised" as const };
  const selected = { ...flop, dealer: 0, toCall: 12, players: [flop.players[0], bettor] };
  for (const table of [
    selected,
    { ...selected, street: 0, committed: 0, players: [{ ...selected.players[0], committed: 1, preflop: "unknown" as const }, bettor] },
  ]) {
    const draft = confirmed(table);
    const edit = repositionTable(draft.table, 0, draft.table.players.slice(0, 1));
    const updated = updateReplayDraft(draft, edit, "setup");
    assert.equal(updated.table.toCall, table.street === 0 ? 1 : 5);
    assert.equal(changeReplayStreet(changeReplayStreet(updated, 2), table.street).table.toCall, updated.table.toCall);
    assert.equal(updateReplayDraft(draft, { ...edit, toCall: 17 }, "setup").table.toCall, 17);
    assert.equal(updateReplayDraft(draft, edit, "setup", true).table.toCall, edit.toCall);
  }
});

test("adding and reordering seats preserves a surviving bettor’s context by ID", () => {
  const draft = confirmed(flop);
  const added = { ...flop.players[0], id: "added", committed: 0, action: "none" as const, range: undefined };
  const updated = updateReplayDraft(draft, repositionTable(draft.table, 0, [added, draft.table.players[0]]), "setup");
  const later = changeReplayStreet(updated, 3);
  const replayed = replayTimeline(later.table, later.earlierStreets)[1];
  assert.equal(replayed.estimated, false);
  for (const view of [updated.table, changeReplayStreet(later, 1).table, replayed.table]) {
    assert.equal(view.toCall, 5);
    assert.equal(view.bettingConfirmed, true);
    assert.deepEqual(view.players.map(p => [p.id, p.committed, p.range]), [["added", 0, undefined], ["opponent", 5, "*"]]);
  }
});

test("preflop replay does not import old blind payments or raise minimum under a new roster", () => {
  const draft = confirmed(normalizedTable({
    ...moveStreet(flop, 0), dealer: 0, pot: 3, stack: 199, committed: 1,
    minRaise: 22, players: [{ ...flop.players[0], stack: 198, committed: 2 }],
  }));
  const later = changeReplayStreet(draft, 1);
  const added = { ...flop.players[0], id: "added", committed: 0, range: undefined };
  const changed = updateReplayDraft(later, repositionTable(later.table, 0, [...later.table.players, added]), "setup");
  const replayed = replayTimeline(changed.table, changed.earlierStreets)[0];
  assert.equal(replayed.estimated, true);
  assert.deepEqual(replayed.table.players.map(p => p.committed), [0, 0]);
  assert.equal(replayed.table.minRaise, changed.table.bigBlind);
  assert.ok(bettingLimits(replayed.table).minimum < 22);
});

test("opening a shared spot seeds its wagers and range before navigation", () => {
  const shared = readSpot(new URL(spotURL(flop)).search);
  assert.ok(shared?.table);
  const draft = restoreSavedDraft({ table: shared.table });
  assert.deepEqual(streetDecision(changeReplayStreet(changeReplayStreet(draft, 2), 1).table), streetDecision(draft.table));
});

test("replay draft invariants hold over 2,048 seeded sequences", () => {
  const profiles = (table: TableState) => table.players.map(({ id, name, style }) => [id, name, style]);
  for (let seed = 1; seed <= 2048; seed++) {
    let state = seed;
    const pick = (n: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * n);
    };
    let draft = loadReplayDraft({
      ...river, board: [null, null, null, null, null], street: 0,
      players: [river.players[0], { ...river.players[0], id: "second" }, { ...river.players[0], id: "third" }],
    });
    for (let step = 0; step < 24; step++) {
      const label = `seed ${seed}, step ${step}`;
      const previous = draft;
      const { table } = previous;
      const event = pick(12);
      switch (event) {
        case 0: {
          const street = pick(4);
          draft = changeReplayStreet(previous, street);
          assert.equal(changeReplayStreet(draft, street), draft, label);
          const roundTrip = changeReplayStreet(draft, table.street);
          if (previous.earlierStreets.some(t => t.street === table.street &&
            t.players.map(p => p.id).join() === table.players.map(p => p.id).join() &&
            t.context?.dealer === table.dealer && t.context.smallBlind === table.smallBlind && t.context.bigBlind === table.bigBlind)) {
            assert.equal(roundTrip.table.toCall, table.toCall, label);
          }
          break;
        }
        case 1: {
          const i = table.board.findIndex(card => !card);
          if (i !== -1) {
            const board = [...table.board];
            board[i] = river.board[i];
            draft = updateReplayDraft(previous, { ...table, board, street: Math.max(table.street, i < 3 ? 1 : i - 1) }, "cards");
          }
          break;
        }
        case 2:
          assert.equal(updateReplayDraft(previous, structuredClone(table), "setup"), previous, label);
          draft = updateReplayDraft(previous, { ...table, bettingConfirmed: false }, "open-actions");
          assert.equal(draft, previous, label);
          break;
        case 3:
          draft = updateReplayDraft(previous, { ...table, toCall: table.toCall + 1,
            players: table.players.map((p, i) => i ? p : { ...p, range: "AA" }) }, "setup");
          assert.ok(draft.earlierStreets.some(t => t.street === table.street && t.bettingConfirmed), label);
          break;
        case 4:
          draft = confirmed(table, previous);
          assert.equal(confirmed(draft.table, draft), draft, label);
          break;
        case 5:
          draft = updateReplayDraft(previous, { ...table, smallBlind: 2, bigBlind: 4,
            players: table.players.map(p => ({ ...p, name: `Seat ${step}`, style: "Tight" })) }, "setup");
          break;
        case 6:
          if (table.players.length > 1) draft = updateReplayDraft(previous,
            repositionTable(table, Math.min(table.dealer, table.players.length - 1), table.players.slice(0, -1)), "setup");
          break;
        case 7:
          if (table.board.slice(0, BOARD_COUNT[table.street]).every(Boolean)) {
            const saved = savedReplayContext(previous);
            const restored = restoreSavedDraft({ table: structuredClone(table), ...structuredClone(saved) });
            assert.deepEqual(savedReplayContext(restored), saved, label);
            for (const snapshot of saved.earlierStreets) assert.ok(restored.earlierStreets.includes(snapshot) ||
              restored.earlierStreets.some(t => t.street === snapshot.street && t.pot === snapshot.pot), label);
          }
          break;
        case 8:
          draft = updateReplayDraft(previous, { ...table, hero: ["Ac", "Qd"] }, "cards");
          break;
        case 9: {
          if (table.street !== 0) break;
          const edit = repositionTable(table, (table.dealer + 1) % (table.players.length + 1));
          draft = updateReplayDraft(previous, edit, "setup");
          if (draft.table.bettingConfirmed) {
            const returned = changeReplayStreet(changeReplayStreet(draft, 1), 0);
            assert.deepEqual(streetDecision(returned.table), streetDecision(draft.table), label);
          }
          break;
        }
        case 10:
          if (table.street > 0 && table.players.length < 9) {
            const added = { ...river.players[0], id: `added-${step}`, committed: 0, range: undefined, action: "none" as const };
            draft = updateReplayDraft(previous, repositionTable(table, table.dealer, [added, ...table.players]), "setup");
            assert.equal(draft.table.toCall, table.toCall, label);
            assert.deepEqual(draft.table.players.slice(1), table.players, label);
          }
          break;
        case 11: {
          const shared = restoreSavedDraft({ table: { ...river, bettingConfirmed: true } });
          const returned = changeReplayStreet(changeReplayStreet(shared, 1), 3);
          assert.deepEqual(streetDecision(returned.table), streetDecision(shared.table), label);
          break;
        }
      }
      const canRecord = [3, 4, 5, 6, 9, 10].includes(event);
      if (!canRecord) assert.equal(draft.earlierStreets, previous.earlierStreets, label);
      for (const snapshot of previous.earlierStreets) {
        if (!canRecord || snapshot.street !== draft.table.street) {
          assert.ok(draft.earlierStreets.includes(snapshot), label);
        }
      }
      const current = draft.table;
      const saved = savedReplayContext(draft);
      for (const spot of replayTimeline(current, saved.earlierStreets, saved.streetConfirmed)) {
        assert.deepEqual(profiles(spot.table), profiles(current), label);
        assert.deepEqual(spot.table.hero, current.hero, label);
        assert.deepEqual(spot.table.board, current.board.map((c, i) => i < BOARD_COUNT[spot.table.street] ? c : null), label);
        assert.deepEqual([spot.table.dealer, spot.table.smallBlind, spot.table.bigBlind],
          [current.dealer, current.smallBlind, current.bigBlind], label);
        const snapshot = saved.earlierStreets.find(t => t.street === spot.table.street);
        if (snapshot && (snapshot.players.length !== current.players.length ||
          snapshot.players.some((p, i) => p.id !== current.players[i].id) ||
          snapshot.context?.dealer !== current.dealer || snapshot.context.smallBlind !== current.smallBlind ||
          snapshot.context.bigBlind !== current.bigBlind)) {
          assert.equal(spot.estimated, true, label);
          assert.ok(spot.table.players.every(p => !p.committed && !p.range), label);
          assert.equal(spot.table.minRaise, current.bigBlind, label);
        }
      }
    }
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

test("Beat My Spot never shares future cards or a different street’s actual play", () => {
  const hand = { id: "challenge", date: "2026-12-20", note: "", tags: [], table: river,
    actualAction: "Raise" as const, actualAmount: 42 };
  for (const { table } of replayTimeline(river, [flop])) {
    const url = new URL(savedChallengeURL(hand, { ...table, board: river.board }));
    const visible = river.board.slice(0, BOARD_COUNT[table.street]);
    assert.equal(url.searchParams.get("board") ?? "", visible.join(""));
    assert.deepEqual(readSpot(url.search)?.table?.board, [...visible, ...Array(5 - visible.length).fill(null)]);
    assert.deepEqual(readSpot(url.search)?.challenge,
      table.street === river.street ? { actual: { action: "raise", amount: 42 } } : {});
  }
  assert.equal(savedChallengeURL(hand), savedChallengeURL(hand, hand.table));
});

test("Beat My Spot does not compare against a recorded fold when the replay estimates a free check", () => {
  const hand = { id: "challenge", date: "2026-12-20", note: "", tags: [], table: flop,
    streetConfirmed: false, actualAction: "Fold" as const };
  const { table, estimated } = replayTimeline(hand.table, [], hand.streetConfirmed)[flop.street];
  const saved = readSpot(new URL(savedChallengeURL(hand)).search);
  const replay = readSpot(new URL(savedChallengeURL(hand, table, estimated)).search);
  assert.ok(saved?.table?.toCall);
  assert.deepEqual(saved.challenge?.actual, { action: "fold" });
  assert.equal(replay?.table?.toCall, 0);
  assert.deepEqual(replay?.challenge, {});
});

test("Beat My Spot keeps a recorded check when an estimated replay was also free to check", () => {
  const hand = { id: "challenge", date: "2026-12-20", note: "", tags: [],
    table: { ...flop, toCall: 0, players: flop.players.map(p => ({ ...p, committed: 0 })) },
    streetConfirmed: false, actualAction: "Check" as const };
  const replay = replayTimeline(hand.table, [], hand.streetConfirmed)[flop.street];
  assert.equal(replay.estimated, true);
  assert.equal(replay.table.toCall, 0);
  assert.deepEqual(readSpot(new URL(savedChallengeURL(hand, replay.table, replay.estimated)).search)?.challenge,
    { actual: { action: "check" } });
  assert.deepEqual(readSpot(new URL(savedChallengeURL({ ...hand, table: flop }, replay.table, replay.estimated)).search)?.challenge, {});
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
  assert.deepEqual(streetDecision(changeReplayStreet(rewound, 3).table), streetDecision(river));
  const visitedTurn = changeReplayStreet(loadReplayDraft(river, [streetDecision(flop)]), 2);
  assert.equal(persist("table", { ...visitedTurn.table, earlierStreets: visitedTurn.earlierStreets, estimated: visitedTurn.estimated }), true);
  const reloaded = readTableDraft();
  assert.equal(reloaded.estimated, true);
  assert.deepEqual(changeReplayStreet(reloaded, 3).earlierStreets,
    visitedTurn.earlierStreets);
  const unfinished = confirmed({
    ...moveStreet(flop, 2), board: ["Qh", "8c", "2s", null, null],
    players: [{ ...flop.players[0], range: "AA" }],
  });
  assert.equal(persist("table", { ...unfinished.table, earlierStreets: unfinished.earlierStreets, estimated: false }), true);
  const activeDraft = readTableDraft();
  assert.equal(activeDraft.estimated, false);
  assert.deepEqual(activeDraft.earlierStreets, unfinished.earlierStreets);
  assert.equal(loadReplayDraft(activeDraft.table, activeDraft.earlierStreets, activeDraft.estimated).earlierStreets, activeDraft.earlierStreets);
  assert.deepEqual(loadReplayDraft(activeDraft.table, [], activeDraft.estimated).earlierStreets, []);
  const rewoundDraft = changeReplayStreet(activeDraft, 1);
  assert.equal(persist("table", { ...rewoundDraft.table, earlierStreets: rewoundDraft.earlierStreets, estimated: true }), true);
  const resumedDraft = readTableDraft();
  assert.equal(changeReplayStreet(resumedDraft, 2).table.players[0].range, "AA");
  assert.equal(persist("table", river), true);
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [] });
  assert.equal(persist("table", { ...river, earlierStreets: [flop], reviewing: true }), true);
  assert.deepEqual(readTableDraft(), { table: river, earlierStreets: [streetDecision(flop)], reviewing: true });

  const saved = { id: "hand", date: "2026-12-20", table: river };
  assert.equal(migrateHand(saved)?.earlierStreets, undefined);
  assert.deepEqual(migrateHand({ ...saved, earlierStreets: [null, flop, river] })?.earlierStreets, [streetDecision(flop)]);
  const migrated = migrateHand({ ...saved, streetConfirmed: false, earlierStreets: [streetDecision(flop)] });
  assert.equal(migrated?.streetConfirmed, false);
  assert.deepEqual(migrated?.earlierStreets, [streetDecision(flop)]);
});
