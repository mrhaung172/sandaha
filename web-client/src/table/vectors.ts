import type { SuitName } from '../data/cards'
import type { TableTheme } from '../game/themes'

type Brush = CanvasRenderingContext2D

// 缓存细微噪点/织纹图案，避免每次绘制桌面重复逐像素计算
const grainCache = new Map<string, CanvasPattern | null>()

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function grainPattern(c: Brush, theme: TableTheme): CanvasPattern | null {
  let pat = grainCache.get(theme)
  if (pat !== undefined) return pat
  const tile = document.createElement('canvas')
  tile.width = 72
  tile.height = 72
  const g = tile.getContext('2d')!
  let seed = theme === 'wood' ? 913 : theme === 'indigo' ? 409 : theme === 'ink' ? 733 : 211
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  if (theme === 'wood') {
    for (let y = 0; y < 72; y++) {
      const a = 0.015 + rnd() * 0.03
      g.fillStyle = rnd() > 0.5 ? `rgba(255,220,175,${a})` : `rgba(12,5,2,${a * 1.4})`
      g.fillRect(0, y, 72, 1)
    }
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(255,215,165,${0.015 + rnd() * 0.025})`
      g.fillRect(rnd() * 72, rnd() * 72, 8 + rnd() * 18, 1)
    }
  } else {
    // 细密绒布织纹 + 柔和微噪点
    for (let y = 0; y < 72; y += 2) {
      for (let x = 0; x < 72; x += 2) {
        const v = rnd()
        if (v > 0.56) {
          g.fillStyle = `rgba(255,255,255,${(v - 0.56) * 0.048})`
          g.fillRect(x, y, 1, 1)
        } else if (v < 0.42) {
          g.fillStyle = `rgba(0,0,0,${(0.42 - v) * 0.085})`
          g.fillRect(x, y, 1, 1)
        }
      }
    }
    g.strokeStyle = 'rgba(255,255,255,0.014)'
    g.lineWidth = 1
    for (let i = -72; i < 144; i += 6) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i + 72, 72)
      g.stroke()
    }
  }
  pat = c.createPattern(tile, 'repeat')
  grainCache.set(theme, pat)
  return pat
}

/** 桌角中式如意/回纹细饰 */
export function drawCornerOrnament(
  c: Brush,
  x: number,
  y: number,
  size: number,
  dx: 1 | -1,
  dy: 1 | -1,
  color: string
) {
  c.save()
  c.translate(x, y)
  c.scale(dx, dy)
  c.strokeStyle = color
  c.lineWidth = 1.25
  c.lineCap = 'round'
  c.lineJoin = 'round'
  const s = size
  c.beginPath()
  c.moveTo(0, s)
  c.lineTo(0, 0)
  c.lineTo(s, 0)
  c.moveTo(s * 0.24, s * 0.72)
  c.lineTo(s * 0.24, s * 0.24)
  c.lineTo(s * 0.72, s * 0.24)
  c.stroke()
  // 内侧细点金珠
  c.fillStyle = color
  c.beginPath()
  c.arc(s * 0.46, s * 0.46, Math.max(1.2, s * 0.08), 0, Math.PI * 2)
  c.fill()
  c.restore()
}

/** 桌心雅致湖湘云水篆印暗纹 */
export function drawTableWatermark(c: Brush, cx: number, cy: number, radius: number, color: string) {
  if (radius < 34) return
  c.save()
  c.translate(cx, cy)
  c.strokeStyle = color
  c.fillStyle = color

  // 双环细圈
  c.lineWidth = 1.2
  c.beginPath()
  c.arc(0, 0, radius, 0, Math.PI * 2)
  c.stroke()

  c.lineWidth = 0.8
  c.beginPath()
  c.arc(0, 0, radius * 0.88, 0, Math.PI * 2)
  c.stroke()

  // 四向云菱点缀
  for (let i = 0; i < 4; i++) {
    c.save()
    c.rotate((Math.PI / 2) * i)
    c.beginPath()
    c.moveTo(0, -radius * 0.94 - 3)
    c.lineTo(3, -radius * 0.94)
    c.lineTo(0, -radius * 0.94 + 3)
    c.lineTo(-3, -radius * 0.94)
    c.closePath()
    c.fill()
    c.restore()
  }

  // 下方极简湘水波纹
  c.lineWidth = 1.1
  for (let row = 0; row < 2; row++) {
    const wy = radius * (0.42 + row * 0.14)
    const span = radius * (0.48 - row * 0.12)
    c.beginPath()
    c.moveTo(-span, wy)
    c.bezierCurveTo(-span * 0.5, wy - 5, -span * 0.15, wy + 5, 0, wy)
    c.bezierCurveTo(span * 0.15, wy - 5, span * 0.5, wy + 5, span, wy)
    c.stroke()
  }

  // 中心篆意“湖湘”暗印
  c.font = `900 ${Math.round(radius * 0.44)}px "STKaiti","KaiTi","Songti SC","Noto Serif SC",serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('湖湘', 0, -radius * 0.08)

  c.font = `600 ${Math.round(radius * 0.14)}px "Songti SC","Noto Serif SC",serif`
  c.fillText('雅  集', 0, radius * 0.24)
  c.restore()
}

/** 自定义高精度矢量扑克花色，跨平台像素锐利、比例匀称 */
export function drawSuit(c: Brush, suit: SuitName, cx: number, cy: number, size: number, color: string) {
  c.save()
  c.translate(cx, cy)
  c.fillStyle = color
  const s = size * 0.5
  c.beginPath()
  if (suit === 'HEART') {
    c.moveTo(0, s * 0.88)
    c.bezierCurveTo(-s * 0.14, s * 0.68, -s * 0.98, s * 0.16, -s * 0.98, -s * 0.34)
    c.bezierCurveTo(-s * 0.98, -s * 0.82, -s * 0.46, -s * 0.98, -s * 0.16, -s * 0.64)
    c.bezierCurveTo(-s * 0.05, -s * 0.52, -s * 0.02, -s * 0.44, 0, -s * 0.36)
    c.bezierCurveTo(s * 0.02, -s * 0.44, s * 0.05, -s * 0.52, s * 0.16, -s * 0.64)
    c.bezierCurveTo(s * 0.46, -s * 0.98, s * 0.98, -s * 0.82, s * 0.98, -s * 0.34)
    c.bezierCurveTo(s * 0.98, s * 0.16, s * 0.14, s * 0.68, 0, s * 0.88)
    c.closePath()
    c.fill()
  } else if (suit === 'DIAMOND') {
    // 略带内弧收腰的精致菱形，比生硬直线更具经典扑克美感
    c.moveTo(0, -s * 0.96)
    c.quadraticCurveTo(s * 0.24, -s * 0.28, s * 0.82, 0)
    c.quadraticCurveTo(s * 0.24, s * 0.28, 0, s * 0.96)
    c.quadraticCurveTo(-s * 0.24, s * 0.28, -s * 0.82, 0)
    c.quadraticCurveTo(-s * 0.24, -s * 0.28, 0, -s * 0.96)
    c.closePath()
    c.fill()
  } else if (suit === 'SPADE') {
    c.moveTo(0, -s * 0.94)
    c.bezierCurveTo(s * 0.2, -s * 0.66, s * 0.96, -s * 0.12, s * 0.96, s * 0.32)
    c.bezierCurveTo(s * 0.96, s * 0.72, s * 0.5, s * 0.82, s * 0.18, s * 0.52)
    c.quadraticCurveTo(s * 0.16, s * 0.78, s * 0.36, s * 0.94)
    c.lineTo(-s * 0.36, s * 0.94)
    c.quadraticCurveTo(-s * 0.16, s * 0.78, -s * 0.18, s * 0.52)
    c.bezierCurveTo(-s * 0.5, s * 0.82, -s * 0.96, s * 0.72, -s * 0.96, s * 0.32)
    c.bezierCurveTo(-s * 0.96, -s * 0.12, -s * 0.2, -s * 0.66, 0, -s * 0.94)
    c.closePath()
    c.fill()
  } else if (suit === 'CLUB') {
    const r = s * 0.42
    c.arc(0, -s * 0.44, r, 0, Math.PI * 2)
    c.moveTo(-s * 0.46 + r, s * 0.12)
    c.arc(-s * 0.46, s * 0.12, r, 0, Math.PI * 2)
    c.moveTo(s * 0.46 + r, s * 0.12)
    c.arc(s * 0.46, s * 0.12, r, 0, Math.PI * 2)
    c.fill()
    // 中心连接与底座
    c.beginPath()
    c.moveTo(0, -s * 0.18)
    c.quadraticCurveTo(s * 0.14, s * 0.58, s * 0.38, s * 0.92)
    c.lineTo(-s * 0.38, s * 0.92)
    c.quadraticCurveTo(-s * 0.14, s * 0.58, 0, -s * 0.18)
    c.closePath()
    c.fill()
  } else {
    // JOKER 五角星徽
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const rad = i % 2 === 0 ? s * 0.92 : s * 0.38
      if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad)
      else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad)
    }
    c.closePath()
    c.fill()
  }
  c.restore()
}

