import { store } from '../../stores/game'
import type { Stage } from '../../table/scene'

export function drawSandaha({ art, vfx, reduced, width: w, height: h, side, seats, compact, animate }: Stage) {
  const { game: g } = store
  for (const seat of g.bigCalls) {
    const b = seats[seat]
    const edge = side(seat)
    const top = edge === 'top'
    // 窄桌两侧头像上方可能是对家的牌型，喊大标记移到头像下方。
    const below = (edge === 'left' || edge === 'right') && w < 500 && b.y < 76
    art.pill(top ? b.x + b.w + 23 : b.x + b.w / 2, top ? b.y + b.h / 2 : below ? b.y + b.h + 17 : b.y - 17,
      '大', '#ffe782', compact ? 14 : 17)
  }
  if (g.phase === 'BIDDING' || g.phase === 'DECLARE_TRUMP') {
    for (const [i, score] of g.bidActions.entries()) {
      if (score < 0) continue
      const b = seats[i]
      if (!b) continue
      const s = side(i)
      const x = s === 'bottom' ? b.x + b.w / 2 : s === 'right' ? b.x - 32 : b.x + b.w + 32
      art.pill(
        x,
        s === 'bottom' ? Math.min(b.y - 16, h - 14) : b.y + b.h / 2,
        score ? score + '分' : '不叫',
        undefined,
        12
      )
    }
  }
  if (!g.tablePlays.length) return
  const top = seats.find((_, k) => side(k) === 'top')!
  const pad = top.y + top.h + 4
  const size = compact ? 12 : 15
  const offset = Math.ceil(size * 0.85) + 4
  // 横屏高度不足时，把对家的牌型放到头像旁，留出中间一行给自己的牌型。
  const short = h - pad < 230
  const maxHeight = (h - pad - 9 - offset * (short ? 2 : 4)) / 2
  // 四家张数相同。左右各留一列，上下共用中间列，长连对只收紧牌间距。
  const available = (w - 2 * (top.w + 20) - 16) / 3
  const count = g.tablePlays[0].cardIds.length
  const cw = Math.max(21, Math.min(86, w * 0.069, maxHeight / 1.38, available / (1 + 0.65 * Math.min(6, count - 1))))
  const ch = cw * 1.38
  const step = count > 1 ? Math.min(cw * 0.77, (available - cw) / (count - 1)) : 0
  const len = cw + (count - 1) * step
  const winSeatBox = g.awaitingNewTrick && g.trickWinnerSeat >= 0 ? seats[g.trickWinnerSeat] : null
  for (const { seat: i, cardIds: cards, label } of g.tablePlays) {
    const edge = side(i),
      b = seats[i]
    const x = edge === 'left' ? b.x + b.w + 10 : edge === 'right' ? b.x - 10 - len : (w - len) / 2
    const y = edge === 'top' ? pad : edge === 'bottom' ? h - ch - 3 : (h - ch) / 2
    const tilt = edge === 'left' ? -0.07 : edge === 'right' ? 0.07 : edge === 'bottom' ? 0.04 : -0.04
    const isFresh = store.ui.lastPlayed?.seat === i && !g.awaitingNewTrick
    for (const [j, id] of cards.entries()) {
      const target = { x: x + step * j, y, w: cw, h: ch }
      const sprite = art.poker(id, target, g.awaitingNewTrick && g.trickWinnerSeat === i, false, g.trump)
      if (isFresh) {
        animate(
          sprite,
          { x: b.x + b.w / 2 - cw * 0.3, y: b.y + b.h / 2 - ch * 0.3, w: cw * 0.65, h: ch * 0.65 },
          target,
          j * 22,
          230,
          undefined,
          {
            arc: compact ? 14 : 22,
            tilt,
            onLand:
              !reduced && j === cards.length - 1
                ? () => vfx.ripple(x + len / 2, y + ch / 2, 0xf2d479, compact ? 28 : 40, 360)
                : undefined
          }
        )
      } else if (winSeatBox) {
        // 本轮胜负揭晓停顿 720ms 后，所有桌牌弧线收拢飞向赢家座位
        const dest = {
          x: winSeatBox.x + winSeatBox.w / 2 - cw * 0.28,
          y: winSeatBox.y + winSeatBox.h / 2 - ch * 0.28,
          w: cw * 0.56,
          h: ch * 0.56
        }
        animate(sprite, target, dest, 720 + j * 18, 340, undefined, { arc: compact ? 14 : 24, fadeOut: true })
      }
    }
    // 仅在画面上绘制有战术信息量的牌型标牌，省略肉眼可见的纯“单张/对子”冗余胶囊（读屏仍完整保留）
    if (label && label !== '对子' && label !== '单张') {
      const color = i === g.tablePlays[0].seat ? '#ffe18b' : '#a4f3e2'
      if (edge === 'top' && short) {
        const half = 8 + label.length * size / 2
        const right = b.x + b.w + (g.bigCalls.includes(i) ? 47 : 8)
        art.pill(right + 2 * half <= w - 6 ? right + half : b.x - 8 - half, b.y + b.h / 2, label, color, size)
      } else {
        art.pill(x + len / 2, edge === 'bottom' ? y - offset : y + ch + offset, label, color, size)
      }
    }
    if (reduced && g.awaitingNewTrick && g.trickWinnerSeat === i && i !== g.dealerSeat && g.trickWinnerPoints > 0)
      art.pill(x + len / 2, y + ch / 2, '+' + g.trickWinnerPoints + ' 分', '#84f5c4', compact ? 12 : 15)
  }
}
