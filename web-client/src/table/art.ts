import { Container, Sprite, Texture } from 'pixi.js'
import { CARD_BY_ID } from '../data/cards'
import { settings } from '../game/settings'
import { faceText, isRed } from '../games/paohuzi/hand'
import type { Box } from './layout'

type Brush = CanvasRenderingContext2D
type Paint = (c: Brush, w: number, h: number) => void
const ui = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'
const serif = '"STKaiti","KaiTi","Songti SC",serif'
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
  font = ui,
  limit?: number
) {
  c.font = 'bold ' + size + 'px ' + font
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.fillText(s, x, y, limit ?? 1000)
}
function gradient(c: Brush, w: number, h: number, stops: string[]) {
  const d = c.createLinearGradient(0, 0, w, h)
  stops.forEach((s, i) => d.addColorStop(i / (stops.length - 1), s))
  return d
}

// 每张牌是一枚独立的 Pixi 精灵。只在纹理缺失时用离屏画布排版字形、边框和花色。
export class Art {
  resolution = 1
  private textures = new Map<string, Texture>()
  private live = new Set<string>()
  private index = 0
  readonly layer = new Container()

  // 静止帧的纹理和精灵逐物理像素对齐，避免字形在相邻像素之间再次插值。
  place(item: Sprite, b: Box) {
    const r = this.resolution
    item.position.set(Math.round(b.x * r) / r, Math.round(b.y * r) / r)
    item.width = Math.round(b.w * r) / r
    item.height = Math.round(b.h * r) / r
  }
  sprite(key: string, b: Box, paint: Paint, scale = this.resolution) {
    const id = key + '@' + b.w + 'x' + b.h + ':' + scale
    let texture = this.textures.get(id)
    if (!texture) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(b.w * scale))
      canvas.height = Math.max(1, Math.round(b.h * scale))
      const c = canvas.getContext('2d')!
      c.scale(canvas.width / b.w, canvas.height / b.h)
      paint(c, b.w, b.h)
      texture = Texture.from(canvas, true)
      this.textures.set(id, texture)
    }
    this.live.add(id)
    const sprite = this.layer.children[this.index++] as Sprite | undefined
    const item = sprite ?? this.layer.addChild(new Sprite(texture))
    item.texture = texture
    item.visible = true
    this.place(item, b)
    item.alpha = 1
    item.label = key
    return item
  }
  finish() {
    for (let i = this.index; i < this.layer.children.length; i++) {
      const spare = this.layer.children[i] as Sprite
      spare.visible = false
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
  felt(width: number, height: number) {
    const theme = settings.tableTheme
    const palette = {
      emerald: ['#206951', '#0b4939', '#05251f', '#cfb465'],
      indigo: ['#25597a', '#143c59', '#061b2b', '#92c6de'],
      ink: ['#303a43', '#202731', '#0f131a', '#dbc078'],
      wood: ['#814e31', '#542e1e', '#25150e', '#f3c18d']
    }[theme]
    this.sprite(
      'felt-' + theme,
      { x: 0, y: 0, w: width, h: height },
      (c, w, h) => {
        const d = c.createRadialGradient(w * 0.5, h * 0.4, 0, w * 0.5, h * 0.4, Math.max(w, h) * 0.64)
        d.addColorStop(0, palette[0])
        d.addColorStop(0.65, palette[1])
        d.addColorStop(1, palette[2])
        const r = Math.min(26, h * 0.055)
        rect(c, 1, 1, w - 2, h - 2, r, d, palette[3] + '99', 1.5)
        c.clip()
        c.strokeStyle = '#ffffff04'
        for (let i = -h; i < w + h; i += theme === 'wood' ? 11 : 7) {
          c.beginPath()
          c.moveTo(i, 0)
          if (theme === 'wood') c.bezierCurveTo(i + 28, h / 3, i - 26, h * 0.6, i + 6, h)
          else {
            c.lineTo(i - h, h)
            c.moveTo(i, 0)
            c.lineTo(i + h, h)
          }
          c.stroke()
        }
        const edge = h < 470 ? 7 : 11
        rect(c, edge, edge, w - 2 * edge, h - 2 * edge, r * 0.74, 'transparent', palette[3] + '42')
      },
      1
    )
  }
  pill(x: number, y: number, message: string, color = '#f7de96', size = 13) {
    const w = Array.from(message).reduce((v, ch) => v + (ch.charCodeAt(0) < 128 ? 0.62 : 1) * size, 16)
    this.sprite('pill' + message + color, { x: x - w / 2, y: y - size * 0.85, w, h: size * 1.7 }, (c, w, h) => {
      rect(c, 0.5, 0.5, w - 1, h - 1, h / 2, '#081b1bf0', color + '88')
      label(c, message, w / 2, h / 2 + 1, size, color)
    })
  }
  poker(id: number, b: Box, selected = false, disabled = false) {
    const meta = CARD_BY_ID[id]
    const theme = settings.pokerTheme
    const joker = meta.suit === 'JOKER'
    const red = joker ? meta.rank === 21 : meta.color === '#c8102e'
    const dark = theme === 'obsidian'
    const color =
      theme === 'fourcolor' && meta.suit === 'CLUB'
        ? '#137a4b'
        : theme === 'fourcolor' && meta.suit === 'DIAMOND'
          ? '#1d5ec4'
          : red
            ? dark
              ? '#ff6c6c'
              : '#c41c2b'
            : dark
              ? '#fff4ca'
              : '#142133'
    const key = ['poker', theme, id >> 1, selected, disabled].join('-')
    return this.sprite(key, b, (c, w, h) => {
      const fill = gradient(c, w, h, dark ? ['#303b48', '#1d242d', '#121820'] : ['#fff', '#fffdf6', '#f0e6d0'])
      rect(
        c,
        1,
        1,
        w - 2,
        h - 2,
        w * 0.105,
        fill,
        selected ? '#ffcd42' : dark ? '#ac8944' : '#c5bca4',
        selected ? 2.5 : 1
      )
      const classic = theme === 'classic' || joker
      if (classic || dark)
        rect(
          c,
          w * 0.09,
          w * 0.1,
          w * 0.82,
          h - w * 0.2,
          w * 0.07,
          'transparent',
          dark ? '#f2de8d33' : '#ac8c5636'
        )
      if (classic) {
        for (let corner = 0; corner < 2; corner++) {
          c.save()
          if (corner) {
            c.translate(w, h)
            c.rotate(Math.PI)
          }
          label(c, joker ? meta.label[0] : meta.label, w * 0.205, w * 0.208, w * 0.29, color, ui, w * 0.34)
          label(c, meta.suitSymbol, w * 0.205, w * 0.455, w * 0.224, color)
          c.restore()
        }
        label(c, joker ? '♛' : meta.suitSymbol, w * 0.5, h * 0.51, w * (joker ? 0.58 : 0.48), color)
      } else {
        label(c, meta.label, w * 0.43, h * 0.34, w * 0.51, color, ui, w * 0.7)
        label(c, meta.suitSymbol, w * 0.43, h * 0.72, w * 0.42, color)
      }
      if (selected) rect(c, 1, 1, w - 2, h - 2, w * 0.1, '#ffce391d', '#ffda65', 2)
      if (disabled) rect(c, 0, 0, w, h, w * 0.1, '#0b121880')
    })
  }
  tile(face: number, b: Box, selected = false, disabled = false) {
    const theme = settings.paohuziTheme
    const key = ['word', theme, face, selected, disabled].join('-')
    return this.sprite(key, b, (c, w, h) => {
      const css = getComputedStyle(document.documentElement)
      const token = (id: string) => css.getPropertyValue('--ph-' + id).trim()
      const back = face < 0
      const edge = token(back ? 'back-border' : 'edge')
      const colors = {
        ivory: ['#e6cda4', '#fffaf0', '#f8edcf'],
        jade: ['#fafefc', '#eef7f4', '#cee3d9'],
        bamboo: ['#f6faef', '#e8f0da', '#ceddb7'],
        ebony: ['#313944', '#212934', '#111720']
      }[theme]
      const small = h / w < 1.72
      const r = w * (theme === 'jade' ? 0.12 : 0.075)
      rect(
        c,
        0.6,
        0.6,
        w - 1.2,
        h - 1.2,
        r,
        back ? token('back') : gradient(c, w, h, colors),
        selected ? '#ffda67' : edge,
        selected ? 2.5 : 1
      )
      if (back) {
        c.clip()
        c.strokeStyle = '#ffffff32'
        for (let i = 0; i < w + h; i += 4) {
          c.beginPath()
          c.moveTo(i, 0)
          c.lineTo(i - h, h)
          c.stroke()
        }
      } else {
        if (!small) {
          if (theme === 'jade') rect(c, w * 0.08, h * 0.05, w * 0.84, h * 0.9, r, 'transparent', token('line'))
          else for (const v of [0.11, 0.88]) rect(c, w * 0.2, h * v, w * 0.6, 1, 0, token('line'))
        }
        label(
          c,
          faceText(face),
          w / 2,
          h * 0.525,
          Math.min(w * 0.84, h * 0.91),
          token(isRed(face) ? 'red' : 'ink'),
          serif,
          w * 0.94
        )
      }
      if (disabled) rect(c, 0, 0, w, h, r, '#06121969')
    })
  }
}
