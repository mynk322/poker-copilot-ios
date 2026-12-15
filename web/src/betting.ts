import { seatPosition } from './types'
import type { Player, TableState } from './types'

export function normalizedTable(table: TableState): TableState {
  let committed = table.committed || 0
  let toCall = table.toCall
  let pot = table.pot
  if (table.street === 0) {
    const pos = seatPosition(table)
    if (!committed) committed = pos === 'BB' ? table.bigBlind : pos === 'SB' || (pos === 'BTN' && table.players.length === 1) ? table.smallBlind : 0
    toCall = Math.max(toCall, table.bigBlind - committed)
    pot = Math.max(pot, table.smallBlind + table.bigBlind)
  }
  const top = Math.max(0, ...table.players.filter(p => p.active).map(p => p.committed || 0))
  toCall = Math.max(toCall, top - committed)
  return {...table, committed, toCall, pot}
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
  const inferred = (p: Player, seat: number) => {
    if (p.committed) return p.committed
    if (table.street === 0) {
      if (['raised','threeBet','called'].includes(p.preflop || '')) return current
      if (p.preflop === 'limped') return table.bigBlind
      const pos = seatPosition(table, seat)
      return pos === 'BB' ? table.bigBlind : pos === 'SB' || (pos === 'BTN' && table.players.length === 1) ? table.smallBlind : 0
    }
    return ['bet','raised','called'].includes(p.action || '') ? current : 0
  }
  const opponents = table.players.flatMap((p, i) => p.active ? [{p, in: inferred(p, i + 1)}] : [])
  const below = Math.max(0, ...opponents.map(o => o.in).concat(committed).filter(x => x < current))
  const all = committed + table.stack
  const minimum = Math.min(Math.max(current + Math.max(table.bigBlind, current - below), committed + table.minRaise), all)
  const deepest = Math.max(0, ...opponents.map(o => o.in + o.p.stack))
  const maximum = Math.min(all, deepest)
  const canRaise = table.stack > table.toCall && deepest > current && maximum >= minimum
  return {current, all, minimum, maximum, canRaise}
}
