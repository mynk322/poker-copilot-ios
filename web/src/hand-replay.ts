import { normalizedTable } from "./betting";
import { analyze } from "./engine";
import { seeded } from "./spots";
import { changePhotoStreet, visibleHandCards } from "./table-street";
import { BOARD_COUNT, moveStreet, STREETS, tableError } from "./types";
import type { TableState } from "./types";
import { whatIfSeed } from "./what-if";

export interface ReplaySpot {
  table: TableState;
  estimated: boolean;
}

export interface ReplayDecision {
  equity: number;
  ev: number;
  action: ReturnType<typeof analyze>["action"];
  amount: number;
}

export type ReplayResult = { decision: ReplayDecision; error?: never } | { error: string; decision?: never };
type Swing = Pick<ReplayDecision, "equity" | "ev">;

function bettingContext(table: TableState) {
  const t = normalizedTable(table);
  return [t.pot, t.toCall, t.stack, t.dealer, t.smallBlind, t.bigBlind, t.currency, t.minRaise, t.committed,
    !!t.aggressor, t.players.map(p => [p.id, p.name, p.style, p.stack, p.active, p.committed || 0,
      p.preflop || "unknown", p.action || "none", p.range?.trim() || ""])];
}

function sameDecision(from: TableState, to: TableState) {
  return JSON.stringify([from.hero, from.board, bettingContext(from)]) ===
    JSON.stringify([to.hero, to.board, bettingContext(to)]);
}

export function recordStreet(earlierStreets: TableState[], from: TableState, to: TableState) {
  if (from.street === to.street) {
    return earlierStreets.some(t => t.street > to.street) && !sameDecision(from, to)
      ? earlierStreets.filter(t => t.street < to.street) : earlierStreets;
  }
  const kept = earlierStreets.filter(t => t.street !== from.street && t.street !== to.street);
  const cards = visibleHandCards(from);
  if (cards.length === BOARD_COUNT[from.street] + 2 && new Set(cards).size === cards.length) {
    kept.push(changePhotoStreet(from, from.street));
  }
  return kept.sort((a, b) => a.street - b.street);
}

function recordedStreet(earlierStreets: TableState[], table: TableState, street: number) {
  return [...earlierStreets].reverse().find(t => t.street === street && t.currency === table.currency &&
    t.hero.every((card, i) => card === table.hero[i]) &&
    t.board.slice(0, BOARD_COUNT[street]).every((card, i) => card === table.board[i]));
}

function restoreStreet(recorded: TableState, next: TableState): TableState {
  const { board, example, dealer, smallBlind, bigBlind } = next;
  const sameSetup = dealer === recorded.dealer && smallBlind === recorded.smallBlind &&
    bigBlind === recorded.bigBlind && next.players.length === recorded.players.length &&
    next.players.every((p, i) => p.id === recorded.players[i].id);
  return {
    ...recorded, board, example, dealer, smallBlind, bigBlind,
    bettingConfirmed: sameSetup ? recorded.bettingConfirmed : false,
    players: next.players.map(player => {
      const previous = recorded.players.find(p => p.id === player.id);
      return previous ? { ...previous, name: player.name, style: player.style } : player;
    }),
  };
}

export function changeReplayStreet(table: TableState, earlierStreets: TableState[], street: number) {
  if (street === table.street) return { table, earlierStreets };
  const next = moveStreet(table, street);
  const recorded = recordedStreet(earlierStreets, table, street);
  return {
    table: recorded ? restoreStreet(recorded, next) : next,
    earlierStreets: recordStreet(earlierStreets, table, next),
  };
}

export function replayTimeline(saved: TableState, earlierStreets: TableState[] = []): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    if (street === saved.street) return { table: normalizedTable(visible), estimated: false };

    const previous = recordedStreet(earlierStreets, saved, street);
    const recorded = previous && normalizedTable({ ...previous, board: visible.board });
    const estimate = normalizedTable({
      ...visible,
      players: visible.players.map(p => ({ ...p, range: undefined })),
    });
    const usable = (table: TableState) => !tableError(table) && table.stack > 0 && (street === 0 || table.pot > 0);
    if (recorded && (usable(recorded) || !usable(estimate))) {
      return { table: recorded, estimated: false };
    }
    return { table: estimate, estimated: true };
  });
}

export function replayDecision(table: TableState): ReplayResult {
  try {
    const { equity, callEV: ev, action, amount } = analyze(table, 4500, seeded(whatIfSeed(table)));
    return { decision: { equity, ev, action, amount } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This street could not be analyzed." };
  }
}

export function replaySwings(results: (ReplayResult | undefined)[]) {
  const biggest: Partial<Record<keyof Swing, number>> = {};
  const swings = results.map((result, street): Swing | undefined => {
    const previous = results[street - 1]?.decision;
    const current = result?.decision;
    if (!previous || !current) return;
    return { equity: current.equity - previous.equity, ev: current.ev - previous.ev };
  });
  for (const metric of ["equity", "ev"] as const) {
    let magnitude = 0;
    swings.forEach((swing, street) => {
      if (!swing || Math.abs(swing[metric]) <= magnitude) return;
      magnitude = Math.abs(swing[metric]);
      biggest[metric] = street;
    });
  }
  return { swings, biggest };
}
