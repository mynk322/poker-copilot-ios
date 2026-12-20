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
// An altered roster makes older context estimated. Only the live table can
// carry wagers across a seat correction; historical wagers cannot be rebased.
export function streetDecision(table: TableState): StreetDecision {
  const { street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed,
    dealer, smallBlind, bigBlind } = table;
  return {
    street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed,
    context: { dealer, smallBlind, bigBlind },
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

type SetupContext = NonNullable<StreetDecision["context"]>;

function sameStakes(a: SetupContext, b: SetupContext) {
  return a.dealer === b.dealer && a.smallBlind === b.smallBlind &&
    a.bigBlind === b.bigBlind;
}

function matchesContext(snapshot: StreetDecision, table: TableState) {
  return sameRoster(snapshot, table) && (!snapshot.context || sameStakes(snapshot.context, table));
}

function streetSnapshot(snapshots: StreetDecision[], street: number) {
  return snapshots.find(t => t.street === street);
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
    players: table.players.map(p => {
      const previous = snapshot.players.find(q => q.id === p.id);
      if (!previous) return p;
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
  { table, earlierStreets = [], streetConfirmed = table.bettingConfirmed ?? true }: {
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
    streetConfirmed: !!table.bettingConfirmed && earlierStreets.some(t =>
      t.street === table.street && t.bettingConfirmed && matchesContext(t, table)),
  };
}

export function changeReplayStreet(draft: ReplayDraft, street: number): ReplayDraft {
  if (street === draft.table.street) return draft;
  const next = moveStreet(draft.table, street);
  const recorded = streetSnapshot(draft.earlierStreets, street);
  const table = recorded && matchesContext(recorded, next) ? applySnapshot(next, recorded) : estimatedTable(next);
  return {
    ...draft,
    table,
    estimated: !table.bettingConfirmed,
  };
}

export function updateReplayDraft(draft: ReplayDraft, edit: TableState, operation: ReplayEdit, callEdited?: boolean): ReplayDraft {
  const { table, earlierStreets } = draft;
  if (operation === "cards") {
    const { hero, board, example } = edit;
    if (edit.street === table.street && hero.every((card, i) => card === table.hero[i]) &&
      board.every((card, i) => card === table.board[i])) return draft;
    return changeReplayStreet({ ...draft, table: { ...table, hero, board, example } }, edit.street);
  }

  const rosterChanged = !sameRoster(table, edit);
  const setupChanged = rosterChanged || !sameStakes(table, edit);
  const setup = operation === "setup";
  const removed = setup && table.players.some(p => !edit.players.some(q => q.id === p.id));
  const baseline = setup && setupChanged ? {
    ...repositionTable(table, edit.dealer, edit.players.map(p => table.players.find(q => q.id === p.id) ??
      { ...p, committed: 0, range: undefined, preflop: "unknown", action: "none" })),
    smallBlind: edit.smallBlind, bigBlind: edit.bigBlind,
  } : table;
  const unchangedCall = removed && !(callEdited ??
    (edit.toCall !== table.toCall && edit.toCall !== normalizedTable(baseline).toCall));
  const normalize = (candidate: TableState) => {
    const price = Math.max(0, ...candidate.players.filter(p => p.active).map(p => p.committed || 0));
    return normalizedTable(unchangedCall
      ? { ...candidate, toCall: Math.max(0, price - (candidate.committed || 0)) } : candidate);
  };
  const next = normalize(edit);
  const bettingChanged = !sameBetting(normalize(baseline), next);
  const previous = streetSnapshot(earlierStreets, table.street);
  const context = setupChanged ? streetDecision(table).context : undefined;
  const snapshots = context ? earlierStreets.map(t => t.context ? t : { ...t, context }) : earlierStreets;
  if (operation === "confirm" || bettingChanged || (setup && setupChanged && table.bettingConfirmed)) {
    const confirmed = { ...next, minRaise: Math.max(next.minRaise, next.bigBlind), bettingConfirmed: true };
    if (!setupChanged && previous?.bettingConfirmed && sameBetting(table, confirmed) &&
      JSON.stringify(previous) === JSON.stringify(streetDecision(confirmed)) &&
      table.bettingConfirmed && table.example === confirmed.example) return draft;
    return { table: confirmed, earlierStreets: storeSnapshot(snapshots, confirmed), estimated: false };
  }
  if (operation === "open-actions") return draft;
  if (!setupChanged && next.currency === table.currency &&
    next.players.every((p, i) => p.name === table.players[i].name && p.style === table.players[i].style)) return draft;
  return { ...draft, earlierStreets: snapshots, table: { ...next, bettingConfirmed: table.bettingConfirmed } };
}

export function replayTimeline(saved: TableState, earlierStreets: StreetDecision[] = [], streetConfirmed = saved.bettingConfirmed ?? true): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    const estimate = estimatedTable(visible);
    if (street === saved.street) return streetConfirmed
      ? { table: normalizedTable(visible), estimated: false } : { table: estimate, estimated: true };

    const snapshot = streetSnapshot(earlierStreets, street);
    const recorded = snapshot?.bettingConfirmed && matchesContext(snapshot, visible) && applySnapshot(visible, snapshot);
    const usable = (table: TableState) => !tableError(table) && table.stack > 0 && (street === 0 || table.pot > 0);
    return recorded && (usable(recorded) || !usable(estimate))
      ? { table: recorded, estimated: !recorded.bettingConfirmed } : { table: estimate, estimated: true };
  });
}
