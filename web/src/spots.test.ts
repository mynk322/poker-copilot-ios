import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './engine';
import { exampleTable, money } from './types';
import { assumeMissingRiverBettingRanges, challengeURL, compareChoices, dailySpots, headToHead, localDay, previousDay, readSpot, readTrainer, recommendedChoice, revealSpot, savedChallengeURL, seeded, spotSeed, spotURL, trainerStats, writeTrainer, TRAINER_KEY } from './spots';
import { validTable } from './storage';
import { normalizedTable } from './betting';
import { analyzeSpot, canChooseSpot } from './spot-analysis';

const core = '?spot=1&hero=AsKd&board=Kc8c8h&pot=24&call=8&stack=200&players=6&street=flop';
test('iPhone core contract opens the exact hand with no stored state', () => {
  const s = readSpot(core);
  assert.ok(s?.table);
  assert.deepEqual(s.table.hero, ['As', 'Kd']);
  assert.deepEqual(s.table.board, ['Kc', '8c', '8h', null, null]);
  assert.equal(s.table.pot, 24); assert.equal(s.table.toCall, 8); assert.equal(s.table.stack, 200);
  assert.equal(s.table.street, 1); assert.equal(s.table.players.length, 5);
  assert.equal(s.table.smallBlind, 1); assert.equal(s.table.bigBlind, 2);
  assert.equal(readSpot('?hero=AsKd'), null);
});
test('shared spots default to the public River URL at the site root', () => {
  const spot = readSpot(core);
  assert.ok(spot?.table);
  const url = new URL(spotURL(spot.table));
  assert.equal(url.origin + url.pathname, 'https://river.mynk322.in/');
  for (const [name, value] of new URLSearchParams(core)) assert.equal(url.searchParams.get(name), value);
});
test('Beat My Spot extends the public spot contract without affecting ordinary links', () => {
  const base = readSpot(core)!.table!;
  for (const actual of [{ action: 'fold' }, { action: 'check' }, { action: 'call', amount: 8 }, { action: 'raise', amount: 24.25 }] as const) {
    const url = new URL(challengeURL(base, actual));
    assert.equal(url.origin + url.pathname, 'https://river.mynk322.in/');
    for (const [key, value] of new URL(spotURL(base)).searchParams) assert.equal(url.searchParams.get(key), value);
    assert.equal(url.searchParams.get('challenge'), '1');
    assert.equal(url.searchParams.get('actual'), actual.action);
    assert.equal(readSpot(url.search)?.challenge?.actual?.amount, 'amount' in actual ? actual.amount : undefined);
    assert.deepEqual(readSpot(url.search)?.challenge, { actual });
  }
  assert.deepEqual(readSpot(new URL(challengeURL(base)).search)?.challenge, {});
  assert.equal(readSpot(`${core}&actual=raise&actualAmt=10`)?.challenge, undefined);
  for (const bad of ['&actual=bet', '&actualAmt=8', '&actual=raise&actualAmt=-1', '&actual=raise&actualAmt=NaN'])
    assert.ok(readSpot(`${core}&challenge=1${bad}`)?.error, bad);
});

test('challenge reveal exposes neither EV nor sender play without a choice', () => {
  const spot = readSpot(`${core}&challenge=1&actual=call&actualAmt=8`)!;
  assert.ok(spot.table);
  const analysis = { ...analyze(spot.table, 200, seeded(42)), action: 'Call' as const, callEV: 10 };
  const data = { analysis, choices: compareChoices(spot.table, analysis) };
  assert.equal(revealSpot(undefined, data, spot.challenge), null);
  assert.deepEqual(headToHead(spot.table, revealSpot('Fold', null, spot.challenge)!), {
    verdict: null, riverDelta: null, actual: { action: 'call', amount: 8 },
  });
  const reveal = revealSpot('Fold', data, spot.challenge);
  assert.ok(reveal);
  assert.equal(reveal.data?.analysis.callEV, 10);
  assert.deepEqual(headToHead(spot.table, reveal), {
    verdict: 'trailed', riverDelta: -10, actual: { action: 'call', amount: 8 },
  });
  assert.equal(headToHead(spot.table, { ...reveal, choice: 'Call' }).verdict, 'matched');
  assert.equal(headToHead(spot.table, { ...reveal, choice: 'Call', challenge: { actual: { action: 'fold' } } }).verdict, 'beat');
});

