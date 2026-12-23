import type { PaohuziView } from './types'

interface Round {
  gameId: string
  turnSeat: number
  deadline: number
  hand: number[]
  handCounts: number[]
  paohuzi: PaohuziView | null
}

interface Update {
  gameId: string
  turnSeat: number
  deadline: number
  hand?: number[]
  handCounts?: number[]
  paohuzi: Partial<PaohuziView> & { step: number }
}

// 增量只对上一帧有效。跨步时等 2040 重建，避免混用两局的牌。
export function applyPaohuziUpdate(game: Round, update: Update) {
  const prev = game.paohuzi
  if (!prev || game.gameId !== update.gameId || update.paohuzi.step !== prev.step + 1) return false
  game.turnSeat = update.turnSeat
  game.deadline = update.deadline
  if (update.hand) game.hand = update.hand
  if (update.handCounts) game.handCounts = update.handCounts
  game.paohuzi = { ...prev, ...update.paohuzi }
  return true
}
