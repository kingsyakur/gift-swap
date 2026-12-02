import './style.css'
import { charms, reactions, STEAL_LIMIT, wraps } from './protocol.ts'
import type { Charm, ClientMessage, Gift, GiftDraft, Player, Room, ServerMessage, Wall, Wrap } from './protocol.ts'
import { resultCard, saveCard } from './share.ts'
import { button, el, glyph, input, make, note, parcel, say } from './ui.ts'

type Entry = Extract<ClientMessage, { token: string }>
type RoomView = 'lobby' | 'play' | 'result'
const name = input('player-name')
const codeField = input('room-code')
const title = input('gift-title')
const description = el<HTMLTextAreaElement>('gift-description')
const imageField = input('gift-image')
const featured = input('gift-share')
const titleName = 'Gift Swap — The White Elephant Club'
let socket: WebSocket | undefined
let room: Room | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let attempt = 0
let offset = 0
let paper: Wrap = wraps[0].id
let charm: Charm = charms[0].id
let pendingCard: Promise<Blob | null> | undefined

function swapScreen(showRoom: boolean) {
  el('home').hidden = showRoom
  el('room').hidden = !showRoom
  document.body.scrollTop = 0
  window.scrollTo({ top: 0, behavior: 'instant' })
}

const seatKey = (code: string) => `gift-swap:seat:${code}`
function savedSeat(code: string) {
  try {
    const token = sessionStorage.getItem(seatKey(code))
    if (token && /^[a-f0-9-]{36}$/.test(token)) return token
  } catch {}
}
function saveSeat(code: string, token?: string) {
  try {
    if (token) sessionStorage.setItem(seatKey(code), token)
    else sessionStorage.removeItem(seatKey(code))
  } catch {}
}
function setRoomURL(code?: string) {
  const url = new URL(location.href)
  if (code) url.searchParams.set('room', code)
  else url.searchParams.delete('room')
  if (url.href !== location.href) history.replaceState(history.state, '', url)
}

function invite(code: string) {
  const url = new URL(location.pathname, location.href)
  url.searchParams.set('room', code)
  return url.href
}

function toggleJoin(show: boolean) {
  el('join-fields').hidden = !show
  button('toggle-join').setAttribute('aria-expanded', String(show))
}

const requested = new URL(location.href).searchParams.get('room')?.toUpperCase()
if (requested && /^[A-Z]{4}$/.test(requested)) {
  toggleJoin(true)
  codeField.value = requested
}
button('toggle-join').onclick = () => {
  const show = el('join-fields').hidden
  toggleJoin(show)
  if (show) codeField.focus()
}
codeField.oninput = () => { codeField.value = codeField.value.toUpperCase().replace(/[^A-Z]/g, '') }
codeField.onkeydown = event => {
  if (event.key === 'Enter') {
    event.preventDefault()
    el<HTMLFormElement>('join-form').requestSubmit(button('join'))
  }
}
el<HTMLFormElement>('join-form').onsubmit = event => {
  event.preventDefault()
  const join = (event.submitter as HTMLButtonElement | null)?.value === 'join'
  if (join && !/^[A-Z]{4}$/.test(codeField.value)) {
    note('entry-status', 'Enter the four letters from your invite.')
    codeField.focus()
    return
  }
  const code = codeField.value
  const token = join ? savedSeat(code) : undefined
  enter(token
    ? { type: 'resume', code, token }
    : { type: join ? 'join' : 'create', name: name.value, code, token: crypto.randomUUID() })
}
button('solo').onclick = () => enter({ type: 'solo', name: name.value.trim() || 'Guest', token: crypto.randomUUID() })

function enter(entry: Entry) {
  note('entry-status', entry.type === 'resume' ? 'Rejoining your table…' : 'Getting your table ready…')
  connect(entry)
}

