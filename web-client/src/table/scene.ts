import { Application, Graphics, type Sprite } from 'pixi.js'
import { autorun } from 'mobx'
import { store } from '../stores/game'
import { screenState } from '../game/fullscreen'
import { ws } from '../api/ws'
import { gameDef, seatSides, type SeatSide } from '../games/registry'
import { Art, label, rect } from './art'
import { seatSpace, type Box } from './layout'
import { Session, name } from './Session'
import { drawSandaha } from '../games/sandaha/scene'
import { drawPaohuzi } from '../games/paohuzi/scene'

const { room, game } = store
export type Stage = {
  art: Art
  width: number
  height: number
  compact: boolean
  seats: Box[]
  side: (seat: number) => SeatSide
  animate: (item: Sprite, from: Box, to: Box, delay?: number, duration?: number, landed?: Sprite) => void
}

function seat(art: Art, i: number, side: SeatSide, w: number, h: number, field: number, active: boolean) {
  const player = room.seats.find((s) => s.seat === i)
  const mine = side === 'bottom'
  const compact = h < 470 || w < 760
  const height = compact ? 38 : 50
  const width = Math.min(seatSpace(w) - 12, compact ? 119 : 164)
  const x = mine ? 12 : side === 'top' ? (w - width) / 2 : side === 'right' ? w - width - 10 : 10
  const y = mine ? h - height - 12 : side === 'top' ? (compact ? 5 : 10) : Math.max(4, (field - height) * 0.5)
  const b = { x, y, w: width, h: height }
  if (!player) return b
  const nick = player.nickname.replace(/^AI·/, '')
  const marker = game.dealerSeat === i ? '庄' : game.baofuSeats.includes(i) ? '副' : ''
  const score = player.score ?? 0
  const flag = game.trustee[i] ? '托' : player.robot ? 'AI' : !player.online ? '离线' : ''
  const count = mine ? 0 : game.handCounts[i] || 0
  const key = JSON.stringify(['seat', nick, score, flag, marker, active, count])
  art.sprite(key, b, (c, w, h) => {
    const size = h - 10
    const cx = h / 2
    rect(c, 1, 1, w - 2, h - 2, cx, '#061615df', active ? '#f0cd67' : '#9fb4a844', active ? 2 : 1)
    rect(c, 5, 5, size, size, cx, '#1c493e', '#ae8a49')
    label(c, nick.slice(0, 1), cx, cx + 1, size * 0.47, '#f5de9b')
    if (marker) {
      const dealer = marker === '庄'
      rect(c, w - 19, h - 17, 16, 15, 4, dealer ? '#b62521' : '#12635a', dealer ? '#ffd77b' : '#a4f3e2')
      label(c, marker, w - 11, h - 9, 11, dealer ? '#fff5cd' : '#e4fff9')
    }
    const left = h + (compact ? 1 : 4)
    const right = w - (flag ? (compact ? 23 : 27) : 9)
    c.font = 'bold ' + (compact ? 11 : 14) + 'px "Microsoft YaHei",sans-serif'
    let value = nick
    while (value.length > 1 && c.measureText(value).width > right - left) value = value.slice(0, -1)
    label(c, value, left + (right - left) / 2, h * 0.34, compact ? 11 : 14, '#fff9e5', undefined, right - left)
    if (flag) {
      const color = flag === '托' ? '#ffbd68' : '#b2bbff'
      label(c, flag, w - (compact ? 13 : 16), h * 0.34, 10, color, undefined, compact ? 16 : 20)
    }
    const scoreText = (score > 0 ? '+' : '') + score
    const scoreRight = w - (marker ? 21 : 8)
    label(
      c,
      (count ? count + '张  ' : '') + scoreText,
      (left + scoreRight) / 2,
      h * 0.7,
      compact ? 10 : 12,
      score > 0 ? '#79e9b4' : score < 0 ? '#ff9d97' : '#d3ded5',
      undefined,
      scoreRight - left
    )
  })
  return b
}

