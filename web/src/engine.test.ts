import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, encode, evaluate } from './engine'
import { exampleTable } from './types'

const score = (s: string) => evaluate(s.split(' ').map(encode))
function seeded(seed = 302) { return () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296 } }
test('an unlabeled river bettor cannot bypass explicit value/bluff range review',()=>{
  const t=exampleTable(); t.players=t.players.slice(0,1); t.street=3;
  t.board=['Qh','8c','2s','7d','Jd']; t.toCall=8; t.players[0].action='none';
  assert.throws(()=>analyze(t,25),/River value\/bluff range needed/);
  t.players[0].range='AA,KK'; assert.doesNotThrow(()=>analyze(t,25));
})
test('four-bet and squeeze histories still require explicit ranges after the flop',()=>{
  const t=exampleTable(); t.players=t.players.slice(0,1); t.toCall=0;
  t.board=['Qh','8c','2s','7d','Jd'];
  for(const action of ['fourBet','squeeze'] as const) for(const street of [1,2,3]) {
    t.street=street; t.players[0].preflop=action; t.players[0].range='';
    assert.throws(()=>analyze(t,25),/Complex re-raise sequence/);
    t.players[0].range='QQ+,AK'; assert.doesNotThrow(()=>analyze(t,25));
  }
})
test('river callers do not need a bettor range when the actual unlabeled bettor has one',()=>{
  const t=exampleTable(); t.players=t.players.slice(0,2); t.street=3;
  t.board=['Qh','8c','2s','7d','Jd']; t.toCall=8;
  t.players[0].action='none'; t.players[0].range='AA,KK'; t.players[1].action='called';
  assert.doesNotThrow(()=>analyze(t,25));
  t.players[0].action='called'; assert.throws(()=>analyze(t,25),/Mark the bettor or raiser/);
})
test('exact ranking orders all hand classes and wheel straights correctly', () => {
  const ranked = ['As Ks Qs Js Ts 3d 2h', '9s 8s 7s 6s 5s 3d 2h', 'As Ah Ac Ad Ks 3d 2h', 'As Ah Ac Ks Kh 3d 2h', 'As Js 9s 6s 2s 3d 4h', 'As 2h 3c 4d 5s 9d Th', 'As Ah Ac Ks Qh 3d 2h', 'As Ah Ks Kh Qh 3d 2h', 'As Ah Ks Qh Jc 3d 2h', 'As Ks Qh Jc 9s 3d 2h']
  for (let i = 0; i < ranked.length - 1; i++) assert.ok(score(ranked[i]) > score(ranked[i + 1]))
  assert.ok(score('2s 3h 4c 5d 6s') > score('As 2h 3c 4d 5s'))
})
test('two trips choose the higher full house and three pairs choose the top two', () => {
  assert.equal(score('As Ah Ac Ks Kh Kc 2s'), score('As Ah Ac Ks Kh'))
  assert.equal(score('As Ah Ks Kh Qs Qh Jc'), score('As Ah Ks Kh Qs'))
  assert.ok(score('As Ah Ac Ad Ks 3d 2h') > score('As Ah Ac Ad Qs 3d 2h'))
})
test('shared royal board divides equity across all active players', () => {
  const t = exampleTable(); t.hero = ['2c', '3d']; t.board = ['As', 'Ks', 'Qs', 'Js', 'Ts']; t.street = 3; t.toCall = 0
  const a = analyze(t, 500, seeded())
  assert.ok(Math.abs(a.equity - 1 / 6) < 1e-10); assert.equal(a.tie, 1); assert.equal(a.win, 0)
})
test('unbeatable hand has full equity and a legal stack-limited value size', () => {
  const t = exampleTable(); t.hero = ['As', 'Ks']; t.board = ['Qs', 'Js', 'Ts', '2h', '3c']; t.street = 3; t.stack = 23; t.minRaise = 20; t.toCall = 0
  const a = analyze(t, 300, seeded()); assert.equal(a.equity, 1); assert.equal(a.action, 'All-in'); assert.equal(a.amount, 23)
  t.stack = 12
  const short = analyze(t, 300, seeded()); assert.equal(short.action, 'All-in'); assert.equal(short.amount, 12)
})
test('free action checks or bets, never folds; pot odds and EV use capped call', () => {
  const t = exampleTable(); t.toCall = 0
  assert.ok(['Check', 'Bet'].includes(analyze(t, 200, seeded()).action))
  t.toCall = 90; t.stack = 10; t.pot = 30
  const a = analyze(t, 200, seeded()); assert.equal(a.required, .5); assert.ok(Math.abs(a.callEV - (a.equity * 20 - 10)) < 1e-10); assert.ok(a.amount <= 10)
})
test('invalid and duplicate cards cannot be analyzed', () => {
  const t = exampleTable(); t.hero[1] = null; assert.throws(() => analyze(t), /hole cards/)
  t.hero = ['As', 'As']; assert.throws(() => analyze(t), /only appear once/)
  t.hero = ['As', 'Qs']; t.players.forEach(p => p.active = false); assert.throws(() => analyze(t), /opponent/)
})
test('folded opponents are excluded from equity simulation', () => {
  const t = exampleTable(); t.players.forEach((p, i) => p.active = i === 0)
  const a = analyze(t, 700, seeded()); assert.equal(a.opponents, 1)
  const changedFolded = { ...t, players: t.players.map((p, i) => i === 0 ? p : { ...p, style: 'Tight' as const, preflop: 'threeBet' as const }) }
  assert.equal(analyze(changedFolded, 700, seeded()).equity, a.equity)
})
