/** 列从左到右，每列从上到下。相同字没有实体 ID，用列、行区分手里的副本。 */
export interface Position {
  col: number
  row: number
}

export const faceText = (face: number) => '一二三四五六七八九十壹贰叁肆伍陆柒捌玖拾'[face] ?? ''
export const isRed = (face: number) => [1, 6, 9].includes(face % 10)

/** 每局初次拿牌才分组。先留住提和坎，优先成句，剩下的字再配成搭子。 */
export function dealColumns(hand: number[]): number[][] {
  const counts = Array<number>(20).fill(0)
  for (const face of hand) counts[face]++
  const columns: number[][] = []
  function take(...cards: number[]) {
    for (const c of cards) counts[c]--
    columns.push(cards)
  }

  for (let f = 0; f < 20; f++) {
    if (counts[f] >= 3) take(...Array(counts[f]).fill(f))
  }
  for (const base of [0, 10]) {
    for (const ranks of [[1, 6, 9], [0, 1, 2]]) {
      const group = ranks.map(r => r + base)
      while (group.every(f => counts[f])) take(...group)
    }
  }
  for (let f = 0; f < 10; f++) {
    if (counts[f] === 2 && counts[f + 10] === 1) take(f, f, f + 10)
    if (counts[f] === 1 && counts[f + 10] === 2) take(f, f + 10, f + 10)
  }
  for (let f = 0; f < 20; f++) {
    if (f % 10 < 8) {
      while (counts[f] && counts[f + 1] && counts[f + 2]) take(f, f + 1, f + 2)
    }
    if (counts[f] === 2) take(f, f)
  }

  for (const base of [0, 10]) {
    const reds = [base + 1, base + 6, base + 9].filter(f => counts[f])
    if (reds.length === 2) take(...reds)
  }
  for (const gap of [1, 10, 2]) {
    for (let f = 0; f + gap < 20; f++) {
      if (gap !== 10 && f % 10 + gap >= 10) continue
      if (counts[f] && counts[f + gap]) take(f, f + gap)
    }
  }
  for (let f = 0; f < 20; f++) if (counts[f]) take(f)
  return columns.sort((a, b) => b.length - a.length || a[0] - b[0])
}

/** 服务端快照只决定牌的种类和数量。打出的同字从选中的那一列扣除。 */
export function syncColumns(columns: number[][], hand: number[], selected?: Position): number[][] {
  const rest = [...hand]
  const used = selected && columns[selected.col][selected.row]
  const played = used !== undefined && columns.flat().filter(f => f === used).length > hand.filter(f => f === used).length
  const kept = columns.map((group, col) => group.filter((face, row) => {
    if (played && selected?.col === col && selected.row === row) return false
    const index = rest.indexOf(face)
    if (index === -1) return false
    rest.splice(index, 1)
    return true
  }))
  return [...kept.filter(group => group.length), ...rest.map(face => [face])]
}

/** 落到牌上可插入该列，落到间隙则另起一列。移动只改变显示位置。 */
export function moveCard(columns: number[][], from: Position, to: Position | { gap: number }): number[][] {
  const next = columns.map(group => [...group])
  const [face] = next[from.col].splice(from.row, 1)
  if ('gap' in to) {
    next.splice(to.gap, 0, [face])
  } else {
    const target = next[to.col]
    if (target.length >= 4) {
      const [other] = target.splice(Math.min(to.row, target.length - 1), 1, face)
      next[from.col].splice(from.row, 0, other)
    } else {
      const offset = to.col === from.col && to.row > from.row ? 1 : 0
      target.splice(to.row - offset, 0, face)
    }
  }
  return next.filter(group => group.length)
}