function connect(entry: Entry) {
  clearTimeout(retry)
  const endpoint = new URL('/api/room', location.href)
  endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const previous = socket
  const active = new WebSocket(endpoint)
  socket = active
  previous?.close()
  active.onopen = () => active.send(JSON.stringify(entry))
  active.onmessage = (event: MessageEvent<string>) => {
    if (socket !== active) return
    const message = JSON.parse(event.data) as ServerMessage
    if (message.type === 'error') {
      if (room && message.code !== 'missing') note('room-status', message.text)
      else {
        if (entry.type === 'resume' && entry.code && message.code === 'missing') saveSeat(entry.code)
        leave()
        note('entry-status', message.text)
      }
      return
    }
    attempt = 0
    note('entry-status', '')
    note('room-status', '')
    const first = !room
    if (first) {
      saveSeat(message.room.code, entry.token)
      setRoomURL(message.room.code)
    }
    render(message.room)
    if (first) swapScreen(true)
  }
  active.onclose = event => {
    if (socket !== active) return
    if (!room || event.code === 4001) {
      if (event.code === 4001) {
        const code = room?.code ?? entry.code
        if (code) saveSeat(code)
      }
      leave()
      note('entry-status', event.code === 4001 ? 'This seat is open in another tab.' : 'Could not reach the table. Try again.')
      return
    }
    note('room-status', event.code === 1012 ? 'The server is restarting. Rejoining your table…' : 'Connection lost. Rejoining your table…')
    const resume: Entry = { type: 'resume', code: room.code, token: entry.token }
    const delay = attempt++ === 0 && event.code === 1012 ? 0 : Math.min(800 * 2 ** Math.min(attempt - 1, 4), 8000)
    retry = setTimeout(() => connect(resume), delay)
  }
}

function leave() {
  clearTimeout(retry)
  const old = socket
  socket = undefined
  old?.close()
  room = undefined
  pendingCard = undefined
  attempt = 0
  document.title = titleName
  note('entry-status', '')
  swapScreen(false)
}

function send(message: ClientMessage) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  else note('room-status', 'Reconnecting. Try that again in a moment.')
}

const options = <T extends string>(id: string, list: readonly { id: T; name?: string; label?: string; glyph?: string }[], pick: (value: T) => void) => {
  for (const item of list) {
    const control = make('button', item.glyph, id === 'papers' ? `paper-choice paper-${item.id}` : 'icon-choice')
    control.type = 'button'
    control.dataset.choice = item.id
    const label = item.name ?? item.label ?? item.id
    control.title = label
    control.setAttribute('aria-label', label)
    if (id !== 'reaction-buttons') control.setAttribute('aria-pressed', 'false')
    control.onclick = () => pick(item.id)
    el(id).append(control)
  }
}
options('papers', wraps, value => { paper = value; preview() })
options('charms', charms, value => { charm = value; preview() })
options('reaction-buttons', reactions, reaction => send({ type: 'react', reaction }))

function preview() {
  const box = el('preview')
  box.className = `parcel paper-${paper}`
  box.replaceChildren(make('span', glyph(charm)))
  for (const [id, selected] of [['papers', paper], ['charms', charm]]) {
    el(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.choice === selected)))
  }
}
preview()

el<HTMLFormElement>('gift-form').onsubmit = event => {
  event.preventDefault()
  if (!title.value.trim()) {
    note('room-status', 'Give your mystery parcel a title first.')
    title.focus()
    return
  }
  const gift: GiftDraft = { title: title.value, description: description.value, image: imageField.value, wrap: paper, charm, share: featured.checked }
  send({ type: 'wrap', gift })
}
button('start-swap').onclick = () => send({ type: 'start' })
button('play-again').onclick = () => send({ type: 'reset' })
button('back').onclick = () => {
  setRoomURL()
  leave()
}
button('copy-invite').onclick = async () => {
  if (!room) return
  const link = invite(room.code)
  try {
    await navigator.clipboard.writeText(link)
    note('room-status', 'Invite link copied. Send it to your friends!')
  } catch { note('room-status', link) }
}

