import { store } from '../../stores/game'
import { settings } from '../../game/settings'
import type { Stage } from '../../table/scene'
import { label, rect } from '../../table/art'
import { name, type Session } from '../../table/Session'
import type { Box } from '../../table/layout'

export function drawPaohuzi(
  { art, vfx, reduced, width: w, height: h, side, seats, compact, animate }: Stage,
  notice: Session['notice']
) {
  const p = store.game.paohuzi
  if (!p) return
  const short = h <= 330
  const tile = Math.max(20, short ? Math.min(54, w * 0.06, (h - 52) / 2.35) : Math.min(72, h * 0.15 - 13))
  const middle = h / 2 + (short ? 21 : 26)
  const deckWidth = Math.max(27, tile * 0.84)
  // 小屏下给操作提示预留一行，牌墩位置不随提醒出现或消失而改变。
  const unit = compact ? 15 : 21
  const noticeY = short ? h - unit * 0.68 - 3 : Math.min(h * 0.28, 98)
  const deckBottom = short ? noticeY - unit * 0.68 - 4 : h
  const deckHeight = Math.max(24, Math.min(tile * 1.6, deckBottom - (compact ? 46 : 64)))
  const center = {
    x: (w - deckWidth) / 2,
    y: Math.min(middle - deckHeight / 2, deckBottom - deckHeight),
    w: deckWidth,
    h: deckHeight
  }
  art.sprite(
    'stock-v2-' + settings.paohuziTheme + '-' + p.remaining,
    center,
    (c, w, h) => {
      const css = getComputedStyle(document.documentElement)
      const backColor = css.getPropertyValue('--ph-back').trim() || '#08231c'
      const rimColor = css.getPropertyValue('--ph-back-border').trim() || '#cfa54b'
      const layers = Math.max(1, Math.min(6, Math.ceil(p.remaining / 4)))
      const r = Math.max(3, w * 0.1)
      const pw = w - 6
      const ph = h * 0.92 - layers
      // 底层牌墩阴影
      c.save()
      c.shadowColor = 'rgba(0, 0, 0, 0.55)'
      c.shadowBlur = 10
      c.shadowOffsetY = 4
      rect(c, 3, h - ph - 1, pw, ph, r, '#c8b48b')
      c.restore()

      // 逐层宣纸侧边厚感
      for (let i = layers - 1; i >= 1; i--) {
        const y = h - ph - 1 - i * 1.3
        rect(c, 3, y, pw, ph, r, i % 2 ? '#e5d4ae' : '#c9b283', '#755e3644', 0.6)
      }

      // 顶牌漆面牌背（随字牌主题自适应） + 回纹菱格
      const topY = h - ph - 1 - layers * 1.3
      rect(c, 3, topY, pw, ph, r, backColor, rimColor, 1.2)

      c.save()
      c.beginPath()
      c.roundRect(4.5, topY + 1.5, pw - 3, ph - 3, Math.max(2, r - 1))
      c.clip()
      c.strokeStyle = 'rgba(235, 202, 120, 0.22)'
      c.lineWidth = 0.75
      for (let i = -ph; i < pw + ph; i += 6) {
        c.beginPath()
        c.moveTo(3 + i, topY)
        c.lineTo(3 + i + ph, topY + ph)
        c.moveTo(3 + i, topY)
        c.lineTo(3 + i - ph, topY + ph)
        c.stroke()
      }
      c.restore()

      // 中央鎏金余牌圆徽
      const cx = 3 + pw / 2
      const cy = topY + ph / 2
      const cr = Math.min(pw * 0.36, ph * 0.25, 16)
      c.beginPath()
      c.arc(cx, cy, cr, 0, Math.PI * 2)
      c.fillStyle = 'rgba(6, 20, 18, 0.88)'
      c.fill()
      c.strokeStyle = '#e5c166'
      c.lineWidth = 1.1
      c.stroke()
      label(c, String(p.remaining), cx, cy + 0.5, Math.max(10, cr * 1.1), '#fae3a2', '"DIN Alternate","Microsoft YaHei",sans-serif', cr * 1.8)
    },
    art.resolution,
    6
  )
  let destination: Box | undefined
  for (let i = 0; i < 4; i++) {
    const s = side(i),
      b = seats[i]
    const top = s === 'top',
      bottom = s === 'bottom',
      left = s === 'left',
      right = s === 'right'
    const cards = p.discards[i]
    const size = Math.min(25, Math.max(13, w * 0.023), (w * 0.255) / Math.max(1, cards.length) - 2)
    const inset = Math.min(20, w * 0.014)
    const start = left || top ? inset : w - inset - (size + 2) * cards.length + 2
    for (const [j, face] of cards.entries()) {
      const slot = {
        x: start + j * (size + 2),
        y: top || right ? inset : h - inset - size * 1.3,
        w: size,
        h: size * 1.3
      }
      if (i === p.source && p.autoDraw && j === cards.length - 1) destination = slot
      else art.tile(face, slot)
    }
    const row = p.melds[i]
    const mw = Math.min(23, Math.max(12, w * 0.019), short ? Math.max(12, h * 0.114) : 23, bottom ? 15 : 23)
    const x0 = left
      ? b.x + b.w + 6
      : right
        ? b.x - 6 - (mw + 3) * row.length
        : top
          ? b.x - 7 - (mw + 3) * row.length
          : Math.max(inset, w / 2 - Math.min(w * 0.235, 155) - (mw + 3) * row.length)
    row.forEach((group, j) => {
      const y0 = top ? 5 : bottom ? h + 3 : (h - group.cards.length * mw * 0.94) / 2
      group.cards.forEach((face, k) =>
        art.tile(face, { x: x0 + j * (mw + 3), y: y0 + k * mw * 0.94, w: mw, h: mw * 0.92 }, false)
      )
    })

    // 座位标记避开头像和倒计时。横屏较矮时，两侧座位上方留给弃牌。
    const showing = i === p.source && (p.face !== -1 || !!destination)
    const action = notice?.seat === i ? notice.action : showing ? (p.drawn ? '摸' : '出') : ''
    if (action) {
      let x = b.x + b.w / 2
      let y = b.y - 15
      if (top) {
        x = b.x + b.w + 26
        y = b.y + b.h / 2
      } else if (!bottom && y < inset + size * 1.3 + 15) {
        const offset = (mw + 3) * row.length + 28
        x = left ? b.x + b.w + offset : b.x - offset
        y = b.y + b.h / 2
      }
      art.pill(x, y, action, action === '摸' ? '#ffe393' : '#97eee0', compact ? 12 : 14)
    }
  }
  const from = seats[p.source]
  if (from && (p.face !== -1 || destination)) {
    const face = destination ? p.discards[p.source].at(-1)! : p.face
    const direction = side(p.source)
    const dir = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[direction]
    const dx = dir[0] * w * (short ? 0.11 : 0.15) - (short ? dir[1] * tile * 1.27 : 0)
    const dy = dir[1] * (short ? h * 0.02 : h * 0.33 - 23)
    const pos = { x: w / 2 + dx - tile / 2, y: middle + dy - tile * 0.965, w: tile, h: tile * 1.93 }
    // 无人接牌时也先绘制完整大牌，不能把角落的小牌纹理拉伸到桌心。
    const card = art.tile(face, pos)
    const origin = p.drawn ? center : { x: from.x + from.w / 2, y: from.y + from.h / 2, w: tile * 0.6, h: tile }
    // 询问下一位时，桌上仍是同一张牌。
    const passed = p.lastAction === '过'
    const tilt = direction === 'left' ? -0.06 : direction === 'right' ? 0.06 : 0.03
    if (!passed) {
      animate(card, origin, pos, 0, 240, undefined, {
        arc: compact ? 14 : 20,
        tilt,
        onLand: !reduced
          ? () => vfx.ripple(pos.x + pos.w / 2, pos.y + pos.h / 2, p.drawn ? 0xf5d77e : 0x8de8d4, compact ? 26 : 38, 360)
          : undefined
      })
    }
    // 落定后切回原尺寸的角牌，避免将长牌字形压扁。
    if (destination)
      animate(card, pos, destination, passed ? 0 : 790, 260, art.tile(face, destination), {
        arc: compact ? 10 : 16
      })
    if (!destination) {
      const x = pos.x + tile / 2 + dir[0] * (tile / 2 + 6)
      const y = pos.y + pos.h / 2 + dir[1] * (pos.h / 2 + 5)
      art.sprite('arrow-' + direction, { x: x - 5, y: y - 5, w: 10, h: 10 }, (c) => {
        c.translate(5, 5)
        c.rotate(Math.atan2(dir[1], dir[0]))
        c.fillStyle = '#ffdf83'
        c.beginPath()
        c.moveTo(-3, -5)
        c.lineTo(4, 0)
        c.lineTo(-3, 5)
        c.fill()
      })
    }
  }
  if (notice) {
    const who = name(notice.seat).slice(0, 7) + ' ' + notice.action
    const len = who.length * (compact ? 12 : 14) + 20
    const x = (w - len - notice.cards.length * (unit + 2)) / 2
    art.pill(x + len / 2, noticeY, who, '#a1f3df', compact ? 12 : 14)
    notice.cards.forEach((f, j) =>
      art.tile(f, { x: x + len + j * (unit + 2), y: noticeY - unit * 0.68, w: unit, h: unit * 1.36 })
    )
  }
}
