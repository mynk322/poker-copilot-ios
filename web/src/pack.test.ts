import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeSpot } from './spot-analysis';
import { compareChoices, readSpot } from './spots';
import { packURL, readPack, savedPackURL, scorePackMatch, shareablePackHands, topToughestSpots } from './pack';
import type { PackSpots } from './pack';
import type { SavedHand, TableState } from './types';

const core = '?spot=1&hero=AsAd&board=Ac8c8h2s3d&pot=48&call=8&stack=200&players=2&street=river&minRaise=16';
const table = readSpot(core)!.table!;
const saved = (id: string, overrides: Partial<SavedHand> = {}): SavedHand =>
  ({ id, table, date: '2026-01-01', note: 'private hand notes', tags: [], ...overrides });

test('three saved hands round-trip through the public pack link with sender plays and betting context', () => {
  const url = new URL(savedPackURL([
    saved('a', { actualAction: 'Call', actualAmount: 8 }),
    saved('b', { actualAction: 'Bet', actualAmount: 16, table: { ...table, toCall: 0 } }),
    saved('c', { table: { ...table, currency: 'CAD', players: [{ ...table.players[0], name: 'Private Name', committed: 8 }] } }),
  ]));
  assert.match(url.href, /^https:\/\/river\.mynk322\.in\/\?pack=1&/);
  assert.ok(!decodeURIComponent(url.href).includes('private hand notes'));
  assert.ok(!decodeURIComponent(url.href).includes('Private Name'));
  const pack = readPack(url.search);
  assert.ok(pack?.spots);
  assert.equal(pack.spots.length, 3);
  assert.deepEqual(pack.spots.map(s => s.actual), [
    { action: 'call', amount: 8 }, { action: 'raise', amount: 16 }, undefined,
  ]);
  assert.deepEqual(pack.spots[0].table.board, table.board);
  assert.equal(pack.spots[2].table.players[0].committed, 8);
  assert.equal(pack.spots[2].table.currency, 'CAD');
});

test('unconfirmed wagers omit the sender’s recorded call from the pack', () => {
  const unconfirmed = saved('a', { table: { ...table, bettingConfirmed: false }, actualAction: 'Call', actualAmount: 8 });
  const url = new URL(savedPackURL([unconfirmed, saved('b'), saved('c')]));
  const first = new URLSearchParams(url.searchParams.getAll('s')[0]);
  assert.equal(first.has('actual'), false);
  assert.equal(first.has('actualAmt'), false);
  const pack = readPack(url.search);
  assert.ok(pack?.spots);
  assert.equal(pack.spots[0].actual, undefined);
});

test('non-pack URLs are ignored and incomplete or invalid pack spots are rejected', () => {
  assert.equal(readPack(core), null);
  assert.equal(readPack('?pack=2'), null);
  assert.throws(() => packURL([]), /exactly three/);
  assert.throws(() => savedPackURL([saved('a')]), /exactly three/);
  const url = new URL(packURL([{ table }, { table }, { table }]));
  const [first, second, third] = url.searchParams.getAll('s');
  for (const spots of [[], [first, second], [first, second, third, third]]) {
    const params = new URLSearchParams({ pack: '1' });
    for (const spot of spots) params.append('s', spot);
    assert.match(readPack(params.toString())?.error ?? '', /exactly three spots/);
  }
  for (const broken of ['bad', first + '&challenge=1&actual=bad', first.replace('street=river', 'street=turn')]) {
    const params = new URLSearchParams({ pack: '1' });
    for (const spot of [first, broken, third]) params.append('s', spot);
    assert.match(readPack(params.toString())?.error ?? '', /^Spot 2:/);
  }
});

test('oversized packs are rejected with guidance to shorten the link', () => {
  const range = Array.from({ length: 600 }, () => 'AKs').join(',');
  const detailed = { ...table, players: [{ ...table.players[0], range }] };
  assert.throws(() => savedPackURL(['a', 'b', 'c'].map(id => saved(id, { table: detailed }))), {
    message: 'This 3-hand pack is too long for a single link. Trim custom opponent ranges or pick different hands.',
  });
});

