export type SuitName = 'SPADE' | 'HEART' | 'CLUB' | 'DIAMOND' | 'JOKER'

export interface CardMeta {
  id: number
  suit: SuitName
  rank: number
  copy: number
  label: string
  suitSymbol: string
  color: string
  points: number
  isConstantTrump: boolean
}

const SUIT_DEFS: { name: SuitName; symbol: string; color: string }[] = [
  { name: 'SPADE', symbol: '♠', color: '#18202c' },
  { name: 'HEART', symbol: '♥', color: '#c8102e' },
  { name: 'CLUB', symbol: '♣', color: '#18202c' },
  { name: 'DIAMOND', symbol: '♦', color: '#c8102e' }
]
const RANKS = [5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 17]

export function rankLabel(rank: number): string {
  switch (rank) {
    case 11: return 'J'
    case 12: return 'Q'
    case 13: return 'K'
    case 14: return 'A'
    case 15: return '2'
    case 17: return '7'
    case 20: return '小王'
    case 21: return '大王'
    default: return String(rank)
  }
}

function pointsOf(rank: number): number {
  if (rank === 5) return 5
  if (rank === 10 || rank === 13) return 10
  return 0
}

function buildCards(): CardMeta[] {
  const list: CardMeta[] = []
  let type = 0
  for (const sd of SUIT_DEFS) {
    for (const r of RANKS) {
      for (let copy = 0; copy < 2; copy++) {
        list.push({
          id: type * 2 + copy,
          suit: sd.name,
          rank: r,
          copy,
          label: rankLabel(r),
          suitSymbol: sd.symbol,
          color: sd.color,
          points: pointsOf(r),
          isConstantTrump: r === 15 || r === 17
        })
      }
      type++
    }
  }
  for (const r of [20, 21]) {
    for (let copy = 0; copy < 2; copy++) {
      list.push({
        id: type * 2 + copy,
        suit: 'JOKER',
        rank: r,
        copy,
        label: r === 21 ? '大王' : '小王',
        suitSymbol: '★',
        color: r === 21 ? '#b8891f' : '#1f2937',
        points: 0,
        isConstantTrump: true
      })
    }
    type++
  }
  return list
}

export const CARDS: CardMeta[] = buildCards()
export const CARD_BY_ID: CardMeta[] = (() => {
  const arr: CardMeta[] = new Array(92)
  for (const c of CARDS) arr[c.id] = c
  return arr
})()

function sideRankIdx(rank: number): number {
  return [5, 6, 8, 9, 10, 11, 12, 13, 14].indexOf(rank)
}

function isTrumpCard(c: CardMeta, trump: string | null): boolean {
  if (c.isConstantTrump || c.suit === 'JOKER') return true
  if (trump && trump !== 'NONE' && c.suit === trump) return true
  return false
}

function trumpLevel(c: CardMeta, trump: string | null): number {
  const noTrump = !trump || trump === 'NONE'
  if (c.rank === 21) return noTrump ? 3 : 14
  if (c.rank === 20) return noTrump ? 2 : 13
  if (c.rank === 17) return noTrump ? 1 : (c.suit === trump ? 12 : 11)
  if (c.rank === 15) return noTrump ? 0 : (c.suit === trump ? 10 : 9)
  return sideRankIdx(c.rank)
}

/** 同门内压缩等级索引（与服务端一致），用于成对/拖拉机相邻判断 */
export function cardLevel(id: number, trump: string | null): number {
  const c = CARD_BY_ID[id]
  if (!c) return -1
  return trumpLevel(c, trump)
}

/** 客户端牌门：0=主牌门, 1=黑桃, 2=红桃, 3=梅花, 4=方片（与服务端一致） */
export function cardGroup(id: number, trump: string | null): number {
  const c = CARD_BY_ID[id]
  if (!c) return -1
  if (isTrumpCard(c, trump)) return 0
  switch (c.suit) {
    case 'SPADE': return 1
    case 'HEART': return 2
    case 'CLUB': return 3
    case 'DIAMOND': return 4
    default: return 0
  }
}

/** 客户端理牌：主牌（等级降序）→ 主花色副牌 → 其他副牌（花色、点数降序） */
export function sortHand(ids: number[], trump: string | null): number[] {
  const suitOrder: Record<string, number> = { SPADE: 0, HEART: 1, CLUB: 2, DIAMOND: 3, JOKER: 4 }
  const trumpIdx = trump && trump !== 'NONE' ? suitOrder[trump] : -1
  return [...ids].sort((a, b) => {
    const ca = CARD_BY_ID[a]
    const cb = CARD_BY_ID[b]
    const ta = isTrumpCard(ca, trump) ? 0 : 1
    const tb = isTrumpCard(cb, trump) ? 0 : 1
    if (ta !== tb) return ta - tb
    if (ta === 0) {
      const la = trumpLevel(ca, trump)
      const lb = trumpLevel(cb, trump)
      if (la !== lb) return lb - la
      return b - a
    }
    // 副牌：主花色优先，其次花色顺序，同花色按点数降序
    const sa = ca.suit === trump ? -1 : suitOrder[ca.suit]
    const sb = cb.suit === trump ? -1 : suitOrder[cb.suit]
    if (sa !== sb) return sa - sb
    if (ca.rank !== cb.rank) return cb.rank - ca.rank
    return b - a
  })
}

export function sumPoints(ids: number[]): number {
  return ids.reduce((s, id) => s + (CARD_BY_ID[id]?.points ?? 0), 0)
}

export function cardText(id: number): string {
  const c = CARD_BY_ID[id]
  if (!c) return String(id)
  return c.suit === 'JOKER' ? c.label : `${c.suitSymbol}${c.label}`
}
