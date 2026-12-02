import { charms } from './protocol.ts'

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const input = (id: string) => el<HTMLInputElement>(id)
export const button = (id: string) => el<HTMLButtonElement>(id)
export const say = (id: string, text: string) => { el(id).textContent = text }

export function note(id: string, text: string) {
  say(id, text)
  el(id).hidden = !text
}

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, classes?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (classes) node.className = classes
  return node
}

export const glyph = (charm: string) => charms.find(item => item.id === charm)?.glyph ?? '✦'

export function parcel(paper: string, knot?: string) {
  const box = make('span', undefined, `parcel paper-${paper}`)
  box.setAttribute('aria-hidden', 'true')
  if (knot) box.append(make('span', knot))
  return box
}
