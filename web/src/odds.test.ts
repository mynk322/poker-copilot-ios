import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./engine";
import { act, deal, startHand, toTable } from "./live";

const config = { players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };
function headsUpFlop() {
  let h = startHand(config, 3, ["As", "Kd"]);
  h = act(h, "raise", 6);
  h = act(h, "call");
  for (let i = 0; i < 4; i++) h = act(h, "fold");
  return deal(h, ["Kc", "8c", "2h"]);
}

test("one opponent on the flop is counted exactly and repeats to the last digit", () => {
  const t = toTable(headsUpFlop());
  const started = Date.now();
  const a = analyze(t, 4500, Math.random, true);
  const ms = Date.now() - started;
  const b = analyze(t, 4500, Math.random, true);
  assert.equal(a.breakdown.method, "exact");
  assert.equal(a.breakdown.margin, 0);
  assert.equal(a.equity, b.equity);
  assert.equal(a.breakdown.runouts, 1081);
  assert.ok(Math.abs(a.breakdown.win + a.breakdown.tie + a.breakdown.lose - 1) < 1e-9);
  assert.ok(Math.abs(a.breakdown.categories.reduce((x, y) => x + y, 0) - 1) < 1e-9);
  assert.equal(a.breakdown.next.length, 47, "every unseen turn card has an equity");
  assert.ok(ms < 6000, `flop enumeration took ${ms} ms`);
  console.log(`flop exact: ${(a.equity * 100).toFixed(2)}% in ${ms} ms`);
});

test("exact turn equity matches a brute-force check against a single known hand", () => {
  const t = toTable(headsUpFlop());
  t.street = 2;
  t.board = ["Kc", "8c", "2h", "5d", null];
  t.players[0].range = "QcQd";
  const r = analyze(t, 4500, Math.random, true);
  // AsKd vs QcQd on Kc8c2h5d: Q wins only on the two remaining queens.
  assert.equal(r.breakdown.method, "exact");
  assert.ok(Math.abs(r.equity - 42 / 44) < 1e-12, String(r.equity));
});

test("preflop and multiway use a large simulation with a reported margin", () => {
  const h = startHand(config, 3, ["Qh", "Qs"]);
  const r = analyze(toTable(h), 4500, Math.random, true);
  assert.equal(r.breakdown.method, "simulation");
  assert.ok(r.breakdown.samples >= 4500);
  assert.ok(r.breakdown.margin > 0 && r.breakdown.margin < 0.015, String(r.breakdown.margin));
  console.log(`preflop sim: ${r.breakdown.samples} deals ±${(r.breakdown.margin * 100).toFixed(2)}%`);
});
