import type { Gift, Room } from './protocol.ts'
import { glyph } from './ui.ts'

export function resultCard(me: string, gift: Gift, room: Room) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 675
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#164939'
  ctx.fillRect(0, 0, 1200, 675)
  ctx.strokeStyle = '#83a996'
  ctx.lineWidth = 2
  ctx.strokeRect(32, 32, 1136, 611)
  ctx.fillStyle = '#ffd98e'
  ctx.font = 'bold 28px system-ui'
  ctx.fillText('GIFT SWAP  /  THE WHITE ELEPHANT CLUB', 76, 101)
  ctx.font = 'bold 104px Georgia'
  ctx.fillText(glyph(gift.contents?.charm ?? ''), 947, 255)
  ctx.fillStyle = '#f8f7e8'
  ctx.font = 'bold 56px system-ui'
  ctx.fillText(`${me} took home…`, 76, 214, 828)
  ctx.font = 'bold 76px Georgia'
  ctx.fillText(gift.contents?.title ?? 'A mystery gift', 76, 352, 1041)
  ctx.strokeStyle = '#83a996'
  ctx.beginPath()
  ctx.moveTo(76, 433)
  ctx.lineTo(1124, 433)
  ctx.stroke()
  ctx.font = 'bold 27px system-ui'
  ctx.fillText(`${gift.steals} ${gift.steals === 1 ? 'STEAL' : 'STEALS'} ON THIS GIFT  ·  ${room.players.length} AT THE TABLE`, 76, 504)
  ctx.fillStyle = '#ffd98e'
  ctx.font = '26px system-ui'
  ctx.fillText('Made for Netlify Unwrapped', 76, 567)
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
}

export function saveCard(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'gift-swap-result.png'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
