// Live hand tracker: turns real table actions into the TableState the advisor reads.
// Seat 0 is always the hero; seats run clockwise, matching TableState.players order.
import { CURRENCIES, STYLES, isTendency, localId, seatNote, seatPosition } from "./types";
import type { Card, Player, Style, TableState } from "./types";
import { complexReraisers } from "./betting";
import { showdownScores, summarise } from "./luck";
import type { SessionHand } from "./luck";

export type ActionKind = "post" | "fold" | "check" | "call" | "bet" | "raise";
export interface LiveSeat {
  id: string;
  name: string;
  style: Style;
  note?: string;
  stack: number; // chips behind
  committed: number; // this street
  invested: number; // this hand
  folded: boolean;
  acted: boolean;
  buyIns?: number; // how many buy-ins this seat has taken in this game
  buyInAmounts?: number[];
}
export interface LiveAction {
  street: number;
  seat: number;
  kind: ActionKind;
  amount: number; // chips added by this action
  to: number; // seat's street total after the action
}
export interface LiveConfig {
  players: number;
  smallBlind: number;
  bigBlind: number;
  buyIn: number;
  currency: string;
}
export type Stage = "betting" | "deal" | "showdown" | "over";
export interface LiveHand {
  v: 1;
  handNo: number;
  config: LiveConfig;
  seats: LiveSeat[];
  dealer: number;
  hero: (Card | null)[];
  board: (Card | null)[];
  street: number;
  toAct: number | null;
  currentBet: number;
  lastRaise: number;
  stage: Stage;
  log: LiveAction[];
  winners?: number[];
  payouts?: number[];
  shown?: (Card[] | null)[]; // cards opponents showed at showdown (optional)
  heroEq?: number; // River's win chance at the hero's last decision this hand
  session?: SessionHand[]; // finished hands this game, for the luck meter
}

const round = (n: number) => Math.round(n * 100) / 100;
const n = (h: LiveHand) => h.seats.length;
export const heroSeat = 0;
export const pot = (h: LiveHand) => round(h.seats.reduce((s, x) => s + x.invested, 0));
export const toCallFor = (h: LiveHand, seat: number) =>
  round(Math.min(Math.max(0, h.currentBet - h.seats[seat].committed), h.seats[seat].stack));

export function positionOf(h: Pick<LiveHand, "seats" | "dealer">, seat: number) {
  const label = seatPosition({ players: h.seats.slice(1), dealer: h.dealer } as unknown as TableState, seat);
  return label === "BTN" && h.seats.length === 2 ? "BTN/SB" : label;
}
export const blindSeats = (count: number, dealer: number) =>
  count === 2
    ? { sb: dealer, bb: (dealer + 1) % 2 }
    : { sb: (dealer + 1) % count, bb: (dealer + 2) % count };

/** Dealer index that puts the hero (seat 0) in the named position. */
export function dealerForHeroPosition(count: number, label: string) {
  for (let d = 0; d < count; d++) {
    const seats = Array.from({ length: count }, () => ({}) as LiveSeat);
    if (positionOf({ seats, dealer: d }, 0).split("/")[0] === label.split("/")[0]) return d;
  }
  return 0;
}
export function positionsFor(count: number) {
  const seats = Array.from({ length: count }, () => ({}) as LiveSeat);
  // Order the hero's choices as they act preflop: early positions first, blinds last.
  const labels = Array.from({ length: count }, (_, d) => positionOf({ seats, dealer: d }, 0));
  const rank = (l: string) => (l.startsWith("BTN") ? 100 : l === "SB" ? 101 : l === "BB" ? 102 : 0);
  return [...new Set(labels)].sort((a, b) => rank(a) - rank(b) || labels.indexOf(b) - labels.indexOf(a));
}

const canAct = (s: LiveSeat) => !s.folded && s.stack > 0;
function needsAction(h: LiveHand, i: number) {
  const s = h.seats[i];
  if (!canAct(s)) return false;
  const others = h.seats.filter((x, j) => j !== i && canAct(x)).length;
  if (others === 0 && s.committed >= h.currentBet) return false;
  return !s.acted || s.committed < h.currentBet;
}

