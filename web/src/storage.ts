import {
  PREFLOP_ACTIONS,
  STREET_ACTIONS,
  STYLES,
  exampleTable,
  CURRENCIES,
} from "./types";
import type { SavedHand, TableState } from "./types";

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
  if (
    !Number.isInteger(t.street) ||
    t.street < 0 ||
    t.street > 3
  )
    return false;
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
        isAmount(p.stack) &&
        (p.committed === undefined || isAmount(p.committed)) &&
        (p.range === undefined || (typeof p.range === 'string' && p.range.length <= 4000)) &&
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
    (CURRENCIES as readonly string[]).includes(t.currency) &&
    Number.isInteger(t.dealer) &&
    t.dealer >= 0 &&
    t.dealer <= t.players.length &&
    typeof t.example === "boolean" &&
    (t.bettingConfirmed === undefined || typeof t.bettingConfirmed === 'boolean')
  );
}
export function readTable(): TableState {
  try {
    const t: unknown = JSON.parse(
      localStorage.getItem("river.web.table.v1") || "null",
    );
    return validTable(t) ? t : exampleTable();
  } catch {
    return exampleTable();
  }
}
export function readHands(fallback: SavedHand[] = []): SavedHand[] {
  try {
    const h: unknown = JSON.parse(
      localStorage.getItem("river.web.hands.v1") || "[]",
    );
    return Array.isArray(h)
      ? h
          .filter(
            (x): x is SavedHand =>
              x &&
              typeof x.id === "string" &&
              typeof x.date === "string" &&
              Number.isFinite(Date.parse(x.date)) &&
              typeof x.note === "string" &&
              validTable(x.table),
          )
          .slice(0, 100)
      : [];
  } catch {
    return fallback;
  }
}
export function persist(key: "table" | "hands", value: unknown) {
  try {
    localStorage.setItem(`river.web.${key}.v1`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
