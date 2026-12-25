import { BOARD_COUNT, STREETS, exampleTable, seatPosition, tableError } from './types';
import type { SavedHand, TableState } from './types';
import { validTable } from './storage';
import { bettingLimits, callPrice, inferredCommitment, normalizedTable } from './betting';
import type { Analysis } from './engine';

export type Choice = 'Fold' | 'Call' | 'Raise';
export type ActualPlay = { action: 'fold' | 'check' | 'call' | 'raise'; amount?: number };
type BeatMySpot = { actual?: ActualPlay };
export type SharedSpot = { table: TableState; challenge?: BeatMySpot; error?: never } |
  { error: string; table?: never; challenge?: never };
export const publicSpotBase = 'https://river.mynk322.in/';
const streets = STREETS.map(s => s.toLowerCase());
const amount = (value: string | null, fallback?: number) => {
  if (value === null && fallback !== undefined) return fallback;
  if (value === null || !/^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value)) throw new Error('Check the chip amounts in this link.');
  const n = Number(value);
  if (!Number.isFinite(n) || n > 1e9) throw new Error('Chip amounts must be between 0 and 1 billion.');
  return n;
};

// This compact public contract is shared with the iPhone app. No browser state is needed.
export function readSpot(search: string): SharedSpot | null {
  const p = new URLSearchParams(search);
  if (p.get('spot') !== '1') return null;
  try {
    const hero = p.get('hero') || '';
    const board = p.get('board') || '';
    const street = streets.indexOf(p.get('street') || '');
    if (!/^([2-9TJQKA][shcd]){2}$/.test(hero) || street < 0 ||
      (board !== '' && !/^([2-9TJQKA][shcd])+$/.test(board)) || board.length !== BOARD_COUNT[street] * 2)
      throw new Error('This link needs two hole cards and a board matching its street.');
    const count = amount(p.get('players'));
    if (!Number.isInteger(count) || count < 2 || count > 10) throw new Error('A spot needs 2–10 players, including you.');
    const stack = amount(p.get('stack'));
    const pot = amount(p.get('pot'));
    const toCall = amount(p.get('call'));
    const smallBlind = amount(p.get('sb'), 1);
    const bigBlind = amount(p.get('bb'), 2);
    if (stack <= 0 || bigBlind <= 0 || smallBlind > bigBlind || pot < toCall)
      throw new Error('Check the stack, blinds and pot (which includes the bet to call).');
    let table: TableState = {
      ...exampleTable(), hero: hero.match(/../g)!, board: [...board.match(/../g) || [], ...Array(5 - BOARD_COUNT[street]).fill(null)],
      street, stack, pot, toCall, smallBlind, bigBlind, minRaise: Math.max(bigBlind, toCall * 2),
      dealer: count === 2 ? 1 : count - 2, committed: 0,
      example: false, bettingConfirmed: true,
      players: Array.from({ length: count - 1 }, (_, i) => ({
        id: `spot-${i}`, name: `Player ${i + 1}`, style: 'Unknown', active: true, stack,
        // A shared bare river link contains no betting reads. Use an explicit,
        // disclosed uniform range rather than pretending to infer a polarized line.
        range: street === 3 ? '*' : undefined,
      })),
    };
    if (p.has('currency')) table.currency = p.get('currency')!;
    if (p.has('dealer')) table.dealer = amount(p.get('dealer'));
    if (p.has('committed')) table.committed = amount(p.get('committed'));
    else if (street === 0) {
      const position = seatPosition(table);
      table.committed = position === 'BB' ? bigBlind : position === 'SB' || (position === 'BTN' && count === 2) ? smallBlind : 0;
    }
    if (p.has('minRaise')) table.minRaise = amount(p.get('minRaise'));
    if (p.has('aggressor')) {
      if (!['true', 'false', '1', '0'].includes(p.get('aggressor')!)) throw new Error('Invalid aggressor context.');
      table.aggressor = ['true', '1'].includes(p.get('aggressor')!);
    }
    const opponents = p.get('opponents');
    if (opponents) {
      if (opponents.length > 16000) throw new Error('The extra table context is too long.');
      const players = JSON.parse(opponents);
      if (!Array.isArray(players) || players.length !== count - 1) throw new Error('Player context does not match this spot.');
      table.players = players.map((v, i) => ({ id: `spot-${i}`, name: `Player ${i + 1}`,
        style: v.style ?? 'Unknown', stack: v.stack ?? stack, active: v.isInHand ?? true,
        preflop: v.preflopAction ?? undefined, action: v.streetAction ?? undefined,
        committed: v.committed ?? undefined, range: v.range ?? undefined }));
    }
    if (!validTable(table)) throw new Error('This link contains invalid or duplicate cards or table context.');
    const error = tableError(table);
    if (error) throw new Error(error);
    if (p.get('challenge') !== '1') return { table };
    const action = p.get('actual');
    if (action === null && !p.has('actualAmt')) return { table, challenge: {} };
    if (action !== 'fold' && action !== 'check' && action !== 'call' && action !== 'raise')
      throw new Error('This challenge has invalid play details.');
    const actual: ActualPlay = p.has('actualAmt') ? { action, amount: amount(p.get('actualAmt')) } : { action };
    return { table, challenge: { actual } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'This spot link is incomplete.' };
  }
}