function settleFolds(h: LiveHand) {
  const live = h.seats.flatMap((s, i) => (s.folded ? [] : [i]));
  if (live.length !== 1) return false;
  award(h, live);
  return true;
}

/** Moves the turn on, or closes the betting round. */
function advance(h: LiveHand, from: number) {
  if (settleFolds(h)) return;
  for (let k = 1; k <= n(h); k++) {
    const i = (from + k) % n(h);
    if (needsAction(h, i)) {
      h.toAct = i;
      h.stage = "betting";
      return;
    }
  }
  h.toAct = null;
  h.stage = h.street === 3 ? "showdown" : "deal";
}

const buyInAmounts = (seat: LiveSeat, buyIn: number) =>
  seat.buyInAmounts ?? Array.from({ length: seat.buyIns ?? 1 }, () => buyIn);

export const totalBuyIns = (seat: LiveSeat, buyIn: number) =>
  round(buyInAmounts(seat, buyIn).reduce((sum, amount) => sum + amount, 0));

export const lastBuyIn = (seat: LiveSeat, buyIn: number) =>
  seat.buyInAmounts?.at(-1) ?? buyIn;

export function addSeatBuyIn(seat: LiveSeat, buyIn: number, amount = buyIn): LiveSeat {
  const amounts = [...buyInAmounts(seat, buyIn), amount];
  return { ...seat, stack: round(seat.stack + amount), buyIns: amounts.length, buyInAmounts: amounts };
}

export function newSeats(config: LiveConfig, previous?: LiveSeat[]): LiveSeat[] {
  return Array.from({ length: config.players }, (_, i) => {
    const old = previous?.[i];
    const note = seatNote(old?.note);
    return {
      id: old?.id ?? localId(),
      name: old?.name ?? (i === 0 ? "You" : `Seat ${i + 1}`),
      style: old?.style ?? "Unknown",
      ...(note ? { note } : {}),
      stack: old ? old.stack : config.buyIn,
      committed: 0,
      invested: 0,
      folded: false,
      acted: false,
      buyIns: old?.buyIns ?? 1,
      buyInAmounts: old ? buyInAmounts(old, config.buyIn) : [config.buyIn],
    };
  });
}

export function startHand(
  config: LiveConfig,
  dealer: number,
  hero: (Card | null)[] = [null, null],
  seats: LiveSeat[] = newSeats(config),
  handNo = 1,
  session: SessionHand[] = [],
): LiveHand {
  const h: LiveHand = {
    v: 1,
    handNo,
    config: { ...config, players: seats.length },
    // A busted seat buys in again automatically; the extra buy-in is counted.
    seats: seats.map((s) => ({
      ...(s.stack > 0 ? { ...s, buyInAmounts: buyInAmounts(s, config.buyIn) } : addSeatBuyIn({ ...s, stack: 0 }, config.buyIn)),
      committed: 0, invested: 0, folded: false, acted: false,
    })),
    dealer: dealer % seats.length,
    hero: [hero[0] ?? null, hero[1] ?? null],
    board: [null, null, null, null, null],
    street: 0,
    toAct: null,
    currentBet: 0,
    lastRaise: config.bigBlind,
    stage: "betting",
    log: [],
    session,
  };
  const { sb, bb } = blindSeats(n(h), h.dealer);
  post(h, sb, config.smallBlind);
  post(h, bb, config.bigBlind);
  h.currentBet = n(h) === 2 && h.seats[bb].stack === 0
    ? Math.max(h.seats[sb].committed, h.seats[bb].committed)
    : config.bigBlind;
  h.lastRaise = config.bigBlind;
  advance(h, bb);
  return h;
}

function post(h: LiveHand, seat: number, amount: number) {
  const s = h.seats[seat];
  const paid = round(Math.min(amount, s.stack));
  s.stack = round(s.stack - paid);
  s.committed = round(s.committed + paid);
  s.invested = round(s.invested + paid);
  h.log.push({ street: 0, seat, kind: "post", amount: paid, to: s.committed });
}

