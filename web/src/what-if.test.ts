import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './engine';
import { bettingLimits, normalizedTable } from './betting';
import { readSpot, seeded, spotURL } from './spots';
import { validTable } from './storage';
import { buildWhatIf, EXPLORER_PROFILES, initialWhatIf, PROFILE_RANGES, whatIfComparison, whatIfSeed } from './what-if';
import type { TableState } from './types';

function spot(street = 'flop') {
  const s = readSpot(`?spot=1&hero=AsKd&board=${street === 'river' ? 'Kc8c8h2s3d' : 'Kc8c8h'}&pot=48&call=8&stack=200&players=2&street=${street}`);
  assert.ok(s?.table);
  s.table.players[0].action = 'bet';
  s.table.players[0].committed = 8;
  return s.table;
}
const run = (t: TableState) => analyze(t, 4500, seeded(whatIfSeed(t)));

test('pristine and reset scenarios reproduce the original without mutating frozen saved data', () => {
  const original = spot(), snapshot = JSON.stringify({ table: original, note: 'Private study note' });
  Object.freeze(original.hero); Object.freeze(original.board);
  original.players.forEach(Object.freeze); Object.freeze(original.players); Object.freeze(original);
  const draft = initialWhatIf(original);
  draft.profiles[original.players[0].id] = 'Loose'; draft.pot = '80'; draft.call = '12';
  const changed = buildWhatIf(original, draft);
  assert.notDeepEqual(changed.table, original);
  assert.equal(JSON.stringify({ table: original, note: 'Private study note' }), snapshot);
  const reset = buildWhatIf(original, initialWhatIf(original));
  assert.deepEqual(reset.table, normalizedTable(original));
  const a = run(original), b = run(reset.table);
  assert.deepEqual(a, b);
  assert.ok(whatIfComparison(original, a, reset.table, b).every(c => !c.available || c.delta === 0));
});

test('all five profile presets define legal, different, transparent ranges on flop and river', () => {
  for (const street of ['flop', 'river']) {
    const original = spot(street), equities = new Set<number>();
    for (const profile of EXPLORER_PROFILES) {
      const draft = initialWhatIf(original); draft.profiles[original.players[0].id] = profile;
      const { table } = buildWhatIf(original, draft);
      assert.equal(table.players[0].style, profile);
      assert.equal(table.players[0].range, PROFILE_RANGES[profile]);
      assert.equal(table.players[0].action, original.players[0].action);
      assert.ok(validTable(table));
      assert.ok(readSpot(new URL(spotURL(table)).search)?.table);
      equities.add(run(table).equity);
    }
    assert.ok(equities.size >= 4, 'presets should materially change equity, not just labels');
  }
});

test('original reads, folded players, later cards, and non-target opponents are preserved', () => {
  const original = spot();
  original.board[4] = 'Jh'; original.players[0].range = 'AA,AK';
  original.players.push({ ...original.players[0], id: 'folded', active: false, style: 'Tight', range: 'QQ' });
  original.players.push({ ...original.players[0], id: 'other', style: 'Regular', range: 'JJ' });
  const draft = initialWhatIf(original);
  assert.equal(buildWhatIf(original, draft).table.players[0].range, 'AA,AK');
  draft.profiles[original.players[0].id] = 'Loose'; draft.profiles.folded = 'Loose';
  const next = buildWhatIf(original, draft).table;
  assert.equal(next.players[0].range, PROFILE_RANGES.Loose);
  assert.deepEqual(next.players.slice(1), original.players.slice(1));
  assert.deepEqual(next.board, original.board);
  assert.equal(run(next).equity, run({ ...next, board: [...next.board.slice(0, 3), null, null] }).equity);
});

test('call resizing updates known wagers and legal minimums but not bankrolls or equity samples', () => {
  const original = spot(), draft = initialWhatIf(original);
  draft.call = '12'; draft.pot = '52';
  const { table } = buildWhatIf(original, draft);
  assert.equal(normalizedTable(table).toCall, 12);
  assert.equal(table.players[0].committed, 12);
  assert.equal(table.players[0].stack + table.players[0].committed!, 208);
  assert.equal(bettingLimits(table).minimum, 24);
  const a = run(original), b = run(table);
  assert.equal(a.equity, b.equity);
  assert.notEqual(a.callEV, b.callEV);
  draft.call = '0';
  const free = buildWhatIf(original, draft).table;
  assert.equal(normalizedTable(free).toCall, 0);
});