const person = (view: Room, id?: string) => view.players.find(p => p.id === id)?.name ?? 'Someone'
const myTurn = (view: Room) => view.current === view.you
const seatName = (view: Room, p: Player) => `${p.name}${view.you === p.id ? ' (you)' : ''}`

function seats(view: Room, playing: boolean) {
  const players = playing ? view.order.map(id => view.players.find(p => p.id === id)!) : view.players
  const items = players.map((p, index) => {
    const item = make('li', undefined, p.id === view.current ? 'active-seat' : undefined)
    const label = make('span', undefined, 'seat-title')
    label.append(make('span', p.bot ? '✦' : playing ? String(index + 1) : p.name[0].toUpperCase(), 'seat-icon'), make('b', seatName(view, p)))
    const held = view.gifts.find(g => g.holder === p.id)
    const badge = !p.online ? 'Offline' : playing ? p.id === view.current ? 'Playing' : held ? 'Has a gift' : 'Waiting' : p.ready ? 'Wrapped' : 'Wrapping'
    item.append(label, make('small', p.bot ? `Elf · ${badge}` : badge))
    return item
  })
  el(playing ? 'play-players' : 'lobby-players').replaceChildren(...items)
}

function showLobby(view: Room, previous?: Room) {
  if (previous?.phase !== 'lobby') {
    title.value = view.mine?.title ?? ''
    description.value = view.mine?.description ?? ''
    imageField.value = view.mine?.image ?? ''
    featured.checked = view.mine?.share ?? false
    paper = view.mine?.wrap ?? wraps[0].id
    charm = view.mine?.charm ?? charms[0].id
    preview()
  }
  seats(view, false)
  const online = view.players.filter(p => p.online)
  const ready = online.filter(p => p.ready).length
  const host = view.host === view.you
  say('ready-count', `${ready}/${online.length} wrapped`)
  say('wrap-gift', view.mine ? 'Reseal gift ✓' : 'Seal the gift ↗')
  button('start-swap').hidden = !host
  button('start-swap').disabled = online.length < 2 || ready !== online.length
  say('lobby-note', online.length < 2 ? 'Invite a friend or open a second player in another tab.' : view.solo && !view.mine ? 'The elves are ready. Seal your gift to get started.' : host ? 'Start once everyone at the table has wrapped a gift.' : 'Your host will shuffle turns when everyone is ready.')
}

function giftTile(view: Room, gift: Gift, animate: boolean, interactive: boolean) {
  const tile = make('article', undefined, `gift-tile${animate ? ' unwrapping' : ''}`)
  const contents = gift.contents!
  const art = make('div', undefined, `gift-art paper-${gift.wrap}`)
  const marker = make('span', glyph(contents.charm), 'gift-icon')
  marker.setAttribute('aria-hidden', 'true')
  art.append(marker)
  if (contents.image) {
    const image = make('img')
    image.alt = ''
    image.referrerPolicy = 'no-referrer'
    image.loading = 'lazy'
    image.onerror = () => image.remove()
    image.src = contents.image
    art.append(image)
  }
  const info = make('div', undefined, 'gift-info')
  const frozen = gift.steals >= STEAL_LIMIT
  const tag = frozen ? '✳ Frozen' : `${gift.steals}/${STEAL_LIMIT} steals`
  const holder = person(view, gift.holder)
  info.append(make('span', tag, `pill${frozen ? ' frozen' : ''}`), make('h3', contents.title), make('p', `Held by ${holder}`, 'muted'))
  if (contents.description) info.append(make('p', contents.description, 'gift-copy'))
  if (interactive) {
    const label = frozen ? 'Frozen' : view.locked === gift.id ? 'No steal-back' : 'Steal gift ↗'
    const steal = make('button', label, 'quiet steal')
    steal.type = 'button'
    steal.dataset.gift = gift.id
    steal.disabled = !myTurn(view) || frozen || view.locked === gift.id
    steal.setAttribute('aria-label', `${label}: ${contents.title}`)
    steal.onclick = () => send({ type: 'steal', gift: gift.id })
    info.append(steal)
  }
  if (animate) {
    const wrapper = parcel(gift.wrap)
    wrapper.classList.add('unwrap-layer')
    art.append(wrapper)
  }
  tile.append(art, info)
  return tile
}

