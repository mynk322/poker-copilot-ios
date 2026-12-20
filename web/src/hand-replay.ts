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

export interface ReplayDraft {
  table: TableState;
  earlierStreets: TableState[];
  estimated?: boolean;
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

function sameCards(from: TableState, to: TableState) {
  return from.hero.every((card, i) => card === to.hero[i]) &&
    from.board.every((card, i) => card === to.board[i]);
}

function sameBettingContext(from: TableState, to: TableState) {
  return JSON.stringify(bettingContext(from)) === JSON.stringify(bettingContext(to));
}

export function recordStreet(earlierStreets: TableState[], from: TableState, to: TableState, estimated = false) {
  if (from.street === to.street) {
    return earlierStreets.some(t => t.street > to.street) && (!sameCards(from, to) || !sameBettingContext(from, to))
      ? earlierStreets.filter(t => t.street < to.street) : earlierStreets;
  }
  const kept = earlierStreets.filter(t => t.street !== from.street && t.street !== to.street);
  const cards = visibleHandCards(from);
  if (!estimated && cards.length === BOARD_COUNT[from.street] + 2 && new Set(cards).size === cards.length) {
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

function withoutRanges(table: TableState): TableState {
  return { ...table, players: table.players.map(player => ({ ...player, range: undefined })) };
}

export function changeReplayStreet(table: TableState, earlierStreets: TableState[], street: number, estimated = false): ReplayDraft {
  if (street === table.street) return { table, earlierStreets, estimated };
  const next = moveStreet(table, street);
  const recorded = recordedStreet(earlierStreets, table, street);
  return {
    table: recorded ? restoreStreet(recorded, next) : street < table.street ? withoutRanges(next) : next,
    earlierStreets: recordStreet(earlierStreets, table, next, estimated),
    estimated: !recorded,
  };
}

export function updateReplayDraft(draft: ReplayDraft, edit: TableState, submitted = true): ReplayDraft {
  const { table, earlierStreets, estimated } = draft;
  if (!submitted && edit.street === table.street && sameCards(table, edit) && sameBettingContext(table, edit)) {
    return draft;
  }
  if (edit.street !== table.street && sameCards(table, edit)) {
    const moved = changeReplayStreet(table, earlierStreets, edit.street, estimated);
    return { ...moved, table: normalizedTable(moved.table), estimated: !submitted && moved.estimated };
  }
  return {
    table: normalizedTable(edit),
    earlierStreets: recordStreet(earlierStreets, table, edit, estimated),
    estimated: false,
  };
}

export function replayTimeline(saved: TableState, earlierStreets: TableState[] = []): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    if (street === saved.street) return { table: normalizedTable(visible), estimated: false };

    const previous = recordedStreet(earlierStreets, saved, street);
    const recorded = previous && normalizedTable({ ...previous, board: visible.board });
    const estimate = normalizedTable(withoutRanges(visible));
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
