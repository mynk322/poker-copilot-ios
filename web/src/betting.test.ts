import test from 'node:test'
import assert from 'node:assert/strict'
import { bettingLimits, callPrice, chipStep, normalizedTable, repositionTable } from './betting'
import { decision } from './native-model'
import { analyze, encode } from './engine'
import { exampleTable, freshHand, moveStreet, position, seatPosition, tableError } from './types'
import { validTable } from './storage'

const t = () => { const x = exampleTable(); x.players = x.players.slice(0,1); x.dealer = 0; x.minRaise=0; return x }
const decide = (x: ReturnType<typeof t>, equity = 1) => decision(x, equity, x.hero.map(c => encode(c!)), x.board.filter(Boolean).map(c => encode(c!)))
test('new hands and photo drafts discard prior hand ranges without changing player profiles',()=>{
  const x=t(); x.players[0].range='AsKs'; x.players[0].preflop='fourBet';
  const next=freshHand(x); next.hero=['As','Kh'];
  assert.equal(next.players[0].range,undefined); assert.equal(next.players[0].preflop,'unknown');
  assert.equal(next.players[0].style,x.players[0].style); assert.equal(next.bettingConfirmed,false);
  assert.doesNotThrow(()=>analyze(next,25)); assert.equal(x.players[0].range,'AsKs');
})
test('P21 short jam uses showdown price, not the 25%-stack continuation cap', () => {
  const x=t(); x.street=0; x.hero=['Ah','Kh']; x.board=Array(5).fill(null); x.pot=30; x.toCall=19; x.stack=19; x.committed=5; x.players[0].preflop='threeBet'; x.players[0].stack=0; x.players[0].committed=24
  assert.equal(decide(x,.5279).action,'All-in'); assert.equal(decide(x,.5279).amount,19)
})
test('P25 never raises an all-in opponent; checks when no bet is owed', () => {
  const x=t(); x.toCall=20; x.pot=60; x.players[0].stack=0; x.players[0].committed=20
  assert.equal(decide(x).action,'Call'); assert.equal(decide(x).amount,20)
  x.toCall=0; x.players[0].committed=0; assert.equal(decide(x).action,'Check')
})
test('opponent stacks cap bets and raises; explicit commitments imply the call', () => {
  const x=t(); x.toCall=20; x.pot=60; x.stack=500; x.players[0].committed=20; x.players[0].stack=30
  assert.equal(decide(x).amount,50)
  x.toCall=0; x.players[0].committed=0; x.players[0].stack=10; x.pot=100
  assert.equal(decide(x).action,'Bet'); assert.equal(decide(x).amount,10)
  x.players[0].committed=40; assert.equal(normalizedTable(x).toCall,40)
})
test('R06/R13 remove the uncalled overbet from both pot odds and call EV', () => {
  const x=t(); x.pot=140; x.toCall=100; x.stack=20
  assert.deepEqual(callPrice(x),{call:20,pot:60,required:.25})
  assert.equal(callPrice({...x,pot:60,toCall:20}).required,.25)
  assert.equal(decide(x,.1389).action,'Fold')
  assert.ok(callPrice(normalizedTable({...x,street:0,pot:1.5,toCall:2,stack:.4})).required<=.5+1e-9)
})
test('P27 minimum floors round up and odd/small blinds use legal denominations', () => {
  const x=t(); x.street=0; x.board=Array(5).fill(null); x.hero=['As','Ad']; x.pot=8.1; x.toCall=5.1; x.minRaise=10.2
  assert.ok(decide(x).amount+(normalizedTable(x).committed || 0)>=10.2)
  for(const bb of [7,2.25,1.5,.5,.25,.1,.02]) {
    x.street=1; x.board=['Ah','Ac','7s',null,null]; x.toCall=0; x.bigBlind=bb; x.minRaise=bb; x.pot=.2; x.stack=700; x.players[0].stack=700
    const a=decide(x); assert.ok(a.amount+1e-8>=bb); assert.ok(Math.abs(a.amount/chipStep(bb)-Math.round(a.amount/chipStep(bb)))<1e-6)
  }
})
test('minimum raise uses the previous distinct commitment level', () => {
  const x=t(); x.players=[{...x.players[0],committed:10},{...x.players[0],id:'b',committed:30}]; x.toCall=30
  assert.equal(bettingLimits(normalizedTable(x)).minimum,50)
})
test('native final: a short all-in call does not split an opening raise or bet',()=>{
  const x=t(); x.street=0; x.committed=0; x.toCall=6;
  x.players=[{...x.players[0],preflop:'raised',committed:6,stack:3},{...x.players[0],id:'blind',preflop:'unknown',committed:1,stack:0},{...x.players[0],id:'caller',preflop:'called',committed:5,stack:0}];
  assert.equal(bettingLimits(normalizedTable(x)).minimum,10);
  x.street=1; x.toCall=10;
  x.players=[{...x.players[0],action:'bet',committed:10,stack:200},{...x.players[0],id:'caller',action:'called',committed:4,stack:0}];
  assert.equal(bettingLimits(normalizedTable(x)).minimum,20);
})
test('native final: a funded raise over hero uses its actual increment, entered or inferred heads-up',()=>{
  const x=t(); x.committed=20; x.toCall=10; x.players[0]={...x.players[0],action:'raised',committed:30,stack:10};
  assert.equal(bettingLimits(normalizedTable(x)).minimum,40);
  assert.equal(bettingLimits(normalizedTable(x)).maximum,40);
  x.players[0].committed=0;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,40);
})
test('a later short shove does not hide the known funded re-raise increment',()=>{
  const x=t(); x.committed=20; x.toCall=12;
  x.players=[{...x.players[0],action:'called',committed:10,stack:0},{...x.players[0],id:'funded',action:'raised',committed:30,stack:15},{...x.players[0],id:'short',action:'raised',committed:32,stack:0}];
  assert.equal(bettingLimits(normalizedTable(x)).minimum,42);
  assert.equal(bettingLimits(normalizedTable(x)).maximum,45);
  // Several subsequent all-ins use their individual increments, not the sum.
  x.players[1].stack=70; x.players[2].committed=40;
  x.players.push({...x.players[2],id:'last',committed:50}); x.toCall=30;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,60);
})
test('entered all-in levels remain distinct while explicit short callers never split raises',()=>{
  // Hero bets H, a funded player raises by R, then a shove and a short call.
  // The caller can pay any partial amount, but must never change the legal floor.
  for (const street of [0,1]) for (const label of ['raised','none',undefined] as const)
  for (const h of [2,10,20]) for (const r of [h,2*h]) for (const shove of [1,r-1,r,2*r]) {
    const raised=h+r, current=raised+shove;
    for (const called of [1,raised,raised+Math.floor(shove/2),current-1]) {
      const x=t(); x.street=street; x.committed=h; x.toCall=current-h; x.stack=1000;
      x.players=[{...x.players[0],action:'raised',preflop:'raised',committed:raised,stack:1000},{...x.players[0],id:'shove',action:label,preflop:label==='raised'?'raised':'unknown',committed:current,stack:0},{...x.players[0],id:'caller',action:'called',preflop:'called',committed:called,stack:0}];
      const expected=current+Math.max(r,shove);
      assert.equal(bettingLimits(normalizedTable(x)).minimum,expected,JSON.stringify({street,label,h,r,shove,called}));
      x.players.push({...x.players[1],id:'second-shove',committed:current+r}); x.toCall+=r;
      assert.equal(bettingLimits(normalizedTable(x)).minimum,expected+r,JSON.stringify({street,label,h,r,shove,called,second:true}));
    }
  }
})
test('native final: short raises and callers retain the preceding full raise level',()=>{
  const x=t(); x.committed=10; x.toCall=20;
  x.players=[{...x.players[0],action:'raised',committed:14,stack:0},{...x.players[0],id:'raiser',action:'raised',committed:30}];
  assert.equal(bettingLimits(normalizedTable(x)).minimum,46);
  x.toCall=4; x.players[1]={...x.players[1],action:'called',committed:14};
  assert.equal(bettingLimits(normalizedTable(x)).minimum,24);
})
test('native final: unentered multiway raises do not erase full-call levels before a short shove',()=>{
  const x=t(); x.committed=10; x.toCall=22;
  x.players=[{...x.players[0],action:'raised',committed:0},{...x.players[0],id:'caller',action:'called',committed:30},{...x.players[0],id:'shove',action:'raised',committed:32,stack:0}];
  assert.equal(bettingLimits(normalizedTable(x)).minimum,52);
  x.toCall=24; x.players[1].stack=0; x.players[2].committed=34;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,54);
})
test('native final: cent rounding does not hide a funded raise at the current level',()=>{
  const x=t(); x.bigBlind=.1; x.committed=.2; x.toCall=.1;
  x.players=[{...x.players[0],action:'raised',committed:.3},{...x.players[0],id:'caller',action:'called',committed:.3}];
  assert.ok(Math.abs(bettingLimits(normalizedTable(x)).minimum-.4)<1e-9);
})
test('native final: unentered all-in limps do not invent a full blind in the pot',()=>{
  const x=t(); x.street=0; x.dealer=2; x.committed=1; x.toCall=1; x.pot=3.5;
  x.players=[{...x.players[0],id:'bb',preflop:'unknown',committed:2,stack:100},{...x.players[0],id:'button',preflop:'limped',committed:0,stack:0}];
  assert.equal(normalizedTable(x).pot,3.5);
})
test('native final: a value hand calls an all-in without a raise-for-value explanation',()=>{
  const x=t(); x.hero=['As','Td']; x.street=2; x.board=['Kh','8c','Qd','Js',null]; x.pot=32; x.toCall=11;
  x.players[0]={...x.players[0],action:'bet',committed:11,stack:0};
  const result=decide(x,.9);
  assert.equal(result.action,'Call'); assert.doesNotMatch(result.reason,/raise for value/);
  assert.match(result.reason,/betting closed/);
})
test('preflop re-raises measure the opening increase from the big blind, not zero',()=>{
  const x=t(); x.street=0; x.board=Array(5).fill(null); x.committed=6; x.toCall=4;
  x.minRaise=14; x.players[0].committed=10;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,14);
  x.street=1; assert.equal(bettingLimits(normalizedTable(x)).minimum,16);
})
test('only BB checks preflop; HU button posts SB and is last postflop', () => {
  const x=t(); x.street=0; x.board=Array(5).fill(null); x.toCall=0; x.committed=0
  assert.equal(seatPosition(x),'BTN'); assert.equal(position(x),'BTN / SB'); assert.equal(normalizedTable(x).toCall,1); assert.equal(normalizedTable(x).committed,1)
  x.dealer=1; assert.equal(seatPosition(x),'BB'); assert.equal(normalizedTable(x).toCall,0)
})
test('rotating the dealer or changing seat count moves inferred blinds but preserves entered raises',()=>{
  let x=t(); x.street=0; x.toCall=0; x.committed=0; x.dealer=1;
  x=normalizedTable(x); assert.equal(x.committed,2);
  const sb=normalizedTable(repositionTable(x,0)); assert.equal(sb.committed,1); assert.equal(sb.toCall,1);
  assert.equal(normalizedTable(repositionTable(sb,1)).toCall,0);
  const raised={...x, committed:6,toCall:4};
  assert.equal(repositionTable(raised,0).committed,6); assert.equal(repositionTable(raised,0).toCall,4);
  assert.equal(repositionTable(x,0).board,x.board);
  assert.equal(normalizedTable(repositionTable(sb,0,[...sb.players,{...sb.players[0],id:'extra'}])).committed,0);
})
test('dealer swaps move both explicitly posted blinds without inventing a second big blind',()=>{
  const x=t(); x.street=0; x.pot=0; x.toCall=0; x.committed=0;
  x.players[0].committed=2; x.players[0].preflop='unknown';
  const posted=normalizedTable(x); assert.equal(posted.pot,3);
  const swapped=normalizedTable(repositionTable(posted,1));
  assert.equal(swapped.committed,2); assert.equal(swapped.players[0].committed,1);
  assert.equal(swapped.toCall,0); assert.equal(swapped.pot,3);
  posted.players[0].preflop='called';
  assert.equal(normalizedTable(repositionTable(posted,1)).pot,4);
})
test('reposting all-in blinds conserves posted plus remaining chips and removes refunded pot chips',()=>{
  const x=t(); x.street=0; x.pot=0; x.toCall=0; x.committed=0; x.dealer=1;
  x.players[0].committed=1; x.players[0].stack=0; x.players[0].preflop='unknown';
  const posted=normalizedTable(x); const moved=repositionTable(posted,0);
  assert.equal(moved.players[0].committed,1); assert.equal(moved.players[0].stack,0);
  assert.equal(moved.pot,2); assert.equal(moved.toCall,0);
  assert.equal(moved.stack+(moved.committed || 0),posted.stack+(posted.committed || 0));
  const hero=repositionTable({...posted,dealer:0,committed:1,stack:0,players:[{...posted.players[0],committed:2,stack:200}]},1);
  assert.equal(hero.committed,1); assert.equal(hero.stack,0); assert.equal(hero.pot,2);
  assert.equal(hero.players[0].stack+(hero.players[0].committed || 0),202);
})
test('X01 street changes reset betting but never discard later review cards', () => {
  const x=t(); x.street=3; x.board=['Qh','8c','2s','7d','Jd']; x.toCall=8; x.committed=4; x.players[0].action='bet'; x.players[0].committed=12
  const flop=moveStreet(x,1); assert.equal(flop.toCall,0); assert.equal(flop.committed,0); assert.equal(flop.players[0].committed,0); assert.equal(flop.players[0].action,'none')
  assert.deepEqual(moveStreet(flop,3).board,x.board); assert.equal(validTable(flop),true)
  assert.equal(moveStreet(x,3),x); assert.equal(moveStreet(x,3).toCall,8)
  assert.equal(flop.bettingConfirmed,false)
})
test('folded blind chips stay in the pot when positions change',()=>{
  const x=t(); x.street=0; x.dealer=0; x.toCall=0; x.committed=0; x.pot=50;
  x.players=[{...x.players[0],id:'folded',active:false,preflop:'unknown',committed:0},{...x.players[0],id:'live',preflop:'unknown',committed:0}];
  assert.equal(normalizedTable({...x,pot:0}).pot,3);
  const moved=repositionTable(x,2);
  assert.equal(moved.pot,50); assert.equal(normalizedTable(moved).pot,50);
})
test('position edits do not copy an opponent bet into the call field before a later fold',()=>{
  const x=t(); x.street=0; x.dealer=0; x.toCall=0; x.committed=0; x.pot=50;
  x.players=[{...x.players[0],id:'raiser',preflop:'raised',committed:50},{...x.players[0],id:'live',preflop:'unknown',committed:0}];
  const moved=repositionTable(x,2);
  moved.players=moved.players.map((p,i)=>i===0 ? {...p,active:false} : p);
  assert.equal(normalizedTable(moved).toCall,1);
  assert.ok(normalizedTable(moved).pot>=51);
})
test('native latest: funded opponents preserve the full BB after a short post; only all-ins do not',()=>{
  const x=t();x.street=0;x.board=Array(5).fill(null);x.pot=0;x.toCall=0;x.committed=0;
  x.players=[{...x.players[0],committed:0,stack:200},{...x.players[0],id:'bb',committed:.4,stack:0}];
  assert.equal(normalizedTable(x).toCall,2);assert.equal(normalizedTable(x).pot,1.4);
  x.players=[{...x.players[0],committed:.4,stack:0}];
  assert.equal(normalizedTable(x).toCall,0);assert.equal(normalizedTable(x).pot,1.4);
  x.players[0].committed=0;x.players[0].stack=200;
  assert.equal(normalizedTable(x).pot,3);assert.equal(normalizedTable(x).toCall,1)
})
test('native latest: an unentered bettor who was raised does not inflate the entered pot',()=>{
  const x=t();x.pot=45;x.toCall=30;x.players=[{...x.players[0],action:'bet',committed:0},{...x.players[0],id:'raiser',action:'raised',committed:30}];
  assert.equal(normalizedTable(x).pot,45)
})
test('native latest: a short opponent does not lower the legal full raise; uncalled chips are disclosed',()=>{
  const x=t();x.pot=60;x.toCall=40;x.players[0].committed=40;x.players[0].stack=10;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,80);
  assert.equal(decide(x).amount,80);assert.match(decide(x).reason,/all-in.*uncalled/)
  x.committed=20;x.toCall=20;x.minRaise=80;
  assert.equal(bettingLimits(normalizedTable(x)).minimum,80)
})
test('native latest: negligible all-in residue cannot reopen raising, and set-mining uses effective stacks',()=>{
  const x=t();x.toCall=20;x.players[0].committed=20;x.players[0].stack=1e-7;
  assert.equal(bettingLimits(normalizedTable(x)).canRaise,false);
  x.street=0;x.board=Array(5).fill(null);x.hero=['2s','2h'];x.stack=200;x.pot=100;x.toCall=10;x.committed=1;
  x.players[0]={...x.players[0],preflop:'threeBet',committed:11,stack:1};
  assert.equal(bettingLimits(normalizedTable(x)).effectiveStack,11);assert.equal(decide(x,.2).action,'Fold')
})
test('ten seats retain unique positions and remain restorable',()=>{
  const x=t();x.players=Array.from({length:9},(_,i)=>({...x.players[0],id:String(i)}));
  assert.equal(new Set(Array.from({length:10},(_,i)=>seatPosition(x,i))).size,10);
  assert.equal(validTable(x),true)
})
test('paired/trip flops cannot crash and completed all-in hands stay saveable', () => {
  const x=t(); x.toCall=0
  for(const board of [['8s','8d','3c',null,null],['8s','8d','8c',null,null]]) { x.board=board; x.hero=['Ah','Kd']; assert.doesNotThrow(()=>analyze(x,50)) }
  x.stack=0; assert.equal(tableError(x),''); assert.equal(validTable(x),true); assert.throws(()=>analyze(x),/already all-in/)
})
