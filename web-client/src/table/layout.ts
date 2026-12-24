import { cardGroup } from '../data/cards.ts'
import type { Position } from '../games/paohuzi/hand.ts'
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Tile extends Box, Position {
  face: number
  selected: boolean
  disabled: boolean
}
export interface HandLayout {
  tiles: Tile[]
  height: number
}
export type Drop = Position | { gap: number }

export function pokerLayout(
  width: number,
  height: number,
  ids: number[],
  selected: number[],
  allowed?: number[],
  trump?: string | null
): HandLayout {
  const tiles: Tile[] = []
  const short = height <= 470
  const portrait = width < height && width < 640
  const reserve = seatSpace(width)
  const avail = width - reserve - 14
  const fit = (n: number) => Math.floor(avail / (n * 0.78 + 0.22))
  let perRow = ids.length || 1
  // 横屏开记牌器后，单行露出的牌面不足 14px 时改用两行，保留点选区域。
  const maxRows = portrait ? 4 : short && fit(perRow) >= 18 ? 1 : 2
  for (let rows = 1; rows <= maxRows; rows++) {
    perRow = Math.ceil((ids.length || 1) / rows)
    if (fit(perRow) >= (portrait ? 40 : 36)) break
  }
  const multi = perRow < ids.length
  const cap = height * (multi ? 0.113 : short ? 0.24 : 0.147)
  const w = Math.max(24, Math.min(width >= 1500 ? 88 : 80, Math.floor(cap / 1.38), fit(perRow)))
  const h = Math.round(w * 1.38)
  const dx = Math.floor(Math.min(w * 0.78, (avail - w) / Math.max(1, perRow - 1)))
  const rowCount = Math.ceil(ids.length / perRow)
  const lift = short && multi ? 7 : short || multi ? 12 : 18

  // 按主牌与各花色之间插入雅致微缝，在不压缩点选区、不溢出的前提下提升读牌效率。
  const idealGap = trump ? Math.min(12, Math.max(6, Math.round(w * 0.14))) : 0

  for (let row = 0; row < rowCount; row++) {
    const start = row * perRow
    const slice = ids.slice(start, start + perRow)
    const n = slice.length
    const breaks: number[] = []
    if (idealGap > 0) {
      for (let col = 1; col < n; col++) {
        if (cardGroup(slice[col], trump!) !== cardGroup(slice[col - 1], trump!)) {
          breaks.push(col)
        }
      }
    }
    const baseSpan = w + (n - 1) * dx
    const gap = breaks.length
      ? Math.min(idealGap, Math.max(0, Math.floor((avail - baseSpan) / breaks.length)))
      : 0
    const rowSpan = baseSpan + breaks.length * gap
    const rowX = Math.max(reserve, (width - rowSpan) / 2)
    let extra = 0
    for (let col = 0; col < n; col++) {
      if (col > 0 && gap > 0 && cardGroup(slice[col], trump!) !== cardGroup(slice[col - 1], trump!)) {
        extra += gap
      }
      const id = slice[col]
      const chosen = selected.includes(id)
      tiles.push({
        x: rowX + col * dx + extra,
        y: height - 9 - h - (rowCount - row - 1) * (h + 7) - (chosen ? lift : 0),
        w,
        h,
        row,
        col,
        face: id,
        selected: chosen,
        disabled: !!allowed && !allowed.includes(id)
      })
    }
  }
  return { tiles, height: 9 + rowCount * (h + 7) + lift }
}

export const seatSpace = (width: number) => Math.min(182, Math.max(98, width * 0.177))

export function wordLayout(
  width: number,
  height: number,
  columns: number[][],
  selected: Position | null,
  allowed?: number[]
): HandLayout {
  const tiles: Tile[] = []
  const reserve = seatSpace(width)
  const n = columns.length
  const depth = Math.max(1, ...columns.map((c) => c.length))
  const avail = width - reserve - 12
  const gap = Math.min(14, Math.max(3, avail / (n * 4 + 10)))
  const limit = depth === 4 ? 0.082 : 0.1
  const w = Math.floor(Math.min(66, (avail + gap) / Math.max(n, 1) - gap, height * limit))
  let tallest = 0
  for (const [col, group] of columns.entries()) {
    const x = Math.max(reserve, (width - n * (w + gap) + gap) / 2) + col * (w + gap)
    const step = Math.round(w * 0.94) + 2
    const tall = Math.round(w * 1.92)
    const size = (group.length - 1) * step + tall
    tallest = Math.max(tallest, size)
    for (const [row, face] of group.entries()) {
      const chosen = selected?.col === col && selected.row === row
      tiles.push({
        x,
        y: height - 9 - size + row * step - (chosen ? 8 : 0),
        w,
        h: row === group.length - 1 ? tall : step - 2,
        face,
        col,
        row,
        selected: chosen,
        disabled: !!allowed && !allowed.includes(face)
      })
    }
  }
  return { tiles, height: tallest + 22 }
}

export function hit(tiles: Tile[], x: number, y: number) {
  for (let i = tiles.length - 1; i >= 0; i--) {
    const t = tiles[i]
    if (x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h) return t
  }
}

// 像素坐标和命中区域均使用旋转后的逻辑牌桌坐标。
export function localPoint(
  rect: Pick<DOMRect, 'left' | 'right' | 'top'>,
  rotated: boolean,
  x: number,
  y: number
) {
  return rotated ? { x: y - rect.top, y: rect.right - x } : { x: x - rect.left, y: y - rect.top }
}

export function dropAt(tiles: Tile[], x: number, y: number, from: Position): Drop | null {
  if (!tiles.length || y < Math.min(...tiles.map((t) => t.y)) - 8 || y > tiles.at(-1)!.y + tiles.at(-1)!.h + 8)
    return null
  for (const t of tiles) {
    const edge = Math.min(7, t.w * 0.15)
    if (x < t.x + edge) return { gap: t.col }
    if (x > t.x + t.w - edge) continue
    const group = tiles.filter((other) => other.col === t.col)
    const swap = group.length === 4 && from.col !== t.col
    const row = group.findIndex((card) => y < card.y + card.h * (swap ? 1 : 0.5))
    return { col: t.col, row: row < 0 ? group.length - Number(swap) : row }
  }
  return { gap: tiles.at(-1)!.col + 1 }
}
