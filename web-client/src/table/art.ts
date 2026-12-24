import { Container, Sprite, Texture } from 'pixi.js'
import { CARD_BY_ID } from '../data/cards'
import { settings } from '../game/settings'
import { faceText, isRed } from '../games/paohuzi/hand'
import type { Box } from './layout'
import {
  drawCornerOrnament,
  drawCourtOrnament,
  drawJokerEmblem,
  drawSuit,
  drawTableWatermark,
  grainPattern
} from './vectors'

type Brush = CanvasRenderingContext2D
type Paint = (c: Brush, w: number, h: number) => void
type PaddedSprite = Sprite & { __pad?: number }

const ui = '"DIN Alternate","Bahnschrift","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'
const uiLabel = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'
const serif = '"STKaiti","KaiTi","Songti SC","Noto Serif SC",serif'

export function rect(
  c: Brush,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
  line?: string,
  weight = 1
) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (line) {
    c.lineWidth = weight
    c.strokeStyle = line
    c.stroke()
  }
}

export function label(
  c: Brush,
  s: string,
  x: number,
  y: number,
  size: number,
  color: string,
  font = uiLabel,
  limit?: number
) {
  c.font = 'bold ' + size + 'px ' + font
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.fillText(s, x, y, limit ?? 1000)
}

function gradient(c: Brush, w: number, h: number, stops: string[], vertical = false) {
  const d = vertical ? c.createLinearGradient(0, 0, 0, h) : c.createLinearGradient(0, 0, w, h)
  stops.forEach((s, i) => d.addColorStop(i / (stops.length - 1), s))
  return d
}

// 每张牌是一枚独立的 Pixi 精灵。只在纹理缺失时用离屏画布排版字形、边框、光影和花色。
export class Art {
  resolution = 1
  private textures = new Map<string, Texture>()
  private live = new Set<string>()
  private index = 0
  readonly layer = new Container()

  // 静止帧的纹理和精灵逐物理像素对齐，避免字形在相邻像素之间再次插值；同时兼容阴影外扩边距。
  place(item: Sprite, b: Box) {
    const r = this.resolution
    const pad = (item as PaddedSprite).__pad ?? 0
    item.position.set(Math.round((b.x - pad) * r) / r, Math.round((b.y - pad) * r) / r)
    item.width = Math.round((b.w + pad * 2) * r) / r
    item.height = Math.round((b.h + pad * 2) * r) / r
  }