export interface Legal {
  toCall: number;
  canCheck: boolean;
  canRaise: boolean;
  minTo: number; // smallest legal bet/raise-to
  maxTo: number; // all-in total for this street
  isBet: boolean; // opening bet rather than a raise
}
export function legal(h: LiveHand, seat = h.toAct ?? 0): Legal {
  const s = h.seats[seat];
  const toCall = toCallFor(h, seat);
  const maxTo = round(s.committed + s.stack);
  const isBet = h.currentBet === 0;
  const minTo = round(Math.min(maxTo, isBet ? h.config.bigBlind : h.currentBet + h.lastRaise));
  const othersCanCall = h.seats.some((x, j) => j !== seat && canAct(x));
  const reopened = !s.acted || round(h.currentBet - s.committed) >= h.lastRaise;
  return { toCall, canCheck: s.committed >= h.currentBet, canRaise: maxTo > h.currentBet && othersCanCall && reopened, minTo, maxTo, isBet };
}

const cloneHand = (h: LiveHand): LiveHand => structuredClone(h);

export function act(prev: LiveHand, kind: "fold" | "check" | "call" | "raise", raiseTo = 0): LiveHand {
  if (prev.stage !== "betting" || prev.toAct === null) return prev;
  const h = cloneHand(prev);
  const seat = h.toAct!;
  const s = h.seats[seat];
  const rules = legal(h, seat);
  let entry: LiveAction;
  if (kind === "fold") {
    // Folding when checking is free is legal but rarely intended; record a check instead.
    if (rules.canCheck) return act(prev, "check");
    s.folded = true;
    entry = { street: h.street, seat, kind: "fold", amount: 0, to: s.committed };
  } else if (kind === "check" || (kind === "call" && rules.toCall === 0)) {
    entry = { street: h.street, seat, kind: "check", amount: 0, to: s.committed };
  } else if (kind === "call" || !rules.canRaise) {
    const add = rules.toCall;
    s.stack = round(s.stack - add);
    s.committed = round(s.committed + add);
    s.invested = round(s.invested + add);
    entry = { street: h.street, seat, kind: add ? "call" : "check", amount: add, to: s.committed };
  } else {
    const to = round(Math.min(rules.maxTo, Math.max(raiseTo, rules.minTo)));
    const add = round(to - s.committed);
    const increment = round(to - h.currentBet);
    s.stack = round(s.stack - add);
    s.committed = to;
    s.invested = round(s.invested + add);
    if (increment >= h.lastRaise) {
      h.lastRaise = increment;
      h.seats.forEach((x, j) => {
        if (j !== seat) x.acted = false;
      });
    }
    h.currentBet = Math.max(h.currentBet, to);
    entry = { street: h.street, seat, kind: rules.isBet ? "bet" : "raise", amount: add, to };
  }
  s.acted = true;
  h.log.push(entry);
  advance(h, seat);
  return h;
}

/** Records folds for every opponent until it is the hero's turn (or betting ends). */
export function foldToHero(prev: LiveHand): LiveHand {
  let h = prev;
  for (let guard = 0; guard < 12 && h.stage === "betting" && h.toAct !== null && h.toAct !== heroSeat; guard++) {
    const next = act(h, "fold");
    if (next === h) break;
    h = next;
  }
  return h;
}

export const boardNeeded = (h: LiveHand) => (h.street === 0 ? 3 : 1);

export function deal(prev: LiveHand, cards: Card[]): LiveHand {
  if (prev.stage !== "deal" || cards.length !== boardNeeded(prev)) return prev;
  const h = cloneHand(prev);
  const start = h.street === 0 ? 0 : h.street + 2;
  cards.forEach((c, i) => (h.board[start + i] = c));
  h.street += 1;
  h.currentBet = 0;
  h.lastRaise = h.config.bigBlind;
  h.seats.forEach((s) => {
    s.committed = 0;
    s.acted = false;
  });
  advance(h, h.dealer);
  return h;
}

