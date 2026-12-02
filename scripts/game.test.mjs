import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createGame } from '../netlify/server/game.ts'

const draft = (title, share = false) => ({ title, description: 'A wrapped delight', wrap: 'holly', charm: 'spark', image: '', share })
function fixture(options = {}) {
  const saved = []
  const game = createGame((id, result) => saved.push({ id, result }), { random: n => n - 1, ...options })
  function player(name, token = randomUUID()) {
    const messages = []
    const conn = game.connect({ send: raw => messages.push(JSON.parse(raw)), close() {} })
    return {
      token, name, ...conn,
      send: m => conn.receive(JSON.stringify(m)),
      last: () => messages.at(-1),
      room: () => messages.findLast(m => m.type === 'state')?.room,
    }
  }
  const enter = (peer, type, code) => peer.send({ type, code, token: peer.token, name: peer.name })
  return { player, enter, saved }
}

test('rejects bad entry and gifts and waits for another ready player', () => {
  const { player, enter } = fixture()
  const a = player('Mint')
  a.receive('[]')
  assert.equal(a.last().code, 'invalid')
  enter(a, 'join', 'NOPE')
  assert.equal(a.last().code, 'missing')
  enter(a, 'create')
  assert.match(a.room().code, /^[A-Z]{4}$/)
  assert.deepEqual(a.room().gifts, [])
  a.send({ type: 'wrap', gift: draft('   ') })
  assert.equal(a.last().code, 'gift')
  a.send({ type: 'wrap', gift: { ...draft('A gift'), image: 'javascript:alert(1)' } })
  assert.equal(a.last().code, 'gift')
  a.send({ type: 'wrap', gift: draft('Snow machine') })
  assert.equal(a.room().mine.title, 'Snow machine')
  a.send({ type: 'start' })
  assert.equal(a.last().code, 'ready')
})

test('unwrapping, three steals, locks, reactions and final awards are server-authoritative', () => {
  const { player, enter, saved } = fixture()
  const [a, b, c, d] = ['Mint', 'Cocoa', 'Bay', 'Merry'].map(n => player(n))
  enter(a, 'create')
  for (const p of [b, c, d]) enter(p, 'join', a.room().code)
  for (const p of [a, b, c, d]) p.send({ type: 'wrap', gift: draft(`${p.name}’s gift`, p === a) })
  b.send({ type: 'start' })
  assert.equal(b.last().code, 'host')
  a.send({ type: 'start' })
  const [hot, cool, third, last] = a.room().gifts.map(g => g.id)
  assert.ok(b.room().gifts.every(g => !g.contents))
  b.send({ type: 'unwrap', gift: hot })
  assert.match(b.last().text, /not your turn/i)
  a.send({ type: 'unwrap', gift: hot })
  b.send({ type: 'react', reaction: 'love' })
  assert.equal(a.room().cheers.at(-1).reaction, 'love')
  b.send({ type: 'steal', gift: hot })
  assert.equal(a.room().current, a.room().you)
  a.send({ type: 'steal', gift: hot })
  assert.match(a.last().text, /no immediate steal-back/i)
  a.send({ type: 'unwrap', gift: cool })
  c.send({ type: 'steal', gift: hot })
  b.send({ type: 'steal', gift: cool })
  a.send({ type: 'steal', gift: hot })
  const frozen = c.room().gifts.find(g => g.id === hot)
  assert.equal(frozen.steals, 3)
  assert.equal(frozen.holder, a.room().you)
  c.send({ type: 'steal', gift: hot })
  assert.match(c.last().text, /frozen/i)
  c.send({ type: 'unwrap', gift: third })
  d.send({ type: 'unwrap', gift: last })
  assert.equal(a.room().phase, 'finished')
  assert.equal(new Set(a.room().gifts.map(g => g.holder)).size, 4)
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].result, { steals: 4, freezes: 1, gifts: [{ title: 'Mint’s gift', charm: 'spark', steals: 3, uses: 1 }] })
  a.send({ type: 'reset' })
  assert.equal(a.room().phase, 'lobby')
  assert.equal(a.room().mine, undefined)
})

test('seat token preserves the wrapped gift and rejects a stranger', () => {
  const { player, enter } = fixture()
  const a = player('Mint')
  enter(a, 'create')
  a.send({ type: 'wrap', gift: draft('Teapot') })
  const { code, you } = a.room()
  a.disconnect()
  const interloper = player('Mint')
  enter(interloper, 'resume', code)
  assert.equal(interloper.last().code, 'missing')
  const fresh = player('Different name', a.token)
  enter(fresh, 'resume', code)
  assert.equal(fresh.room().you, you)
  assert.equal(fresh.room().mine.title, 'Teapot')
  assert.equal(fresh.room().players[0].name, 'Mint')
})

test('one human can start a table; the server elves make their own moves', async () => {
  const { player, enter } = fixture({ botMs: 5 })
  const a = player('Guest')
  enter(a, 'solo')
  assert.equal(a.room().players.filter(p => p.bot && p.ready).length, 4)
  a.send({ type: 'wrap', gift: draft('Snow socks') })
  a.send({ type: 'start' })
  a.send({ type: 'unwrap', gift: a.room().gifts[0].id })
  const until = Date.now() + 500
  while (!a.room().history.some(m => m.kind === 'steal') && Date.now() < until) await delay(5)
  const steal = a.room().history.find(m => m.kind === 'steal')
  assert.ok(steal)
  assert.ok(a.room().players.some(p => p.id === steal.player && p.bot))
  assert.equal(a.room().current, a.room().you)
})