  sprite(key: string, b: Box, paint: Paint, scale = this.resolution, pad = 0) {
    const id = key + '@' + Math.round(b.w * 10) + 'x' + Math.round(b.h * 10) + ':' + scale + ':' + pad
    let texture = this.textures.get(id)
    if (!texture) {
      const tw = b.w + pad * 2
      const th = b.h + pad * 2
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(tw * scale))
      canvas.height = Math.max(1, Math.round(th * scale))
      const c = canvas.getContext('2d')!
      c.scale(canvas.width / tw, canvas.height / th)
      if (pad) c.translate(pad, pad)
      paint(c, b.w, b.h)
      texture = Texture.from(canvas, true)
      this.textures.set(id, texture)
    }
    this.live.add(id)
    const sprite = this.layer.children[this.index++] as PaddedSprite | undefined
    const item = (sprite ?? this.layer.addChild(new Sprite(texture))) as PaddedSprite
    item.texture = texture
    item.__pad = pad
    item.visible = true
    item.rotation = 0
    this.place(item, b)
    item.alpha = 1
    item.label = key
    return item
  }

  finish() {
    for (let i = this.index; i < this.layer.children.length; i++) {
      const spare = this.layer.children[i] as PaddedSprite
      spare.visible = false
      spare.__pad = 0
      spare.texture = Texture.EMPTY
    }
    for (const [key, t] of this.textures)
      if (!this.live.has(key)) {
        this.textures.delete(key)
        t.destroy(true)
      }
    this.index = 0
    this.live.clear()
  }

  destroy() {
    this.layer.destroy({ children: true })
    for (const t of this.textures.values()) t.destroy(true)
    this.textures.clear()
  }

  /** 雅致新中式立体牌桌：实木包边 + 内凹投影 + 绒布/木纹肌理 + 顶灯光池 + 湖湘云水暗印 */
  felt(width: number, height: number) {
    const theme = settings.tableTheme
    const palette = {
      emerald: {
        railTop: '#4a2c1c',
        railBot: '#1d0f08',
        railLine: '#c8a454',
        felt0: '#1f6b53',
        felt1: '#0e4737',
        felt2: '#05211b',
        gold: '#d8ba6c',
        mark: 'rgba(232, 206, 132, 0.055)',
        lamp: 'rgba(255, 244, 210, 0.09)'
      },
      indigo: {
        railTop: '#243447',
        railBot: '#0d141f',
        railLine: '#8cb8d0',
        felt0: '#245878',
        felt1: '#123854',
        felt2: '#071a29',
        gold: '#9cc8e0',
        mark: 'rgba(186, 224, 245, 0.055)',
        lamp: 'rgba(220, 242, 255, 0.08)'
      },
      wood: {
        railTop: '#472515',
        railBot: '#170a05',
        railLine: '#d6a962',
        felt0: '#78482d',
        felt1: '#4c2a1a',
        felt2: '#21110a',
        gold: '#e0b774',
        mark: 'rgba(245, 210, 146, 0.055)',
        lamp: 'rgba(255, 234, 194, 0.09)'
      },
      ink: {
        railTop: '#252a32',
        railBot: '#0b0d11',
        railLine: '#bda05e',
        felt0: '#2f3742',
        felt1: '#1c222a',
        felt2: '#0d1015',
        gold: '#cfb575',
        mark: 'rgba(232, 214, 165, 0.045)',
        lamp: 'rgba(245, 236, 210, 0.065)'
      }
    }[theme]

    this.sprite(
      'felt-v2-' + theme,
      { x: 0, y: 0, w: width, h: height },
      (c, w, h) => {
        const compact = h < 470 || w < 700
        const rail = compact ? 6 : 11
        const outerR = Math.min(24, h * 0.052)
        const innerR = Math.max(8, outerR - rail * 0.65)

        // 1. 实木/漆木外框包边
        const railGrad = gradient(c, w, h, [palette.railTop, palette.railBot], true)
        rect(c, 0.5, 0.5, w - 1, h - 1, outerR, railGrad, palette.railLine + '55', 1)

        // 外框顶部微高光
        c.save()
        c.beginPath()
        c.roundRect(1.5, 1.5, w - 3, h - 3, outerR - 1)
        c.strokeStyle = 'rgba(255, 240, 200, 0.14)'
        c.lineWidth = 1
        c.stroke()
        c.restore()

        // 2. 内凹台面裁切区域
        const fx = rail
        const fy = rail
        const fw = w - rail * 2
        const fh = h - rail * 2

        c.save()
        c.beginPath()
        c.roundRect(fx, fy, fw, fh, innerR)
        c.clip()

        // 绒布/茶席底层径向渐变
        const bg = c.createRadialGradient(w * 0.5, h * 0.36, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.68)
        bg.addColorStop(0, palette.felt0)
        bg.addColorStop(0.58, palette.felt1)
        bg.addColorStop(1, palette.felt2)
        c.fillStyle = bg
        c.fillRect(fx, fy, fw, fh)

        // 程序化细密绒布/木纹肌理
        const pat = grainPattern(c, theme)
        if (pat) {
          c.fillStyle = pat
          c.fillRect(fx, fy, fw, fh)
        }

        // 暖色茶室吊灯中心聚光池
        const lamp = c.createRadialGradient(w * 0.5, h * 0.32, 0, w * 0.5, h * 0.38, Math.min(w, h) * 0.58)
        lamp.addColorStop(0, palette.lamp)
        lamp.addColorStop(1, 'rgba(255,255,255,0)')
        c.fillStyle = lamp
        c.fillRect(fx, fy, fw, fh)

        // 四角柔和暗角压边
        const vig = c.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
        vig.addColorStop(0, 'rgba(0,0,0,0)')
        vig.addColorStop(1, 'rgba(0,0,0,0.34)')
        c.fillStyle = vig
        c.fillRect(fx, fy, fw, fh)

        // 桌心湖湘雅集云水暗纹水印
        const markR = Math.min(fw, fh) * (compact ? 0.16 : 0.175)
        drawTableWatermark(c, w * 0.5, h * 0.43, markR, palette.mark)

        // 实木包边内凹阴影（让台面真实沉入木框中）
        c.save()
        c.shadowColor = 'rgba(0, 0, 0, 0.72)'
        c.shadowBlur = compact ? 10 : 18
        c.shadowOffsetX = 0
        c.shadowOffsetY = 3
        c.strokeStyle = 'rgba(0, 0, 0, 0.85)'
        c.lineWidth = 4
        c.beginPath()
        c.roundRect(fx - 2, fy - 2, fw + 4, fh + 4, innerR + 1)
        c.stroke()
        c.restore()

        // 细腻双金内框与中式回纹桌角装饰
        const pad1 = compact ? 6 : 11
        rect(c, fx + pad1, fy + pad1, fw - pad1 * 2, fh - pad1 * 2, Math.max(4, innerR - 4), 'transparent', palette.gold + '36', 1)
        if (!compact) {
          const pad2 = pad1 + 4
          rect(c, fx + pad2, fy + pad2, fw - pad2 * 2, fh - pad2 * 2, Math.max(3, innerR - 7), 'transparent', palette.gold + '18', 0.8)
          const orn = 16
          const ox = fx + pad1 + 5
          const oy = fy + pad1 + 5
          const ox2 = fx + fw - pad1 - 5
          const oy2 = fy + fh - pad1 - 5
          const oc = palette.gold + '5c'
          drawCornerOrnament(c, ox, oy, orn, 1, 1, oc)
          drawCornerOrnament(c, ox2, oy, orn, -1, 1, oc)
          drawCornerOrnament(c, ox, oy2, orn, 1, -1, oc)
          drawCornerOrnament(c, ox2, oy2, orn, -1, -1, oc)
        }
        c.restore()

        // 金属包边内嵌细金线
        c.strokeStyle = palette.railLine + '66'
        c.lineWidth = 1
        c.beginPath()
        c.roundRect(fx, fy, fw, fh, innerR)
        c.stroke()
      },
      1
    )
  }

  /** 漆金卷轴标牌胶囊（用于叫分、牌型、喊大、摸/出提示） */
  pill(x: number, y: number, message: string, color = '#f4dc96', size = 13) {
    const w = Array.from(message).reduce((v, ch) => v + (ch.charCodeAt(0) < 128 ? 0.6 : 1.02) * size, 20)
    const h = size * 1.75
    this.sprite(
      'pill-v2-' + message + '-' + color + '-' + size,
      { x: x - w / 2, y: y - h / 2, w, h },
      (c, w, h) => {
        c.save()
        c.shadowColor = 'rgba(0, 0, 0, 0.55)'
        c.shadowBlur = 8
        c.shadowOffsetY = 2.5
        const bg = gradient(c, w, h, ['rgba(12, 32, 30, 0.94)', 'rgba(5, 16, 17, 0.96)'], true)
        rect(c, 0.6, 0.6, w - 1.2, h - 1.2, h / 2, bg)
        c.restore()

        // 外金丝线 + 顶部柔和反光
        rect(c, 0.6, 0.6, w - 1.2, h - 1.2, h / 2, 'transparent', color + '7a', 1)
        c.strokeStyle = 'rgba(255, 255, 255, 0.14)'
        c.lineWidth = 0.8
        c.beginPath()
        c.moveTo(h * 0.45, 1.6)
        c.lineTo(w - h * 0.45, 1.6)
        c.stroke()

        // 微投影文字
        label(c, message, w / 2, h / 2 + 1.3, size, 'rgba(0,0,0,0.45)', uiLabel)
        label(c, message, w / 2, h / 2 + 0.5, size, color, uiLabel)
      },
      this.resolution,
      6
    )
  }

  /**
   * 精绘扑克牌面：
   * - 真实立体叠牌阴影 + 宣纸/暗金质感
   * - 自定义矢量花色、大小王鎏金冠冕、J/Q/K 轻纹饰
   * - 三打哈主牌鎏金微印 + 分牌(5/10/K)雅致铜钱微标
   */
  poker(id: number, b: Box, selected = false, disabled = false, trump?: string | null) {
    const meta = CARD_BY_ID[id]
    const theme = settings.pokerTheme
    const joker = meta.suit === 'JOKER'
    const red = joker ? meta.rank === 21 : meta.color === '#c8102e'
    const dark = theme === 'obsidian'
    const isTrump = Boolean(
      trump &&
        (meta.isConstantTrump || joker || (trump !== 'NONE' && meta.suit === trump))
    )
    const isScore = meta.points > 0
    const color =
      theme === 'fourcolor' && meta.suit === 'CLUB'
        ? '#147548'
        : theme === 'fourcolor' && meta.suit === 'DIAMOND'
          ? '#1e5bb5'
          : red
            ? dark
              ? '#ff6b6a'
              : '#bf1e2e'
            : dark
              ? '#f5e9c8'
              : '#182230'

    const pad = selected ? 9 : 6
    const key = ['pk2', theme, id >> 1, selected ? 1 : 0, disabled ? 1 : 0, isTrump ? 1 : 0].join('-')

    return this.sprite(
      key,
      b,
      (c, w, h) => {
        const r = Math.max(3.5, w * 0.105)

        // 1. 牌体立体阴影（选中时抬升并泛出柔和鎏金光晕）
        c.save()
        if (selected) {
          c.shadowColor = 'rgba(245, 206, 92, 0.52)'
          c.shadowBlur = 10
          c.shadowOffsetX = 0
          c.shadowOffsetY = 2
        } else {
          c.shadowColor = 'rgba(0, 0, 0, 0.42)'
          c.shadowBlur = Math.max(4, w * 0.11)
          c.shadowOffsetX = -Math.max(1.5, w * 0.03)
          c.shadowOffsetY = Math.max(2, w * 0.045)
        }

        const fill = dark
          ? gradient(c, w, h, ['#2d3642', '#1d242e', '#12171f'])
          : isTrump
            ? gradient(c, w, h, ['#fffdf4', '#fbf4df', '#efe1bf'])
            : gradient(c, w, h, ['#fffefb', '#faf5e8', '#eee3cc'])
        rect(c, 0.8, 0.8, w - 1.6, h - 1.6, r, fill)
        c.restore()

        // 2. 牌边描线与顶部玉纸高光
        const border = selected
          ? '#f6d268'
          : isTrump
            ? dark
              ? '#cfa852'
              : '#caa148'
            : dark
              ? '#7f6739'
              : '#c9ba9a'
        rect(c, 0.8, 0.8, w - 1.6, h - 1.6, r, 'transparent', border, selected ? 2.1 : 1)

        // 顶部细腻高光边
        c.save()
        c.beginPath()
        c.roundRect(1.6, 1.6, w - 3.2, h - 3.2, Math.max(2, r - 0.8))
        c.strokeStyle = dark ? 'rgba(255, 236, 178, 0.14)' : 'rgba(255, 255, 255, 0.82)'
        c.lineWidth = 0.9
        c.stroke()
        c.restore()

        // 3. 主牌顶部极细鎏金条装饰（叠牌时也能一眼扫出主牌区）
        if (isTrump) {
          c.save()
          c.beginPath()
          c.roundRect(1.5, 1.5, w - 3, h - 3, Math.max(2, r - 0.7))
          c.clip()
          const strip = gradient(c, w, 4, ['#e6c063', '#f8e3a1', '#c7962e'])
          c.fillStyle = strip
          c.fillRect(0, 0, w, Math.max(2.2, h * 0.03))
          c.restore()
        }

        const classic = theme === 'classic' || joker
        const narrow = w < 38

        if ((classic || dark) && !narrow) {
          rect(
            c,
            w * 0.085,
            w * 0.095,
            w * 0.83,
            h - w * 0.19,
            w * 0.06,
            'transparent',
            dark ? 'rgba(240, 214, 134, 0.16)' : 'rgba(176, 146, 86, 0.22)',
            0.8
          )
        }

        // 4. 牌面内容绘制
        if (joker) {
          const isBig = meta.rank === 21
          // 左上竖排“大王 / 小王”角标（避免叠牌被截断，小屏保持字距舒展）
          const fs = Math.max(7.5, w * (narrow ? 0.22 : 0.21))
          label(c, isBig ? '大' : '小', w * 0.19, h * 0.155, fs, color, serif)
          label(c, '王', w * 0.19, h * (narrow ? 0.355 : 0.33), fs, color, serif)
          // 中心精绘五峰冠冕徽章
          drawJokerEmblem(c, w * 0.54, h * 0.54, w * (narrow ? 0.58 : 0.56), isBig, dark)
        } else if (classic) {
          // 经典双角标 + 矢量花色
          const rankSize = w * (meta.label === '10' ? 0.255 : 0.285)
          const suitSize = w * 0.225
          for (let corner = 0; corner < 2; corner++) {
            if (corner === 1 && narrow) break // 极小牌隐藏右下倒置角标，避免叠压凌乱
            c.save()
            if (corner) {
              c.translate(w, h)
              c.rotate(Math.PI)
            }
            label(c, meta.label, w * 0.2, h * 0.155, rankSize, color, ui, w * 0.33)
            drawSuit(c, meta.suit, w * 0.2, h * 0.325, suitSize, color)
            c.restore()
          }
          // 中心区：J/Q/K 增加轻宫廷纹饰，其余绘制精致中心矢量大花色
          if (meta.rank >= 11 && meta.rank <= 13 && !narrow) {
            drawCourtOrnament(
              c,
              w,
              h,
              meta.suit,
              meta.rank,
              color,
              dark ? 'rgba(235,204,120,0.24)' : 'rgba(176,140,70,0.24)'
            )
          } else {
            drawSuit(c, meta.suit, w * 0.52, h * 0.53, w * (narrow ? 0.44 : 0.46), color)
          }
        } else {
          // 大字极简 / 四色 / 暗金夜览：大号清晰点数 + 矢量大花色，左偏利于叠牌阅读
          const rankSize = w * (meta.label === '10' ? 0.43 : 0.48)
          label(c, meta.label, w * 0.46, h * 0.31, rankSize, color, ui, w * 0.7)
          drawSuit(c, meta.suit, w * 0.46, h * 0.69, w * 0.43, color)
        }

        // 5. 三打哈「主」轻字标与「分」(5/10/K)鎏金微菱（克制无框，一眼识别且不喧宾夺主）
        if (isTrump && !joker && w >= 30) {
          const bx = classic ? w * 0.2 : w * 0.165
          const by = h * 0.495
          const fs = Math.max(8.5, Math.min(12.5, w * 0.175))
          label(c, '主', bx, by + 0.5, fs, dark ? 'rgba(246, 218, 128, 0.9)' : 'rgba(164, 114, 16, 0.88)', serif)
        }

        if (isScore && w >= 30) {
          // 5/10/K 统一为左下角温润鎏金小菱点，去框去字更清爽耐看
          const sx = classic ? w * 0.2 : w * 0.165
          const sy = h * 0.855
          const sr = Math.max(3.4, Math.min(5.2, w * 0.072))
          c.save()
          c.translate(sx, sy)
          c.fillStyle = dark ? '#ecc464' : '#c68c1a'
          c.beginPath()
          c.moveTo(0, -sr)
          c.lineTo(sr * 0.85, 0)
          c.lineTo(0, sr)
          c.lineTo(-sr * 0.85, 0)
          c.closePath()
          c.fill()
          c.restore()
        }

        // 6. 选中态内亮光 & 不可出牌态柔暗遮罩
        if (selected) {
          rect(c, 1, 1, w - 2, h - 2, r, 'rgba(255, 214, 92, 0.10)', '#ffe07d', 2)
        }
        if (disabled) {
          rect(c, 0.5, 0.5, w - 1, h - 1, r, 'rgba(10, 20, 24, 0.44)')
        }
      },
      this.resolution,
      pad
    )
  }

  /**
   * 精绘跑胡子字牌：
   * - 真实 3D 底唇厚度 + 柔和阴影
   * - 宣纸 / 玉质 / 竹韵 / 墨玉工艺质感 + 传统云头双细线
   * - 朱砂红 / 松烟墨微压印字形 & 回纹格牌背
   */
  tile(face: number, b: Box, selected = false, disabled = false) {
    const theme = settings.paohuziTheme
    const pad = selected ? 8 : 5
    const key = ['wd2', theme, face, selected ? 1 : 0, disabled ? 1 : 0].join('-')

    return this.sprite(
      key,
      b,
      (c, w, h) => {
        const css = getComputedStyle(document.documentElement)
        const token = (id: string) => css.getPropertyValue('--ph-' + id).trim()
        const back = face < 0
        const edge = token(back ? 'back-border' : 'edge')
        const lipColor = token('lip') || '#b69c6d'
        const colors = {
          ivory: ['#f4e5c8', '#fffbf2', '#f3e5c6'],
          jade: ['#fbfefd', '#edf6f2', '#cfe2d9'],
          bamboo: ['#f7fbf0', '#e9f1dc', '#d2e0bc'],
          ebony: ['#323a46', '#212832', '#121720']
        }[theme]

        const small = h / w < 1.72
        const lip = small ? 1.8 : Math.min(3.4, Math.max(2, w * 0.065))
        const r = Math.max(2.5, w * (theme === 'jade' ? 0.12 : 0.08))
        const faceH = h - lip

        // 1. 牌身投影 + 3D 底唇厚度（牌座）
        c.save()
        if (selected) {
          c.shadowColor = 'rgba(248, 208, 92, 0.55)'
          c.shadowBlur = 9
          c.shadowOffsetY = 2
        } else {
          c.shadowColor = 'rgba(0, 0, 0, 0.44)'
          c.shadowBlur = small ? 4 : 7
          c.shadowOffsetX = -1
          c.shadowOffsetY = small ? 1.5 : 3
        }
        rect(c, 0.6, 0.6 + lip, w - 1.2, faceH - 0.8, r, back ? '#041410' : lipColor)
        c.restore()

        // 2. 牌面本体
        rect(
          c,
          0.6,
          0.6,
          w - 1.2,
          faceH - 0.6,
          r,
          back ? token('back') : gradient(c, w, faceH, colors, false),
          selected ? '#ffdc70' : edge,
          selected ? 2 : 1
        )

        // 顶部柔和玉光高光边
        if (!back) {
          c.strokeStyle = theme === 'ebony' ? 'rgba(242, 218, 148, 0.2)' : 'rgba(255, 255, 255, 0.72)'
          c.lineWidth = 0.85
          c.beginPath()
          c.moveTo(r, 1.5)
          c.lineTo(w - r, 1.5)
          c.stroke()
        }

        if (back) {
          // 雅致回纹菱格牌背
          c.save()
          c.beginPath()
          c.roundRect(1.5, 1.5, w - 3, faceH - 2.5, Math.max(2, r - 1))
          c.clip()
          c.strokeStyle = 'rgba(232, 200, 122, 0.22)'
          c.lineWidth = 0.8
          const step = Math.max(5, w * 0.22)
          for (let i = -faceH; i < w + faceH; i += step) {
            c.beginPath()
            c.moveTo(i, 0)
            c.lineTo(i + faceH, faceH)
            c.moveTo(i, 0)
            c.lineTo(i - faceH, faceH)
            c.stroke()
          }
          rect(c, w * 0.14, faceH * 0.08, w * 0.72, faceH * 0.84, r * 0.5, 'transparent', edge + '88', 0.9)
          c.restore()
        } else {
          const lineColor = token('line')
          if (!small) {
            if (theme === 'jade') {
              rect(c, w * 0.09, faceH * 0.05, w * 0.82, faceH * 0.9, r * 0.8, 'transparent', lineColor, 0.9)
            } else if (theme !== 'bamboo') {
              // 传统上下双线云头封饰
              for (const v of [0.1, 0.9]) {
                rect(c, w * 0.18, faceH * v, w * 0.64, 1, 0, lineColor)
                rect(c, w * 0.28, faceH * (v + (v < 0.5 ? 0.025 : -0.025)), w * 0.44, 0.7, 0, lineColor)
              }
            }
          }
          const ch = faceText(face)
          const fs = Math.min(w * 0.83, faceH * 0.88)
          const ink = token(isRed(face) ? 'red' : 'ink')
          // 微弱凹刻高光感
          if (theme !== 'ebony') {
            label(c, ch, w / 2, faceH * 0.525 + 0.8, fs, 'rgba(255,255,255,0.5)', serif, w * 0.92)
          }
          label(c, ch, w / 2, faceH * 0.52, fs, ink, serif, w * 0.92)
        }

        if (selected) {
          rect(c, 0.8, 0.8, w - 1.6, faceH - 1.2, r, 'rgba(255, 214, 92, 0.12)', '#ffe07d', 1.8)
        }
        if (disabled) {
          rect(c, 0.4, 0.4, w - 0.8, h - 0.8, r, 'rgba(8, 18, 22, 0.42)')
        }
      },
      this.resolution,
      pad
    )
  }
}