function award(h: LiveHand, winners: number[]) {
  const payouts = h.seats.map(() => 0);
  const contenders = h.seats.flatMap((s, i) => (s.folded ? [] : [i]));
  const scores = h.stage === "showdown"
    ? showdownScores(h, h.seats.map((_, i) => i === heroSeat ? h.hero.filter((c): c is Card => !!c) : h.shown?.[i] ?? null))
    : null;
  const levels = [...new Set(h.seats.map((s) => s.invested).filter((x) => x > 0))].sort((a, b) => a - b);
  let floor = 0;
  for (const level of levels) {
    const layer = round(h.seats.reduce((sum, s) => sum + Math.max(0, Math.min(s.invested, level) - floor), 0));
    const eligible = contenders.filter((i) => h.seats[i].invested >= level);
    const chosen = winners.filter((i) => eligible.includes(i));
    const best = scores ? Math.max(...eligible.map((i) => scores.get(i)!)) : null;
    // Use shown hands for unselected side pots, retaining manual settlement when cards are unknown.
    const takers = chosen.length ? chosen : eligible.length
      ? eligible.filter((i) => !scores || scores.get(i) === best)
      : h.seats.flatMap((s, i) => (s.invested >= level ? [i] : []));
    const share = Math.floor((layer / takers.length) * 100) / 100;
    takers.forEach((i, k) => (payouts[i] = round(payouts[i] + share + (k === 0 ? round(layer - share * takers.length) : 0))));
    floor = level;
  }
  payouts.forEach((p, i) => (h.seats[i].stack = round(h.seats[i].stack + p)));
  h.payouts = payouts;
  h.winners = winners;
  h.stage = "over";
  h.toAct = null;
}

export function settle(prev: LiveHand, winners: number[]): LiveHand {
  if (prev.stage !== "showdown" || !winners.length) return prev;
  const h = cloneHand(prev);
  award(h, winners);
  return h;
}

export function nextHand(prev: LiveHand, hero: (Card | null)[] = [null, null]): LiveHand {
  // An unfinished hand keeps chips where they are; nothing is awarded on a guess.
  return startHand(prev.config, (prev.dealer + 1) % n(prev), hero, prev.seats, prev.handNo + 1, carrySession(prev));
}

// ---- advisor bridge -------------------------------------------------------

type PreflopLabel = NonNullable<Player["preflop"]>;
function preflopLabels(h: LiveHand) {
  const labels = h.seats.map((): PreflopLabel => "unknown");
  let raises = 0;
  let callersSinceRaise = 0;
  let heroLastRaiser = false;
  for (const a of h.log) {
    if (a.street !== 0 || a.kind === "post") continue;
    if (a.kind === "raise" || a.kind === "bet") {
      raises += 1;
      labels[a.seat] = raises === 1 ? "raised" : raises === 2 ? (callersSinceRaise ? "squeeze" : "threeBet") : "fourBet";
      callersSinceRaise = 0;
      heroLastRaiser = a.seat === heroSeat;
    } else if (a.kind === "call") {
      labels[a.seat] = raises === 0 ? "limped" : "called";
      if (raises) callersSinceRaise += 1;
    }
  }
  return { labels, heroLastRaiser };
}
function streetLabel(h: LiveHand, seat: number): Player["action"] {
  const mine = h.log.filter((a) => a.street === h.street && a.seat === seat && a.kind !== "post");
  const last = mine[mine.length - 1];
  return !last ? "none" : last.kind === "check" ? "checked" : last.kind === "call" ? "called" : last.kind === "bet" ? "bet" : last.kind === "raise" ? "raised" : "none";
}

