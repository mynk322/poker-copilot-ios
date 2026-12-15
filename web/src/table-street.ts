import { BOARD_COUNT } from "./types";
import type { TableState } from "./types";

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
