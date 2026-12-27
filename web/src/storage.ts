import {
  PREFLOP_ACTIONS,
  STREET_ACTIONS,
  STREETS,
  STYLES,
  exampleTable,
  REVIEW_ACTIONS,
  CURRENCIES,
  seatNote,
} from "./types";
import type {
  HandAdvice,
  PokerSession,
  ReviewAction,
  SavedHand,
  StreetDecision,
  TableState,
} from "./types";
import { CURRENCIES as SESSION_CURRENCIES, normalizeTags } from "./journal";
import { streetDecision } from "./replay-draft";
import { validSettlementPlayers } from "./session-settlement";
import type { ReplayDraft } from "./replay-draft";

const isAmount = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e9;
const isCard = (c: unknown) =>
  c === null || (typeof c === "string" && /^[2-9TJQKA][shcd]$/.test(c));
export function validTable(value: unknown): value is TableState {
  if (!value || typeof value !== "object") return false;
  const t = value as TableState;
  if (
    !Array.isArray(t.hero) ||
    t.hero.length !== 2 ||
    !t.hero.every(isCard) ||
    !Array.isArray(t.board) ||
    t.board.length !== 5 ||
    !t.board.every(isCard)
  )
    return false;
  if (!Number.isInteger(t.street) || t.street < 0 || t.street > 3) return false;
  const cards = [...t.hero, ...t.board].filter(Boolean);
  if (
    new Set(cards).size !== cards.length ||
    !Array.isArray(t.players) ||
    t.players.length < 1 ||
    t.players.length > 9
  )
    return false;
  if (
    !t.players.every(
      (p) =>
        p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        p.name.trim().length > 0 &&
        p.name.length <= 30 &&
        STYLES.includes(p.style) &&
        (p.note === undefined || typeof p.note === "string") &&
        isAmount(p.stack) &&
        (p.committed === undefined || isAmount(p.committed)) &&
        (p.range === undefined ||
          (typeof p.range === "string" && p.range.length <= 4000)) &&
        typeof p.active === "boolean" &&
        (p.preflop === undefined || PREFLOP_ACTIONS.includes(p.preflop)) &&
        (p.action === undefined || STREET_ACTIONS.includes(p.action)),
    )
  )
    return false;
  if (
    (t.committed !== undefined && !isAmount(t.committed)) ||
    (t.aggressor !== undefined && typeof t.aggressor !== "boolean")
  )
    return false;
  return (
    [t.pot, t.toCall, t.stack, t.smallBlind, t.bigBlind, t.minRaise].every(
      isAmount,
    ) &&
    t.bigBlind > 0 &&
    t.smallBlind <= t.bigBlind &&
    CURRENCIES.includes(t.currency) &&
    Number.isInteger(t.dealer) &&
    t.dealer >= 0 &&
    t.dealer <= t.players.length &&
    typeof t.example === "boolean" &&
    (t.bettingConfirmed === undefined ||
      typeof t.bettingConfirmed === "boolean")
  );
}
function withSeatNotes(table: TableState): TableState {
  return { ...table, players: table.players.map(({ note: raw, ...player }) => {
    const note = seatNote(raw);
    return { ...player, ...(note ? { note } : {}) };
  }) };
}
function readEarlierStreets(value: unknown, street: number): StreetDecision[] {
  return readStreetSnapshots(value).filter(t => t.street < street).slice(-3);
}

function readStreetSnapshots(value: unknown): StreetDecision[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (validTable(entry)) return [streetDecision(entry)];
    if (!entry || typeof entry !== "object") return [];
    const snapshot = entry as StreetDecision;
    if (![snapshot.pot, snapshot.toCall, snapshot.stack, snapshot.minRaise].every(isAmount) ||
      !Array.isArray(snapshot.players) ||
      !snapshot.players.every(p => p && typeof p === "object")) return [];
    const candidate = {
      ...exampleTable(),
      ...snapshot,
      players: snapshot.players.map(p => ({ ...p, name: "Opponent", style: "Unknown" })),
      dealer: 0,
    };
    if (!validTable(candidate)) return [];
    const { context } = snapshot;
    if (context !== undefined && (!context || !Number.isInteger(context.dealer) || context.dealer < 0 ||
      context.dealer > candidate.players.length || !isAmount(context.smallBlind) || !isAmount(context.bigBlind) ||
      context.bigBlind <= 0 || context.smallBlind > context.bigBlind)) return [];
    const { context: _, ...decision } = streetDecision(candidate);
    return [context === undefined ? decision : {
      ...decision, context: { dealer: context.dealer, smallBlind: context.smallBlind, bigBlind: context.bigBlind },
    }];
  });
}