export function spotURL(table: TableState, base = publicSpotBase, context = true) {
  const error = tableError(table);
  if (error || table.stack <= 0) throw new Error(error || 'An all-in player has no decision to share.');
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  const p = url.searchParams;
  for (const [key, value] of Object.entries({ spot: '1', hero: table.hero.join(''),
    board: table.board.slice(0, BOARD_COUNT[table.street]).join(''), pot: table.pot, call: table.toCall,
    stack: table.stack, players: table.players.length + 1, street: streets[table.street] })) {
    if (key !== 'board' || value) p.set(key, String(value));
  }
  if (table.smallBlind !== 1 || table.bigBlind !== 2) {
    p.set('sb', String(table.smallBlind)); p.set('bb', String(table.bigBlind));
  }
  if (context) {
    p.set('currency', table.currency); p.set('dealer', String(table.dealer));
    p.set('committed', String(table.committed || 0)); p.set('aggressor', String(table.aggressor || false));
    p.set('minRaise', String(table.minRaise));
    // Shared links carry betting reads, not private seat names or notes.
    p.set('opponents', JSON.stringify(table.players.map(p => ({ style: p.style, stack: p.stack,
      isInHand: p.active, preflopAction: p.preflop, streetAction: p.action, committed: p.committed, range: p.range }))));
  }
  const result = readSpot(url.search);
  if (!result?.table) throw new Error(result?.error || 'This hand cannot be shared yet.');
  return url.href;
}

export function challengeURL(table: TableState, actual?: ActualPlay) {
  const url = new URL(spotURL(table));
  url.searchParams.set('challenge', '1');
  if (actual) {
    url.searchParams.set('actual', actual.action);
    if (actual.amount !== undefined) url.searchParams.set('actualAmt', String(amount(String(actual.amount))));
  }
  return url.href;
}

export function savedChallengeURL(hand: SavedHand, table = hand.table, estimated = false) {
  const checkUnchanged = hand.actualAction === 'Check' &&
    normalizedTable(hand.table).toCall === 0 && normalizedTable(table).toCall === 0;
  const action = table.street === hand.table.street && (!estimated || checkUnchanged) ? hand.actualAction : undefined;
  switch (action) {
    case 'Fold': return challengeURL(table, { action: 'fold' });
    case 'Check': return challengeURL(table, { action: 'check' });
    case 'Call': return challengeURL(table, { action: 'call', amount: hand.actualAmount });
    case 'Raise':
    case 'Bet': return challengeURL(table, { action: 'raise', amount: hand.actualAmount });
    case 'All-in': {
      const t = normalizedTable(table);
      const call = t.stack <= t.toCall;
      const total = (t.committed || 0) + t.stack;
      const entered = hand.actualAmount;
      const isAddedAmount = entered !== undefined && Math.abs(entered - t.stack) < 1e-6;
      const isTotalAmount = entered !== undefined && Math.abs(entered - total) < 1e-6;
      const amount = isAddedAmount || isTotalAmount ? (call ? t.stack : total) : entered;
      return challengeURL(table, { action: call ? 'call' : 'raise', amount });
    }
    default: return challengeURL(table);
  }
}