/** 精绘大小王中心鎏金/玄墨纹章 */
export function drawJokerEmblem(
  c: Brush,
  cx: number,
  cy: number,
  size: number,
  isBig: boolean,
  darkTheme: boolean
) {
  c.save()
  c.translate(cx, cy)
  const r = size * 0.5
  const primary = isBig ? (darkTheme ? '#ff6d6a' : '#c0202b') : darkTheme ? '#e8d7a6' : '#243142'
  const gold = isBig ? '#d6a438' : darkTheme ? '#9bb5c7' : '#8a7340'

  // 外圈莲华菱环
  c.strokeStyle = gold
  c.lineWidth = Math.max(1, r * 0.07)
  c.beginPath()
  c.arc(0, 0, r * 0.92, 0, Math.PI * 2)
  c.stroke()

  c.fillStyle = isBig ? 'rgba(214,164,56,0.12)' : 'rgba(120,140,165,0.10)'
  c.beginPath()
  c.arc(0, 0, r * 0.82, 0, Math.PI * 2)
  c.fill()

  // 五峰冠冕剪影
  c.fillStyle = primary
  c.beginPath()
  c.moveTo(-r * 0.56, r * 0.34)
  c.lineTo(-r * 0.66, -r * 0.24)
  c.lineTo(-r * 0.28, r * 0.02)
  c.lineTo(0, -r * 0.52)
  c.lineTo(r * 0.28, r * 0.02)
  c.lineTo(r * 0.66, -r * 0.24)
  c.lineTo(r * 0.56, r * 0.34)
  c.closePath()
  c.fill()

  // 冠座金带
  c.fillStyle = gold
  c.beginPath()
  c.roundRect(-r * 0.56, r * 0.38, r * 1.12, r * 0.16, r * 0.06)
  c.fill()

  // 冠顶三珠
  for (const [px, py, pr] of [
    [-r * 0.66, -r * 0.32, r * 0.09],
    [0, -r * 0.6, r * 0.12],
    [r * 0.66, -r * 0.32, r * 0.09]
  ]) {
    c.beginPath()
    c.arc(px, py, pr, 0, Math.PI * 2)
    c.fill()
  }

  // 冠心小星
  drawSuit(c, 'JOKER', 0, r * 0.1, r * 0.34, darkTheme ? '#181e27' : '#fff8e4')
  c.restore()
}