export function readTableDraft(): ReplayDraft & { reviewing?: boolean } {
  try {
    const t: unknown = JSON.parse(
      localStorage.getItem("river.web.table.v1") || "null",
    );
    if (validTable(t)) {
      const { earlierStreets, estimated, reviewing, ...table } = t as TableState & {
        earlierStreets?: unknown; estimated?: unknown; reviewing?: unknown;
      };
      return {
        table: withSeatNotes(table), earlierStreets: readStreetSnapshots(earlierStreets).slice(-STREETS.length),
        ...(typeof estimated === "boolean" ? { estimated } : {}),
        ...(typeof reviewing === "boolean" ? { reviewing } : {}),
      };
    }
  } catch { /* Use the example if browser storage is unavailable. */ }
  return { table: exampleTable(), earlierStreets: [] };
}
export function readHands(fallback: SavedHand[] = []): SavedHand[] {
  try {
    const h: unknown = JSON.parse(
      localStorage.getItem("river.web.hands.v1") || "[]",
    );
    return Array.isArray(h)
      ? h
          .map(migrateHand)
          .filter((x): x is SavedHand => x !== null)
          .slice(0, 100)
      : [];
  } catch {
    return fallback;
  }
}
// Additive migration: keep the existing storage key, identifiers, dates and table.
// Invalid optional review data is omitted, never allowed to destroy a legacy hand.
export function migrateHand(value: unknown): SavedHand | null {
  if (!value || typeof value !== "object") return null;
  const x = value as Record<string, unknown>;
  if (
    typeof x.id !== "string" ||
    !x.id ||
    typeof x.date !== "string" ||
    !Number.isFinite(Date.parse(x.date)) ||
    !validTable(x.table)
  )
    return null;
  const validAction = (v: unknown): v is ReviewAction =>
    REVIEW_ACTIONS.includes(v as ReviewAction);
  const a = x.advice as HandAdvice | undefined;
  const advice =
    a &&
    validAction(a.action) &&
    isAmount(a.amount) &&
    typeof a.reason === "string"
      ? { action: a.action, amount: a.amount, reason: a.reason }
      : undefined;
  const actualAction = validAction(x.actualAction) ? x.actualAction : undefined;
  const earlierStreets = readEarlierStreets(x.earlierStreets, x.table.street);
  return {
    id: x.id,
    date: x.date,
    table: withSeatNotes(x.table),
    ...(earlierStreets.length ? { earlierStreets } : {}),
    ...(typeof x.streetConfirmed === "boolean" ? { streetConfirmed: x.streetConfirmed } : {}),
    note: typeof x.note === "string" ? x.note : "",
    tags: normalizeTags(
      Array.isArray(x.tags)
        ? x.tags.filter((t): t is string => typeof t === "string")
        : [],
    ),
    advice,
    actualAction,
    ...(typeof x.reviewedAt === "string" && Number.isFinite(Date.parse(x.reviewedAt))
      ? { reviewedAt: x.reviewedAt }
      : {}),
    actualAmount:
      actualAction &&
      !["Fold", "Check"].includes(actualAction) &&
      isAmount(x.actualAmount)
        ? x.actualAmount
        : undefined,
  };
}
export function validSession(value: unknown): value is PokerSession {
  if (!value || typeof value !== "object") return false;
  const s = value as PokerSession;
  const cents = (n: unknown): n is number =>
    typeof n === "number" &&
    Number.isSafeInteger(n) &&
    n >= 0 &&
    n <= 100_000_000_000;
  return (
    typeof s.id === "string" &&
    !!s.id &&
    typeof s.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s.date) &&
    Number.isFinite(Date.parse(s.date)) &&
    new Date(s.date).toISOString().slice(0, 10) === s.date &&
    typeof s.name === "string" &&
    s.name.length <= 80 &&
    typeof s.stakes === "string" &&
    !!s.stakes.trim() &&
    s.stakes.length <= 80 &&
    SESSION_CURRENCIES.includes(s.currency) &&
    cents(s.buyInCents) &&
    s.buyInCents > 0 &&
    (s.rebuysCents === undefined || cents(s.rebuysCents)) &&
    cents(s.cashOutCents) &&
    (s.settlementHostName === undefined || (typeof s.settlementHostName === "string" && s.settlementHostName.length <= 30)) &&
    (s.settlementPlayers === undefined || validSettlementPlayers(s.settlementPlayers, s.settlementHostName)) &&
    (s.presetId === undefined || (typeof s.presetId === "string" && !!s.presetId.trim())) &&
    (s.presetName === undefined || (typeof s.presetName === "string" && s.presetName.length <= 40)) &&
    (s.durationMinutes === undefined ||
      (Number.isSafeInteger(s.durationMinutes) && s.durationMinutes > 0)) &&
    (s.handsPlayed === undefined ||
      (Number.isSafeInteger(s.handsPlayed) && s.handsPlayed > 0)) &&
    (s.bigBlindCents === undefined || (cents(s.bigBlindCents) && s.bigBlindCents > 0)) &&
    Array.isArray(s.handIDs) &&
    s.handIDs.every((id) => typeof id === "string")
  );
}
export function readSessions(fallback: PokerSession[] = []): PokerSession[] {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem("river.web.sessions.v1") || "[]",
    );
    return Array.isArray(value)
      ? value
          .filter(validSession)
          .map((s) => ({ ...s, handIDs: [...new Set(s.handIDs)] }))
          .sort((a, b) => b.date.localeCompare(a.date))
      : [];
  } catch {
    return fallback;
  }
}
export function persist(key: "table" | "hands" | "sessions", value: unknown) {
  try {
    localStorage.setItem(`river.web.${key}.v1`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