export function mountScene(app: Application, session: Session) {
  const art = new Art()
  const overlay = new Graphics()
  app.stage.addChild(art.layer, overlay)
  let raf = 0
  let stamp = '',
    start = 0
  let frames: Array<(elapsed: number) => boolean> = []
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const animate: Stage['animate'] = (item, from, to, delay = 0, duration = 230, landed) => {
    if (landed) landed.visible = false
    function frame(time: number) {
      if (time < delay) return true
      if (landed && time >= delay + duration) {
        item.visible = false
        landed.visible = true
        return false
      }
      const t = 1 - Math.pow(1 - Math.min(1, (time - delay) / duration), 3)
      art.place(item, {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        w: from.w + (to.w - from.w) * t,
        h: from.h + (to.h - from.h) * t
      })
      return t < 1
    }
    if (reduced.matches) frame(delay + duration)
    else frames.push(frame)
  }
  function tick() {
    const elapsed = performance.now() - start
    let playing = false
    for (const f of frames) if (f(elapsed)) playing = true
    app.render()
    if (playing) raf = requestAnimationFrame(tick)
  }

  const ring = new Graphics()
  app.stage.addChild(ring)
  let active: Box | undefined
  const drawRing = () => {
    ring.clear()
    if (!active || !game.deadline) return
    const left = game.deadline - Date.now() - ws.serverOffset
    const angle = Math.PI * 2 * Math.min(1, Math.max(0, left / (session.seconds * 1000)))
    const r = active.h / 2
    if (angle === 0) {
      active = undefined
      return
    }
    ring
      .arc(active.x + r, active.y + r, r - 3, -Math.PI / 2, angle - Math.PI / 2)
      .stroke({ width: 2.5, color: left < 5000 ? 0xff685e : 0xffdd72 })
  }
  const draw = () => {
    const { width: w, height: h, hand, field, actor, drag } = session
    if (w < 1 || h < 1) return
    const r = screenState.pixelRatio
    if (
      app.canvas.width !== Math.round(w * r) ||
      app.canvas.height !== Math.round(h * r) ||
      app.renderer.resolution !== r
    ) {
      app.renderer.resize(w, h, r)
    }
    art.resolution = r
    cancelAnimationFrame(raf)
    const key = [game.gameId, game.phase, game.paohuzi?.step, store.ui.playTick].join('/')
    if (key !== stamp) {
      stamp = key
      start = performance.now()
    }
    frames = []
    overlay.clear()
    art.felt(w, h)
    const n = gameDef(room.gameType).players
    const sides = seatSides(n)
    const side = (i: number) => sides[(i - room.yourSeat + n) % n]
    const seats = Array.from({ length: n }, (_, i) => seat(art, i, side(i), w, h, field, i === actor))
    const stage = { art, width: w, height: field, compact: h < 470, seats, side, animate }
    if (session.words) drawPaohuzi(stage, session.notice)
    else drawSandaha(stage)
    active = seats[actor]
    drawRing()
    for (const t of hand.tiles) {
      const item = session.words
        ? art.tile(t.face, t, t.selected, t.disabled)
        : art.poker(t.face, t, t.selected, t.disabled)
      if (drag?.tile.col === t.col && drag.tile.row === t.row) item.alpha = 0.38
      if (t.selected && session.words)
        overlay.roundRect(t.x - 1, t.y - 1, t.w + 2, t.h + 2, 4).stroke({ width: 2, color: 0xfbd867 })
    }
    if (drag) {
      const { tile: t, drop } = drag
      if (drop && 'gap' in drop) {
        const next = hand.tiles.find((a) => a.col === drop.gap)
        const x = next ? next.x - 3 : hand.tiles.at(-1)!.x + t.w + 3
        overlay
          .moveTo(x, h - hand.height + 12)
          .lineTo(x, h - 8)
          .stroke({ color: 0xffd872, width: 3 })
      } else if (drop) {
        const col = hand.tiles.filter((a) => a.col === drop.col)
        const first = col[0]
        if (first)
          overlay
            .roundRect(first.x - 2, first.y - 2, first.w + 4, h - first.y - 5, 4)
            .stroke({ color: 0xffd872, width: 2 })
      }
      art.tile(t.face, { x: drag.x - t.w / 2, y: drag.y - t.w * 1.35, w: t.w, h: t.w * 1.9 }, true)
    }
    art.finish()
    tick()
  }
  const stop = autorun(draw)
  // 仅活动回合刷新倒计时。牌桌外无渲染循环。
  const interval = setInterval(() => {
    if (active && game.deadline && !document.hidden) {
      drawRing()
      app.render()
    }
  }, 250)
  return () => {
    stop()
    clearInterval(interval)
    cancelAnimationFrame(raf)
    art.destroy()
    overlay.destroy()
    ring.destroy()
  }
}
