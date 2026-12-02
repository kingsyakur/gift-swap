export const wraps = [
  { id: 'holly', name: 'Holly stripes' }, { id: 'berry', name: 'Cranberry dots' },
  { id: 'gold', name: 'Golden checks' }, { id: 'ice', name: 'Midnight stars' },
  { id: 'mint', name: 'Mint waves' }, { id: 'plum', name: 'Sugarplum diamonds' },
] as const
export const charms = [
  { id: 'spark', label: 'Star', glyph: '✦' }, { id: 'heart', label: 'Heart', glyph: '♥' },
  { id: 'snow', label: 'Snowflake', glyph: '❄' }, { id: 'music', label: 'Music', glyph: '♫' },
  { id: 'moon', label: 'Moon', glyph: '☾' }, { id: 'smile', label: 'Smile', glyph: '☺' },
] as const
export const reactions = [
  { id: 'love', label: 'Love it', glyph: '♥' }, { id: 'gasp', label: 'Gasp', glyph: '!' },
  { id: 'cheer', label: 'Cheers', glyph: '✦' }, { id: 'sneaky', label: 'Sneaky', glyph: '↝' },
] as const
export const STEAL_LIMIT = 3
export const TURN_MS = 50_000
export type Wrap = (typeof wraps)[number]['id']
export type Charm = (typeof charms)[number]['id']
export type Reaction = (typeof reactions)[number]['id']
export type GiftDraft = { title: string; description: string; wrap: Wrap; charm: Charm; image: string; share: boolean }
export type Player = { id: string; name: string; online: boolean; bot: boolean; ready: boolean }
export type Gift = { id: string; wrap: Wrap; steals: number; holder?: string; contents?: Omit<GiftDraft, 'share'> }
export type Move = { id: number; kind: 'unwrap' | 'steal'; player: string; gift: string; from?: string; frozen: boolean }
export type Cheer = { id: number; player: string; reaction: Reaction }
export type Room = {
  code: string; you: string; host: string; solo: boolean; phase: 'lobby' | 'playing' | 'finished'; players: Player[];
  gifts: Gift[]; mine?: GiftDraft; current?: string; locked?: string; order: string[];
  deadline?: number; serverTime: number; history: Move[]; cheers: Cheer[];
}
export type WallGift = { title: string; charm: Charm; steals: number; uses: number }
export type GameRecord = { steals: number; freezes: number; gifts: WallGift[] }
export type Wall = { swaps: number; steals: number; freezes: number; gifts: WallGift[] }
export type ServerMessage = { type: 'state'; room: Room } | { type: 'error'; code: string; text: string }
export type ClientMessage =
  | { type: 'create' | 'solo' | 'join' | 'resume'; token: string; name?: string; code?: string }
  | { type: 'wrap'; gift: GiftDraft }
  | { type: 'start' | 'reset' }
  | { type: 'unwrap' | 'steal'; gift: string }
  | { type: 'react'; reaction: Reaction }
