import { normalizedTable, repositionTable } from "./betting";
import { changePhotoStreet, visibleHandCards } from "./table-street";
import { BOARD_COUNT, moveStreet, STREETS, tableError } from "./types";
import type { StreetDecision, TableState } from "./types";

export interface ReplayDraft {
  table: TableState;
  earlierStreets: StreetDecision[];
  estimated?: boolean;
}

export interface ReplaySpot {
  table: TableState;
  estimated: boolean;
}

export type ReplayEdit = "confirm" | "setup" | "open-actions" | "cards";

// Only explicit betting edits and confirmations write snapshots. Each street owns
// its wagers; navigation, card entry and setup-only corrections leave them intact.
// A snapshot is usable only with its recorded seat IDs, in the same order.
export function streetDecision(table: TableState): StreetDecision {
  const { street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed } = table;
  return {
    street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed,
    players: table.players.map(({ id, stack, committed, range, active, preflop, action }) =>
      ({ id, stack, committed, range, active, preflop, action })),
  };
}

function bettingInputs(table: TableState) {
  const t = streetDecision(normalizedTable(table));
  return [t.pot, t.toCall, t.stack, t.minRaise, t.committed || 0, !!t.aggressor,
    t.players.map(p => [p.id, p.stack, p.active, p.committed || 0,
      p.preflop || "unknown", p.action || "none", p.range?.trim() || ""])];
}

function sameBetting(a: TableState, b: TableState) {
  return JSON.stringify(bettingInputs(a)) === JSON.stringify(bettingInputs(b));
}

function sameRoster(a: { players: { id: string }[] }, b: { players: { id: string }[] }) {
  return a.players.length === b.players.length && a.players.every((p, i) => p.id === b.players[i].id);
}

function streetSnapshot(snapshots: StreetDecision[], table: TableState) {
  return snapshots.find(t => t.street === table.street && sameRoster(t, table));
}

function storeSnapshot(snapshots: StreetDecision[], table: TableState) {
  return [...snapshots.filter(t => t.street !== table.street), streetDecision(table)]
    .sort((a, b) => a.street - b.street);
}

function applySnapshot(table: TableState, snapshot: StreetDecision): TableState {
  const { pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed } = snapshot;
  return normalizedTable({
    ...table, pot, toCall, stack, committed, aggressor, bettingConfirmed,
    minRaise: Math.max(minRaise, table.bigBlind),
    players: table.players.map((p, i) => {
      const { stack, committed, range, active, preflop, action } = snapshot.players[i];
      return { ...p, stack, committed, range, active, preflop, action };
    }),
  });
}

function estimatedTable(table: TableState): TableState {
  return normalizedTable({
    ...table, toCall: 0, committed: 0, minRaise: table.bigBlind, bettingConfirmed: false,
    players: table.players.map(p => ({ ...p, committed: 0, action: "none", range: undefined })),
  });
}

export function loadReplayDraft(table: TableState, earlierStreets: StreetDecision[] = [], estimated = false): ReplayDraft {
  return { table: normalizedTable(table), earlierStreets, estimated };
}

export function restoreSavedDraft(
  { table, earlierStreets = [], streetConfirmed = true }: {
    table: TableState; earlierStreets?: StreetDecision[]; streetConfirmed?: boolean;
  },
): ReplayDraft {
  const draft = loadReplayDraft(table, earlierStreets, !streetConfirmed);
  if (!streetConfirmed) return draft;
  return { ...draft, earlierStreets: storeSnapshot(earlierStreets, { ...draft.table, bettingConfirmed: true }) };
}

export function savedReplayContext({ table, earlierStreets }: ReplayDraft) {
  return {
    earlierStreets: earlierStreets.filter(t => {
      if (t.street >= table.street) return false;
      const cards = visibleHandCards({ ...table, street: t.street });
      return cards.length === BOARD_COUNT[t.street] + 2 && new Set(cards).size === cards.length;
    }),
    streetConfirmed: !!streetSnapshot(earlierStreets, table)?.bettingConfirmed,
  };
}

export function changeReplayStreet(draft: ReplayDraft, street: number): ReplayDraft {
  if (street === draft.table.street) return draft;
  const next = moveStreet(draft.table, street);
  const recorded = streetSnapshot(draft.earlierStreets, next);
  return {
    ...draft,
    table: recorded ? applySnapshot(next, recorded) : estimatedTable(next),
    estimated: !recorded?.bettingConfirmed,
  };
}

export function updateReplayDraft(draft: ReplayDraft, edit: TableState, operation: ReplayEdit): ReplayDraft {
  const { table, earlierStreets } = draft;
  if (operation === "cards") {
    const { hero, board, example } = edit;
    if (edit.street === table.street && hero.every((card, i) => card === table.hero[i]) &&
      board.every((card, i) => card === table.board[i])) return draft;
    return changeReplayStreet({ ...draft, table: { ...table, hero, board, example } }, edit.street);
  }

  const next = normalizedTable(edit);
  const rosterChanged = !sameRoster(table, next);
  const baseline = operation === "setup" ? {
    ...repositionTable(table, next.dealer, next.players.map(player => table.players.find(p => p.id === player.id) ?? player)),
    smallBlind: next.smallBlind, bigBlind: next.bigBlind,
  } : table;
  if (operation === "confirm" || !sameBetting(baseline, next)) {
    const confirmed = { ...next, bettingConfirmed: true };
    const previous = streetSnapshot(earlierStreets, confirmed);
    if (previous?.bettingConfirmed && sameBetting(table, confirmed) &&
      JSON.stringify(previous) === JSON.stringify(streetDecision(confirmed)) &&
      table.bettingConfirmed && table.example === confirmed.example) return draft;
    return { table: confirmed, earlierStreets: storeSnapshot(earlierStreets, confirmed), estimated: false };
  }
  if (operation === "open-actions") return draft;
  const { dealer, smallBlind, bigBlind, currency, players } = next;
  const setupUnchanged = !rosterChanged && dealer === table.dealer && smallBlind === table.smallBlind &&
    bigBlind === table.bigBlind && currency === table.currency &&
    players.every((p, i) => p.name === table.players[i].name && p.style === table.players[i].style);
  if (setupUnchanged) return draft;
  return {
    ...draft,
    table: rosterChanged ? estimatedTable(next) : { ...next, bettingConfirmed: table.bettingConfirmed },
    estimated: rosterChanged || draft.estimated,
  };
}

export function replayTimeline(saved: TableState, earlierStreets: StreetDecision[] = [], streetConfirmed = true): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    const estimate = estimatedTable(visible);
    if (street === saved.street) return streetConfirmed
      ? { table: normalizedTable(visible), estimated: false } : { table: estimate, estimated: true };

    const snapshot = streetSnapshot(earlierStreets, visible);
    const recorded = snapshot?.bettingConfirmed && applySnapshot(visible, snapshot);
    const usable = (table: TableState) => !tableError(table) && table.stack > 0 && (street === 0 || table.pot > 0);
    return recorded && (usable(recorded) || !usable(estimate))
      ? { table: recorded, estimated: false } : { table: estimate, estimated: true };
  });
}