/** 宫廷花牌 J / Q / K 轻纹饰内框 */
export function drawCourtOrnament(
  c: Brush,
  w: number,
  h: number,
  suit: SuitName,
  rank: number,
  color: string,
  accent: string
) {
  const padX = w * 0.24
  const padY = h * 0.13
  const iw = w - padX * 2
  const ih = h - padY * 2
  c.save()
  c.strokeStyle = accent
  c.lineWidth = 0.75
  c.beginPath()
  c.roundRect(padX, padY, iw, ih, w * 0.04)
  c.stroke()

  // 顶部极简冠纹点缀区分 K / Q / J（居中收束，避免侵占左侧叠牌区）
  const topY = padY + ih * 0.14
  const botY = padY + ih * 0.86
  c.fillStyle = accent
  for (const [cy, flip] of [
    [topY, 1],
    [botY, -1]
  ]) {
    c.save()
    c.translate(w * 0.52, cy)
    c.scale(1, flip)
    const cw = w * (rank === 13 ? 0.17 : rank === 12 ? 0.14 : 0.11)
    const ch = w * 0.068
    c.beginPath()
    c.moveTo(-cw, ch)
    c.lineTo(-cw * 0.78, -ch)
    c.lineTo(0, -ch * (rank === 13 ? 1.45 : 0.35))
    c.lineTo(cw * 0.78, -ch)
    c.lineTo(cw, ch)
    c.closePath()
    c.fill()
    c.restore()
  }
  drawSuit(c, suit, w * 0.52, h * 0.52, w * 0.42, color)
  c.restore()
}

