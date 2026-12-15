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
export const STYLES = [
  "Unknown",
  "Recreational",
  "Regular",
  "Tight",
  "Aggressive",
] as const;
export type Style = (typeof STYLES)[number];
export type Card = string;
export const PREFLOP_ACTIONS = [
  "unknown",
  "limped",
  "called",
  "raised",
  "threeBet",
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
  stack: number;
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
  minRaise: number;
  committed?: number;
  aggressor?: boolean;
}
export interface SavedHand {
  id: string;
  date: string;
  table: TableState;
  note: string;
}
export const cardName = (card: Card | null) =>
  card
    ? `${({ A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "Ten" } as Record<string, string>)[card[0]] || card[0]} of ${SUIT_NAMES[card[1]]}`
    : "Empty card";
// LAN HTTP previews do not expose randomUUID; these are local identifiers, not secrets.
export const localId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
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
  minRaise: 16,
});
export const money = (table: TableState, n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: table.currency,
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);
export function seatPosition(table: TableState, seat = 0) {
  const count = table.players.length + 1;
  const order: Record<number, string[]> = {
    2: ["SB", "BB"],
    3: ["BTN", "SB", "BB"],
    4: ["CO", "BTN", "SB", "BB"],
    5: ["HJ", "CO", "BTN", "SB", "BB"],
    6: ["LJ", "HJ", "CO", "BTN", "SB", "BB"],
    7: ["UTG", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
    8: ["UTG", "UTG+1", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
    9: ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
  };
  const n = (seat - table.dealer + count) % count;
  return order[count][((count === 2 ? 0 : count - 3) + n) % count];
}
export const position = (table: TableState) =>
  seatPosition(table) === "SB" && table.players.length === 1
    ? "BTN / SB"
    : seatPosition(table);
export function moveStreet(table: TableState, street: number): TableState {
  if (street === table.street) return table;
  return {
    ...table, street, toCall: 0, committed: 0, minRaise: table.bigBlind,
    players: table.players.map(p => ({ ...p, action: 'none', committed: 0 })),
    example: false,
  };
}
export function tableError(table: TableState) {
  if (table.hero.some((c) => !c))
    return "Add your two hole cards to see your next move.";
  if (table.board.slice(0, BOARD_COUNT[table.street]).some((c) => !c))
    return `Complete the ${STREETS[table.street].toLowerCase()} cards to analyze this hand.`;
  const cards = [...table.hero, ...table.board].filter(Boolean);
  if (new Set(cards).size !== cards.length)
    return "A card can only appear once. Check your hand and board.";
  if (!table.players.some((p) => p.active))
    return "Mark at least one opponent as in the hand.";
  if (table.stack <= 0) return "Add your remaining stack in table setup.";
  return "";
}
