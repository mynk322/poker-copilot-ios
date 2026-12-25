import assert from "node:assert/strict";
import test from "node:test";
import { callPrice, updateQuickAmounts } from "./betting";
import { analyze } from "./engine";
import { parseQuickHand } from "./quick-entry";
import { restoreSavedDraft, updateReplayDraft } from "./replay-draft";
import { STYLES, exampleTable, seatPosition, tableError } from "./types";

function spot(input: string, base?: ReturnType<typeof exampleTable>) {
  const result = parseQuickHand(input, base);
  if (!result.ok) assert.fail(result.error);
  return result;
}

test("quick entry builds a confirmed, analyzable flop spot with one bettor", () => {
  const { table, summary } = spot("AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station");
  assert.deepEqual(table.hero, ["As", "Kd"]);
  assert.deepEqual(table.board, ["Kc", "8c", "8h", null, null]);
  assert.equal(seatPosition(table), "BTN");
  assert.deepEqual([table.street, table.pot, table.toCall, table.stack], [1, 24, 8, 200]);
  assert.equal(table.bettingConfirmed, true);
  assert.equal(table.example, false);
  assert.equal(tableError(table), "");
  const [bettor] = table.players.filter(p => p.active);
  assert.deepEqual([bettor.style, bettor.committed, bettor.action], ["Calling Station", 8, "bet"]);
  assert.ok(summary.includes("vs Calling Station"));
  const result = analyze(table, 150);
  assert.equal(result.opponents, 1);
  assert.equal(result.required, 0.25);
  assert.ok(Number.isFinite(result.equity));
});

test("lowering a parsed call caps the bettor's commitment and updates the call price", () => {
  const { table } = spot("AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station");
  const corrected = updateQuickAmounts(table, { pot: table.pot, stack: table.stack, toCall: 4, bettingConfirmed: true });
  assert.equal(corrected.toCall, 4);
  assert.equal(corrected.players.find(p => p.action === "bet")?.committed, 4);
  assert.deepEqual(callPrice(corrected), { call: 4, pot: 24, required: 4 / 28 });
});

test("removing an inactive seat leaves both the parsed and corrected calls intact", () => {
  const { table } = spot("AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station");
  const corrected = updateQuickAmounts(table, { pot: table.pot, stack: table.stack, toCall: 4, bettingConfirmed: true });
  for (const original of [table, corrected]) {
    const draft = restoreSavedDraft({ table: original });
    const edited = updateReplayDraft(draft, {
      ...draft.table, players: draft.table.players.slice(0, -1),
    }, "setup", false);
    assert.equal(edited.table.players.length, original.players.length - 1);
    assert.equal(edited.table.toCall, original.toCall);
  }
});

test("quick entry reads compact or spaced cards, unicode suits, decimal amounts and street keywords", () => {
  const turn = spot("10♠️ 9♥ CuToFf turn board Q♣ j♦ 2C 8D pot 45.5 to call 15.25 eff 180 vs NIT").table;
  assert.deepEqual(turn.hero, ["Ts", "9h"]);
  assert.deepEqual(turn.board, ["Qc", "Jd", "2c", "8d", null]);
  assert.deepEqual([turn.street, turn.pot, turn.toCall, turn.stack], [2, 45.5, 15.25, 180]);
  assert.equal(seatPosition(turn), "CO");
  assert.equal(turn.players.find(p => p.active)?.style, "Nit");
  assert.deepEqual(spot("Ts9h board QcJd2c8d3s pot 50 bet 0").table.board, ["Qc", "Jd", "2c", "8d", "3s"]);
  assert.equal(spot("Ts9h QcJd2c8d").table.street, 2);
  assert.equal(spot("Ts9h river QcJd2c8d3s").table.street, 3);
  const preflop = spot("QsQh UTG preflop, pot 6, facing 2, vs tag").table;
  assert.equal(preflop.street, 0);
  assert.ok(preflop.board.every(c => !c));
  assert.equal(preflop.toCall, 2);
  assert.equal(seatPosition(preflop), "UTG");
});

