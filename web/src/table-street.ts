import { BOARD_COUNT, moveStreet } from "./types";
import type { Card, TableState } from "./types";

// A review can retain later cards without exposing them in an earlier street.
export function visibleHandCards(table: TableState): Card[] {
  return [...table.hero, ...table.board.slice(0, BOARD_COUNT[table.street])]
    .filter((card): card is Card => !!card);
}

export function streetForBoardSlots(count: number): number {
  return count >= BOARD_COUNT[1] ? count - 2 : 0;
}

export function changePhotoStreet(table: TableState, street: number): TableState {
  return {
    ...moveStreet(table, street),
    board: table.board.map((card, i) => i < BOARD_COUNT[street] ? card : null),
  };
}
