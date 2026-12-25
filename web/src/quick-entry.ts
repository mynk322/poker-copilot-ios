import { normalizedTable, potClampNote } from "./betting";
import { BOARD_COUNT, STREETS, STYLES, exampleTable, freshHand, money, newPlayer, seatPosition } from "./types";
import type { Card, Style, TableState } from "./types";

const positions: Record<string, string> = {
  utg: "UTG", "utg+1": "UTG+1", "utg+2": "UTG+2", "utg+3": "UTG+3",
  lj: "LJ", lojack: "LJ", hj: "HJ", hijack: "HJ", co: "CO", cutoff: "CO",
  btn: "BTN", button: "BTN", sb: "SB", "small blind": "SB", bb: "BB", "big blind": "BB",
};
const styles = new Map<string, Style>(STYLES.map(style => [style.toLowerCase(), style]));
styles.set("station", "Calling Station");
styles.set("rec", "Recreational");
const stylePattern = new RegExp(`^(?:${[...styles.keys()].join("|")})(?= |,|$)`);
const cardPattern = /^(10|[2-9tjqka])([shcd♠♥♣♦])/;
const suits: Record<string, string> = { "♠": "s", "♥": "h", "♣": "c", "♦": "d" };

type QuickHand =
  | { ok: true; table: TableState; summary: string[]; potNote?: string }
  | { ok: false; error: string };
const invalid = (error: string): QuickHand => ({ ok: false, error });