test('a missing squeeze range lets the challenger pick before opening betting context', () => {
  const opponents = encodeURIComponent(JSON.stringify(Array.from({ length: 5 }, (_, i) =>
    i === 0 ? { preflopAction: 'squeeze', streetAction: 'bet', committed: 8 } : { isInHand: false })));
  const spot = readSpot(`${core}&challenge=1&actual=fold&opponents=${opponents}`)!;
  assert.ok(spot.table);
  const table = spot.table;
  assert.equal(canChooseSpot(table, false, '', true), false);
  assert.throws(() => analyzeSpot(table), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Complex re-raise sequence/);
    assert.equal(canChooseSpot(table, false, error.message, false), false);
    assert.equal(canChooseSpot(table, false, error.message, true), true);
    return true;
  });
  assert.equal(revealSpot(undefined, null, spot.challenge), null);
  assert.deepEqual(headToHead(table, revealSpot('Call', null, spot.challenge)!), {
    verdict: null, riverDelta: null, actual: { action: 'fold' },
  });
  assert.deepEqual(headToHead(table, revealSpot('Fold', null, spot.challenge)!), {
    verdict: 'matched', riverDelta: null, actual: { action: 'fold' },
  });
});
test('without EV, identical bet sizing matches and different or unknown sizing does not', () => {
  const spot = readSpot(core)!;
  assert.ok(spot.table);
  const table = { ...spot.table, committed: 3 };
  const raise = compareChoices(table).find(c => c.choice === 'Raise')!;
  const total = raise.amount + table.committed;
  for (const [amount, verdict] of [[total, 'matched'], [total + 1, null], [undefined, null]] as const) {
    const reveal = revealSpot('Raise', null, { actual: { action: 'raise', amount } })!;
    const comparison = headToHead(table, reveal);
    assert.equal(comparison.verdict, verdict);
    assert.equal(comparison.riverDelta, null);
  }
  assert.equal(headToHead(table, revealSpot('Call', null, { actual: { action: 'call', amount: 8 } })!).verdict, 'matched');
  const free = { ...table, toCall: 0 };
  assert.equal(headToHead(free, revealSpot('Call', null, { actual: { action: 'check' } })!).verdict, 'matched');
});
test('a locked raise still matches after uniform river ranges change River’s preferred size', () => {
  const opponents = encodeURIComponent(JSON.stringify([{ streetAction: 'bet', committed: 8, stack: 200 }]));
  const spot = readSpot(`?spot=1&hero=AsAd&board=Kc8c8h2s3d&pot=48&call=8&stack=200&players=2&street=river&minRaise=16&challenge=1&actual=raise&actualAmt=16&opponents=${opponents}`)!;
  assert.ok(spot.table);
  assert.throws(() => analyzeSpot(spot.table!), /River value\/bluff range needed/);
  const raiseTo = compareChoices(spot.table).find(c => c.choice === 'Raise')!.amount;
  assert.equal(raiseTo, 16);
  assert.equal(headToHead(spot.table, revealSpot('Raise', null, spot.challenge, raiseTo)!).verdict, 'matched');
  const table = assumeMissingRiverBettingRanges(spot.table);
  const data = analyzeSpot(table);
  const river = data.choices.find(c => c.choice === 'Raise')!;
  assert.notEqual(river.amount, raiseTo);
  const locked = compareChoices(table, data.analysis, raiseTo).find(c => c.choice === 'Raise')!;
  const result = headToHead(table, revealSpot('Raise', data, spot.challenge, raiseTo)!);
  assert.equal(result.verdict, 'matched');
  assert.equal(result.riverDelta, locked.ev! - river.ev!);
});
test('CAD and AUD links shared from iPhone retain the original currency', () => {
  for (const currency of ['CAD', 'AUD']) {
    const spot = readSpot(`${core}&currency=${currency}`);
    assert.equal(spot?.table?.currency, currency, spot?.error);
    assert.ok(spot?.table);
    assert.equal(new URL(spotURL(spot.table)).searchParams.get('currency'), currency);
  }
});
test('live table chips and Newbie reads round-trip through public shared spots', () => {
  const table = exampleTable();
  table.currency = 'CHIPS';
  table.players[0].style = 'Newbie';
  assert.ok(validTable(table));
  const url = new URL(spotURL(table));
  assert.equal(url.origin, 'https://river.mynk322.in');
  const spot = readSpot(url.search);
  assert.ok(spot?.table, spot?.error);
  assert.equal(spot.table.currency, 'CHIPS');
  assert.equal(spot.table.players[0].style, 'Newbie');
  assert.equal(money(spot.table, 24), '24');
});
test('all streets round-trip and future cards and private names never leave the browser', () => {
  const t = exampleTable(); t.players[0].name = 'PRIVATE NAME';
  t.board = ['Kc', '8c', '8h', '2d', '3s']; t.hero = ['As', 'Kd'];
  for (const street of [0, 1, 2, 3]) {
    t.street = street;
    const url = new URL(spotURL(t, 'https://river.example/?old=private#saved'));
    assert.equal(url.hash, ''); assert.equal(url.searchParams.get('old'), null);
    assert.ok(!decodeURIComponent(url.href).includes('PRIVATE'));
    const s = readSpot(url.search); assert.ok(s?.table); assert.equal(s.table.street, street);
    assert.deepEqual(s.table.hero, t.hero);
    assert.deepEqual(s.table.board.slice(0, [0, 3, 4, 5][street]), t.board.slice(0, [0, 3, 4, 5][street]));
    assert.ok(s.table.board.slice([0, 3, 4, 5][street]).every(c => c === null));
  }
});
test('native optional context preserves folded seats, styles, amounts, currency and actions', () => {
  const p = new URLSearchParams(core);
  p.set('sb', '.5'.replace('.', '0.')); p.set('bb', '1'); p.set('currency', 'EUR'); p.set('dealer', '2');
  p.set('committed', '4'); p.set('aggressor', '1');
  p.set('opponents', JSON.stringify(Array.from({ length: 5 }, (_, i) => ({
    style: i === 0 ? 'Tight' : 'Unknown', stack: 100 + i, isInHand: i < 3,
    preflopAction: 'called', streetAction: i === 0 ? 'bet' : 'checked', committed: i === 0 ? 12 : 0,
  }))));
  const s = readSpot(p.toString()); assert.ok(s?.table);
  assert.equal(s.table.smallBlind, .5); assert.equal(s.table.currency, 'EUR'); assert.equal(s.table.aggressor, true);
  assert.equal(s.table.dealer, 2); assert.equal(s.table.committed, 4);
  assert.equal(s.table.players[0].style, 'Tight'); assert.equal(s.table.players[0].action, 'bet');
  assert.equal(s.table.players[4].active, false); assert.equal(s.table.players[4].stack, 104);
  const again = readSpot(new URL(spotURL(s.table, 'https://river.example')).search);
  assert.deepEqual(again, s);
});
test('preflop accepts an omitted or empty board and core river discloses explicit uniform assumptions', () => {
  for (const board of ['', '&board=']) {
    const s = readSpot(`?spot=1&hero=AsKd&pot=9&call=4&stack=200&players=3&street=preflop${board}`);
    assert.ok(s?.table); assert.deepEqual(s.table.board, Array(5).fill(null));
  }
  const river = readSpot(core.replace('Kc8c8h', 'Kc8c8h2d3s').replace('flop', 'river'));
  assert.ok(river?.table); assert.ok(river.table.players.every(p => p.range === '*'));
  assert.doesNotThrow(() => analyze(river.table, 20, seeded(1)));
});
test('invalid and incomplete links fail closed rather than silently using an example hand', () => {
  for (const search of [core.replace('AsKd', 'AsAs'), core.replace('AsKd', 'KcKd'), core.replace('Kc8c8h', 'Kc8c'),
    core.replace('pot=24', 'pot=NaN'), core.replace('call=8', 'call=25'), core.replace('stack=200', 'stack=0'),
    core.replace('players=6', 'players=11'), core.replace('players=6', 'players=2.5'), `${core}&bb=0`,
    `${core}&sb=3`, `${core}&aggressor=maybe`, `${core}&currency=BAD`, `${core}&dealer=8`,
    `${core}&opponents=${encodeURIComponent('{}')}`, `${core}&opponents=${encodeURIComponent('[null]')}`]) {
    assert.ok(readSpot(search)?.error, search);
  }
});
test('omitted preflop commitments post only the hero position’s actual blind', () => {
  for (const [players, dealer, posted] of [[6, 0, 0], [6, 3, 0], [6, 5, 1], [6, 4, 2], [2, 0, 1], [2, 1, 2]]) {
    const search = `?spot=1&hero=AsKd&street=preflop&pot=3&call=0&stack=200&players=${players}&dealer=${dealer}`;
    const spot = readSpot(search); assert.ok(spot?.table);
    assert.equal(spot.table.committed, posted);
    assert.equal(normalizedTable(spot.table).pot, 3);
    assert.equal(readSpot(`${search}&committed=5`)?.table?.committed, 5);
  }
});
test('detailed river links preserve profiles instead of silently replacing them with uniform ranges', () => {
  const t = exampleTable(); t.street = 3; t.toCall = 0; t.board = ['Qh', '8c', '2s', '7d', 'Jd'];
  t.players = [{ ...t.players[0], style: 'Tight', preflop: 'raised', action: 'checked' }]; t.dealer = 0;
  const restored = readSpot(new URL(spotURL(t, 'https://river.example')).search);
  assert.ok(restored?.table); assert.equal(restored.table.players[0].range, undefined);
  assert.equal(restored.table.players[0].style, 'Tight');
  assert.equal(analyze(restored.table, 100, seeded(4)).equity, analyze(t, 100, seeded(4)).equity);
});
test('river range opt-in fills only missing bettor reads and preserves profile-driven callers', () => {
  const t = exampleTable(); t.street = 3; t.board = ['Qh', '8c', '2s', '7d', 'Jd'];
  t.players = [
    { ...t.players[0], id: 'bettor', action: 'bet', range: undefined },
    { ...t.players[0], id: 'caller', style: 'Tight', preflop: 'raised', action: 'called', range: undefined },
    { ...t.players[0], id: 'raiser', action: 'raised', range: 'QQ+' },
    { ...t.players[0], id: 'folded', active: false, action: 'bet', range: undefined },
  ];
  const assumed = assumeMissingRiverBettingRanges(t);
  assert.equal(assumed.players[0].range, '*');
  assert.deepEqual(assumed.players.slice(1), t.players.slice(1));
  assert.equal(t.players[0].range, undefined);
  assert.doesNotThrow(() => analyze(assumed, 20, seeded(5)));
  t.players[0].action = 'none'; t.players[2].action = 'checked';
  assert.equal(assumeMissingRiverBettingRanges(t).players[0].range, '*');
  assert.equal(assumeMissingRiverBettingRanges(t).players[1].range, undefined);
  t.toCall = 0;
  assert.equal(assumeMissingRiverBettingRanges(t), t);
  // Native links may leave call at zero and encode the wager in commitments.
  t.players[0].committed = 8;
  assert.throws(() => analyze(t, 20, seeded(5)), /River value\/bluff range needed/);
  const inferred = assumeMissingRiverBettingRanges(t);
  assert.equal(inferred.players[0].range, '*');
  assert.deepEqual(inferred.players.slice(1), t.players.slice(1));
  assert.doesNotThrow(() => analyze(inferred, 20, seeded(5)));
});
test('daily hands are deterministic, legal and reproducibly analyzed across refreshes', () => {
  const a = dailySpots('2026-12-16'), b = dailySpots('2026-12-16');
  assert.equal(a.length, 5); assert.deepEqual(a, b);
  assert.notDeepEqual(a, dailySpots('2026-12-17'));
  for (const t of a) {
    assert.ok(validTable(t));
    if (t.street > 0) assert.ok(t.pot - t.toCall >= (t.players.length + 1) * t.bigBlind,
      'the pot before the bet must cover every funded player reaching the flop');
    const first = analyze(t, 100, seeded(spotSeed(t))), next = analyze(t, 100, seeded(spotSeed(t)));
    assert.deepEqual(first, next);
    assert.ok(['Fold', 'Call', 'Raise'].includes(recommendedChoice(t, first)));
  }
});
test('raise EV stays unmodeled until earlier bettor contributions are entered', () => {
  for (const street of [0, 1]) {
    const t = exampleTable(); t.street = street; t.dealer = 1;
    t.committed = street === 0 ? 2 : 0; t.toCall = 30 - t.committed; t.pot = 52;
    t.players = [
      { ...t.players[0], id: 'bettor', action: 'bet', preflop: 'raised', committed: undefined, stack: 200 },
      { ...t.players[0], id: 'raiser', action: 'raised', preflop: 'threeBet', committed: 30, stack: 200 },
    ];
    const a = analyze(t, 20, seeded(3));
    assert.equal(compareChoices(t, a)[2].ev, null);
    t.players[0].committed = 0;
    assert.equal(compareChoices(t, a)[2].ev, null);
    t.players[0].committed = 10;
    assert.notEqual(compareChoices(t, a)[2].ev, null);
  }
});
test('EV comparison uses sunk-chip fold, exact call model, and disclosed all-call raise model', () => {
  const t = exampleTable(); t.players = t.players.slice(0, 1); t.players[0].committed = 8; t.players[0].action = 'bet';
  const a = { ...analyze(t, 20, seeded(3)), equity: .5, callEV: 8, action: 'Call' as const, amount: 8 };
  const rows = compareChoices(t, a);
  assert.equal(rows[0].ev, 0); assert.equal(rows[1].ev, 8);
  const raise = rows[2].amount;
  assert.equal(rows[2].ev, .5 * (24 + raise + raise - 8) - raise);
  const missing = readSpot(core); assert.ok(missing?.table);
  assert.equal(compareChoices(missing.table, a)[2].ev, null);
  t.players[0].stack = 1;
  assert.equal(compareChoices(t, a)[2].ev, null);
  t.toCall = 0; t.players[0].committed = 0;
  const free = compareChoices(t, a);
  assert.equal(free[0].available, false); assert.equal(free[1].label, 'Check');
});
test('all-in choices distinguish calling from raising and disallow impossible raises', () => {
  const t = exampleTable(), a = analyze(t, 20, seeded(2));
  t.stack = 8;
  assert.equal(recommendedChoice(t, { ...a, action: 'All-in', amount: 8 }), 'Call');
  assert.equal(compareChoices(t, a)[2].available, false);
  t.toCall = 0; t.players[0].committed = 8;
  assert.equal(recommendedChoice(t, { ...a, action: 'All-in', amount: 8 }), 'Call');
  assert.equal(compareChoices(t, a)[1].amount, 8);
  assert.equal(compareChoices(t, a)[2].available, false);
  t.stack = 100;
  assert.equal(recommendedChoice(t, { ...a, action: 'All-in', amount: 100 }), 'Raise');
});
test('a recorded all-in encodes raises to the total and calls as chips added, in either entry format', () => {
  const opponents = encodeURIComponent(JSON.stringify([{ streetAction: 'bet', committed: 18, stack: 200 }]));
  const table = readSpot(`?spot=1&hero=AsKd&board=Kc8c8h&pot=48&call=8&stack=20&players=2&street=flop&committed=10&opponents=${opponents}`)!.table!;
  const hand = { id: 'all-in', date: '2026-12-20', note: '', tags: [], table, actualAction: 'All-in' as const, actualAmount: 20 };
  const analysis = { ...analyze(table, 25, seeded(2)), action: 'All-in' as const, amount: 20 };
  for (const actualAmount of [20, 30]) {
    const spot = readSpot(new URL(savedChallengeURL({ ...hand, actualAmount })).search)!;
    assert.deepEqual(spot.challenge?.actual, { action: 'raise', amount: 30 });
    const reveal = revealSpot('Raise', { analysis, choices: compareChoices(table, analysis) }, spot.challenge);
    assert.equal(headToHead(table, reveal!).verdict, 'matched');
  }
  for (const actualAmount of [8, 18]) {
    const call = readSpot(new URL(savedChallengeURL({ ...hand, table: { ...table, stack: 8 }, actualAmount })).search);
    assert.deepEqual(call?.challenge?.actual, { action: 'call', amount: 8 });
  }
});
test('fractional outstanding bets use chip-scale tolerance when comparing commitments', () => {
  const t = exampleTable(); t.players = t.players.slice(0, 1); t.dealer = 0;
  t.bigBlind = .1; t.smallBlind = .05; t.committed = .1; t.toCall = .2; t.pot = 1; t.minRaise = .5;
  t.players[0].committed = .3; t.players[0].action = 'bet';
  const a = analyze(t, 20, seeded(2));
  assert.notEqual(compareChoices(t, a)[2].ev, null);
});
test('normalized fractional amounts round-trip and seed even when serialized in scientific notation', () => {
  const t = exampleTable(); t.committed = .3; t.toCall = 0;
  t.players[0].committed = .1 + .2;
  const normalized = normalizedTable(t);
  assert.ok(normalized.toCall > 0 && normalized.toCall < 1e-10);
  const url = new URL(spotURL(normalized, 'https://river.example'));
  const replay = readSpot(url.search); assert.ok(replay?.table);
  assert.equal(replay.table.toCall, normalized.toCall);
  assert.doesNotThrow(() => spotSeed(normalized));
  assert.ok(readSpot(core.replace('pot=24', 'pot=1e999'))?.error);
});
test('streaks count completed local days only and accuracy includes saved partial progress', () => {
  const full = { choices: Array(5).fill('Call' as const), correct: [true, true, false, true, false] };
  const h = { '2026-12-14': full, '2026-12-15': full, '2026-12-16': { choices: ['Fold' as const], correct: [true] } };
  assert.deepEqual(trainerStats(h, '2026-12-16'), { streak: 2, attempts: 11, correct: 7, accuracy: 64 });
  assert.equal(trainerStats({ ...h, '2026-12-16': full }, '2026-12-16').streak, 3);
  assert.equal(trainerStats(h, '2026-12-18').streak, 0);
  assert.equal(previousDay('2026-03-01'), '2026-02-28');
  assert.equal(previousDay('2028-03-01'), '2028-02-29');
  assert.equal(localDay(new Date(2026, 0, 2, 0, 5)), '2026-01-02');
});
test('trainer persistence validates corrupt data and reports unavailable storage', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => map.get(key), setItem: (key: string, value: string) => map.set(key, value) } });
  try {
    const h = { '2026-12-16': { choices: ['Raise' as const], correct: [true] } };
    assert.ok(writeTrainer(h)); assert.deepEqual(readTrainer(), h);
    map.set(TRAINER_KEY, '{broken'); assert.deepEqual(readTrainer(), {});
    map.set(TRAINER_KEY, JSON.stringify({ ...h, '2026-12-17': { choices: ['cheat'], correct: [true] }, '2026-02-31': h['2026-12-16'] }));
    assert.deepEqual(readTrainer(), h);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    assert.deepEqual(readTrainer(), {}); assert.equal(writeTrainer(h), false);
  } finally { if (old) Object.defineProperty(globalThis, 'localStorage', old); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