// 8 套湖湘雅集国风珐琅徽章头像
const AVATAR_THEMES = [
  { bg1: '#2d6a58', bg2: '#0f2d25', fg: '#f4df9e', sub: '#8ad4b6', kind: 'pine' }, // 岳麓青松
  { bg1: '#2a5a78', bg2: '#0e2233', fg: '#f2dfb0', sub: '#8ec4de', kind: 'boat' }, // 湘江孤舟
  { bg1: '#7d2f33', bg2: '#331115', fg: '#fce3a6', sub: '#f0948b', kind: 'lotus' }, // 朱砂荷韵
  { bg1: '#356648', bg2: '#132a1c', fg: '#e9e2b8', sub: '#98cfa6', kind: 'bamboo' }, // 潇湘墨竹
  { bg1: '#75532b', bg2: '#2e1d0d', fg: '#fae2a0', sub: '#d9ae67', kind: 'fan' }, // 折扇秋意
  { bg1: '#3b4e6e', bg2: '#162033', fg: '#f1e4c0', sub: '#9fb8de', kind: 'tea' }, // 青花茶盏
  { bg1: '#6e3b2e', bg2: '#2b130e', fg: '#fbdca2', sub: '#e08e6d', kind: 'maple' }, // 麓山红枫
  { bg1: '#3b424d', bg2: '#14181e', fg: '#f2d98d', sub: '#b2bcc9', kind: 'cloud' } // 云鹤清风
] as const