test('custom legal sizing changes raise EV, not recommendation or call EV', () => {
  const original = spot(), draft = initialWhatIf(original), a = run(original);
  draft.raiseTo = '50';
  const { table, raiseTo } = buildWhatIf(original, draft);
  const comparison = whatIfComparison(original, a, table, a, raiseTo);
  const raise = comparison.find(c => c.choice === 'Raise')!;
  assert.equal(raise.amount, 50);
  assert.equal(comparison.find(c => c.choice === 'Call')!.delta, 0);
  assert.equal(raise.ev, a.equity * (48 + 50 + 42) - 50);
  assert.notEqual(raise.delta, 0);
});

test('preflop price edits derive legal raises above the posted big blind', () => {
  const original = readSpot('?spot=1&hero=AsKd&street=preflop&pot=12&call=6&stack=200&players=6')!.table!;
  original.dealer = 3; original.committed = 0;
  original.players[0].preflop = 'raised'; original.players[0].committed = 6;
  const draft = { ...initialWhatIf(original), call: '8', pot: '16', raiseTo: '14' };
  const next = buildWhatIf(original, draft);
  assert.equal(bettingLimits(next.table).minimum, 14);
  assert.equal(next.raiseTo, 14);
});

test('all-in callers keep their investment when a funded bettor’s price increases', () => {
  const original = spot(); original.pot = 60;
  original.players.push({ ...original.players[0], id: 'all-in-caller', action: 'called', stack: 0 });
  const next = buildWhatIf(original, { ...initialWhatIf(original), call: '12', pot: '64' });
  assert.equal(next.table.players[0].committed, 12);
  assert.deepEqual(next.table.players[1], original.players[1]);
  assert.equal(normalizedTable(next.table).toCall, 12);
  const a = run(next.table);
  assert.equal(whatIfComparison(original, run(original), next.table, a).find(c => c.choice === 'Raise')!.ev, null);
});

test('pot validation includes implied outstanding bets and other known contributions', () => {
  const original = spot(); original.committed = 10; original.toCall = 5;
  original.players[0].committed = undefined;
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '18' }), /street contributions \(25\)/);
  assert.equal(buildWhatIf(original, { ...initialWhatIf(original), pot: '25' }).table.pot, 25);
  original.players.push({ ...original.players[0], id: 'caller', action: 'called', committed: 15 });
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '30' }), /street contributions \(40\)/);
  original.players[0].action = 'none';
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '30' }), /street contributions \(40\)/);
});

test('unrecorded earlier opening bets are not inflated to a later raise price', () => {
  const original = spot(); original.pot = 30; original.toCall = 20;
  original.players[0].committed = undefined;
  original.players.push({ ...original.players[0], id: 'raiser', action: 'raised', committed: 20 });
  const draft = initialWhatIf(original);
  assert.equal(buildWhatIf(original, draft).table.pot, 30);
  draft.call = '25'; draft.pot = '35';
  assert.equal(buildWhatIf(original, draft).table.players[1].committed, 25);
});

test('funded unrecorded callers count toward a single postflop bet price', () => {
  const original = spot();
  original.players.push({ ...original.players[0], id: 'unrecorded-caller', action: 'called', committed: undefined });
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '8' }), /street contributions \(16\)/);
  assert.equal(buildWhatIf(original, { ...initialWhatIf(original), pot: '16' }).table.pot, 16);
  const changed = { ...initialWhatIf(original), call: '12', pot: '20' };
  assert.throws(() => buildWhatIf(original, changed), /street contributions \(24\)/);
});

test('unlabeled entered wagers keep earlier unrecorded calls ambiguous', () => {
  const original = spot(); original.toCall = 20; original.pot = 36;
  original.players[0].committed = undefined;
  original.players.push({ ...original.players[0], id: 'earlier-caller', action: 'called' });
  original.players.push({ ...original.players[0], id: 'unlabeled-raiser', action: 'none', committed: 20 });
  for (const action of ['none', undefined] as const) {
    original.players[2].action = action;
    assert.equal(buildWhatIf(original, initialWhatIf(original)).table.pot, 36);
    assert.equal(buildWhatIf(original, { ...initialWhatIf(original), call: '25', pot: '41' }).table.pot, 41);
  }
});