export function seedOf(value: string) {
  let seed = 2166136261;
  for (const c of value) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  return seed >>> 0;
}
export function seeded(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
export function spotSeed(table: TableState) {
  return seedOf(spotURL(table, 'https://river.invalid'));
}
// Explicit user opt-in: only fill the river betting ranges the engine requires.
// Callers/checkers keep their profile-driven ranges, and entered reads win.
export function assumeMissingRiverBettingRanges(table: TableState): TableState {
  if (table.street !== 3 || normalizedTable(table).toCall <= 0) return table;
  const active = table.players.filter(p => p.active);
  const labeled = active.filter(p => ['bet', 'raised'].includes(p.action || ''));
  const bettors = new Set(labeled.length ? labeled : active.filter(p => !['called', 'checked'].includes(p.action || '')));
  return { ...table, players: table.players.map(p => bettors.has(p) && !p.range?.trim() ? { ...p, range: '*' } : p) };
}
export function recommendedChoice(table: TableState, a: Pick<Analysis, 'action' | 'amount'>): Choice {
  table = normalizedTable(table);
  return a.action === 'Fold' ? 'Fold' : ['Raise', 'Bet'].includes(a.action) ||
    (a.action === 'All-in' && a.amount > Math.min(table.toCall, table.stack)) ? 'Raise' : 'Call';
}
export interface ChoiceEV { choice: Choice; label: string; ev: number | null; amount: number; available: boolean }
export function compareChoices(input: TableState, a: Pick<Analysis, 'action' | 'amount' | 'equity' | 'callEV'> = {
  action: 'Call', amount: 0, equity: 0, callEV: 0,
}, raiseTo?: number): ChoiceEV[] {
  const t = normalizedTable(input), limits = bettingLimits(t), { call, pot } = callPrice(t);
  const suggested = recommendedChoice(t, a) === 'Raise' ? a.amount : limits.minimum - (t.committed || 0);
  const raise = raiseTo === undefined ? Math.min(t.stack, Math.max(limits.minimum - (t.committed || 0), suggested)) : raiseTo - (t.committed || 0);
  const target = raise + (t.committed || 0);
  const callers = t.players.flatMap((p, i) => p.active ? [{ p, extra: Math.max(0, target - inferredCommitment(t, p, i + 1, limits.current)) }] : []);
  // A pot includes the outstanding bet. Without a known bettor/commitment we
  // cannot subtract it from callers' new contributions without inventing reads.
  const tolerance = 1e-6 * Math.max(1, t.bigBlind);
  // Action labels do not identify earlier wager amounts after another raise.
  // Keep missing bettor contributions unmodeled, as disclosed in the UI.
  const missingBettor = t.players.some(p => p.active && !p.committed && (t.street === 0
    ? ['raised', 'threeBet', 'fourBet', 'squeeze'].includes(p.preflop || '')
    : ['bet', 'raised'].includes(p.action || '')));
  const knownBet = t.toCall === 0 || t.players.some((p, i) => p.active && inferredCommitment(t, p, i + 1, limits.current) >= limits.current - tolerance);
  const fullyMatched = !missingBettor && knownBet && callers.every(({ p, extra }) => p.stack >= extra - tolerance) && target <= limits.deepest + tolerance;
  return [
    { choice: 'Fold', label: 'Fold', ev: 0, amount: 0, available: t.toCall > 0 },
    { choice: 'Call', label: t.toCall > 0 ? call >= t.stack ? 'Call all-in' : 'Call' : 'Check', ev: a.callEV, amount: call, available: true },
    { choice: 'Raise', label: t.toCall > 0 ? 'Raise' : 'Bet', ev: fullyMatched && limits.canRaise ? a.equity * (pot + raise + callers.reduce((s, c) => s + c.extra, 0)) - raise : null,
      amount: raise, available: limits.canRaise },
  ];
}

export function revealSpot(choice: Choice | undefined, data: { analysis: Analysis; choices: ChoiceEV[] } | null,
  challenge?: BeatMySpot, raiseTo?: number) {
  return choice ? { choice, data, challenge, raiseTo } : null;
}

export function compareHeadToHead(input: TableState, reveal: NonNullable<ReturnType<typeof revealSpot>>) {
  const { data, choice, challenge, raiseTo } = reveal;
  const actual = challenge?.actual;
  const table = normalizedTable(input);
  const picks = raiseTo !== undefined || !data ? compareChoices(table, data?.analysis, raiseTo) : data.choices;
  const pick = picks.find(c => c.choice === choice && c.available);
  const action = choice === 'Fold' ? 'fold' : choice === 'Raise' ? 'raise' : table.toCall > 0 ? 'call' : 'check';
  const amount = pick && pick.amount + (choice === 'Raise' ? table.committed || 0 : 0);
  const matched = pick && actual?.action === action && (actual.amount === undefined
    ? choice !== 'Raise' : amount !== undefined && Math.abs(actual.amount - amount) < 1e-6);
  if (!data) return { verdict: matched ? 'matched' : null, riverDelta: null, senderDelta: null, actual } as const;
  const { analysis, choices } = data;
  const value = (pick?: ChoiceEV) => pick?.available ? pick.ev : null;
  const yours = value(pick);
  const river = value(choices.find(c => c.choice === recommendedChoice(table, analysis)));
  let theirs: number | null = null;
  if (actual?.action === 'fold') theirs = 0;
  if (actual?.action === 'check' && table.toCall === 0) theirs = analysis.callEV;
  if (actual?.action === 'call' && table.toCall > 0 &&
    (actual.amount === undefined || Math.abs(actual.amount - callPrice(table).call) < 1e-6)) theirs = analysis.callEV;
  if (actual?.action === 'raise' && actual.amount !== undefined) {
    const limits = bettingLimits(table);
    if (actual.amount >= limits.minimum && actual.amount <= limits.maximum)
      theirs = value(compareChoices(table, analysis, actual.amount).find(c => c.choice === 'Raise'));
  }
  const delta = yours === null || theirs === null ? null : yours - theirs;
  return {
    verdict: matched ? 'matched' : delta === null ? null : Math.abs(delta) < 0.005 ? 'matched' : delta > 0 ? 'beat' : 'trailed',
    riverDelta: yours === null || river === null ? null : yours - river,
    senderDelta: delta,
    actual,
  };
}

export function headToHead(input: TableState, reveal: NonNullable<ReturnType<typeof revealSpot>>) {
  const { verdict, riverDelta, actual } = compareHeadToHead(input, reveal);
  return { verdict, riverDelta, actual };
}

export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function previousDay(day: string) {
  const date = new Date(`${day}T12:00:00`); date.setDate(date.getDate() - 1); return localDay(date);
}
export function dailySpots(day: string): TableState[] {
  // One preflop, three flop/turn and one river spot; suits rotate daily without changing legality.
  const specs = [
    ['AsKd', '', 0, 9, 4, 200, 3],
    ['QhQs', 'Jc7d2h', 1, 32, 10, 180, 2],
    ['AhTh', 'Kh7h2c9d', 2, 48, 18, 150, 2],
    ['8s7s', 'AcKd2h', 1, 42, 30, 120, 6],
    ['KcQd', 'Kh8c8h2s3d', 3, 80, 25, 160, 2],
  ] as const;
  const offset = seedOf(day) % 4, suits = 'shcd';
  const rotate = (cards: string) => cards.replace(/[shcd]/g, s => suits[(suits.indexOf(s) + offset) % 4]);
  const spots = specs.map(([hero, board, street, pot, call, stack, players], i) => {
    const p = new URLSearchParams({ spot: '1', hero: rotate(hero), board: rotate(board), street: streets[street], pot: String(pot), call: String(call), stack: String(stack), players: String(players) });
    const result = readSpot(p.toString());
    if (!result?.table) throw new Error('Daily spot is invalid.');
    const t = result.table;
    if (street === 0) {
      t.players[0].preflop = 'raised'; t.players[0].committed = t.toCall + (t.committed || 0);
    } else { t.players[0].action = 'bet'; t.players[0].committed = call; }
    if (i === 4) t.players[0].range = 'AA,KK,QQ,JJ,TT,AK,KQ,KJ,QJ,JT,T9';
    return t;
  });
  // Keep the daily order stable, but avoid making the same street the opener every day.
  const start = seedOf(day) % 5;
  return [...spots.slice(start), ...spots.slice(0, start)];
}

export interface DailyRun { choices: Choice[]; correct: boolean[] }
export type TrainerHistory = Record<string, DailyRun>;
export const TRAINER_KEY = 'river.web.trainer.v1';
export function readTrainer(): TrainerHistory {
  try {
    const value = JSON.parse(localStorage.getItem(TRAINER_KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, DailyRun] => {
      const [day, run] = entry;
      const r = run as DailyRun;
      return /^\d{4}-\d{2}-\d{2}$/.test(day) && localDay(new Date(`${day}T12:00:00`)) === day && r &&
        Array.isArray(r.choices) && r.choices.length <= 5 && r.choices.every(c => ['Fold', 'Call', 'Raise'].includes(c)) &&
        Array.isArray(r.correct) && r.correct.length === r.choices.length && r.correct.every(c => typeof c === 'boolean');
    }));
  } catch { return {}; }
}
export function writeTrainer(history: TrainerHistory) {
  try { localStorage.setItem(TRAINER_KEY, JSON.stringify(history)); return true; } catch { return false; }
}
export function trainerStats(history: TrainerHistory, today: string) {
  let day = history[today]?.choices.length === 5 ? today : previousDay(today), streak = 0;
  while (history[day]?.choices.length === 5) { streak++; day = previousDay(day); }
  const runs = Object.entries(history).filter(([date]) => date <= today).map(([, run]) => run);
  const attempts = runs.reduce((sum, run) => sum + run.choices.length, 0);
  const correct = runs.reduce((sum, run) => sum + run.correct.filter(Boolean).length, 0);
  return { streak, attempts, correct, accuracy: attempts ? Math.round(correct / attempts * 100) : null };
}

export const spotAssumptions = (table: TableState) => table.players.some(p => p.range === '*')
  ? 'Where a uniform legal range is set, it is an assumption, not a river read. Other opponent profiles and supplied ranges are preserved.'
  : `Equity uses the table’s opponent profiles and any supplied ranges. Position: ${seatPosition(table)}. These are study estimates, not GTO advice.`;
