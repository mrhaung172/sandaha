export type TableTheme = 'emerald' | 'indigo' | 'wood' | 'ink'
export type PokerTheme = 'minimal' | 'classic' | 'fourcolor' | 'obsidian'
export type PaohuziTheme = 'ivory' | 'jade' | 'bamboo' | 'ebony'

export interface Settings {
  sound: boolean
  tableTheme: TableTheme
  pokerTheme: PokerTheme
  paohuziTheme: PaohuziTheme
}

export const TABLE_THEMES: { id: TableTheme; name: string; swatch: string; rim: string }[] = [
  { id: 'emerald', name: '翡翠绒绿', swatch: 'radial-gradient(circle at 40% 35%, #24785b, #0c3b2d 75%)', rim: '#c9a24a' },
  { id: 'indigo', name: '青瓷藏蓝', swatch: 'radial-gradient(circle at 40% 35%, #265978, #0d2638 75%)', rim: '#8fb9cf' },
  { id: 'wood', name: '檀木茶席', swatch: 'radial-gradient(circle at 40% 35%, #5c3a25, #2a180f 75%)', rim: '#d1a45b' },
  { id: 'ink', name: '墨砚玄黑', swatch: 'radial-gradient(circle at 40% 35%, #2a3036, #111418 75%)', rim: '#b89b5e' }
]

export const POKER_THEMES: { id: PokerTheme; name: string }[] = [
  { id: 'classic', name: '经典角标' },
  { id: 'minimal', name: '大字极简' },
  { id: 'fourcolor', name: '四色花色' },
  { id: 'obsidian', name: '暗金夜览' }
]

export const PAOHUZI_THEMES: { id: PaohuziTheme; name: string }[] = [
  { id: 'ivory', name: '宣纸古韵' },
  { id: 'jade', name: '玉质浮雕' },
  { id: 'bamboo', name: '竹韵素简' },
  { id: 'ebony', name: '墨玉暗金' }
]

const TABLE_IDS = new Set<string>(TABLE_THEMES.map((t) => t.id))
const POKER_IDS = new Set<string>(POKER_THEMES.map((t) => t.id))
const PAOHUZI_IDS = new Set<string>(PAOHUZI_THEMES.map((t) => t.id))

export function normalizeSettings(raw: unknown): Settings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    sound: v.sound !== false,
    tableTheme: TABLE_IDS.has(String(v.tableTheme)) ? (v.tableTheme as TableTheme) : 'emerald',
    pokerTheme: POKER_IDS.has(String(v.pokerTheme)) ? (v.pokerTheme as PokerTheme) : 'classic',
    paohuziTheme: PAOHUZI_IDS.has(String(v.paohuziTheme)) ? (v.paohuziTheme as PaohuziTheme) : 'ivory'
  }
}

export function applyThemeAttributes(v: Settings) {
  if (typeof document === 'undefined' || !document.documentElement) return
  const el = document.documentElement
  el.dataset.table = v.tableTheme
  el.dataset.poker = v.pokerTheme
  el.dataset.paohuzi = v.paohuziTheme
}
