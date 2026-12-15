import test from 'node:test'
import assert from 'node:assert/strict'
import { validTable } from './storage'
import { exampleTable } from './types'

test('only safe runtime-validated tables can be restored', () => {
  const t = exampleTable(); assert.equal(validTable(t), true)
  for (const bad of [null, {}, { ...t, pot: -1 }, { ...t, stack: Infinity }, { ...t, currency: 'BAD' }, { ...t, street: 7 }, { ...t, dealer: 99 }, { ...t, hero: ['As', 'As'] }, { ...t, hero: ['JOKER', 'Qs'] }, { ...t, bigBlind: 0 }, { ...t, players: [] }, { ...t, players: [{ ...t.players[0], style: 'imaginary' }] }]) assert.equal(validTable(bad), false)
})
