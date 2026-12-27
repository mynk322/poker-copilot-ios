export const RANKS = [
  "A",
  "K",
  "Q",
  "J",
  "T",
  "9",
  "8",
  "7",
  "6",
  "5",
  "4",
  "3",
  "2",
] as const;
export const SUITS = ["s", "h", "c", "d"] as const;
export const SYMBOLS: Record<string, string> = {
  s: "♠",
  h: "♥",
  c: "♣",
  d: "♦",
};
export const SUIT_NAMES: Record<string, string> = {
  s: "spades",
  h: "hearts",
  c: "clubs",
  d: "diamonds",
};
export const STREETS = ["Preflop", "Flop", "Turn", "River"] as const;
export const BOARD_COUNT = [0, 3, 4, 5];
export const TENDENCY_PRESETS = ["Nit", "TAG", "LAG", "Calling Station", "Maniac"] as const;
export const STYLES = [
  "Unknown",
  "Newbie",
  "Recreational",
  "Regular",
  "Tight",
  "Aggressive",
  "Loose",
  "Passive",
  ...TENDENCY_PRESETS,
] as const;
export type Style = (typeof STYLES)[number];
export type Tendency = (typeof TENDENCY_PRESETS)[number];
export const isTendency = (style: Style): style is Tendency =>
  TENDENCY_PRESETS.some(preset => preset === style);
export const SEAT_NOTE_LIMIT = 140;
export const seatNote = (note?: string) => note?.trim().slice(0, SEAT_NOTE_LIMIT).trimEnd() || undefined;
export type Card = string;
export const PREFLOP_ACTIONS = [
  "unknown",
  "limped",
  "called",
  "raised",
  "threeBet",
  "fourBet",
  "squeeze",
] as const;
export const STREET_ACTIONS = [
  "none",
  "checked",
  "called",
  "bet",
  "raised",
] as const;
export interface Player {
  id: string;
  name: string;
  style: Style;
  note?: string;
  stack: number;
  committed?: number;
  range?: string;
  active: boolean;
  preflop?: (typeof PREFLOP_ACTIONS)[number];
  action?: (typeof STREET_ACTIONS)[number];
}
export interface TableState {
  hero: (Card | null)[];
  board: (Card | null)[];
  street: number;
  players: Player[];
  dealer: number;
  smallBlind: number;
  bigBlind: number;
  pot: number;
  toCall: number;
  stack: number;
  currency: string;
  example: boolean;
  bettingConfirmed?: boolean;
  minRaise: number;
  committed?: number;
  aggressor?: boolean;
}
export interface StreetDecision extends Pick<TableState,
  "street" | "pot" | "toCall" | "stack" | "minRaise" | "committed" | "aggressor" | "bettingConfirmed"
> {
  context?: Pick<TableState, "dealer" | "smallBlind" | "bigBlind">;
  players: Pick<Player, "id" | "stack" | "committed" | "range" | "active" | "preflop" | "action">[];
}
export interface SavedHand {
  id: string;
  date: string;
  table: TableState;
  earlierStreets?: StreetDecision[];
  streetConfirmed?: boolean;
  note: string;
  tags: string[];
  advice?: HandAdvice;
  actualAction?: ReviewAction;
  actualAmount?: number;
  reviewedAt?: string;
}
export const REVIEW_ACTIONS = [
  "Fold",
  "Check",
  "Call",
  "Bet",
  "Raise",
  "All-in",
] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];
export interface HandAdvice {
  action: ReviewAction;
  amount: number;
  reason: string;
}
export interface SessionPlayer {
  id: string;
  name: string;
  buyInCents: number;
  rebuysCents?: number;
  cashOutCents: number;
}
export interface PokerSession {
  id: string;
  date: string;
  name: string;
  stakes: string;
  currency: string;
  // Integer minor units keep decimal journal arithmetic exact.
  buyInCents: number;
  rebuysCents?: number;
  cashOutCents: number;
  settlementHostName?: string;
  settlementPlayers?: SessionPlayer[];
  handIDs: string[];
  presetId?: string;
  presetName?: string;
  durationMinutes?: number;
  handsPlayed?: number;
  bigBlindCents?: number;
}
export const cardName = (card: Card | null) =>
  card
    ? `${({ A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "Ten" } as Record<string, string>)[card[0]] || card[0]} of ${SUIT_NAMES[card[1]]}`
    : "Empty card";