export function toTable(h: LiveHand, previous?: Pick<TableState, "currency">): TableState {
  const me = h.seats[heroSeat];
  const { labels, heroLastRaiser } = preflopLabels(h);
  const players: Player[] = h.seats.slice(1).map((s, k) => {
    const note = seatNote(s.note);
    return {
      id: s.id,
      name: s.name.slice(0, 30) || `Seat ${k + 2}`,
      style: STYLES.includes(s.style) ? s.style : "Unknown",
      ...(note ? { note } : {}),
      stack: s.stack,
      committed: s.committed,
      active: !s.folded,
      preflop: labels[k + 1],
      action: h.street === 0 ? "none" : streetLabel(h, k + 1),
    };
  });
  const isBet = h.currentBet === 0;
  return {
    hero: [...h.hero],
    board: h.board.map((c, i) => (i < [0, 3, 4, 5][h.street] ? c : null)),
    street: h.street,
    players,
    dealer: h.dealer,
    smallBlind: h.config.smallBlind,
    bigBlind: h.config.bigBlind,
    pot: pot(h),
    toCall: round(Math.max(0, h.currentBet - me.committed)),
    stack: me.stack,
    currency: h.config.currency || previous?.currency || "USD",
    example: false,
    bettingConfirmed: true,
    minRaise: isBet ? h.config.bigBlind : round(h.currentBet + h.lastRaise),
    committed: me.committed,
    aggressor: heroLastRaiser,
  };
}

// Opt-in defaults when the engine needs an explicit range the live tracker can't observe.
const STRONG_RERAISE = "TT+, AQs+, AKo, KQs:0.5";
const RIVER_BETTING = "TT+, 88-22:0.5, AJs+, KQs, QJs, JTs:0.5, T9s:0.5, 98s:0.5, A5s-A2s:0.5, AQo+, KQo:0.5";
export function withAssumedRanges(table: TableState): TableState {
  const advanced = new Set(complexReraisers(table));
  return { ...table, players: table.players.map(p => {
    if (!p.active || p.range?.trim()) return p;
    if (advanced.has(p)) return { ...p, range: STRONG_RERAISE };
    if (table.street === 3 && table.toCall > 0 && !isTendency(p.style) && (p.action === "bet" || p.action === "raised"))
      return { ...p, range: RIVER_BETTING };
    return p;
  }) };
}

// ---- persistence -----------------------------------------------------------

const amount = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1e9;
const card = (c: unknown) => c === null || (typeof c === "string" && /^[2-9TJQKA][shcd]$/.test(c));
export function validLive(x: unknown): x is LiveHand {
  if (!x || typeof x !== "object") return false;
  const h = x as LiveHand;
  return (
    h.v === 1 &&
    Array.isArray(h.seats) &&
    h.seats.length >= 2 &&
    h.seats.length <= 10 &&
    h.seats.every((s) => s && typeof s.id === "string" && typeof s.name === "string" && STYLES.includes(s.style) && [s.stack, s.committed, s.invested].every(amount) && typeof s.folded === "boolean") &&
    h.seats.every(s => s.note === undefined || typeof s.note === "string") &&
    h.seats.every(s => (s.buyIns === undefined || (Number.isSafeInteger(s.buyIns) && s.buyIns > 0 && s.buyIns <= 100000)) &&
      (s.buyInAmounts === undefined || (Array.isArray(s.buyInAmounts) && s.buyInAmounts.length === (s.buyIns ?? 1) && s.buyInAmounts.every(amount)))) &&
    Array.isArray(h.hero) && h.hero.length === 2 && h.hero.every(card) &&
    Array.isArray(h.board) && h.board.length === 5 && h.board.every(card) &&
    Number.isInteger(h.street) && h.street >= 0 && h.street <= 3 &&
    Number.isInteger(h.dealer) && h.dealer >= 0 && h.dealer < h.seats.length &&
    ["betting", "deal", "showdown", "over"].includes(h.stage) &&
    Array.isArray(h.log) &&
    (h.session === undefined || (Array.isArray(h.session) && h.session.every((x) => x && Array.isArray(x.payouts) && Array.isArray(x.equity) && Array.isArray(x.contenders)))) &&
    !!h.config && amount(h.config.smallBlind) && amount(h.config.bigBlind) && h.config.bigBlind > 0 && amount(h.config.buyIn) &&
    CURRENCIES.includes(h.config.currency)
  );
}
export function readLive(): LiveHand | null {
  try {
    const x: unknown = JSON.parse(localStorage.getItem("river.web.live.v1") || "null");
    if (!validLive(x)) return null;
    return { ...x, seats: x.seats.map(({ note: raw, ...s }) => {
      const note = seatNote(raw);
      return { ...s, ...(note ? { note } : {}), buyInAmounts: buyInAmounts(s, x.config.buyIn) };
    }) };
  } catch {
    return null;
  }
}
export function persistLive(h: LiveHand | null) {
  try {
    if (h) localStorage.setItem("river.web.live.v1", JSON.stringify(h));
    else localStorage.removeItem("river.web.live.v1");
    return true;
  } catch {
    return false;
  }
}

