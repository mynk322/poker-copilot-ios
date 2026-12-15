import test from 'node:test'
import assert from 'node:assert/strict'
import fixtures from './audit-fixtures.json'
import { analyze, encode } from './engine'
import { drawInfo } from './native-model'
import { parseRange } from './ranges'
import type { TableState } from './types'

// Original 61-case inputs from the independent pro-player eval7 audit at 6b8b9cf.
// Explicit ranges were comparison inputs, not available to the original UI.
function spot(id: string, explicit=true) {
  const f=fixtures.find(x=>x.id===id)!
  const t=structuredClone(f.table) as TableState
  if(explicit) for(const p of t.players) if(p.active) p.range=f.vs.find(([seat])=>p.name===`${seat} opponent`)![1]
  if(['P21','P25'].includes(id)) {const p=t.players.find(x=>x.active)!;p.stack=0;p.committed=(t.committed||0)+t.toCall}
  return t
}
function run(id:string) { let seed=0x51432; return analyze(spot(id),10000,()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)) }
const references: Record<string,number> = {P03:42.72,P08:43.63,P09:39.96,P12:50.21,P15:39.91,P18:61.28,P21:52.79,P22:23,P25:69.31,P27:73.3,P29:37.98,F03:58.91,F05:46.2,F06:62.12,F10:49.14,T04:15.84,R02:52.38,R05:41.65,R06:13.89,R07:71.08,R08:18.4,R12:30.56,R13:13.89,R14:6.46}
for(const [id,equity] of Object.entries(references)) test(`${id} explicit weighted-range equity matches independent eval7 audit`,()=>{
  const a=run(id); assert.ok(Math.abs(a.equity-equity/100)<.035,`${id}: ${a.equity*100} vs ${equity}`)
})
test('P03/P08/P12 playable suited opens; P09/P15 suited BB defences; P18 SB value 3-bet',()=>{
  for(const id of ['P03','P08','P12','P18']) assert.equal(run(id).action,'Raise',id)
  for(const id of ['P09','P15']) assert.equal(run(id).action,'Call',id)
})
test('P21 short-jam call, P25 no raise into an all-in, P27 fractional floor',()=>{
  assert.equal(run('P21').action,'All-in'); assert.equal(run('P21').amount,19)
  assert.equal(run('P25').action,'Call'); assert.equal(run('P25').amount,20)
  assert.ok(run('P27').amount>=10.2)
})
test('P22/P29 require actual ranges for conflated action sequences; strong range yields a fold, never blind value raise',()=>{
  for(const id of ['P22','P29']) { assert.throws(()=>analyze(spot(id,false)),/Complex re-raise sequence/);assert.equal(run(id).action,'Fold',id) }
})
test('R02/R12 retain actual weighted bluffs so ace-high can bluff-catch at both prices',()=>{
  for(const id of ['R02','R12']) { assert.throws(()=>analyze(spot(id,false)),/River value\/bluff range needed/);assert.equal(run(id).action,'Call',id) }
})
test('R06/R13 same contestable price and EV after unmatched overbet refund',()=>{
  const a=run('R06'),b=run('R13');assert.equal(a.required,.25);assert.equal(a.required,b.required);assert.equal(a.callEV,b.callEV);assert.equal(a.action,'Fold');assert.equal(b.action,'Fold')
})
test('F05/F06 count 9/15 distinct draw completions, not uncertain overcard pair outs; no auto-raise of a naked draw',()=>{
  for(const [id,outs] of [['F05',9],['F06',15]] as const) {const t=spot(id);assert.equal(drawInfo(t.hero.map(c=>encode(c!)),t.board.filter(Boolean).map(c=>encode(c!))).outs,outs)}
  assert.equal(run('F05').action,'Call');assert.match(run('F06').reason,/candidate|Calling/)
})
test('F03 wet overpair controls pot, F10 multiway one pair sizes small, R07 river value does not charge nonexistent draws',()=>{
  assert.equal(run('F03').action,'Check'); const f=run('F10');assert.equal(f.action,'Bet');assert.ok(f.amount>=17 && f.amount<=25)
  const r=run('R07');assert.equal(r.action,'Bet');assert.ok(r.amount>=16 && r.amount<=26);assert.doesNotMatch(r.reason,/charge draws/)
})
test('weighted range parser supports audit notation, exact combos, intervals, dead-card-safe pairs and rejects malformed ranges',()=>{
  assert.equal(parseRange('QQ+').length,18);assert.equal(parseRange('A2s-A5s').length,16);assert.equal(parseRange('AKo').length,12)
  assert.equal(parseRange('AsKh:0.4')[0].weight,.4);assert.equal(parseRange('*').length,1326)
  for(const value of ['AsAs','KKs','AA:2','garbage','AA:','A5s-K7s']) assert.throws(()=>parseRange(value),value)
})
