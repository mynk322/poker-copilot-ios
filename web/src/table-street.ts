import { BOARD_COUNT, moveStreet } from "./types";
import type { TableState } from "./types";

export function streetForBoardSlots(count: number): number {
  return count >= BOARD_COUNT[1] ? count - 2 : 0;
}

export function changePhotoStreet(table: TableState, street: number): TableState {
  return {
    ...moveStreet(table, street),
    board: table.board.map((card, i) => i < BOARD_COUNT[street] ? card : null),
  };
}
