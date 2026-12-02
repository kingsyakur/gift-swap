import { randomInt, randomUUID } from 'node:crypto'
import { charms, reactions, STEAL_LIMIT, TURN_MS, wraps } from '../../src/protocol.ts'
import type { Cheer, GameRecord, GiftDraft, Move, Room, ServerMessage } from '../../src/protocol.ts'
import { elfGifts, elves } from './elves.ts'

type Socket = { send: (data: string) => void; close: (code?: number, reason?: string) => void }
type Seat = { id: string; name: string; token?: string; peer?: Socket; bot: boolean; draft?: GiftDraft; reacted?: number }
type Parcel = { id: string; draft: GiftDraft; holder?: string; steals: number }
type Table = {
  id: string; code: string; host: string; solo: boolean; phase: Room['phase']; seats: Seat[];
  gifts: Parcel[]; order: string[]; current?: string; locked?: string; deadline?: number;
  history: Move[]; cheers: Cheer[]; sequence: number; turnTimer?: ReturnType<typeof setTimeout>; idleTimer?: ReturnType<typeof setTimeout>;
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const maxSeats = 8
const emit = (peer: Socket, data: ServerMessage) => peer.send(JSON.stringify(data))
const error = (peer: Socket, code: string, text: string) => emit(peer, { type: 'error', code, text })
const clean = (value: string) => value.trim().replace(/\s+/g, ' ')

function shuffle<T>(list: T[], random: (max: number) => number) {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function validateGift(value: unknown): GiftDraft | undefined {
  if (!value || typeof value !== 'object') return
  const gift = value as Record<string, unknown>
  const { title, description, wrap, charm, image, share } = gift
  if (typeof title !== 'string' || !clean(title) || title.length > 48 ||
      typeof description !== 'string' || description.length > 140 ||
      typeof image !== 'string' || image.length > 300 || typeof share !== 'boolean') return
  const paper = wraps.find(option => option.id === wrap)
  const icon = charms.find(option => option.id === charm)
  if (!paper || !icon) return
  if (image.trim()) {
    try {
      const url = new URL(image.trim())
      if (url.protocol !== 'https:' || url.username || url.password) return
    } catch { return }
  }
  return { title: clean(title), description: clean(description), wrap: paper.id, charm: icon.id, image: image.trim(), share }
}

export function createGame(save: (id: string, result: GameRecord) => void, options: { botMs?: number; random?: (n: number) => number } = {}) {
  const rooms = new Map<string, Table>()
  const random = options.random ?? randomInt
  const botMs = options.botMs ?? 1850

  function view(table: Table, you: Seat): Room {
    const { code, host, solo, phase, current, order, locked, deadline, history, cheers } = table
    return {
      code, host, solo, phase, current, order, locked, deadline, history, cheers, you: you.id, serverTime: Date.now(), mine: you.draft,
      players: table.seats.map(({ id, name, bot, peer, draft }) => ({ id, name, bot, online: bot || !!peer, ready: !!draft })),
      gifts: table.gifts.map(({ id, holder, draft, steals }) => {
        const { share: _share, ...contents } = draft
        return { id, holder, steals, wrap: draft.wrap, contents: holder ? contents : undefined }
      }),
    }
  }

  function publish(table: Table) {
    for (const seat of table.seats) if (seat.peer) emit(seat.peer, { type: 'state', room: view(table, seat) })
  }

  function rosterChanged(table: Table) {
    clearTimeout(table.idleTimer)
    if (!table.seats.some(seat => seat.id === table.host && seat.peer)) {
      table.host = table.seats.find(seat => seat.peer)?.id ?? table.host
    }
    if (!table.seats.some(seat => seat.peer)) {
      table.idleTimer = setTimeout(() => {
        clearTimeout(table.turnTimer)
        rooms.delete(table.code)
      }, 120_000).unref()
    }
  }

  const eligible = (table: Table, gift: Parcel) => !!gift.holder && gift.steals < STEAL_LIMIT && gift.id !== table.locked

  function record(table: Table): GameRecord {
    return {
      steals: table.gifts.reduce((total, gift) => total + gift.steals, 0),
      freezes: table.gifts.filter(gift => gift.steals >= STEAL_LIMIT).length,
      gifts: table.gifts.filter(gift => gift.draft.share).map(({ steals, draft: { title, charm } }) => ({ title, charm, steals, uses: 1 })),
    }
  }

  function finish(table: Table) {
    clearTimeout(table.turnTimer)
    table.phase = 'finished'
    table.current = table.locked = undefined
    table.deadline = undefined
    save(table.id, record(table))
    publish(table)
  }

  function advance(table: Table, current: string, locked?: string) {
    clearTimeout(table.turnTimer)
    table.current = current
    table.locked = locked
    const seat = table.seats.find(seat => seat.id === current)!
    const ms = seat.bot ? botMs : TURN_MS
    table.deadline = Date.now() + ms
    table.turnTimer = setTimeout(() => {
      const available = table.gifts.filter(gift => !gift.holder)
      const target = seat.bot ? table.gifts.filter(gift => eligible(table, gift)).sort((a, b) => b.steals - a.steals)[0] : undefined
      if (target) move(table, current, 'steal', target.id)
      else if (available.length) move(table, current, 'unwrap', available[random(available.length)].id)
    }, ms).unref()
    publish(table)
  }

  function move(table: Table, player: string, kind: Move['kind'], giftId: string) {
    if (table.phase !== 'playing' || table.current !== player) return 'It’s not your turn.'
    const gift = table.gifts.find(item => item.id === giftId)
    if (!gift) return 'That gift isn’t at this table.'
    const from = gift.holder
    if (kind === 'steal') {
      if (!from || from === player) return 'Choose an unwrapped gift held by someone else.'
      if (gift.steals >= STEAL_LIMIT) return 'That gift is frozen after three steals.'
      if (gift.id === table.locked) return 'No immediate steal-back! Pick a different gift.'
      gift.steals++
    } else if (from) return 'That gift has already been opened.'

    gift.holder = player
    table.history.push({ id: ++table.sequence, kind, player, gift: gift.id, from, frozen: gift.steals >= STEAL_LIMIT })
    if (table.history.length > 14) table.history.shift()
    if (kind === 'steal' && from) advance(table, from, gift.id)
    else {
      const next = table.order.find(id => !table.gifts.some(item => item.holder === id))
      if (next) advance(table, next)
      else finish(table)
    }
  }

  function addElves(table: Table, friend: string) {
    const gifts = shuffle(elfGifts, random)
    for (const [i, name] of elves.entries()) {
      const displayName = name.toLowerCase() === friend.toLowerCase() ? `Elf ${name}` : name
      table.seats.push({ id: randomUUID(), name: displayName, bot: true, draft: gifts[i] })
    }
  }

  function connect(peer: Socket) {
    let table: Table | undefined
    let seat: Seat | undefined
    let startWindow = 0
    let count = 0
    const handshake = setTimeout(() => { if (!seat) peer.close(1008, 'Choose a table') }, 16_000).unref()

    function receive(raw: unknown) {
      if (typeof raw !== 'string' || raw.length > 4500) return
      const now = Date.now()
      if (now - startWindow >= 1000) { count = 0; startWindow = now }
      if (++count > 24) return
      let msg: Record<string, unknown>
      try {
        const data = JSON.parse(raw)
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error()
        msg = data
      } catch { return error(peer, 'invalid', 'That message could not be read.') }
      const type = msg.type
      if (!table || !seat) {
        const { token, name, code } = msg
        if (type !== 'create' && type !== 'solo' && type !== 'join' && type !== 'resume') return error(peer, 'invalid', 'Join a table first.')
        if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return error(peer, 'invalid', 'Your seat could not be identified.')
        if (type === 'create' || type === 'solo') {
          if (rooms.size >= 140) return error(peer, 'full', 'All the tables are busy. Try again shortly.')
          let roomCode = ''
          do {
            roomCode = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
          } while (rooms.has(roomCode))
          table = { id: randomUUID(), code: roomCode, host: '', solo: type === 'solo', phase: 'lobby', seats: [], gifts: [], order: [], history: [], cheers: [], sequence: 0 }
        } else {
          table = typeof code === 'string' ? rooms.get(code.toUpperCase()) : undefined
          if (!table) return error(peer, 'missing', type === 'resume' ? 'That table closed or the server restarted. Start a fresh swap below.' : 'No table at that code. Double-check the invite.')
        }

        seat = table.seats.find(p => p.token === token)
        if (!seat) {
          if (type === 'resume') return error(peer, 'missing', 'That seat is no longer at the table.')
          if (table.phase !== 'lobby') return error(peer, 'started', 'This swap has already started. Ask the host for the next one.')
          if (table.seats.length >= maxSeats) return error(peer, 'full', 'This table is full (8 players).')
          if (typeof name !== 'string' || !clean(name) || name.length > 22) return error(peer, 'name', 'Enter a name of 1–22 characters.')
          const displayName = clean(name)
          if (table.seats.some(p => p.name.toLowerCase() === displayName.toLowerCase())) return error(peer, 'name', 'That name is taken at this table.')
          seat = { id: randomUUID(), name: displayName, token, bot: false }
          table.seats.push(seat)
          if (type === 'solo') addElves(table, displayName)
        }
        const already = seat.peer
        seat.peer = peer
        if (already && already !== peer) already.close(4001, 'Seat moved to another tab')
        clearTimeout(handshake)
        rooms.set(table.code, table)
        rosterChanged(table)
        publish(table)
        return
      }

      if (seat.peer !== peer) return
      if (type === 'wrap' && table.phase === 'lobby') {
        const gift = validateGift(msg.gift)
        if (!gift) return error(peer, 'gift', 'Use a gift name, a paper and charm, and an HTTPS image URL if you add one.')
        seat.draft = gift
        publish(table)
      } else if (type === 'start' && table.phase === 'lobby') {
        if (seat.id !== table.host) return error(peer, 'host', 'Only the host can start the swap.')
        const playing = table.seats.filter(p => p.peer || p.bot)
        if (playing.length < 2 || playing.some(p => !p.draft)) return error(peer, 'ready', 'Wait for at least two players to wrap a gift.')
        table.seats = playing
        table.order = shuffle(playing.map(p => p.id), random)
        table.gifts = shuffle(playing.map(p => ({ id: randomUUID(), draft: p.draft!, steals: 0 })), random)
        table.phase = 'playing'
        advance(table, table.order[0])
      } else if (type === 'unwrap' || type === 'steal') {
        if (typeof msg.gift !== 'string') return error(peer, 'move', 'Choose a gift at this table.')
        const issue = move(table, seat.id, type, msg.gift)
        if (issue) error(peer, 'move', issue)
      } else if (type === 'react' && table.phase !== 'lobby') {
        const reaction = reactions.find(option => option.id === msg.reaction)
        if (!reaction || now - (seat.reacted ?? 0) < 850) return
        seat.reacted = now
        table.cheers.push({ id: ++table.sequence, player: seat.id, reaction: reaction.id })
        if (table.cheers.length > 8) table.cheers.shift()
        publish(table)
      } else if (type === 'reset' && table.phase === 'finished' && seat.id === table.host) {
        table.id = randomUUID()
        table.seats = table.seats.filter(p => p.bot || p.peer)
        for (const p of table.seats) if (!p.bot) p.draft = undefined
        table.phase = 'lobby'
        table.order = []
        table.gifts = []
        table.history = []
        table.cheers = []
        publish(table)
      }
    }

    function disconnect() {
      clearTimeout(handshake)
      if (!seat || !table || seat.peer !== peer) return
      seat.peer = undefined
      rosterChanged(table)
      publish(table)
    }

    return { receive, disconnect }
  }
  return { connect }
}
