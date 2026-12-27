import assert from "node:assert/strict";
import test from "node:test";
import { sessionSettlement } from "./session-settlement";
import { validSession } from "./storage";
import type { PokerSession } from "./types";

function ledger(nets: number[]): PokerSession {
  const [host, ...others] = nets;
  return {
    id: "session", name: "Home", date: "2026-01-01", stakes: "1 / 2", currency: "USD", handIDs: [],
    settlementHostName: "Host", buyInCents: 100, rebuysCents: 50, cashOutCents: 150 + host,
    settlementPlayers: others.map((net, i) => ({
      id: String(i), name: `Player ${i + 1}`, buyInCents: 100, cashOutCents: 100 + net,
    })),
  };
}

test("balances integer cents including rebuys, and never settles a mismatch", () => {
  const input = ledger([-1, 0, 1]);
  const result = sessionSettlement(input);
  assert.equal(result.totalIn, 350);
  assert.equal(result.totalOut, 350);
  assert.deepEqual(result.transfers.map(({ from, to, cents }) => [from.name, to.name, cents]), [
    ["Host", "Player 2", 1],
  ]);
  const mismatch = sessionSettlement({ ...input, cashOutCents: 140 });
  assert.equal(mismatch.difference, -9);
  assert.deepEqual(mismatch.transfers, []);
  assert.equal(sessionSettlement({ ...input, cashOutCents: 150 }).difference, 1);
});

test("finds four transfers where largest-first greedy would use five", () => {
  const input = ledger([-6, -4, -3, 1, 5, 7]);
  const result = sessionSettlement(input);
  assert.equal(result.minimum, true);
  assert.equal(result.transfers.length, 4);
  for (const { player, cents } of result.balances) {
    const settled = result.transfers.reduce((sum, transfer) => sum
      + (transfer.to.id === player.id ? transfer.cents : 0)
      - (transfer.from.id === player.id ? transfer.cents : 0), 0);
    assert.equal(settled, cents);
  }
  const tied = sessionSettlement(ledger([-3, -3, 3, 3]));
  assert.equal(tied.transfers.length, 2);
});

test("marks the greedy fallback for more than sixteen nonzero players", () => {
  const input = ledger(Array.from({ length: 18 }, (_, i) => i % 2 ? 1 : -1));
  const result = sessionSettlement(input);
  assert.equal(result.minimum, false);
  assert.equal(result.transfers.length, 9);
});

test("session validation accepts old ledgers and valid group amounts, but not ambiguous names", () => {
  const joint = ledger([-5, 5]);
  const { settlementPlayers, settlementHostName, ...legacy } = joint;
  assert.equal(validSession(legacy), true);
  assert.equal(validSession(joint), true);
  assert.equal(validSession({ ...joint, settlementHostName: " player 1 " }), false);
  assert.equal(validSession({ ...joint, settlementPlayers: [{ ...settlementPlayers![0], cashOutCents: 0.5 }] }), false);
});
