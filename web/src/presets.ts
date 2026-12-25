// Saved home-game table presets and the recurring-regulars roster (browser-local).
import { newSeats } from "./live";
import type { LiveConfig, LiveSeat } from "./live";
import { CURRENCIES, TENDENCY_PRESETS, localId, seatNote } from "./types";
import type { Tendency } from "./types";

export const TABLE_PRESETS_KEY = "river.web.table-presets.v1";
export const REGULARS_KEY = "river.web.regulars.v1";

export interface TablePreset {
  id: string;
  name: string;
  config: LiveConfig;
  stacks: number[]; // starting stack per seat, hero first
}
export interface Regular {
  id: string;
  name: string;
  style: Tendency;
  note?: string;
}

const amount = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1e9;
const label = (x: unknown) => typeof x === "string" && !!x.trim();
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function validPreset(x: unknown): x is TablePreset {
  if (!x || typeof x !== "object") return false;
  const p = x as TablePreset;
  const c = p.config;
  return (
    label(p.id) && label(p.name) && !!c &&
    Number.isInteger(c.players) && c.players >= 2 && c.players <= 10 &&
    [c.smallBlind, c.bigBlind, c.buyIn].every(amount) &&
    c.smallBlind > 0 && c.smallBlind <= c.bigBlind && c.buyIn >= c.bigBlind &&
    CURRENCIES.includes(c.currency) &&
    Array.isArray(p.stacks) && p.stacks.length === c.players && p.stacks.every(amount)
  );
}
export function validRegular(x: unknown): x is Regular {
  if (!x || typeof x !== "object") return false;
  const r = x as Regular;
  return label(r.id) && label(r.name) && TENDENCY_PRESETS.includes(r.style) && (r.note === undefined || typeof r.note === "string");
}

function read<T>(key: string, valid: (x: unknown) => x is T): T[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter(valid) : [];
  } catch {
    return [];
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export const readPresets = () => read(TABLE_PRESETS_KEY, validPreset);
export const readRegulars = () => read(REGULARS_KEY, validRegular);

/** Saving under an existing name (ignoring case) updates that entry. Returns null if storage fails. */
function upsert<T extends { id: string; name: string }>(key: string, list: T[], item: Omit<T, "id">): T[] | null {
  const old = list.find((x) => sameName(x.name, item.name as string));
  const saved = { ...item, id: old?.id ?? localId() } as T;
  const next = old ? list.map((x) => (x === old ? saved : x)) : [...list, saved];
  return write(key, next) ? next : null;
}
function remove<T extends { id: string }>(key: string, list: T[], id: string): T[] | null {
  const next = list.filter((x) => x.id !== id);
  return write(key, next) ? next : null;
}

export function savePreset(name: string, config: LiveConfig, stacks: number[]): TablePreset[] | null {
  const item = { name: name.trim().slice(0, 40), config: { ...config }, stacks: stacks.slice(0, config.players) };
  return validPreset({ ...item, id: "new" }) ? upsert(TABLE_PRESETS_KEY, readPresets(), item) : null;
}
export const removePreset = (id: string) => remove(TABLE_PRESETS_KEY, readPresets(), id);

export function saveRegular(name: string, style: Tendency, rawNote?: string): Regular[] | null {
  const note = seatNote(rawNote);
  const item = { name: name.trim().slice(0, 30), style, ...(note ? { note } : {}) };
  return validRegular({ ...item, id: "new" }) ? upsert<Regular>(REGULARS_KEY, readRegulars(), item) : null;
}
export const removeRegular = (id: string) => remove(REGULARS_KEY, readRegulars(), id);

/** A fresh table from a preset: stacks and buy-ins reset, people already seated stay put. */
export function loadPreset(preset: TablePreset, previous?: LiveSeat[]): { config: LiveConfig; seats: LiveSeat[] } {
  const config = { ...preset.config };
  const seats = newSeats(config, previous).map((seat, i) => ({
    ...seat,
    stack: preset.stacks[i],
    buyIns: 1,
    buyInAmounts: [config.buyIn],
  }));
  return { config, seats };
}

/** Seat fields a regular brings with them; chips and buy-ins stay with the seat. */
export const regularPatch = (r: Regular): Pick<LiveSeat, "name" | "style" | "note"> => ({
  name: r.name.slice(0, 30),
  style: r.style,
  note: seatNote(r.note),
});
