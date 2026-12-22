import { store } from '../../stores/game'
import type { Stage } from '../../table/scene'

export function drawSandaha({ art, width: w, height: h, side, seats, compact, animate }: Stage) {
  const { game: g } = store
  for (const seat of g.bigCalls) {
    const b = seats[seat]
    const top = side(seat) === 'top'
    art.pill(top ? b.x + b.w + 23 : b.x + b.w / 2, top ? b.y + b.h / 2 : b.y - 17,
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
  const plays = new Map<number, number[]>()
  for (const p of g.tablePlays) plays.set(p.seat, [...(plays.get(p.seat) ?? []), ...p.cardIds])
  for (const [i, cards] of plays) {
    const edge = side(i),
      b = seats[i]
    const top = seats.find((_, k) => side(k) === 'top')
    const pad = top ? top.y + top.h + 4 : 0
    const horizontal = edge === 'left' || edge === 'right'
    const available = horizontal ? w * 0.45 - b.w - 20 : w * 0.44
    const cw = Math.max(
      21,
      Math.min(86, w * 0.069, (h - pad - 9) / 2.78, available / (Math.min(6, cards.length) * 0.78 + 0.22))
    )
    const ch = cw * 1.38
    const step = Math.min(cw * 0.77, (available - cw) / Math.max(1, cards.length - 1))
    const len = cw + (cards.length - 1) * step
    const x = edge === 'left' ? b.x + b.w + 10 : edge === 'right' ? b.x - 10 - len : (w - len) / 2
    const y = edge === 'top' ? pad : edge === 'bottom' ? h - ch - 3 : (h - ch) / 2
    for (const [j, id] of cards.entries()) {
      const target = { x: x + step * j, y, w: cw, h: ch }
      const sprite = art.poker(id, target, g.awaitingNewTrick && g.trickWinnerSeat === i)
      if (store.ui.lastPlayed?.seat === i)
        animate(sprite, { x: b.x + b.w / 2, y: b.y + b.h / 2, w: cw * 0.65, h: ch * 0.65 }, target)
    }
    if (g.awaitingNewTrick && g.trickWinnerSeat === i && i !== g.dealerSeat && g.trickWinnerPoints > 0)
      art.pill(x + len / 2, y + ch / 2, '+' + g.trickWinnerPoints + ' 分', '#84f5c4', compact ? 12 : 15)
  }
}