function showPlay(view: Room, previous?: Room) {
  const stash = view.gifts.filter(g => !g.holder)
  const revealed = view.gifts.filter(g => g.holder)
  const own = myTurn(view)
  const active = view.players.find(p => p.id === view.current)
  say('turn-label', own ? 'YOU’RE UP' : active?.bot ? 'AN ELF IS UP' : 'THE TABLE IS LIVE')
  say('turn-title', own ? 'Your move.' : `${person(view, view.current)}’s move.`)
  say('turn-help', own ? view.locked ? 'Your gift was stolen! Unwrap or steal a different one.' : 'Unwrap a mystery gift or steal an opened one.' : active?.bot ? 'Watch the elves decide what to take.' : 'Watch the pile or send a live reaction.')
  say('pile-count', `${stash.length} wrapped`)
  if (previous?.phase !== 'playing' || previous.current !== view.current || previous.locked !== view.locked || JSON.stringify(previous.gifts) !== JSON.stringify(view.gifts)) {
    const pile = stash.map((gift, i) => {
      const control = make('button', undefined, 'parcel-button')
      control.type = 'button'
      control.disabled = !own
      control.dataset.gift = gift.id
      control.setAttribute('aria-label', `Unwrap ${wraps.find(w => w.id === gift.wrap)?.name ?? 'a mystery gift'} number ${i + 1}`)
      control.append(parcel(gift.wrap), make('span', own ? 'Unwrap' : 'Wrapped'))
      control.onclick = () => send({ type: 'unwrap', gift: gift.id })
      return control
    })
    el('pile').replaceChildren(...pile)
    const last = view.history.at(-1)
    const recent = last && last.kind === 'unwrap' && last.id !== previous?.history.at(-1)?.id ? last.gift : undefined
    el('opened').replaceChildren(...(revealed.length ? revealed.map(g => giftTile(view, g, g.id === recent, true)) : [make('p', 'Nothing opened yet. The first parcel sets the stakes.', 'empty')]))
  }
  seats(view, true)
  if (previous?.history.at(-1)?.id !== view.history.at(-1)?.id || previous?.phase !== 'playing') {
    const history = [...view.history].reverse().slice(0, 7).map(move => {
      const item = make('li')
      const gift = view.gifts.find(g => g.id === move.gift)?.contents?.title ?? 'a gift'
      item.append(make('b', person(view, move.player)), ` ${move.kind === 'unwrap' ? 'unwrapped' : 'stole'} ${gift}${move.frozen ? ' — frozen!' : ''}`)
      return item
    })
    el('history').replaceChildren(...(history.length ? history : [make('li', 'Quiet so far…', 'muted')]))
  }
  const latest = view.cheers.at(-1)
  if (latest && latest.id !== previous?.cheers.at(-1)?.id) {
    const reaction = reactions.find(item => item.id === latest.reaction)!
    say('latest-reaction', `${person(view, latest.player)} reacted: ${reaction.label}`)
    const burst = make('span', reaction.glyph, 'burst')
    el('reaction-burst').append(burst)
    setTimeout(() => burst.remove(), 1100)
  } else if (!latest) say('latest-reaction', '')
  tick()
}

function tick() {
  if (room?.phase !== 'playing') return
  const bot = room.players.find(p => p.id === room?.current)?.bot
  const seconds = Math.max(0, Math.ceil(((room.deadline ?? 0) - (Date.now() + offset)) / 1000))
  say('clock', bot ? '✦' : `${seconds}s`)
  el('clock').classList.toggle('urgent', !bot && seconds <= 8)
}
setInterval(tick, 250)