// LAN HTTP previews do not expose randomUUID; these are local identifiers, not secrets.
export const localId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
export const newPlayer = (index: number): Player => ({
  id: localId(),
  name: `Player ${index}`,
  style: "Unknown",
  stack: 200,
  active: true,
});
export const exampleTable = (): TableState => ({
  hero: ["As", "Qs"],
  board: ["Qh", "8c", "2s", null, null],
  street: 1,
  players: Array.from({ length: 5 }, (_, i) => newPlayer(i + 1)),
  dealer: 3,
  smallBlind: 1,
  bigBlind: 2,
  pot: 24,
  toCall: 8,
  stack: 200,
  currency: "USD",
  example: true,
  bettingConfirmed: true,
  minRaise: 16,
});
export const CURRENCIES: readonly string[] = ["CHIPS", "INR", "USD", "EUR", "GBP", "CAD", "AUD"];
/** Chip counts read as plain numbers; real currencies get their symbol. */
export function formatAmount(currency: string, n: number, compact = false) {
  const digits = Math.abs(n % 1) < 0.005 ? 0 : 2;
  if (currency === "CHIPS")
    return new Intl.NumberFormat("en-IN", { maximumFractionDigits: compact ? 1 : digits, notation: compact ? "compact" : "standard" }).format(n);
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: compact ? 1 : digits, notation: compact ? "compact" : "standard" }).format(n);
}
export const money = (table: TableState, n: number) => formatAmount(table.currency, n);
export function seatPosition(table: TableState, seat = 0) {
  const count = table.players.length + 1;
  const order: Record<number, string[]> = {
    2: ["BTN", "BB"],
    3: ["BTN", "SB", "BB"],
    4: ["CO", "BTN", "SB", "BB"],
    5: ["HJ", "CO", "BTN", "SB", "BB"],
    6: ["LJ", "HJ", "CO", "BTN", "SB", "BB"],
    7: ["UTG", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
    8: ["UTG", "UTG+1", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
    9: ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
    10: ["UTG", "UTG+1", "UTG+2", "UTG+3", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
  };
  const n = (seat - table.dealer + count) % count;
  return order[count][((count === 2 ? 0 : count - 3) + n) % count];
}
export const position = (table: TableState) =>
  seatPosition(table) === "BTN" && table.players.length === 1
    ? "BTN / SB"
    : seatPosition(table);
export function moveStreet(table: TableState, street: number): TableState {
  if (street === table.street) return table;
  return {
    ...table,
    street,
    toCall: 0,
    committed: 0,
    minRaise: table.bigBlind,
    players: table.players.map((p) => ({ ...p, action: "none", committed: 0 })),
    example: false,
    bettingConfirmed: false,
  };
}
export function freshHand(table: TableState): TableState {
  return {
    ...table,
    hero: [null, null],
    board: [null, null, null, null, null],
    street: 0,
    pot: table.smallBlind + table.bigBlind,
    toCall: 0,
    minRaise: table.bigBlind,
    committed: 0,
    aggressor: false,
    example: false,
    bettingConfirmed: false,
    players: table.players.map((p) => ({
      ...p,
      active: true,
      preflop: "unknown",
      action: "none",
      committed: 0,
      range: undefined,
    })),
  };
}
export function tableError(table: TableState, requireOpponent = true) {
  if (table.hero.some((c) => !c))
    return "Add your two hole cards to see your next move.";
  if (table.board.slice(0, BOARD_COUNT[table.street]).some((c) => !c))
    return `Add missing ${STREETS[table.street].toLowerCase()} board ${table.board
      .slice(0, BOARD_COUNT[table.street])
      .flatMap((c, i) => (c ? [] : [`card ${i + 1}`]))
      .join(", ")}. Tap those empty community-card slots.`;
  const cards = [...table.hero, ...table.board].filter(Boolean);
  if (new Set(cards).size !== cards.length)
    return "A card can only appear once. Check your hand and board.";
  if (requireOpponent && !table.players.some((p) => p.active))
    return "Mark at least one opponent as in the hand.";
  return "";
}