test("quick entry supports every position and configured tendency", () => {
  for (const [text, expected] of [
    ["UTG", "UTG"], ["UTG+1", "UTG+1"], ["UTG+2", "UTG+2"], ["LJ", "LJ"],
    ["hijack", "HJ"], ["CO", "CO"], ["button", "BTN"], ["small blind", "SB"], ["big blind", "BB"],
  ]) assert.equal(seatPosition(spot(`AsKd ${text}`).table), expected);
  for (const style of STYLES) {
    assert.equal(spot(`AsKd vs ${style}`).table.players.find(p => p.active)?.style, style);
  }
  assert.equal(spot("AsKd vs station").table.players.find(p => p.active)?.style, "Calling Station");
  assert.equal(spot("AsKd vs rec").table.players.find(p => p.active)?.style, "Recreational");
});

test("omitting the preflop pot facing a raise includes both blinds and the bettor's extra chips", () => {
  const { table } = spot("AsKd BB, call 6");
  assert.equal(table.committed, 2);
  assert.equal(table.pot, 11);
  assert.deepEqual(callPrice(table), { call: 6, pot: 11, required: 6 / 17 });
  const headsUp = { ...table, players: table.players.slice(0, 1) };
  assert.equal(spot("AsKd BB, call 6", headsUp).table.pot, 10);
});

test("heads-up small blind is the button without adding a seat", () => {
  const base = exampleTable();
  base.players = base.players.slice(0, 1);
  base.dealer = 1;
  for (const label of ["SB", "small blind"]) {
    const { table } = spot(`AsKd ${label}, pot 3, call 1`, base);
    assert.equal(table.players.length, 1);
    assert.equal(table.dealer, 0);
    assert.equal(seatPosition(table), "BTN");
    assert.equal(table.committed, table.smallBlind);
    assert.equal(table.toCall, 1);
  }
});

test("opponent count is independent of seat count and the base is not modified", () => {
  const base = exampleTable();
  base.currency = "CHIPS";
  base.players[0] = { ...base.players[0], range: "AA", committed: 20, action: "raised" };
  const before = structuredClone(base);
  const { table } = spot("AsKd UTG+2 flop Kc8c8h, pot 24, call 8, stack 50, 3-way, vs loose", base);
  assert.equal(table.players.length, 8);
  assert.equal(table.players.filter(p => p.active).length, 2);
  assert.equal(table.players.filter(p => p.action === "bet").length, 1);
  assert.ok(table.players.every(p => !p.range && p.stack === 50));
  assert.equal(table.currency, "CHIPS");
  assert.deepEqual(base, before);
  assert.equal(spot("AsKd heads up").table.players.filter(p => p.active).length, 1);
  assert.equal(spot("AsKd vs 9").table.players.filter(p => p.active).length, 9);
});

test("quick entry reports incomplete, contradictory or unrecognized shorthand", () => {
  for (const [input, error] of [
    ["", /two hole cards/], ["As flop Kc8c8h", /two hole cards/],
    ["AsAs", /only appear once/], ["AsKd flop As8c8h", /only appear once/],
    ["AsKd flop Kc8c8c", /only appear once/], ["AsKd turn Kc8c8h", /Turn needs 4/],
    ["AsKd board", /3, 4 or 5/], ["AsKd preflop Kc8c8h", /Preflop needs 0/],
    ["AsKd flop Kc8c8h, pot -24", /couldn't read/i], ["AsKd pot 1e3", /couldn't read/i],
    ["AsKd pot 1000000001", /amount between/], ["AsKd call 8 pot 7", /include the bet/],
    ["AsKd call 8 bet 8", /only one call/], ["AsKd vs shark", /unknown opponent tendency/i],
    ["AsKd vs 0", /between 1 and 9/], ["AsKd BTN CO", /only one hero position/],
  ] as const) {
    const result = parseQuickHand(input);
    if (result.ok) assert.fail(`Accepted ${input}`);
    assert.match(result.error, error, input);
  }
});