function showResults(view: Room, previous?: Room) {
  if (previous?.phase === 'finished') return
  const last = view.history.at(-1)
  const sorted = view.order.map(id => view.gifts.find(g => g.holder === id)!).filter(Boolean)
  el('result-gifts').replaceChildren(...sorted.map(g => giftTile(view, g, g.id === last?.gift, false)))
  const mine = sorted.find(g => g.holder === view.you)
  const me = person(view, view.you)
  if (mine?.contents) {
    const preview = make('div', undefined, 'receipt')
    preview.append(make('span', glyph(mine.contents.charm)), make('p', `${me} took home…`), make('strong', mine.contents.title))
    el('share-preview').replaceChildren(preview)
    pendingCard = resultCard(me, mine, view)
    button('download').onclick = async () => {
      const card = await pendingCard
      if (card) saveCard(card)
      else note('room-status', 'The card could not be generated. Try sharing the text instead.')
    }
    button('share').onclick = async () => {
      const shareText = `I took home ${mine.contents?.title} in Gift Swap!`
      const url = new URL(location.pathname, location.href).href
      try {
        const blob = await pendingCard
        const file = blob ? new File([blob], 'gift-swap-result.png', { type: 'image/png' }) : undefined
        if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ text: shareText, files: [file] })
        else if (navigator.share) await navigator.share({ text: shareText, url })
        else {
          await navigator.clipboard.writeText(`${shareText} ${url}`)
          note('room-status', 'Copied your result to share.')
        }
      } catch (issue) {
        if (!(issue instanceof DOMException && issue.name === 'AbortError')) note('room-status', `${shareText} ${url}`)
      }
    }
  }
}

function render(view: Room) {
  const previous = room
  room = view
  offset = view.serverTime - Date.now()
  say('badge-code', view.code)
  say('room-kicker', view.solo ? 'THE ELF TABLE' : 'THE WHITE ELEPHANT CLUB')
  say('room-heading', view.phase === 'lobby' ? 'The wrapping room' : view.phase === 'playing' ? 'The swap table' : 'That’s a wrap.')
  document.title = `Gift Swap — ${view.code}`
  el<HTMLAnchorElement>('second-player').href = invite(view.code)
  const screen: RoomView = view.phase === 'playing' ? 'play' : view.phase === 'finished' ? 'result' : 'lobby'
  for (const id of ['lobby', 'play', 'result']) el(id).hidden = id !== screen
  button('play-again').hidden = view.host !== view.you
  if (screen === 'lobby') showLobby(view, previous)
  else if (screen === 'play') showPlay(view, previous)
  else showResults(view, previous)
}

const wall = el<HTMLDialogElement>('wall')
button('show-wall').onclick = async () => {
  el('wall-stats').replaceChildren()
  el('wall-gifts').replaceChildren()
  note('wall-status', 'Loading the Gift Wall…')
  wall.showModal()
  try {
    const response = await fetch('/api/wall')
    if (!response.ok) throw new Error()
    const data: Wall = await response.json()
    note('wall-status', data.swaps ? data.gifts.length ? 'Most stolen gifts that players chose to share.' : 'Swaps are on the board, but no gifts have been shared yet.' : 'No finished swaps yet. Start a table to make history.')
    const stats = [[data.swaps, 'swaps'], [data.steals, 'steals'], [data.freezes, 'frozen gifts']] as const
    el('wall-stats').replaceChildren(...stats.map(([value, label]) => {
      const item = make('div')
      item.append(make('b', value.toLocaleString()), make('span', label))
      return item
    }))
    el('wall-gifts').replaceChildren(...data.gifts.map(gift => {
      const item = make('li')
      item.append(make('b', `${glyph(gift.charm)}  ${gift.title}`), ` · ${gift.steals} ${gift.steals === 1 ? 'steal' : 'steals'}`)
      return item
    }))
  } catch {
    note('wall-status', 'The Gift Wall is taking a cocoa break. Try opening it again shortly.')
  }
}

if (requested && /^[A-Z]{4}$/.test(requested)) {
  const token = savedSeat(requested)
  if (token) enter({ type: 'resume', code: requested, token })
}