/** 绘制湖湘国风圆形头像徽章（含背景山水/器物剪影与首字篆印感） */
export function drawAvatar(c: Brush, cx: number, cy: number, radius: number, nickname: string, isDealer: boolean) {
  const idx = hashStr(nickname || '湘') % AVATAR_THEMES.length
  const t = AVATAR_THEMES[idx]
  c.save()
  c.translate(cx, cy)

  // 底层圆形漆釉渐变
  const g = c.createRadialGradient(-radius * 0.3, -radius * 0.35, radius * 0.1, 0, 0, radius)
  g.addColorStop(0, t.bg1)
  g.addColorStop(1, t.bg2)
  c.beginPath()
  c.arc(0, 0, radius, 0, Math.PI * 2)
  c.fillStyle = g
  c.fill()

  c.save()
  c.clip()

  // 底部微弱国风意象剪影（增加艺术层次，不干扰首字识别）
  c.fillStyle = t.sub
  c.strokeStyle = t.sub
  c.globalAlpha = 0.24
  if (t.kind === 'pine' || t.kind === 'maple') {
    // 远山剪影 + 弯月
    c.beginPath()
    c.moveTo(-radius, radius * 0.72)
    c.quadraticCurveTo(-radius * 0.3, radius * 0.1, radius * 0.25, radius * 0.56)
    c.quadraticCurveTo(radius * 0.65, radius * 0.25, radius, radius * 0.65)
    c.lineTo(radius, radius)
    c.lineTo(-radius, radius)
    c.closePath()
    c.fill()
    c.beginPath()
    c.arc(radius * 0.42, -radius * 0.42, radius * 0.22, 0, Math.PI * 2)
    c.fill()
  } else if (t.kind === 'boat' || t.kind === 'cloud') {
    // 水波与云气弧线
    c.lineWidth = Math.max(1.2, radius * 0.09)
    for (const dy of [0.38, 0.62]) {
      c.beginPath()
      c.moveTo(-radius * 0.8, radius * dy)
      c.quadraticCurveTo(-radius * 0.25, radius * (dy - 0.16), 0, radius * dy)
      c.quadraticCurveTo(radius * 0.25, radius * (dy + 0.16), radius * 0.8, radius * dy)
      c.stroke()
    }
  } else if (t.kind === 'fan') {
    // 底部展开折扇
    c.beginPath()
    c.moveTo(0, radius * 0.92)
    c.arc(0, radius * 0.92, radius * 0.95, Math.PI * 1.18, Math.PI * 1.82)
    c.closePath()
    c.fill()
  } else if (t.kind === 'lotus' || t.kind === 'tea') {
    // 莲瓣弧光
    for (const ang of [-0.45, 0, 0.45]) {
      c.save()
      c.translate(0, radius * 0.68)
      c.rotate(ang)
      c.beginPath()
      c.ellipse(0, -radius * 0.3, radius * 0.22, radius * 0.45, 0, 0, Math.PI * 2)
      c.fill()
      c.restore()
    }
  } else {
    // 竹叶斜影
    c.lineWidth = Math.max(1.2, radius * 0.08)
    c.beginPath()
    c.moveTo(-radius * 0.5, radius)
    c.lineTo(-radius * 0.25, -radius * 0.8)
    c.stroke()
    c.beginPath()
    c.ellipse(-radius * 0.08, -radius * 0.2, radius * 0.34, radius * 0.1, -0.45, 0, Math.PI * 2)
    c.ellipse(radius * 0.12, radius * 0.25, radius * 0.32, radius * 0.09, 0.35, 0, Math.PI * 2)
    c.fill()
  }

  // 顶部柔和玉釉反光
  c.globalAlpha = 1
  const gloss = c.createLinearGradient(0, -radius, 0, 0)
  gloss.addColorStop(0, 'rgba(255,255,255,0.22)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = gloss
  c.beginPath()
  c.ellipse(0, -radius * 0.55, radius * 0.72, radius * 0.44, 0, 0, Math.PI * 2)
  c.fill()
  c.restore()

  // 雅致首字（楷体鎏金）
  c.font = `900 ${Math.round(radius * 0.96)}px "STKaiti","KaiTi","Songti SC","Noto Serif SC",serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = 'rgba(0,0,0,0.4)'
  c.fillText((nickname || '湘').slice(0, 1), 0, 1.4)
  c.fillStyle = t.fg
  c.fillText((nickname || '湘').slice(0, 1), 0, 0.4)

  // 外缘金环（庄家加双金线高亮）
  c.strokeStyle = isDealer ? '#f5d272' : 'rgba(212,175,55,0.68)'
  c.lineWidth = isDealer ? 1.8 : 1.2
  c.beginPath()
  c.arc(0, 0, radius - 0.6, 0, Math.PI * 2)
  c.stroke()

  c.restore()
}
