/**
 * 玩法注册表：大厅、房间页、牌桌外壳都从这里读取玩法元数据。
 * 新增玩法（跑胡子 / 斗地主 / 麻将）时：
 *   1. 在 GAMES 中把 status 改为 'live'
 *   2. 在 games/<id>/ 下实现牌桌模块（复用 components/table/* 外壳）
 *   3. 在 views/TableView.vue 的 TABLES 中登记组件
 */
export type GameId = 'sandaha' | 'paohuzi' | 'doudizhu' | 'mahjong'

export interface GameDef {
  id: GameId
  name: string
  /** 座位数：决定房间页座位数与牌桌排座（3 人：下/右/左；4 人：下/右/上/左） */
  players: number
  /** 一句话卖点，大厅玩法卡片副标题 */
  tagline: string
  /** 大厅卡片字形 */
  glyph: string
  /** 坐庄类标识文字（庄 / 地主 / 庄） */
  markerLabel: string
  status: 'live' | 'soon'
}

export const PLATFORM = {
  name: '湖湘牌局',
  footer: '休闲娱乐 · 房间积分仅为虚拟数值'
}

export const GAMES: GameDef[] = [
  { id: 'sandaha', name: '三打哈', players: 4, tagline: '叫分抢庄 · 抠底翻倍', glyph: '哈', markerLabel: '庄', status: 'live' },
  { id: 'paohuzi', name: '跑胡子', players: 3, tagline: '湖南字牌 · 满胡起胡', glyph: '胡', markerLabel: '庄', status: 'soon' },
  { id: 'doudizhu', name: '斗地主', players: 3, tagline: '叫地主 · 炸弹翻倍', glyph: '斗', markerLabel: '地主', status: 'soon' },
  { id: 'mahjong', name: '麻将', players: 4, tagline: '长沙麻将 · 起手胡', glyph: '麻', markerLabel: '庄', status: 'soon' }
]

export const DEFAULT_GAME: GameId = 'sandaha'

export function gameDef(id: string | null | undefined): GameDef {
  return GAMES.find((g) => g.id === id) || GAMES[0]
}

/** 座位相对方位：rel 0 永远是自己（下方），其余按逆时针排布 */
export type SeatSide = 'bottom' | 'right' | 'top' | 'left'

export function seatSides(players: number): SeatSide[] {
  return players === 3 ? ['bottom', 'right', 'left'] : ['bottom', 'right', 'top', 'left']
}
