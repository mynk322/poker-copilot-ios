import type { TableState } from "./types";

export function streetForBoard(board: TableState["board"]): number {
  for (let i = board.length - 1; i >= 0; i--) {
    if (board[i]) return Math.max(1, i - 1);
  }
  return 0;
}
