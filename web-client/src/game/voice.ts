import { CARD_BY_ID, cardGroup } from '../data/cards.ts'
import { sfx, type CardPlayInfo } from './audio.ts'

export const paohuziVoices = new Map([
  ['吃', 'phz_chi'],
  ['碰', 'phz_peng'],
  ['偎', 'phz_wei'],
  ['提', 'phz_ti'],
  ['起提', 'phz_ti'],
  ['跑', 'phz_pao'],
  ['胡', 'phz_hu']
])

export type TrickPlay = Pick<CardPlayInfo, 'seat' | 'cardIds' | 'kind' | 'pattern'> & { baofu?: boolean }

/** 同一份出牌信息用于桌面、读屏和语音。重连时只恢复文字。 */
export function cardAnnouncement({ cardIds, kind, pattern, baofu }: TrickPlay, trump: string | null, isLead: boolean) {
  const labels: string[] = []
  const clips: string[] = []
  const first = CARD_BY_ID[cardIds[0]]
  const n = cardIds.length
  if (!first) return { label: '', clips }
  const joker = first.suit === 'JOKER' ? (first.rank === 21 ? 'joker_big' : 'joker_small') : ''

  function add(label: string, clip: string) {
    labels.push(label)
    clips.push(clip)
  }

  if (isLead && (pattern?.group ?? cardGroup(first.id, trump)) === 0) add('钓主', 'pat_diaozhu')
  if (kind === 1) add('毙牌', 'pat_kill')
  if (kind === 2 || kind === 3) add('垫牌', 'pat_discard')

  // 只有首出可以甩牌。跟牌时的散牌组合也可能被解析成 isThrow。
  if (isLead && pattern?.isThrow) {
    add('甩牌', 'pat_throw')
  } else if (n >= 4 && !pattern?.isThrow && (pattern?.tractorPairs ?? 0) * 2 === n) {
    add('拖拉机', 'pat_tractor')
  } else if (n === 2 && (first.id ^ 1) === cardIds[1]) {
    add('对子', 'p_' + (joker || first.label))
  } else if (n === 1 && !kind) {
    clips.push('s_' + (joker || `${first.suit.toLowerCase()}_${first.label}`))
  } else if (!labels.length) {
    add('组合牌', 'pat_combo')
  }

  if (baofu) add('报副', 'pat_baofu')
  return { label: labels.join('·'), clips }
}

export function restoreTablePlays(plays: TrickPlay[], trump: string | null) {
  return plays.map((play, index) => ({
    seat: play.seat, cardIds: play.cardIds, label: cardAnnouncement(play, trump, index === 0).label
  }))
}

export function announceBid(score: number) {
  if (score > 0) {
    const s = Math.round(score / 5) * 5
    if (s >= 5 && s <= 80) sfx.speak(`bid_${s}`)
  } else {
    sfx.speak('bid_pass')
  }
}
