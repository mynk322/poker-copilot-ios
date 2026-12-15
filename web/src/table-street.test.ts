import assert from "node:assert/strict";
import { test } from "node:test";
import { changeTableStreet } from "./table-street";
import { exampleTable } from "./types";
import type { TableState } from "./types";

test("changing streets resets per-street betting context but keeps preflop history", () => {
  const table = exampleTable();
  const current: TableState = {
    ...table,
    committed: 8,
    players: table.players.map((player) => ({ ...player, action: "bet", preflop: "raised" })),
  };
  const next = changeTableStreet(current, 2);
  assert.equal(next.street, 2);
  assert.equal(next.committed, 0);
  assert.equal(next.minRaise, current.bigBlind);
  assert.deepEqual(next.players, current.players.map((player) => ({ ...player, action: "none" })));
});