test('a sole unlabeled bettor still implies the funded caller matched its price', () => {
  const original = spot(); original.players[0].action = 'none';
  original.players.push({ ...original.players[0], id: 'caller', action: 'called', committed: undefined });
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '8' }), /street contributions \(16\)/);
  assert.equal(buildWhatIf(original, { ...initialWhatIf(original), pot: '16' }).table.pot, 16);
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), call: '12', pot: '20' }), /street contributions \(24\)/);
  original.players[0].stack = 0;
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '8' }), /street contributions \(16\)/);
  original.players[0].stack = 200;
  // A folded third seat or hero's prior chips can explain a later raise.
  original.players.push({ ...original.players[0], id: 'folded-earlier-bettor', active: false, committed: 4 });
  assert.equal(buildWhatIf(original, { ...initialWhatIf(original), pot: '16' }).table.pot, 16);
});

test('an explicit raise keeps earlier calls ambiguous when hero investment is unrecorded', () => {
  const original = spot(); original.committed = undefined;
  original.toCall = 20; original.pot = 36;
  original.players[0].action = 'raised'; original.players[0].committed = 20;
  original.players.push({ ...original.players[0], id: 'earlier-caller', action: 'called', committed: undefined });
  assert.equal(buildWhatIf(original, initialWhatIf(original)).table.pot, 36);
  assert.equal(buildWhatIf(original, { ...initialWhatIf(original), call: '25', pot: '41' }).table.pot, 41);
});

test('a short all-in big blind does not invent unposted pot contributions', () => {
  const original = readSpot('?spot=1&hero=AsKd&street=preflop&pot=2&call=1&stack=200&players=3')!.table!;
  original.dealer = 2; original.committed = 1;
  original.players[0].committed = 1; original.players[0].stack = 0;
  original.players[1].active = false; original.players[1].committed = 0;
  const draft = initialWhatIf(original);
  assert.equal(draft.call, '1');
  assert.equal(buildWhatIf(original, draft).table.pot, 2);
});

test('a short all-in caller cannot lower the full raise after an unrecorded opening bet', () => {
  const original = spot(); original.players[0].committed = undefined;
  original.players.push({ ...original.players[0], id: 'short-caller', action: 'called', stack: 0, committed: 5 });
  const draft = { ...initialWhatIf(original), call: '12', raiseTo: '20' };
  assert.throws(() => buildWhatIf(original, draft), /between 24 and/);
  draft.raiseTo = '24';
  const next = buildWhatIf(original, draft);
  assert.equal(bettingLimits(next.table).minimum, 24);
  assert.equal(next.table.players[1].active, true);
  assert.equal(next.table.players[1].committed, 5);
});

test('invalid, incomplete, impossible, and below-minimum sizing never produces a comparison', () => {
  const original = spot();
  for (const patch of [{ pot: '' }, { call: '-1' }, { pot: 'Infinity' }, { call: 'NaN' }, { pot: '4' }, { call: '300', pot: '400' }, { raiseTo: '2' }, { raiseTo: '500' }])
    assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), ...patch }));
  original.committed = 20; original.players[0].committed = 28; original.pot = 50;
  assert.throws(() => buildWhatIf(original, { ...initialWhatIf(original), pot: '40' }), /street contributions/);
});

test('missing contributions and unequal all-ins remain Not modeled rather than fabricated EV', () => {
  const original = spot(); original.players[0].committed = undefined;
  let draft = initialWhatIf(original); draft.raiseTo = '40';
  let next = buildWhatIf(original, draft), a = run(next.table);
  assert.equal(whatIfComparison(original, a, next.table, a, next.raiseTo).find(c => c.choice === 'Raise')!.delta, null);
  original.players[0].committed = 8; original.players[0].stack = 5;
  draft = initialWhatIf(original);
  next = buildWhatIf(original, draft); a = run(next.table);
  assert.equal(whatIfComparison(original, a, next.table, a).find(c => c.choice === 'Raise')!.ev, null);
});
