import { normalizedTable } from "./betting";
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
// An altered roster makes older context estimated, but surviving players keep
// their decision data. The active hand is the only source of seat profiles.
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
  return a.players.length === b.players.length && a.players.every(p => b.players.some(q => q.id === p.id));
}

function streetSnapshot(snapshots: StreetDecision[], street: number) {
  return snapshots.find(t => t.street === street);
}

function removedSeats(snapshot: StreetDecision, table: TableState) {
  return snapshot.players.filter(p => !table.players.some(q => q.id === p.id));
}

function retainedCall(snapshot: StreetDecision, table: TableState) {
  const oldPrice = snapshot.toCall + (snapshot.committed || 0);
  if (!removedSeats(snapshot, table).some(p => p.active)) return snapshot.toCall;
  return snapshot.players.some(p => p.active && (p.committed || 0) >= oldPrice &&
    table.players.some(q => q.id === p.id)) ? snapshot.toCall : 0;
}

function storeSnapshot(snapshots: StreetDecision[], table: TableState) {
  return [...snapshots.filter(t => t.street !== table.street), streetDecision(table)]
    .sort((a, b) => a.street - b.street);
}

function applySnapshot(table: TableState, snapshot: StreetDecision): TableState {
  const { pot, stack, minRaise, committed, aggressor, bettingConfirmed } = snapshot;
  return normalizedTable({
    ...table, pot, toCall: retainedCall(snapshot, table), stack, committed, aggressor,
    bettingConfirmed: bettingConfirmed && sameRoster(snapshot, table),
    minRaise: Math.max(minRaise, table.bigBlind),
    players: table.players.map(p => {
      const previous = snapshot.players.find(q => q.id === p.id);
      if (!previous) return { ...p, committed: 0, range: undefined, action: "none", preflop: "unknown" };
      const { stack, committed, range, active, preflop, action } = previous;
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
  const draft = loadReplayDraft({ ...table, bettingConfirmed: streetConfirmed }, earlierStreets, !streetConfirmed);
  return { ...draft, earlierStreets: storeSnapshot(earlierStreets, draft.table) };
}

export function savedReplayContext({ table, earlierStreets }: ReplayDraft) {
  return {
    earlierStreets: earlierStreets.filter(t => {
      if (t.street >= table.street) return false;
      const cards = visibleHandCards({ ...table, street: t.street });
      return cards.length === BOARD_COUNT[t.street] + 2 && new Set(cards).size === cards.length;
    }),
    streetConfirmed: !!streetSnapshot(earlierStreets, table.street)?.bettingConfirmed && !!table.bettingConfirmed,
  };
}

export function changeReplayStreet(draft: ReplayDraft, street: number): ReplayDraft {
  if (street === draft.table.street) return draft;
  const next = moveStreet(draft.table, street);
  const recorded = streetSnapshot(draft.earlierStreets, street);
  const table = recorded ? applySnapshot(next, recorded) : estimatedTable(next);
  return {
    ...draft,
    table,
    estimated: !table.bettingConfirmed,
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

  const rosterChanged = !sameRoster(table, edit);
  const before = streetDecision(table);
  const removed = rosterChanged && removedSeats(before, edit).length > 0;
  const adjustedCall = rosterChanged && edit.toCall === table.toCall ? retainedCall(before, edit) : edit.toCall;
  const next = normalizedTable({ ...edit, toCall: adjustedCall });
  const baseline = operation === "setup" ? {
    ...table, toCall: rosterChanged ? retainedCall(before, next) : table.toCall,
    dealer: next.dealer, smallBlind: next.smallBlind, bigBlind: next.bigBlind,
    players: next.players.map(player => table.players.find(p => p.id === player.id) ?? player),
  } : table;
  if (operation === "confirm" || !sameBetting(baseline, next)) {
    const confirmed = { ...next, minRaise: Math.max(next.minRaise, next.bigBlind), bettingConfirmed: true };
    const previous = streetSnapshot(earlierStreets, confirmed.street);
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
  const updated = { ...next, bettingConfirmed: table.bettingConfirmed && !removed };
  return { ...draft, table: updated, estimated: removed || draft.estimated };
}

export function replayTimeline(saved: TableState, earlierStreets: StreetDecision[] = [], streetConfirmed = true): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    const estimate = estimatedTable(visible);
    if (street === saved.street) return streetConfirmed
      ? { table: normalizedTable(visible), estimated: false } : { table: estimate, estimated: true };

    const snapshot = streetSnapshot(earlierStreets, street);
    const recorded = snapshot?.bettingConfirmed && applySnapshot(visible, snapshot);
    const usable = (table: TableState) => !tableError(table) && table.stack > 0 && (street === 0 || table.pot > 0);
    return recorded && (usable(recorded) || !usable(estimate))
      ? { table: recorded, estimated: !recorded.bettingConfirmed } : { table: estimate, estimated: true };
  });
}
