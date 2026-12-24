import { Application, Container, Graphics, type Sprite } from 'pixi.js'
import { autorun } from 'mobx'
import { store } from '../stores/game'
import { CARD_BY_ID, cardText } from '../data/cards'
import { screenState } from '../game/fullscreen'
import { ws } from '../api/ws'
import { gameDef, seatSides, type SeatSide } from '../games/registry'
import { Art, label, rect } from './art'
import { drawAvatar } from './vectors'
import { VfxLayer } from './vfx'
import { seatSpace, type Box } from './layout'
import { Session } from './Session'
import { drawSandaha } from '../games/sandaha/scene'
import { drawPaohuzi } from '../games/paohuzi/scene'

const { room, game } = store
export interface AnimOpts {
  arc?: number
  tilt?: number
  fadeOut?: boolean
  onLand?: () => void
}
export type Stage = {
  art: Art
  vfx: VfxLayer
  reduced: boolean
  width: number
  height: number
  compact: boolean
  seats: Box[]
  side: (seat: number) => SeatSide
  animate: (
    item: Sprite,
    from: Box,
    to: Box,
    delay?: number,
    duration?: number,
    landed?: Sprite,
    opts?: AnimOpts
  ) => void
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
  const dealer = marker === '庄'
  const key = JSON.stringify(['seat-v2', nick, score, flag, marker, active, count, player.online])
  art.sprite(
    key,
    b,
    (c, w, h) => {
      const cx = h / 2
      const avR = (h - 10) / 2

      // 1. 漆面名牌底板 + 行动态柔和暖金外发光
      c.save()
      if (active) {
        c.shadowColor = 'rgba(244, 206, 102, 0.52)'
        c.shadowBlur = 12
        c.shadowOffsetY = 0
      } else {
        c.shadowColor = 'rgba(0, 0, 0, 0.48)'
        c.shadowBlur = 8
        c.shadowOffsetY = 2.5
      }
      const bg = c.createLinearGradient(0, 0, 0, h)
      if (active) {
        bg.addColorStop(0, 'rgba(15, 42, 36, 0.94)')
        bg.addColorStop(1, 'rgba(7, 22, 21, 0.96)')
      } else {
        bg.addColorStop(0, 'rgba(9, 27, 26, 0.90)')
        bg.addColorStop(1, 'rgba(4, 14, 15, 0.94)')
      }
      rect(c, 1, 1, w - 2, h - 2, cx, bg)
      c.restore()

      // 外圈描金丝线与顶部柔和反光
      rect(
        c,
        1,
        1,
        w - 2,
        h - 2,
        cx,
        'transparent',
        active ? '#f2cf6c' : dealer ? 'rgba(218, 178, 76, 0.56)' : 'rgba(182, 196, 184, 0.24)',
        active ? 1.8 : 1
      )
      c.strokeStyle = 'rgba(255, 244, 210, 0.14)'
      c.lineWidth = 0.8
      c.beginPath()
      c.moveTo(cx, 2)
      c.lineTo(w - cx, 2)
      c.stroke()

      // 2. 湖湘雅集国风珐琅头像
      c.save()
      if (!player.online) c.globalAlpha = 0.55
      drawAvatar(c, cx, cx, avR, nick, dealer)
      c.restore()

      // 3. 朱砂方印（庄） / 青玉小印（副）
      if (marker) {
        const mw = compact ? 15 : 17
        const mh = compact ? 14 : 16
        const mx = w - mw - 3
        const my = h - mh - 2
        const fill = dealer ? '#b32320' : '#135f56'
        const rim = dealer ? '#f5cf74' : '#96e8d6'
        rect(c, mx, my, mw, mh, 3.5, fill, rim, 1)
        label(
          c,
          marker,
          mx + mw / 2,
          my + mh / 2 + 0.5,
          compact ? 10 : 11,
          dealer ? '#fff3c8' : '#e6fff9',
          '"STKaiti","KaiTi","Songti SC",serif'
        )
      }

      // 4. 玩家昵称与状态角标（AI / 托 / 离线）
      const left = h + (compact ? 2 : 5)
      const right = w - (flag ? (compact ? 25 : 30) : 9)
      c.font = 'bold ' + (compact ? 11 : 13.5) + 'px "Microsoft YaHei","PingFang SC",sans-serif'
      let value = nick
      while (value.length > 1 && c.measureText(value).width > right - left) value = value.slice(0, -1)
      label(c, value, left + (right - left) / 2, h * 0.34, compact ? 11 : 13.5, '#f8f1dc', undefined, right - left)

      if (flag) {
        const fw = compact ? 18 : 22
        const fh = compact ? 12 : 14
        const fx = w - fw - 4
        const fy = h * 0.34 - fh / 2
        const fBg =
          flag === '托'
            ? 'rgba(245, 178, 72, 0.2)'
            : flag === '离线'
              ? 'rgba(229, 72, 77, 0.22)'
              : 'rgba(148, 166, 255, 0.16)'
        const fFg = flag === '托' ? '#ffc875' : flag === '离线' ? '#ff9d9d' : '#b7c2ff'
        rect(c, fx, fy, fw, fh, fh / 2, fBg, fFg + '55', 0.7)
        label(c, flag, fx + fw / 2, fy + fh / 2 + 0.5, compact ? 8.5 : 9.5, fFg, undefined, fw - 2)
      }

      // 5. 余牌张数与积分
      const scoreText = (score > 0 ? '+' : '') + score
      const scoreRight = w - (marker ? (compact ? 20 : 23) : 8)
      const info = (count ? count + '张 · ' : '') + scoreText
      label(
        c,
        info,
        (left + scoreRight) / 2,
        h * 0.71,
        compact ? 10 : 11.5,
        score > 0 ? '#7ae4b1' : score < 0 ? '#ff9b96' : '#c6d4cc',
        '"DIN Alternate","Bahnschrift","Microsoft YaHei",sans-serif',
        scoreRight - left
      )
    },
    art.resolution,
    8
  )
  return b
}

