import { getStore } from '@netlify/blobs'
import type { GameRecord, Wall, WallGift } from '../../src/protocol.ts'

const store = () => getStore({ name: 'gift-swap-wall', consistency: 'strong' })
const pending = new Set<Promise<void>>()

export function saveSwap(id: string, result: GameRecord) {
  const write = Promise.resolve().then(async () => {
    await store().setJSON(`swaps/${id}`, result, { onlyIfNew: true })
  }).catch((error: unknown) => console.error('Could not save Gift Swap results', error))
    .finally(() => pending.delete(write))
  pending.add(write)
}
export const flushWall = () => Promise.allSettled(pending)

export async function readWall(): Promise<Wall> {
  const wall = store()
  const { blobs } = await wall.list({ prefix: 'swaps/' })
  const popular = new Map<string, WallGift>()
  let steals = 0
  let freezes = 0
  for (let offset = 0; offset < blobs.length; offset += 12) {
    const games = await Promise.all(blobs.slice(offset, offset + 12).map(async ({ key }) => await wall.get(key, { type: 'json' }) as GameRecord | null))
    for (const game of games) {
      if (!game) continue
      steals += game.steals
      freezes += game.freezes
      for (const gift of game.gifts) {
        const key = gift.title.toLowerCase()
        const existing = popular.get(key)
        if (existing) {
          existing.steals += gift.steals
          existing.uses += gift.uses
        } else popular.set(key, { ...gift })
      }
    }
  }
  const gifts = [...popular.values()].sort((a, b) => b.steals - a.steals || b.uses - a.uses || a.title.localeCompare(b.title)).slice(0, 10)
  return { swaps: blobs.length, steals, freezes, gifts }
}
