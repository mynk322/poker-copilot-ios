import { normalizedTable } from "./betting";
import { analyze } from "./engine";
import { seeded } from "./spots";
import { changePhotoStreet, visibleHandCards } from "./table-street";
import { BOARD_COUNT, moveStreet, STREETS, tableError } from "./types";
import type { StreetDecision, TableState } from "./types";
import { whatIfSeed } from "./what-if";

export interface ReplaySpot {
  table: TableState;
  estimated: boolean;
}

export interface ReplayDraft {
  table: TableState;
  earlierStreets: StreetDecision[];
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

function sameDecision(a: StreetDecision, b: StreetDecision) {
  const context = (t: StreetDecision) => [t.pot, t.toCall, t.stack, t.minRaise, t.committed || 0,
    !!t.aggressor, t.players.map(p => [p.id, p.stack, p.active, p.committed || 0,
      p.preflop || "unknown", p.action || "none", p.range?.trim() || ""])];
  return JSON.stringify(context(a)) === JSON.stringify(context(b));
}

function hasReplayCards(table: TableState) {
  const cards = visibleHandCards(table);
  return cards.length === BOARD_COUNT[table.street] + 2 && new Set(cards).size === cards.length;
}

export function savedStreetSnapshots(table: TableState, earlierStreets: StreetDecision[]) {
  return earlierStreets.filter(snapshot => snapshot.bettingConfirmed && snapshot.street < table.street &&
    hasReplayCards(changePhotoStreet(table, snapshot.street)));
}

export function streetDecision(table: TableState): StreetDecision {
  const { street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed } = table;
  return {
    street, pot, toCall, stack, minRaise, committed, aggressor, bettingConfirmed,
    players: table.players.map(({ id, stack, committed, range, active, preflop, action }) =>
      ({ id, stack, committed, range, active, preflop, action })),
  };
}

function recordStreet(earlierStreets: StreetDecision[], decision: StreetDecision, invalidateLater = false) {
  const kept = earlierStreets.filter(t => t.street < decision.street || (!invalidateLater && t.street > decision.street));
  return [...kept, decision].sort((a, b) => a.street - b.street);
}

export function loadReplayDraft(table: TableState, earlierStreets: StreetDecision[], estimated = false, confirmed = false): ReplayDraft {
  return {
    table,
    earlierStreets: estimated || earlierStreets.some(t => t.street === table.street)
      ? earlierStreets : recordStreet(earlierStreets, { ...streetDecision(table), bettingConfirmed: confirmed }),
    estimated,
  };
}

function restoreStreet(recorded: StreetDecision, next: TableState): TableState {
  const { pot, toCall, stack, minRaise, committed, aggressor } = recorded;
  return {
    ...next, pot, toCall, stack, committed, aggressor,
    minRaise: Math.max(minRaise, next.bigBlind),
    bettingConfirmed: recorded.bettingConfirmed && next.players.length === recorded.players.length &&
      next.players.every((p, i) => p.id === recorded.players[i].id),
    players: next.players.map(player => {
      const previous = recorded.players.find(p => p.id === player.id);
      return previous ? {
        ...player, stack: previous.stack, committed: previous.committed, range: previous.range,
        active: previous.active, preflop: previous.preflop, action: previous.action,
      } : { ...player, range: undefined };
    }),
  };
}

function withoutRanges(table: TableState): TableState {
  return { ...table, players: table.players.map(player => ({ ...player, range: undefined })) };
}

export function changeReplayStreet(table: TableState, earlierStreets: StreetDecision[], street: number, estimated = false): ReplayDraft {
  if (street === table.street) return { table, earlierStreets, estimated };
  const next = moveStreet(table, street);
  const recorded = earlierStreets.find(t => t.street === street);
  return {
    table: recorded ? restoreStreet(recorded, next) : withoutRanges(next),
    earlierStreets,
    estimated: !recorded,
  };
}

export function updateReplayDraft(
  draft: ReplayDraft,
  edit: TableState,
  operation: "confirm" | "setup" | "open-actions" | "cards",
): ReplayDraft {
  const { table, earlierStreets } = draft;
  if (operation === "cards") {
    if (edit.street !== table.street) {
      return changeReplayStreet({ ...table, hero: edit.hero, board: edit.board, example: edit.example },
        earlierStreets, edit.street, draft.estimated);
    }
    return { ...draft, table: normalizedTable(edit) };
  }
  const next = normalizedTable(edit);
  const decision = streetDecision(next);
  const changed = !sameDecision(streetDecision(normalizedTable(table)), decision);
  if (operation === "open-actions" && !changed) return draft;
  if (operation === "setup" && !changed) return { ...draft, table: next };
  const confirmed = operation === "confirm";
  return {
    table: next,
    earlierStreets: recordStreet(earlierStreets, { ...decision, bettingConfirmed: confirmed }, changed),
    estimated: false,
  };
}

export function replayTimeline(saved: TableState, earlierStreets: StreetDecision[] = [], streetConfirmed = true): ReplaySpot[] {
  return STREETS.slice(0, saved.street + 1).map((_, street) => {
    const visible = changePhotoStreet(saved, street);
    if (street === saved.street) return streetConfirmed
      ? { table: normalizedTable(visible), estimated: false }
      : { table: normalizedTable(withoutRanges({ ...visible, bettingConfirmed: false, toCall: 0, committed: 0,
          minRaise: visible.bigBlind, players: visible.players.map(p => ({ ...p, committed: 0, action: "none" })) })),
          estimated: true };

    const previous = earlierStreets.find(t => t.street === street && t.bettingConfirmed);
    const recorded = previous && normalizedTable(restoreStreet(previous, visible));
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