export function mountScene(app: Application, session: Session) {
  const art = new Art()
  const overlay = new Graphics()
  const ring = new Graphics()
  const boardRoot = new Container()
  const vfx = new VfxLayer()
  boardRoot.addChild(art.layer, overlay, ring)
  app.stage.addChild(boardRoot, vfx.root)
  let raf = 0
  let stamp = '',
    start = 0
  let frames: Array<(elapsed: number) => boolean> = []
  const handAnim = new Map<string, { x: number; y: number }>()
  let lastHandGame = ''
  let dealtGameId = ''
  let lastVfxPlayTick = store.ui.playTick
  let lastVfxTrickTick = store.ui.trickTick
  let lastVfxUndercutTick = store.ui.undercutTick
  let lastVfxPhzKey = game.gameId + '/' + (game.paohuzi?.step ?? -1)
  let prevBigCalls = new Set<number>(game.bigCalls)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const animate: Stage['animate'] = (item, from, to, delay = 0, duration = 230, landed, opts) => {
    if (landed) landed.visible = false
    let landedFired = false
    const arc = opts?.arc ?? 0
    const tilt = opts?.tilt ?? 0
    const fadeOut = !!opts?.fadeOut
    const onLand = opts?.onLand
    function frame(time: number) {
      if (time < delay) return true
      const raw = Math.min(1, (time - delay) / duration)
      if (landed && raw >= 1) {
        item.visible = false
        item.rotation = 0
        item.alpha = 1
        landed.visible = true
        if (!landedFired) {
          landedFired = true
          onLand?.()
        }
        return false
      }
      const t = 1 - Math.pow(1 - raw, 3)
      const lift = arc ? Math.sin(raw * Math.PI) * arc : 0
      // 落桌前轻微回弹感（克制在 3% 内）
      const punch = !fadeOut && raw > 0.78 && raw < 1 ? 1 - Math.sin(((raw - 0.78) / 0.22) * Math.PI) * 0.03 : 1
      const w = (from.w + (to.w - from.w) * t) * punch
      const h = (from.h + (to.h - from.h) * t) * punch
      const cx = from.x + (to.x - from.x) * t + (from.w + (to.w - from.w) * t - w) * 0.5
      const cy = from.y + (to.y - from.y) * t - lift + (from.h + (to.h - from.h) * t - h) * 0.5
      art.place(item, { x: cx, y: cy, w, h })
      if (tilt) item.rotation = tilt * (1 - t)
      if (fadeOut) item.alpha = raw > 0.5 ? Math.max(0, 1 - (raw - 0.5) / 0.5) : 1
      if (raw >= 1) {
        item.rotation = 0
        if (!landedFired) {
          landedFired = true
          onLand?.()
        }
        return false
      }
      return true
    }
    if (reduced.matches) frame(delay + duration)
    else frames.push(frame)
  }
  function tick() {
    const now = performance.now()
    const elapsed = now - start
    let playing = false
    for (const f of frames) if (f(elapsed)) playing = true
    if (vfx.active) {
      const { dx, dy } = vfx.update(now)
      boardRoot.position.set(dx, dy)
      playing = true
    } else if (boardRoot.x !== 0 || boardRoot.y !== 0) {
      boardRoot.position.set(0, 0)
    }
    app.render()
    if (playing) raf = requestAnimationFrame(tick)
  }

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
    const cx = active.x + r
    const cy = active.y + r
    const rad = r - 3
    const end = angle - Math.PI / 2
    const color = left < 5000 ? 0xff6b63 : 0xf4d474
    ring.arc(cx, cy, rad, 0, Math.PI * 2).stroke({ width: 2.2, color: 0x000000, alpha: 0.35 })
    ring.arc(cx, cy, rad, -Math.PI / 2, end).stroke({ width: 2.6, color })
    ring.circle(cx + Math.cos(end) * rad, cy + Math.sin(end) * rad, 2.4).fill({ color: 0xfff8dc })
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
    const key = [game.gameId, game.phase, game.paohuzi?.step, store.ui.playTick, store.ui.trickTick].join('/')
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
    const stage: Stage = { art, vfx, reduced: reduced.matches, width: w, height: field, compact: h < 470, seats, side, animate }
    if (session.words) drawPaohuzi(stage, session.notice)
    else drawSandaha(stage)

    // 高光牌型与重要事件特效联动（按 tick/step 去重，绝不因悬停或重绘重复触发）
    const fxScale = h < 470 ? 0.78 : 1
    const seatCenter = (seatIdx: number) => {
      const sb = seats[seatIdx]
      return sb ? { x: sb.x + sb.w / 2, y: sb.y + sb.h / 2 } : { x: w * 0.5, y: field * 0.45 }
    }
    if (!reduced.matches) {
      if (!session.words) {
        // 1. 三打哈出牌高光特效（拖拉机 / 毙牌 / 甩主 / 报副）
        if (store.ui.playTick !== lastVfxPlayTick) {
          lastVfxPlayTick = store.ui.playTick
          const latest = game.tablePlays.at(-1)
          if (latest) {
            const sc = seatCenter(latest.seat)
            const edge = side(latest.seat)
            const fxX = edge === 'left' ? w * 0.34 : edge === 'right' ? w * 0.66 : w * 0.5
            const fxY = edge === 'top' ? field * 0.3 : edge === 'bottom' ? field * 0.68 : field * 0.48
            const lbl = latest.label || ''
            if (lbl.includes('毙牌')) {
              vfx.slash(fxX, fxY, h < 470 ? 48 : 72)
              vfx.stamp('毙牌', fxX, fxY - 8, 'cinnabar', fxScale)
              vfx.shake(3.4, 240)
            } else if (lbl.includes('拖拉机')) {
              vfx.sweep(fxX, fxY, h < 470 ? 120 : 190)
              vfx.stamp('拖拉机', fxX, fxY - 10, 'gold', fxScale)
              vfx.shake(2.6, 220)
            } else if (lbl.includes('甩')) {
              vfx.sweep(fxX, fxY, h < 470 ? 110 : 170)
              vfx.stamp('甩主', fxX, fxY - 10, 'gold', fxScale)
              vfx.shake(2.2, 200)
            }
            if (lbl.includes('报副')) {
              vfx.stamp('报副', sc.x, sc.y - 22, 'jade', fxScale * 0.8)
            }
          }
        }
        // 2. 闲家赢分飞珠进入顶部进度条
        if (store.ui.trickTick !== lastVfxTrickTick) {
          lastVfxTrickTick = store.ui.trickTick
          if (game.awaitingNewTrick && game.trickWinnerSeat >= 0) {
            const winSeat = game.trickWinnerSeat
            const wc = seatCenter(winSeat)
            if (winSeat !== game.dealerSeat && game.trickWinnerPoints > 0) {
              vfx.flyPoints(w * 0.5, field * 0.48, w * 0.5, 8, game.trickWinnerPoints)
            } else {
              vfx.ripple(wc.x, wc.y, 0xf2d479, 44, 420)
            }
          }
        }
        // 3. 喊大印记
        for (const bs of game.bigCalls) {
          if (!prevBigCalls.has(bs)) {
            const sc = seatCenter(bs)
            vfx.stamp('喊大', sc.x, sc.y - 18, 'gold', fxScale * 0.82)
          }
        }
        prevBigCalls = new Set(game.bigCalls)
        // 4. 抠底翻倍高光
        if (store.ui.undercutTick !== lastVfxUndercutTick) {
          lastVfxUndercutTick = store.ui.undercutTick
          const mult = store.ui.undercutReveal?.mult || store.ui.undercutReveal?.undercutMult || 0
          vfx.stamp('抠底', w * 0.5, field * 0.44, 'cinnabar', fxScale * 1.15, mult > 1 ? '× ' + mult + ' 倍' : undefined, 1400)
          vfx.confetti(w, field)
          vfx.shake(3.8, 280)
        }
      } else if (game.paohuzi) {
        // 5. 跑胡子 吃/碰/偎/跑/提/胡 水墨篆印特效
        const p = game.paohuzi
        const phzKey = game.gameId + '/' + p.step
        if (phzKey !== lastVfxPhzKey) {
          lastVfxPhzKey = phzKey
          const act = p.lastAction
          if (p.step > 0 && act) {
            const sc = seatCenter(p.lastSeat)
            const cx = w * 0.5 + (sc.x - w * 0.5) * 0.42
            // 错开顶部 notice 提示条高度，避免大印遮挡文字与明牌组
            const noticeSafeY = h < 470 ? field * 0.46 : Math.max(152, field * 0.46)
            const cy = Math.max(noticeSafeY, field * 0.5 + (sc.y - field * 0.5) * 0.3)
            if (act === '胡') {
              vfx.stamp('胡牌', w * 0.5, field * 0.44, 'cinnabar', fxScale * 1.2, undefined, 1500)
              vfx.confetti(w, field)
              vfx.shake(3.4, 280)
            } else if (['提', '起提', '跑'].includes(act)) {
              vfx.stamp(act, cx, cy, 'cinnabar', fxScale, undefined, 1200)
              vfx.burst(cx, cy, 14, [0xf6d472, 0xff8c6b, 0xfff2c6], 'leaf')
              vfx.shake(3, 240)
            } else if (['吃', '碰', '偎'].includes(act)) {
              vfx.stamp(act, cx, cy, 'jade', fxScale * 0.92, undefined, 1000)
            }
          }
        }
      }
    }

    active = seats[actor]
    drawRing()
    const handScope = [game.gameId, session.words ? 'w' : 'p', Math.round(w), Math.round(h)].join(':')
    if (handScope !== lastHandGame) {
      lastHandGame = handScope
      handAnim.clear()
    }
    // 新局初发牌时启用丝滑发牌流（每局仅播一次）
    const isFreshDeal =
      !reduced.matches &&
      !!game.gameId &&
      dealtGameId !== game.gameId &&
      hand.tiles.length >= 10 &&
      (session.words ? game.paohuzi?.step === 0 : game.historyTricks.length === 0 && game.tablePlays.length === 0)
    if (isFreshDeal) dealtGameId = game.gameId

    const { hovered, pressedKey, touchPeek, nudge, previewSuit, swipePlay, swipeLift } = session
    const activePhzFace = session.words && game.paohuzi && game.paohuzi.face >= 0 ? game.paohuzi.face : -1
    const seenKeys = new Set<string>()
    for (const [idx, t] of hand.tiles.entries()) {
      const cardKey = session.tileKey(t)
      seenKeys.add(cardKey)
      const isHover = hovered === cardKey && !t.selected && !t.disabled
      const isPressed = pressedKey === cardKey
      const isSuitPreview =
        !session.words &&
        !!previewSuit &&
        (() => {
          const c = CARD_BY_ID[t.face]
          if (!c) return false
          return previewSuit === 'NONE' ? c.isConstantTrump : c.suit === previewSuit && !c.isConstantTrump
        })()
      // 跑胡子拖拽落到缝隙时，左右邻列平滑让出空间
      let spreadX = 0
      if (session.words && drag?.drop && 'gap' in drag.drop) {
        spreadX = t.col < drag.drop.gap ? -5 : 5
      }
      const extraLift =
        (t.selected ? swipeLift : 0) + (isSuitPreview ? 7 : isHover ? 5 : 0) - (isPressed ? 2 : 0)
      const target = { x: t.x + spreadX, y: t.y - extraLift, w: t.w, h: t.h }
      const prev = handAnim.get(cardKey)
      const item = session.words
        ? art.tile(t.face, target, t.selected, t.disabled)
        : art.poker(t.face, target, t.selected || isSuitPreview, t.disabled, game.trump)
      if (drag?.tile.col === t.col && drag.tile.row === t.row) item.alpha = 0.32
      // 跑胡子桌心有待响应明牌时，手牌右上角亮起极克制鎏金微珠，避免遮挡字形笔画
      if (activePhzFace >= 0 && t.face === activePhzFace && !drag) {
        overlay
          .circle(target.x + target.w - 5.5, target.y + 5.5, 2.4)
          .fill({ color: 0xf4d26b, alpha: 0.94 })
          .stroke({ width: 0.9, color: 0x0b2520, alpha: 0.7 })
      }
      // 误点不可出牌时的 130ms 极轻左右晃动（不弹窗打扰）
      if (!reduced.matches && nudge && nudge.key === cardKey) {
        const age = performance.now() - nudge.at
        if (age < 150) {
          frames.push(() => {
            const p = Math.min(1, (performance.now() - nudge.at) / 140)
            const ox = Math.sin(p * Math.PI * 3) * (1 - p) * 3.5
            art.place(item, { x: target.x + ox, y: target.y, w: target.w, h: target.h })
            return p < 1
          })
        }
      }
      if (isFreshDeal) {
        const origin = { x: w * 0.5 - t.w * 0.35, y: field * 0.45 - t.h * 0.35, w: t.w * 0.7, h: t.h * 0.7 }
        animate(item, origin, target, Math.min(165, idx * 7), 190, undefined, { arc: 16, tilt: (idx % 2 ? 1 : -1) * 0.05 })
        handAnim.set(cardKey, { x: target.x, y: target.y })
      } else if (
        !reduced.matches &&
        swipeLift === 0 &&
        prev &&
        (Math.abs(prev.x - target.x) > 0.5 || Math.abs(prev.y - target.y) > 0.5)
      ) {
        const cur = { x: prev.x, y: prev.y }
        handAnim.set(cardKey, cur)
        art.place(item, { x: cur.x, y: cur.y, w: target.w, h: target.h })
        frames.push(() => {
          cur.x += (target.x - cur.x) * 0.34
          cur.y += (target.y - cur.y) * 0.34
          const done = Math.abs(target.x - cur.x) < 0.4 && Math.abs(target.y - cur.y) < 0.4
          if (done) {
            cur.x = target.x
            cur.y = target.y
          }
          art.place(item, { x: cur.x, y: cur.y, w: target.w, h: target.h })
          return !done
        })
      } else {
        handAnim.set(cardKey, { x: target.x, y: target.y })
      }
    }
    for (const k of handAnim.keys()) {
      if (!seenKeys.has(k)) handAnim.delete(k)
    }
    if (swipePlay) {
      art.pill(w / 2, h - hand.height - 26, '松手出牌', '#ffe38a', h < 470 ? 12 : 14)
    } else if (touchPeek && !session.words) {
      // 触屏滑选防遮挡微浮标：手指上方清晰提示当前滑过的牌面，松手即消
      const meta = CARD_BY_ID[touchPeek.face]
      const red = meta && (meta.suit === 'JOKER' ? meta.rank === 21 : meta.color === '#c8102e')
      const px = Math.max(40, Math.min(w - 40, touchPeek.x))
      const py = Math.max(24, Math.min(touchPeek.y - 24, field - 18))
      art.pill(px, py, cardText(touchPeek.face), red ? '#ff9c9a' : '#fae4a4', h < 470 ? 13 : 15)
    }
    if (drag) {
      const { tile: t, drop, discard, vx } = drag
      if (drop && 'gap' in drop) {
        const next = hand.tiles.find((a) => a.col === drop.gap)
        const x = next ? next.x - 4 : hand.tiles.at(-1)!.x + t.w + 4
        const topY = h - hand.height + 10
        const barH = Math.max(24, hand.height - 18)
        overlay
          .roundRect(x - 2.5, topY, 5, barH, 2.5)
          .fill({ color: 0xf6d572, alpha: 0.28 })
          .roundRect(x - 1, topY, 2, barH, 1)
          .fill({ color: 0xffe494, alpha: 0.92 })
      } else if (drop) {
        const col = hand.tiles.filter((a) => a.col === drop.col)
        const first = col[0]
        if (first)
          overlay
            .roundRect(first.x - 3, first.y - 3, first.w + 6, h - first.y - 4, 6)
            .fill({ color: 0xf6d572, alpha: 0.1 })
            .stroke({ color: 0xffe084, width: 2 })
      }
      const dw = t.w * 1.06
      const dh = t.w * 1.96
      const dragged = art.tile(
        t.face,
        { x: drag.x - dw / 2, y: drag.y - dh * 0.68, w: dw, h: dh },
        true
      )
      dragged.rotation = Math.max(-0.14, Math.min(0.14, vx * 0.011))
      if (discard) {
        art.pill(drag.x, drag.y - dh * 0.78 - 14, '松手出牌', '#ffe38a', h < 470 ? 12 : 13.5)
      }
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
    vfx.destroy()
    art.destroy()
    overlay.destroy()
    ring.destroy()
    boardRoot.destroy()
  }
}
