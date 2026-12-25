import { money, seatPosition } from './types'
import type { Player, TableState } from './types'

export function inferredCommitment(table:TableState,p:Player,seat:number,current:number) {
  if(p.committed) return p.committed
  if(table.street===0) {
    if(['raised','threeBet','fourBet','squeeze','called'].includes(p.preflop || '')) return current
    if(p.preflop==='limped') return table.bigBlind
    const pos=seatPosition(table,seat)
    return pos==='BB' ? table.bigBlind : pos==='SB' || (pos==='BTN' && table.players.length===1) ? table.smallBlind : 0
  }
  return ['bet','raised','called'].includes(p.action || '') ? current : 0
}

export function normalizedTable(table: TableState): TableState {
  let committed = table.committed || 0
  let toCall = table.toCall
  let pot = table.pot
  const entered = table.players.some(p => p.active && (p.committed || 0)>0)
  if (table.street === 0) {
    const pos = seatPosition(table)
    if (!committed) committed = pos === 'BB' ? table.bigBlind : pos === 'SB' || (pos === 'BTN' && table.players.length === 1) ? table.smallBlind : 0
    const funded=table.players.some(p=>p.active && p.stack!==0)
    if (pos!=='BB' && (!entered || funded)) toCall = Math.max(toCall, table.bigBlind - committed)
  }
  const top = Math.max(0, ...table.players.filter(p => p.active).map(p => p.committed || 0))
  toCall = Math.max(toCall, top - committed)
  pot = Math.max(pot, committed + table.players.reduce((sum,p,i)=>sum+(p.committed || (table.street===0 && p.stack!==0 && ['unknown','limped'].includes(p.preflop || 'unknown') ? inferredCommitment(table,p,i+1,committed+toCall) : 0)),0))
  return {...table, committed, toCall, pot}
}
export function updateQuickAmounts(table: TableState, amounts: Pick<TableState, 'pot' | 'toCall' | 'stack' | 'bettingConfirmed'>): TableState {
  const raiseTo = (table.committed ?? 0) + amounts.toCall
  const players = amounts.toCall < table.toCall ? table.players.map(p =>
    p.active && (p.committed ?? 0) > raiseTo ? { ...p, committed: raiseTo } : p
  ) : table.players
  return normalizedTable({ ...table, ...amounts, players, example: false })
}
/** Explains a pot that was raised to the legal minimum, so the change is never silent. */
export function potClampNote(entered: number, table: TableState) {
  return table.pot > entered + 1e-9
    ? `Pot raised from ${money(table, entered)} to ${money(table, table.pot)}, the smallest pot that holds the bets already in.`
    : undefined
}
export function complexReraisers(table: TableState) {
  const opponents = table.players.filter(p => p.active)
  const multipleThreeBets = opponents.filter(p => p.preflop === 'threeBet').length > 1
  const largePreflopRaise = table.street === 0 && (table.committed || 0) + table.toCall >= 20 * table.bigBlind
  return opponents.filter(p => p.preflop === 'fourBet' || p.preflop === 'squeeze' ||
    (p.preflop === 'threeBet' && (multipleThreeBets || (largePreflopRaise && p.stack > 0))))
}
export function repositionTable(table: TableState, dealer: number, players = table.players): TableState {
  if (dealer === table.dealer && players.length === table.players.length) return {...table, players}
  const next = {...table, dealer, players, bettingConfirmed: false}
  if (table.street !== 0) return next
  const blind = (t: TableState, seat = 0) => seatPosition(t,seat) === 'BB' ? t.bigBlind : seatPosition(t,seat) === 'SB' || (seatPosition(t,seat) === 'BTN' && t.players.length === 1) ? t.smallBlind : 0
  const repost = (posted: number, behind: number, target: number) => {
    const total = posted + behind
    const committed = Math.min(target,total)
    return {committed,stack:total-committed}
  }
  // Repost entered blinds from the same chips; voluntary contributions stay entered.
  next.players = players.map((p,i) => {
    const oldSeat = table.players.findIndex(previous => previous.id === p.id) + 1
    return oldSeat > 0 && (p.preflop || 'unknown') === 'unknown' && p.committed && p.committed === blind(table,oldSeat)
      ? {...p, ...repost(p.committed,p.stack,blind(next,i+1))} : p
  })
  if ((table.committed || 0) === blind(table)) {
    const moved = repost(table.committed || 0,table.stack,blind(next))
    const current = (table.committed || 0) + table.toCall
    next.committed = moved.committed
    next.stack = moved.stack
    next.toCall = current > table.bigBlind ? Math.max(0,current-moved.committed) : 0
  }
  const before = normalizedTable({...table,pot:0}).pot
  const after = normalizedTable({...next,pot:0}).pot
  next.pot = Math.max(0,table.pot+after-before)
  // Derive opponent call amounts on Save, after all draft action/fold edits.
  return next
}
export function chipStep(bb: number) {
  return [1, 0.5, 0.25, 0.1, 0.05, 0.01].find(step => step <= bb / 2 + 1e-9 && Math.abs(bb / step - Math.round(bb / step)) < 1e-6) ?? bb / 2
}
export function callPrice(table: TableState) {
  const call = Math.min(table.toCall, table.stack)
  const pot = table.pot - Math.max(0, Math.min(table.toCall - call, table.pot - call))
  return {call, pot, required: call > 0 ? call / (pot + call) : 0}
}
export function bettingLimits(table: TableState) {
  const committed = table.committed || 0
  const current = committed + table.toCall
  const opponents = table.players.flatMap((p, i) => p.active ? [{p, in: inferredCommitment(table,p,i+1,current)}] : [])
  const gap=1e-6*Math.max(1,table.bigBlind)
  const blind = table.street === 0 ? [table.bigBlind] : []
  const isRaise = (p:Player) => table.street === 0 ? ['raised','threeBet','fourBet','squeeze'].includes(p.preflop || '') : ['bet','raised'].includes(p.action || '')
  const isCall = (p:Player) => table.street===0 ? ['called','limped'].includes(p.preflop || '') : p.action==='called'
  const enteredRaise = Math.max(0,...opponents.filter(o=>isRaise(o.p) && o.p.stack!==0).map(o=>o.p.committed || 0))
  const shortCall = (o:typeof opponents[number]) => o.p.stack===0 && isCall(o.p) && o.in<enteredRaise-gap
  const levels = [...new Set([0,...blind,committed,current,...opponents.filter(o=>!shortCall(o)).map(o=>o.in)])].filter(x=>x<=current).sort((a,b)=>a-b)
  let lastRaise = Math.max(0,...levels.slice(1).map((x,i)=>x-levels[i]))
  const raisedTo = Math.max(0,...opponents.filter(o=>isRaise(o.p) && o.p.stack!==0 && ((o.p.committed || 0)>0 || opponents.length===1) && o.in<=current+gap && o.in>committed+gap).map(o=>o.in))
  if (raisedTo>committed+gap) {
    const below = [...opponents.filter(o=>o.p.stack!==0).map(o=>o.in),committed,...blind].filter(x=>x<raisedTo-gap)
    const later = [...new Set([raisedTo,current,...opponents.filter(o=>!isCall(o.p)).map(o=>o.in)])].filter(x=>x>=raisedTo-gap && x<=current+gap).sort((a,b)=>a-b)
    const laterRaise = Math.max(0,...later.slice(1).map((x,i)=>x-later[i]))
    lastRaise = Math.max(laterRaise,Math.min(lastRaise,raisedTo-Math.max(0,...below)))
  }
  const all = committed + table.stack
  const minimum = Math.min(Math.max(current + Math.max(table.bigBlind,lastRaise), table.minRaise), all)
  const deepest = Math.max(0, ...opponents.map(o => o.in + o.p.stack))
  const maximum = Math.min(all, Math.max(deepest,minimum))
  const canRaise = table.stack > table.toCall+gap && deepest > current+gap && maximum >= minimum
  const effectiveStack=Math.max(0,Math.min(table.stack,deepest-committed))
  return {current, all, minimum, maximum, canRaise, effectiveStack,deepest}
}
