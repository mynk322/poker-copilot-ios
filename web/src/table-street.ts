import { BOARD_COUNT } from "./types";
import type { TableState } from "./types";

export function streetForBoard(board: TableState["board"]): number {
  for (let i = board.length - 1; i >= 0; i--) {
    if (board[i]) return Math.max(1, i - 1);
  }
  return 0;
}

export function changeTableStreet(table: TableState, street: number): TableState {
  return {
    ...table,
    street,
    board: table.board.map((card, i) => (i < BOARD_COUNT[street] ? card : null)),
    committed: 0,
    minRaise: table.bigBlind,
    players: table.players.map((player) => ({ ...player, action: "none" })),
    example: false,
  };
}
