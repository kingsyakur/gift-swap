import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const base = new URL(process.env.TEST_URL ?? 'http://localhost:8890')
const endpoint = new URL('/api/room', base)
endpoint.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
const sockets = []
let state

function client(monitor = false) {
  const socket = new WebSocket(endpoint)
  sockets.push(socket)
  const inbox = []
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data)
    inbox.push(event)
    if (monitor && event.type === 'state') state = event.room
  })
  const open = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WebSocket upgrade timed out')), 7500)
    socket.addEventListener('open', () => { clearTimeout(timeout); resolve() }, { once: true })
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('WebSocket upgrade failed')) }, { once: true })
  })
  return { socket, inbox, open, send: message => socket.send(JSON.stringify(message)) }
}

async function waitFor(check, label, ms = 9000) {
  const end = Date.now() + ms
  do {
    const result = check()
    if (result) return result
    await delay(35)
  } while (Date.now() < end)
  throw new Error(`Timed out waiting for ${label}`)
}

async function wall() {
  const response = await fetch(new URL('/api/wall', base))
  assert.ok(response.ok, `wall returned HTTP ${response.status}`)
  return response.json()
}

const gift = (title, share = false) => ({ title, share, description: 'A smoke-test parcel', wrap: 'berry', charm: 'heart', image: '' })
const label = randomUUID().slice(0, 8)
const guestSeat = { name: 'Guest smoke', token: randomUUID() }
console.log(`Fixture gift title: Market Bell ${label}`)

try {
  const before = await wall()
  const host = client(true)
  let guest = client()
  await Promise.all([host.open, guest.open])
  host.send({ type: 'solo', name: 'Host smoke', token: randomUUID() })
  const party = await waitFor(() => state, 'solo lobby')
  assert.match(party.code, /^[A-Z]{4}$/)
  assert.equal(party.players.filter(p => p.bot && p.ready).length, 4)
  guest.send({ type: 'join', code: party.code, ...guestSeat })
  const joined = await waitFor(() => guest.inbox.find(m => m.type === 'state')?.room, 'second client')
  assert.equal(joined.players.length, 6)
  host.send({ type: 'wrap', gift: gift(`Market Bell ${label}`, true) })
  guest.send({ type: 'wrap', gift: gift(`Secret Parcel ${label}`) })
  await waitFor(() => state.players.every(p => p.ready), 'wrapped gifts')
  guest.socket.close()
  await waitFor(() => !state.players.find(p => p.id === joined.you).online, 'disconnect')
  guest = client()
  await guest.open
  guest.send({ type: 'resume', code: party.code, token: guestSeat.token })
  const rejoined = await waitFor(() => guest.inbox.find(m => m.type === 'state')?.room, 'resumed seat')
  assert.equal(rejoined.you, joined.you)
  assert.equal(rejoined.mine.title, `Secret Parcel ${label}`)
  console.log('✓ Two clients joined by code, four elves brought server-side gifts, and reconnect restored the same seat and wrapped gift')

  host.send({ type: 'start' })
  const started = await waitFor(() => state.phase === 'playing' && state, 'shuffled opening turn')
  assert.equal(new Set(started.order).size, 6)
  assert.ok(started.gifts.every(g => !g.contents))
  guest.send({ type: 'react', reaction: 'cheer' })
  await waitFor(() => state.cheers.some(c => c.reaction === 'cheer'), 'live reaction')
  console.log('✓ The server shuffled the full table, hid all unopened gifts, and broadcast a guest reaction')

  const humans = new Map([[started.you, host], [joined.you, guest]])
  let sawBot = false
  let sawSteal = false
  let sawFreeze = false
  let count = 0
  while (state.phase === 'playing' && count++ < 30) {
    const view = state
    const actor = humans.get(view.current)
    const last = view.history.at(-1)?.id
    if (actor) {
      const stealable = view.gifts.filter(g => g.holder && g.steals < 3 && g.id !== view.locked).sort((a, b) => b.steals - a.steals)
      const target = stealable[0] ?? view.gifts.find(g => !g.holder)
      assert.ok(target)
      actor.send({ type: target.holder ? 'steal' : 'unwrap', gift: target.id })
    } else sawBot = true
    const after = await waitFor(() => state.history.at(-1)?.id !== last && state, 'next swap move')
    const moved = after.history.at(-1)
    if (moved.kind === 'steal') {
      sawSteal = true
      assert.equal(after.current, moved.from)
      assert.equal(after.locked, moved.gift)
    }
    if (moved.frozen) {
      sawFreeze = true
      assert.equal(after.gifts.find(g => g.id === moved.gift).steals, 3)
    }
  }
  assert.ok(sawBot && sawSteal && sawFreeze)
  assert.equal(state.phase, 'finished')
  assert.equal(new Set(state.gifts.map(g => g.holder)).size, 6)
  assert.ok(state.gifts.every(g => g.contents))
  console.log('✓ Completed a full swap: server elves played, a steal passed the turn to the displaced player, three steals froze a gift, and all six seats got a present')

  const stats = await (async () => {
    for (let i = 0; i < 20; i++) {
      const current = await wall()
      if (current.swaps > before.swaps && current.freezes > before.freezes) return current
      await delay(250)
    }
    throw new Error('The completed swap did not reach Netlify Blobs')
  })()
  assert.ok(stats.steals > before.steals)
  assert.ok(stats.gifts.some(g => g.title === `Market Bell ${label}`))
  assert.ok(!stats.gifts.some(g => g.title === `Secret Parcel ${label}`))
  console.log('✓ Netlify Blobs recorded the swap, steals, freezes, and opted-in gift without publishing the private gift')
} finally {
  for (const socket of sockets) socket.close()
}
