import { CARD_BY_ID, rankLabel, type CardMeta } from '../data/cards'
import { sfx, type CardPatternInfo } from './audio'

const TRUMP_RANKS = new Set([15, 17, 20, 21])

function cardMetaList(cardIds: number[]): CardMeta[] {
  return (cardIds || [])
    .map((id) => CARD_BY_ID[id])
    .filter((c): c is CardMeta => !!c)
}

function singleKey(c: CardMeta): string {
  if (c.suit === 'JOKER') return `s_joker_${c.rank === 21 ? 'big' : 'small'}`
  return `s_${c.suit.toLowerCase()}_${rankLabel(c.rank)}`
}

function pairKey(c: CardMeta): string {
  if (c.suit === 'JOKER') return `p_joker_${c.rank === 21 ? 'big' : 'small'}`
  return `p_${rankLabel(c.rank)}`
}

function isTrumpCard(c: CardMeta, trump?: string | null): boolean {
  if (TRUMP_RANKS.has(c.rank)) return true
  return !!trump && trump !== 'NONE' && c.suit === trump
}

/** 与出牌音效同一套牌型口径，返回对应的语音片段 key（public/audio/voice/{key}.mp3） */
export function cardVoiceKey(cardIds: number[], kind?: number, pattern?: CardPatternInfo | null): string | null {
  const cards = cardMetaList(cardIds)
  const n = cards.length
  if (!n) return null
  const pat = pattern || {}
  if (kind === 1) return 'pat_kill'
  if (kind === 2 || kind === 3) return 'pat_discard'
  if (pat.isThrow && n >= 2) return 'pat_throw'
  const tractorPairs = pat.tractorPairs ?? 0
  const pairs = pat.pairs ?? 0
  if (tractorPairs >= 2 && n >= 4) return 'pat_tractor'
  const isPair = n === 2 && (pairs === 1 || (cards[0].suit === cards[1].suit && cards[0].rank === cards[1].rank))
  if (isPair) return pairKey(cards[0])
  if (n === 1) return singleKey(cards[0])
  return 'pat_combo'
}

export interface CardAnnounceInfo {
  cardIds: number[]
  kind?: number
  pattern?: CardPatternInfo | null
  trump?: string | null
  isLead?: boolean
}

export function announceCardPlay(info: CardAnnounceInfo) {
  const key = cardVoiceKey(info.cardIds, info.kind, info.pattern)
  if (!key) return
  const cards = cardMetaList(info.cardIds)
  const pat = info.pattern
  const isTrumpLead =
    !!info.isLead &&
    cards.length > 0 &&
    (pat && typeof pat.group === 'number' ? pat.group === 0 : cards.every((c) => isTrumpCard(c, info.trump)))
  if (isTrumpLead) sfx.speakSequence([key, 'pat_diaozhu'], 260)
  else sfx.speak(key)
}

export function announceBid(score: number) {
  if (score > 0) {
    const s = Math.round(score / 5) * 5
    if (s >= 5 && s <= 80) sfx.speak(`bid_${s}`)
  } else {
    sfx.speak('bid_pass')
  }
}