test('preflop, flop and turn share only the board visible at their own decision', () => {
  const tables = [0, 1, 2].map(street => ({ ...table, street, board: ['Kc', '8c', '8h', '2s', '3d'] }));
  for (const link of [packURL(tables.map(table => ({ table }))), savedPackURL(tables.map((table, i) => saved(String(i), { table })))]) {
    const params = new URL(link).searchParams;
    assert.deepEqual(params.getAll('s').map(s => new URLSearchParams(s).get('board')), [null, 'Kc8c8h', 'Kc8c8h2s']);
    const pack = readPack(params.toString());
    assert.deepEqual(pack?.spots?.map(spot => spot.table.board), [
      [null, null, null, null, null], ['Kc', '8c', '8h', null, null], ['Kc', '8c', '8h', '2s', null],
    ]);
    assert.ok(!link.includes('3d'));
  }
});

test('toughest spots prioritize modeled mistake magnitude, then close decisions, and exclude unshareable hands', () => {
  const facing = (pot: number, hero: TableState['hero'] = ['As', 'Ad']): TableState => ({
    ...table, pot, hero, players: [{ ...table.players[0], action: 'bet', committed: 8, range: 'KK' }],
  });
  const smallMistake = saved('small-loss', { table: facing(28), actualAction: 'Fold' });
  const bigMistake = saved('big-loss', { table: facing(68), actualAction: 'Fold' });
  const close = saved('close', { table: facing(16, ['4h', '5h']) });
  const easy = saved('easy', { table: facing(68), date: '2026-06-01' });
  const hands = [easy, close, saved('bad cards', { table: { ...table, hero: [null, 'As'] } }), smallMistake,
    saved('all-in', { table: { ...table, stack: 0 } }), bigMistake];
  assert.deepEqual(shareablePackHands(hands).map(h => h.id), ['easy', 'close', 'small-loss', 'big-loss']);
  assert.deepEqual(topToughestSpots(hands).map(h => h.id), ['big-loss', 'small-loss', 'close']);
  assert.deepEqual(topToughestSpots([close]).map(h => h.id), ['close']);
  assert.deepEqual(topToughestSpots([]), []);
});

test('choice-first scoring reveals in order of choices and sums comparable EV deltas in big blinds', () => {
  const spots: PackSpots = [
    { table, actual: { action: 'fold' } },
    { table, actual: { action: 'call', amount: 8 } },
    { table: { ...table, bigBlind: 4 } },
  ];
  const analyses = spots.map(({ table }, i) => {
    const analysis = { ...analyzeSpot(table).analysis, action: 'Call' as const, callEV: i === 2 ? 4 : 10 };
    return { analysis, choices: compareChoices(table, analysis) };
  });
  assert.deepEqual(scorePackMatch(spots, [], analyses), { reveals: [null, null, null], scorecard: null });
  const partial = scorePackMatch(spots, ['Call'], analyses);
  assert.equal(partial.reveals[0]?.actual?.action, 'fold');
  assert.deepEqual(partial.reveals.slice(1), [null, null]);
  assert.equal(partial.scorecard, null);
  assert.deepEqual(scorePackMatch(spots, ['Call', 'Fold', 'Fold'], analyses).scorecard, {
    score: 1, analyzed: 3, river: { bigBlinds: -6, count: 3 }, sender: { bigBlinds: 0, count: 2 },
  });
  const missing = scorePackMatch(spots, ['Call', 'Raise', 'Call'], [null, null, analyses[2]]);
  assert.equal(missing.reveals[1]?.raiseTo, 16);
  assert.equal(missing.reveals[1]?.senderDelta, null);
  assert.deepEqual(missing.scorecard, { score: 1, analyzed: 1, river: { bigBlinds: 0, count: 1 }, sender: null });
});
