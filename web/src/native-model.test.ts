import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, encode } from './engine'
import { drawInfo, handClass, opponentRange } from './native-model'
import { exampleTable, newPlayer, seatPosition } from './types'
import type { Player, TableState } from './types'

// Mirrored from PokerEngine/Tests/PokerEngineTests/AdvisorTests.swift.
// Use real seat positions, but leave unrelated seats folded so range inputs match.
function spot(hero: string, board: string, heroPosition: string, pot: number, toCall: number,
  villains: (Partial<Player> & {position: string})[], extra: Partial<TableState> = {}) {
  const t: TableState = {...exampleTable(), players: Array.from({length: 8}, (_, i) => ({...newPlayer(i + 1), active: false})),
    hero: hero.match(/../g)!, board: [...(board.match(/../g) || []), ...Array(5).fill(null)].slice(0, 5),
    street: board.length === 0 ? 0 : board.length / 2 - 2, pot, toCall, stack: 200, minRaise: 0, ...extra}
  t.dealer = Array.from({length: 9}, (_, i) => i).find(dealer => seatPosition({...t, dealer}) === heroPosition)!
  for (const {position, ...p} of villains) {
    const seat = t.players.findIndex((_, i) => seatPosition(t, i + 1) === position)
    assert.ok(seat >= 0)
    t.players[seat] = {...t.players[seat], active: true, ...p}
  }
  return t
}
const regular = {position: 'BB', style: 'Regular' as const, preflop: 'called' as const, action: 'bet' as const}
function run(t: TableState) {
  let seed = 0x12345678
  return analyze(t, 8000, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32))
}
test('native preflop references: premium open, position, 3-bet, weak ace, set mining and 4-bet', () => {
  const blinds = [{position: 'SB'}, {position: 'BB'}]
  const aa = run(spot('AsAh', '', 'UTG', 3, 2, blinds))
  assert.equal(aa.action, 'Raise'); assert.equal(aa.amount, 5)
  assert.equal(run(spot('7d2c', '', 'UTG', 3, 2, blinds)).action, 'Fold')
  assert.equal(run(spot('KcTd', '', 'UTG', 3, 2, blinds)).action, 'Fold')
  assert.equal(run(spot('KcTd', '', 'BTN', 3, 2, blinds)).action, 'Raise')
  const kk = run(spot('KsKh', '', 'BTN', 9, 6, [{...regular, position: 'CO', preflop: 'raised'}]))
  assert.equal(kk.action, 'Raise'); assert.equal(kk.amount, 18)
  assert.equal(run(spot('As7d', '', 'HJ', 9, 6, [{position: 'UTG', style: 'Tight', preflop: 'raised'}])).action, 'Fold')
  assert.equal(run(spot('4s4h', '', 'CO', 9, 6, [{...regular, position: 'UTG', preflop: 'raised'}], {stack: 300})).action, 'Call')
  assert.equal(run(spot('8c3d', '', 'BB', 5, 0, [{position: 'BTN', style: 'Recreational', preflop: 'limped'}], {committed: 2})).action, 'Check')
  assert.equal(run(spot('AdAc', '', 'CO', 27, 14, [{...regular, position: 'BTN', preflop: 'threeBet'}], {committed: 6, stack: 194})).action, 'Raise')
})
test('native postflop references: value, river aggression, draw call, multiway check and continuation bet', () => {
  const value = run(spot('AhKh', 'Qh7h2h', 'BTN', 12, 0, [{...regular, style: 'Recreational', action: 'checked'}]))
  assert.equal(value.action, 'Bet'); assert.ok(value.amount > 6)
  assert.equal(run(spot('AhKh', 'Qh7h2h9c3s', 'BTN', 60, 20, [{...regular,range:'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,KQs'}], {stack: 300})).action, 'Raise')
  assert.equal(run(spot('6c5c', 'AsKd9h2sJd', 'BTN', 80, 60, [{...regular, style: 'Tight',range:'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,KQs'}])).action, 'Fold')
  const draw = run(spot('Jh9h', 'Ah7h2c', 'BTN', 16, 4, [regular]))
  assert.equal(draw.action, 'Call'); assert.equal(draw.required, 0.2)
  assert.equal(draw.callEV, draw.equity * 20 - 4)
  assert.equal(run(spot('8d7d', 'KsQc3h', 'BTN', 18, 0, [{...regular, position: 'SB', action: 'checked'}, {...regular, style: 'Recreational', action: 'checked'}])).action, 'Check')
  const cbet = run(spot('AcQd', 'Ks7d2c', 'BTN', 13, 0, [{...regular, action: 'checked'}], {aggressor: true}))
  assert.equal(cbet.action, 'Bet'); assert.ok(Math.abs(cbet.amount / 13 - 0.33) < 0.1)
})
test('native short-stack references: value shove and capped all-in call', () => {
  const shove = run(spot('QsQd', 'Qh8c3d', 'BTN', 40, 15, [regular], {stack: 30}))
  assert.equal(shove.action, 'All-in'); assert.equal(shove.amount, 30)
  const call = run(spot('AhAd', 'Kc8c3d', 'BTN', 200, 150, [regular], {stack: 50}))
  assert.equal(call.action, 'All-in'); assert.equal(call.amount, 50); assert.equal(call.required, 1/3)
})
test('native draw analysis: nine flush outs and fifteen combined flush/straight outs', () => {
  assert.equal(drawInfo(['Jh','9h'].map(encode), ['Ah','7h','2c'].map(encode)).outs, 9)
  const combo = drawInfo(['8s','7s'].map(encode), ['9s','6d','2s'].map(encode))
  assert.equal(combo.flush, true); assert.equal(combo.open, true); assert.equal(combo.outs, 15)
})
test('range card conversion, blockers, native 1326 combo weights and aggression ordering', () => {
  const t = spot('AsAh', '', 'BTN', 3, 2, [{position: 'BB'}])
  const hero = t.hero.map(c => encode(c!))
  const any = opponentRange({...newPlayer(1), style: 'Unknown'}, 2, t, hero, [])
  assert.equal(any.length, 1225)
  assert.ok(any.every(c => !hero.includes(c.a) && !hero.includes(c.b) && c.a !== c.b && c.weight === 1))
  assert.equal(new Set(any.map(c => [c.a, c.b].sort((a,b) => a-b).join(':'))).size, 1225)
  const top = opponentRange({...newPlayer(1), style: 'Regular', preflop: 'threeBet'}, 2, t, [], [])
  assert.ok(Math.abs(top.reduce((n,c) => n+c.weight, 0) - 1326*0.06) < 1e-8)
  assert.ok(top.some(c => handClass(c.a,c.b) === 'AA'))
  const board = ['Kd','8c','3h','2s','Jd'].map(encode)
  const sizes = ['checked','bet','raised'].map(action => opponentRange({...regular, id:'p',name:'P',stack:200,active:true, action: action as Player['action']}, 2, t, hero, board).length)
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2])
})
test('an unacted heads-up button keeps all combinations; a folded SB does not make a three-seat table heads-up',()=>{
  const t=spot('AsAh','','BB',3,0,[{position:'BTN'}]);
  const hero=t.hero.map(c=>encode(c!));
  const p={...newPlayer(1),style:'Regular' as const,preflop:'unknown' as const};
  t.players=[p]; t.dealer=1;
  assert.equal(t.players.length,1); assert.equal(opponentRange(p,1,t,hero,[]).length,1225);
  t.players=[p,{...p,id:'folded-sb',active:false}]; t.dealer=1;
  assert.ok(opponentRange(p,1,t,hero,[]).length<1225);
})
