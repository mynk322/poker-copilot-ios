import assert from "node:assert/strict";
import { test } from "node:test";
import { changePhotoStreet, streetForBoardSlots } from "./table-street";
import { exampleTable, moveStreet, tableError } from "./types";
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

test("detected turn slots stay required until the reviewer explicitly changes street", () => {
  const table = exampleTable();
  const turn = { ...moveStreet(table, streetForBoardSlots(4)), board: [...table.board] };
  assert.match(tableError(turn), /turn board card 4/);
  const missingInterior = { ...turn, board: ["Qh", null, "2s", "4d", null] };
  assert.match(tableError(missingInterior), /turn board card 2/);
  const filled = { ...turn, board: ["Qh", "8c", "2s", "4d", null] };
  assert.equal(tableError(filled), "");
  assert.equal(tableError(changePhotoStreet(turn, 1)), "");
  assert.deepEqual(changePhotoStreet(filled, 1).board, table.board);
});