export function parseQuickHand(input: string, base?: TableState): QuickHand {
  let text = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/[\uFE0E\uFE0F]/g, "");
  const take = (pattern: RegExp) => {
    const match = pattern.exec(text);
    if (match) text = text.slice(match[0].length).trimStart();
    return match;
  };
  const takeCard = (): Card | null => {
    const match = take(cardPattern);
    return match ? (match[1] === "10" ? "T" : match[1].toUpperCase()) + (suits[match[2]] ?? match[2]) : null;
  };
  const hero = [takeCard(), takeCard()];
  if (hero.some(card => !card)) return invalid("Start with your two hole cards, for example AsKd.");

  const board: Card[] = [];
  let street: number | undefined;
  let boardEntered = false;
  let position: string | undefined;
  let style: Style | undefined;
  let opponentCount: number | undefined;
  const amounts = new Map<string, number>();
  while (text) {
    if (take(/^,+/)) continue;
    const pos = take(/^(?:utg(?:\+[123])?|lj|lojack|hj|hijack|co|cutoff|btn|button|sb|small blind|bb|big blind)(?= |,|$)/);
    if (pos) {
      if (position) return invalid("Enter only one hero position.");
      position = positions[pos[0]];
      continue;
    }
    const phase = take(/^(preflop|flop|turn|river|board)(?= |,|$)/);
    if (phase) {
      if (phase[0] === "board") {
        if (boardEntered) return invalid("Enter the board only once.");
        boardEntered = true;
      } else {
        if (street !== undefined) return invalid("Enter only one street.");
        street = STREETS.findIndex(s => s.toLowerCase() === phase[0]);
      }
      continue;
    }
    const amount = take(/^(pot|to call|call|facing|bet|stack|eff) (\d+(?:\.\d+)?|\.\d+)(?= |,|$)/);
    if (amount) {
      const key = amount[1] === "pot" ? "pot" : /^(stack|eff)$/.test(amount[1]) ? "stack" : "call";
      const value = Number(amount[2]);
      if (amounts.has(key)) return invalid(`Enter only one ${key} amount.`);
      if (value > 1e9) return invalid(`Enter a ${key} amount between 0 and 1,000,000,000.`);
      amounts.set(key, value);
      continue;
    }
    const count = take(/^(?:vs (\d+)|(\d+)-way|heads[ -]up)(?= |,|$)/);
    if (count) {
      if (opponentCount !== undefined) return invalid("Enter only one opponent count.");
      opponentCount = count[1] ? Number(count[1]) : count[2] ? Number(count[2]) - 1 : 1;
      if (opponentCount < 1 || opponentCount > 9) return invalid("Enter between 1 and 9 opponents.");
      continue;
    }
    if (take(/^vs /)) {
      const tendency = take(stylePattern);
      if (!tendency) return invalid("Unknown opponent tendency. Try vs nit, vs TAG or vs calling station.");
      if (style) return invalid("Enter only one opponent tendency.");
      style = styles.get(tendency[0]);
      continue;
    }
    const card = takeCard();
    if (card) {
      board.push(card);
      continue;
    }
    return invalid(`Couldn't read “${text.split(",")[0].slice(0, 44)}”. Check the shorthand and amounts.`);
  }

  street ??= BOARD_COUNT.indexOf(board.length);
  if (street < 0 || (boardEntered && !board.length)) return invalid("Enter 3, 4 or 5 community cards.");
  if (board.length !== BOARD_COUNT[street]) {
    return invalid(`${STREETS[street]} needs ${BOARD_COUNT[street]} community cards; found ${board.length}.`);
  }
  if (new Set([...hero, ...board]).size !== hero.length + board.length) {
    return invalid("A card can only appear once. Check your hand and board.");
  }

  const table = freshHand(base ?? exampleTable());
  const count = opponentCount ?? 1;
  while (table.players.length < count) table.players.push(newPlayer(table.players.length + 1));
  if (position) {
    const target = position === "SB" && table.players.length === 1 ? "BTN" : position;
    for (;;) {
      const dealer = Array.from({ length: table.players.length + 1 }, (_, i) => i)
        .find(i => seatPosition({ ...table, dealer: i }) === target);
      if (dealer !== undefined) {
        table.dealer = dealer;
        break;
      }
      table.players.push(newPlayer(table.players.length + 1));
    }
  }

  const requestedCall = amounts.get("call") ?? 0;
  const stack = amounts.get("stack") ?? (table.stack || 200);
  const heroPos = seatPosition(table);
  const blindFor = (pos: string) => pos === "BB" ? table.bigBlind
    : pos === "SB" || (pos === "BTN" && table.players.length === 1) ? table.smallBlind : 0;
  const committed = street === 0 ? blindFor(heroPos) : 0;
  const totalBet = committed + requestedCall;
  // In a multiway spot the shorthand specifies only one wager, not that everyone called it.
  const bigBlind = table.players.findIndex((_, i) => seatPosition(table, i + 1) === "BB");
  const order = table.players.map((_, i) => i);
  if (street === 0 && bigBlind >= 0) order.splice(0, 0, ...order.splice(bigBlind, 1));
  const active = new Set(order.slice(0, count));
  const bettor = requestedCall > 0 ? order[0] : -1;
  const preflopRaise = street === 0 && bettor >= 0 ? Math.max(0, totalBet - blindFor(seatPosition(table, bettor + 1))) : 0;
  const pot = amounts.get("pot") ?? Math.max(table.pot + preflopRaise, requestedCall);
  if (pot < requestedCall) return invalid("Pot must include the bet you are facing.");
  const parsed = normalizedTable({
    ...table,
    hero,
    board: Array.from({ length: 5 }, (_, i) => board[i] ?? null),
    street,
    pot,
    toCall: requestedCall,
    stack,
    committed,
    bettingConfirmed: amounts.has("pot"),
    players: table.players.map((player, i) => ({
      ...player,
      active: active.has(i),
      style: style ?? "Unknown",
      stack,
      committed: i === bettor ? totalBet : 0,
      preflop: street === 0 && i === bettor && totalBet > table.bigBlind ? "raised" : "unknown",
      action: street > 0 && i === bettor ? "bet" : "none",
    })),
  });
  const summary = [
    `${hero.join(" ")} · ${heroPos}`,
    [STREETS[street], ...board].join(" "),
    `Pot ${money(parsed, parsed.pot)}`,
    `Call ${money(parsed, parsed.toCall)}`,
    `Stack ${money(parsed, parsed.stack)}`,
    `vs ${style ?? "Unknown"}${count > 1 ? ` · ${count} opponents` : ""}`,
  ];
  const entered = amounts.get("pot");
  return { ok: true, table: parsed, summary, potNote: entered === undefined ? undefined : potClampNote(entered, parsed) };
}
