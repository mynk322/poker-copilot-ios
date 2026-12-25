import assert from "node:assert/strict";
import test from "node:test";
import { analyze, estimateFoldEquity, postflopRaiseEV } from "./engine";
import { parseQuickHand } from "./quick-entry";
import type { Style, TableState } from "./types";

function spot(style: Style = "Unknown", street = 1): TableState {
  const result = parseQuickHand("AsKd BTN, flop Kc8c8h, pot 40, call 10, stack 100, vs " + style);
  if (!result.ok) assert.fail(result.error);
  const table = result.table;
  table.street = street;
  if (street >= 2) table.board[3] = "2d";
  if (street >= 3) table.board[4] = "3s";
  return table;
}

test("fold equity falls on later streets and increases with size at diminishing rates", () => {
  const [flop, turn, river] = [1, 2, 3].map(street => estimateFoldEquity(spot("Unknown", street), 40));
  assert.ok(flop > turn && turn > river);
  const table = spot();
  const [small, medium, large] = [20, 40, 60].map(total => estimateFoldEquity(table, total));
  assert.ok(small < medium && medium < large);
  assert.ok(medium - small > large - medium);
  assert.equal(estimateFoldEquity(table, 100), estimateFoldEquity(table, 1e6));
});

test("fold equity honors tendencies and the chance that every opponent folds", () => {
  const fold = (style: Style) => estimateFoldEquity(spot(style), 40);
  assert.ok(fold("Nit") > fold("TAG"));
  assert.ok(fold("TAG") > fold("Unknown"));
  assert.ok(fold("Unknown") > fold("Calling Station"));
  assert.equal(fold("Unknown"), fold("Regular"));
  assert.equal(fold("Unknown"), fold("LAG"));
  const table = spot();
  const single = estimateFoldEquity(table, 40);
  table.players[1].active = true;
  assert.equal(estimateFoldEquity(table, 40), single ** 2);
  table.players[1].stack = 0;
  assert.equal(estimateFoldEquity(table, 40), 0);
  table.players.forEach(p => Object.assign(p, { active: true, stack: 100, style: "Calling Station" }));
  assert.equal(estimateFoldEquity(table, 20), 0.02);
  assert.ok(fold("Nit") <= 0.72);
});

test("raise EV blends the fold payoff with capped net called EV from the decision", () => {
  const table = spot();
  const bettor = table.players.find(p => p.active)!;
  table.committed = 5;
  bettor.committed = 15;
  bettor.stack = 22;
  const raiseTo = 75;
  const fe = estimateFoldEquity(table, raiseTo);
  const equity = 0.45;
  const equityWhenCalled = equity - 0.4 * fe * equity * (1 - equity);
  // Effective total is 37: hero adds 32 and the bettor adds 22.
  const ev = fe * 40 + (1 - fe) * (equityWhenCalled * (40 + 32 + 22) - 32);
  assert.ok(Math.abs(postflopRaiseEV(table, equity, raiseTo) - ev) < 1e-9);
  assert.equal(postflopRaiseEV(table, 0, raiseTo), postflopRaiseEV(table, -1, raiseTo));
  assert.equal(postflopRaiseEV(table, 1, raiseTo), postflopRaiseEV(table, 2, raiseTo));
  assert.ok(postflopRaiseEV(spot("Nit"), 0, 40) > postflopRaiseEV(spot("Calling Station"), 0, 40));
});

test("raise EV includes both callers on a guaranteed three-way split board", () => {
  const parsed = parseQuickHand("AsKd BTN, river TcJcQcKcAc, pot 40, call 10, stack 100, 3-way, vs calling station");
  if (!parsed.ok) assert.fail(parsed.error);
  const [bettor, other] = parsed.table.players.filter(p => p.active);
  bettor.range = "QsQh";
  other.range = "2s2h";
  const result = analyze(parsed.table, undefined, undefined, true);
  assert.equal(result.equity, 1 / 3);
  assert.ok(result.raiseEV! > 0);
});

test("analysis reports a sized raise estimate without changing pot odds, including when calling is better", () => {
  const table = spot("Nit", 3);
  table.players.find(p => p.active)!.range = "KsKh";
  const result = analyze(table);
  assert.equal(result.action, "Fold");
  assert.equal(result.required, 0.2);
  assert.equal(result.callEV, -10);
  assert.ok(result.raiseTo !== undefined);
  assert.equal(result.foldEquity, estimateFoldEquity(table, result.raiseTo));
  assert.equal(result.raiseEV, postflopRaiseEV(table, result.equity, result.raiseTo));
  const value = spot("Calling Station", 3);
  value.players.find(p => p.active)!.range = "QsQh";
  const raised = analyze(value);
  assert.equal(raised.action, "Raise");
  assert.equal(raised.raiseTo, raised.amount);
  assert.ok(raised.raiseEV! > raised.callEV);
});

test("calibrated estimates appear on legal short shoves but not when raising is closed", () => {
  const table = spot("Unknown", 3);
  const bettor = table.players.find(p => p.active)!;
  bettor.range = "QsQh";
  const short = analyze({ ...table, stack: 14 });
  assert.equal(short.action, "All-in");
  assert.equal(short.amount, 14);
  assert.equal(short.raiseTo, 14);
  assert.ok(short.foldEquity! > 0);
  const call = analyze({ ...table, stack: 7 });
  assert.equal(call.action, "All-in");
  assert.equal(call.amount, 7);
  assert.equal(call.foldEquity, undefined);
  assert.equal(call.raiseEV, undefined);
  assert.equal(analyze(table, undefined, undefined, false, false).raiseEV, undefined);
  bettor.stack = 0;
  assert.equal(analyze(table).raiseEV, undefined);
  assert.equal(analyze({ ...table, street: 0, board: Array(5).fill(null) }, 100).raiseEV, undefined);
  bettor.committed = 0;
  assert.equal(analyze({ ...table, toCall: 0 }).raiseEV, undefined);
});