/** Plain-language line for the action log and announcements. */
export function describe(h: LiveHand, a: LiveAction, money: (n: number) => string) {
  const who = a.seat === heroSeat ? "You" : h.seats[a.seat].name;
  const allIn = a.kind !== "fold" && a.kind !== "check" && h.seats[a.seat].stack === 0 && a === [...h.log].reverse().find((x) => x.seat === a.seat);
  switch (a.kind) {
    case "post": return `${who} post${a.seat === heroSeat ? "" : "s"} ${money(a.amount)}`;
    case "fold": return `${who} fold${a.seat === heroSeat ? "" : "s"}`;
    case "check": return `${who} check${a.seat === heroSeat ? "" : "s"}`;
    case "call": return `${who} call${a.seat === heroSeat ? "" : "s"} ${money(a.amount)}${allIn ? " · all-in" : ""}`;
    case "bet": return `${who} bet${a.seat === heroSeat ? "" : "s"} ${money(a.to)}${allIn ? " · all-in" : ""}`;
    case "raise": return `${who} raise${a.seat === heroSeat ? "" : "s"} to ${money(a.to)}${allIn ? " · all-in" : ""}`;
  }
}

/** Another buy-in for a seat: adds the table buy-in to their chips. */
export function rebuy(prev: LiveHand, seat: number, amount = prev.config.buyIn): LiveHand {
  const h = cloneHand(prev);
  h.seats[seat] = addSeatBuyIn(h.seats[seat], h.config.buyIn, amount);
  // A player who was all-in for nothing can act again once betting resumes.
  if (h.stage === "betting" && h.toAct === null) advance(h, h.dealer);
  return h;
}
/** Undo a mistaken buy-in: only when they still have those chips. */
export const canRemoveBuyIn = (h: LiveHand, seat: number) => (h.seats[seat].buyIns ?? 1) > 1 && h.seats[seat].stack >= lastBuyIn(h.seats[seat], h.config.buyIn) - 1e-9;
export function removeBuyIn(prev: LiveHand, seat: number): LiveHand {
  if (!canRemoveBuyIn(prev, seat)) return prev;
  const h = cloneHand(prev);
  const s = h.seats[seat];
  const amounts = buyInAmounts(s, h.config.buyIn);
  s.stack = round(s.stack - lastBuyIn(s, h.config.buyIn));
  s.buyInAmounts = amounts.slice(0, -1);
  s.buyIns = s.buyInAmounts.length;
  return h;
}
/** Chips won or lost this session: stack + chips in the pot now − everything bought in. */
export const net = (h: LiveHand, seat: number) =>
  round(h.seats[seat].stack + (h.stage === "over" ? 0 : h.seats[seat].invested) - totalBuyIns(h.seats[seat], h.config.buyIn));

/** The session so far, including the hand just finished (if it finished). */
export function carrySession(prev: LiveHand): SessionHand[] {
  const done = prev.stage === "over" ? [summarise(prev, prev.shown ?? [], prev.heroEq)] : [];
  return [...(prev.session ?? []), ...done].slice(-300);
}

/** "Next": the default move for whoever is to act (check when free, otherwise fold). */
export function nextDefault(prev: LiveHand): LiveHand {
  if (prev.stage !== "betting" || prev.toAct === null) return prev;
  return act(prev, legal(prev).canCheck ? "check" : "fold");
}
export const STREET_NAMES = ["preflop", "flop", "turn", "river"] as const;
