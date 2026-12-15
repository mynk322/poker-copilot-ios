import assert from "node:assert/strict";
import { test } from "node:test";
import { streetForBoard } from "./table-street";
import { exampleTable, moveStreet } from "./types";
import type { TableState } from "./types";

test("changing streets resets per-street betting context but keeps preflop history", () => {
  const table = exampleTable();
  const current: TableState = {
    ...table,
    committed: 8,
    players: table.players.map((player) => ({ ...player, action: "bet", preflop: "raised" })),
  };
  const next = moveStreet(current, 2);
  assert.equal(next.street, 2);
  assert.equal(next.committed, 0);
  assert.equal(next.minRaise, current.bigBlind);
  assert.deepEqual(next.players, current.players.map((player) => ({ ...player, action: "none", committed: 0 })));
});

test("photo review backs down to the flop when an extra turn card is cleared", () => {
  const board: TableState["board"] = ["Qh", "8c", "2s", "4d", null];
  assert.equal(streetForBoard(board), 2);
  board[3] = null;
  assert.equal(streetForBoard(board), 1);
  assert.equal(streetForBoard([null, null, null, null, null]), 0);
  assert.equal(streetForBoard(["Qh", "8c", "2s", null, "4d"]), 3);
});
