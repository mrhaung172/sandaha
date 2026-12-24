import { Container, Graphics, Sprite, Texture } from 'pixi.js'

export type StampTone = 'gold' | 'cinnabar' | 'jade'

interface RippleFx {
  x: number
  y: number
  color: number
  maxR: number
  age: number
  dur: number
}

interface SlashFx {
  x: number
  y: number
  r: number
  age: number
  dur: number
}

interface SweepFx {
  x: number
  y: number
  w: number
  age: number
  dur: number
}

interface ParticleFx {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: number
  rot: number
  vrot: number
  gravity: number
  age: number
  dur: number
  shape: 'leaf' | 'spark' | 'orb'
}

interface FlyOrbFx {
  x0: number
  y0: number
  cx: number
  cy: number
  x1: number
  y1: number
  delay: number
  age: number
  dur: number
  size: number
}

interface StampFx {
  sprite: Sprite
  x: number
  y: number
  age: number
  dur: number
  rise: number
}

interface ShakeFx {
  intensity: number
  age: number
  dur: number
}

const serif = '"STKaiti","KaiTi","Songti SC","Noto Serif SC",serif'
const numFont = '"DIN Alternate","Bahnschrift","Microsoft YaHei",sans-serif'

/**
 * 雅致新中式 Pixi 特效层：
 * - 水墨鎏金/朱砂/青玉书法印章
 * - 柔和拍桌涟漪、毙牌墨金刀光、拖拉机流光扫掠
 * - 闲家得分金点飞向进度条 & 飘浮得分
 * - 克制型微震与金箔微粒，无特效时零渲染开销
 */
export class VfxLayer {
  readonly root = new Container()
  private readonly gfx = new Graphics()
  private readonly stampsLayer = new Container()
  private readonly textures = new Map<string, Texture>()

  private ripples: RippleFx[] = []
  private slashes: SlashFx[] = []
  private sweeps: SweepFx[] = []
  private particles: ParticleFx[] = []
  private orbs: FlyOrbFx[] = []
  private stamps: StampFx[] = []
  private shakes: ShakeFx[] = []
  private lastNow = 0

  constructor() {
    this.root.addChild(this.gfx, this.stampsLayer)
  }

  get active() {
    return (
      this.ripples.length > 0 ||
      this.slashes.length > 0 ||
      this.sweeps.length > 0 ||
      this.particles.length > 0 ||
      this.orbs.length > 0 ||
      this.stamps.length > 0 ||
      this.shakes.length > 0
    )
  }

  private stampTexture(text: string, tone: StampTone, scale: number, sub?: string): Texture {
    const key = [text, tone, Math.round(scale * 10), sub || ''].join('|')
    const cached = this.textures.get(key)
    if (cached) return cached

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const chars = Array.from(text).length
    const isBanner = chars >= 3 || !!sub
    const fontSize = Math.round((isBanner ? 26 : chars === 2 ? 21 : 30) * scale)
    const circSize = Math.round((chars === 2 ? 82 : 76) * scale)
    const w = isBanner
      ? Math.max(156, Math.round(chars * fontSize * 1.14 + 54))
      : circSize
    const h = isBanner ? Math.round((sub ? 74 : 54) * scale) : circSize

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * dpr))
    canvas.height = Math.max(1, Math.round(h * dpr))
    const c = canvas.getContext('2d')!
    c.scale(canvas.width / w, canvas.height / h)

    const palette = {
      gold: {
        bg1: 'rgba(18, 36, 31, 0.94)',
        bg2: 'rgba(8, 19, 18, 0.96)',
        rim: '#f0ce6e',
        inner: 'rgba(246, 222, 146, 0.35)',
        fg1: '#fff4cb',
        fg2: '#e2b548',
        glow: 'rgba(242, 200, 88, 0.45)'
      },
      cinnabar: {
        bg1: 'rgba(176, 36, 32, 0.95)',
        bg2: 'rgba(116, 18, 20, 0.97)',
        rim: '#f6d67a',
        inner: 'rgba(255, 228, 152, 0.4)',
        fg1: '#fff8de',
        fg2: '#f7d882',
        glow: 'rgba(218, 62, 48, 0.48)'
      },
      jade: {
        bg1: 'rgba(18, 84, 72, 0.94)',
        bg2: 'rgba(9, 44, 40, 0.96)',
        rim: '#9cead8',
        inner: 'rgba(184, 245, 232, 0.34)',
        fg1: '#ecfff9',
        fg2: '#a8f0de',
        glow: 'rgba(112, 226, 198, 0.42)'
      }
    }[tone]

    const pad = 8
    const bw = w - pad * 2
    const bh = h - pad * 2

    c.save()
    c.shadowColor = palette.glow
    c.shadowBlur = 14
    c.shadowOffsetY = 2

    if (isBanner) {
      // 雅致卷轴横幅（拖拉机 / 甩主 / 抠底 / 胡牌）
      const bg = c.createLinearGradient(pad, pad, w - pad, h - pad)
      bg.addColorStop(0, palette.bg1)
      bg.addColorStop(1, palette.bg2)
      c.beginPath()
      c.roundRect(pad, pad, bw, bh, bh / 2)
      c.fillStyle = bg
      c.fill()
      c.restore()

      c.strokeStyle = palette.rim
      c.lineWidth = 1.6
      c.beginPath()
      c.roundRect(pad, pad, bw, bh, bh / 2)
      c.stroke()

      c.strokeStyle = palette.inner
      c.lineWidth = 0.85
      c.beginPath()
      c.roundRect(pad + 3.5, pad + 3.5, bw - 7, bh - 7, (bh - 7) / 2)
      c.stroke()

      // 左右小金菱点缀
      c.fillStyle = palette.rim
      for (const dx of [pad + 14, w - pad - 14]) {
        c.beginPath()
        c.moveTo(dx, h / 2 - 4)
        c.lineTo(dx + 4, h / 2)
        c.lineTo(dx, h / 2 + 4)
        c.lineTo(dx - 4, h / 2)
        c.closePath()
        c.fill()
      }
    } else {
      // 圆形古印（吃 / 碰 / 偎 / 跑 / 提 / 毙牌 / 喊大）
      const rad = Math.min(bw, bh) / 2
      const bg = c.createRadialGradient(w / 2 - rad * 0.25, h / 2 - rad * 0.25, 2, w / 2, h / 2, rad)
      bg.addColorStop(0, palette.bg1)
      bg.addColorStop(1, palette.bg2)
      c.beginPath()
      c.arc(w / 2, h / 2, rad, 0, Math.PI * 2)
      c.fillStyle = bg
      c.fill()
      c.restore()

      c.strokeStyle = palette.rim
      c.lineWidth = 1.8
      c.beginPath()
      c.arc(w / 2, h / 2, rad, 0, Math.PI * 2)
      c.stroke()

      c.strokeStyle = palette.inner
      c.lineWidth = 0.9
      c.beginPath()
      c.arc(w / 2, h / 2, rad - 3.5, 0, Math.PI * 2)
      c.stroke()
    }

    // 鎏金书法主字
    const tg = c.createLinearGradient(0, h * 0.2, 0, h * 0.82)
    tg.addColorStop(0, palette.fg1)
    tg.addColorStop(1, palette.fg2)
    c.font = `900 ${fontSize}px ${serif}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const ty = sub ? h * 0.42 : h * 0.52
    c.fillStyle = 'rgba(0, 0, 0, 0.42)'
    c.fillText(text, w / 2, ty + 1.6)
    c.fillStyle = tg
    c.fillText(text, w / 2, ty)

    if (sub) {
      c.font = `800 ${Math.round(13 * scale)}px ${numFont}`
      c.fillStyle = palette.rim
      c.fillText(sub, w / 2, h * 0.75)
    }

    const tex = Texture.from(canvas, true)
    this.textures.set(key, tex)
    return tex
  }

  private floatTexture(text: string, color: string): Texture {
    const key = 'float|' + text + '|' + color
    const cached = this.textures.get(key)
    if (cached) return cached
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.max(92, text.length * 18 + 24)
    const h = 34
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const c = canvas.getContext('2d')!
    c.scale(canvas.width / w, canvas.height / h)
    c.font = `900 20px ${numFont}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineWidth = 4
    c.strokeStyle = 'rgba(4, 15, 14, 0.82)'
    c.strokeText(text, w / 2, h / 2)
    c.fillStyle = color
    c.fillText(text, w / 2, h / 2)
    const tex = Texture.from(canvas, true)
    this.textures.set(key, tex)
    return tex
  }

  ripple(x: number, y: number, color = 0xf2d479, maxR = 46, dur = 420) {
    this.ripples.push({ x, y, color, maxR, age: 0, dur })
  }

  slash(x: number, y: number, r = 68) {
    this.slashes.push({ x, y, r, age: 0, dur: 460 })
    this.burst(x, y, 14, [0xf6d36d, 0xff846a, 0xfff3c8], 'spark')
  }

  sweep(x: number, y: number, w = 180) {
    this.sweeps.push({ x, y, w, age: 0, dur: 580 })
    this.burst(x, y, 12, [0xf6d87d, 0xffeeb5, 0xcfa03a], 'leaf')
  }

  burst(x: number, y: number, count: number, colors: number[], shape: ParticleFx['shape'] = 'leaf') {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45
      const speed = (shape === 'spark' ? 115 : 65) + Math.random() * 90
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - (shape === 'leaf' ? 35 : 15),
        size: shape === 'spark' ? 2 + Math.random() * 2.2 : 3 + Math.random() * 3.2,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 7,
        gravity: shape === 'spark' ? 220 : 120,
        age: 0,
        dur: 520 + Math.random() * 340,
        shape
      })
    }
  }

  confetti(w: number, h: number) {
    const colors = [0xf5d473, 0xffeab0, 0xe86b58, 0x8be2c7]
    for (let i = 0; i < 28; i++) {
      this.particles.push({
        x: w * (0.15 + Math.random() * 0.7),
        y: h * (0.12 + Math.random() * 0.25),
        vx: (Math.random() - 0.5) * 90,
        vy: -40 - Math.random() * 70,
        size: 3.5 + Math.random() * 3.5,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 6,
        gravity: 135,
        age: 0,
        dur: 1100 + Math.random() * 550,
        shape: 'leaf'
      })
    }
  }

  stamp(text: string, x: number, y: number, tone: StampTone = 'gold', scale = 1, sub?: string, dur = 1150) {
    const tex = this.stampTexture(text, tone, scale, sub)
    const sprite = new Sprite(tex)
    sprite.anchor.set(0.5)
    sprite.position.set(x, y)
    this.stampsLayer.addChild(sprite)
    this.stamps.push({ sprite, x, y, age: 0, dur, rise: 14 })
    this.ripple(x, y, tone === 'cinnabar' ? 0xf27664 : tone === 'jade' ? 0x8de8d4 : 0xf4d474, 62 * scale, 520)
  }

  floatText(text: string, x: number, y: number, color = '#84f3c0', dur = 1050) {
    const tex = this.floatTexture(text, color)
    const sprite = new Sprite(tex)
    sprite.anchor.set(0.5)
    sprite.position.set(x, y)
    this.stampsLayer.addChild(sprite)
    this.stamps.push({ sprite, x, y, age: 0, dur, rise: 34 })
  }

  flyPoints(fromX: number, fromY: number, toX: number, toY: number, points: number) {
    this.floatText('+' + points + ' 分', fromX, fromY - 12, '#ffe48a', 1100)
    const count = Math.min(8, Math.max(4, Math.round(points / 5) + 2))
    for (let i = 0; i < count; i++) {
      const spread = (i - (count - 1) / 2) * 26
      this.orbs.push({
        x0: fromX + (Math.random() - 0.5) * 24,
        y0: fromY + (Math.random() - 0.5) * 14,
        cx: (fromX + toX) * 0.5 + spread,
        cy: Math.min(fromY, toY) - 36 - Math.random() * 28,
        x1: toX + (Math.random() - 0.5) * 28,
        y1: toY,
        delay: i * 48,
        age: 0,
        dur: 560,
        size: 3.4 + (i % 2) * 1.1
      })
    }
  }

  shake(intensity = 3, dur = 240) {
    this.shakes.push({ intensity, age: 0, dur })
  }

  /** 推进一帧并返回当前需要施加给桌面的微震偏移 */
  update(now: number): { dx: number; dy: number } {
    const dt = this.lastNow ? Math.min(48, Math.max(4, now - this.lastNow)) : 16
    this.lastNow = now
    const sec = dt / 1000
    const g = this.gfx
    g.clear()

    // 1. 柔和涟漪
    this.ripples = this.ripples.filter((r) => {
      r.age += dt
      const t = r.age / r.dur
      if (t >= 1) return false
      const ease = 1 - Math.pow(1 - t, 3)
      const rad = 10 + (r.maxR - 10) * ease
      const alpha = (1 - t) * 0.62
      g.circle(r.x, r.y, rad).stroke({ width: 2.2 * (1 - t * 0.5), color: r.color, alpha })
      g.circle(r.x, r.y, rad * 0.72).stroke({ width: 1, color: 0xfff5d4, alpha: alpha * 0.55 })
      return true
    })

    // 2. 毙牌墨金斩击弧光
    this.slashes = this.slashes.filter((s) => {
      s.age += dt
      const t = s.age / s.dur
      if (t >= 1) return false
      const sweep = Math.min(1, t / 0.45)
      const fade = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.55
      const x1 = s.x - s.r * 0.85
      const y1 = s.y + s.r * 0.58
      const x2 = x1 + s.r * 1.7 * sweep
      const y2 = y1 - s.r * 1.16 * sweep
      g.moveTo(x1, y1)
        .quadraticCurveTo(s.x - 10, s.y - 22, x2, y2)
        .stroke({ width: 7 * fade, color: 0xd93829, alpha: 0.45 * fade, cap: 'round' })
      g.moveTo(x1, y1)
        .quadraticCurveTo(s.x - 10, s.y - 22, x2, y2)
        .stroke({ width: 2.8 * fade, color: 0xffe494, alpha: 0.92 * fade, cap: 'round' })
      return true
    })

    // 3. 拖拉机 / 甩主鎏金流光带
    this.sweeps = this.sweeps.filter((s) => {
      s.age += dt
      const t = s.age / s.dur
      if (t >= 1) return false
      const pos = (t - 0.15) * 1.3
      const cx = s.x - s.w * 0.5 + s.w * Math.min(1, Math.max(0, pos))
      const alpha = Math.sin(t * Math.PI) * 0.78
      const span = s.w * 0.28
      g.moveTo(cx - span, s.y + 18)
        .lineTo(cx + span, s.y - 18)
        .stroke({ width: 10, color: 0xf4cf6b, alpha: alpha * 0.3, cap: 'round' })
      g.moveTo(cx - span * 0.8, s.y + 14)
        .lineTo(cx + span * 0.8, s.y - 14)
        .stroke({ width: 2.6, color: 0xfff5cf, alpha, cap: 'round' })
      return true
    })

    // 4. 金箔与火星粒子
    this.particles = this.particles.filter((p) => {
      p.age += dt
      const t = p.age / p.dur
      if (t >= 1) return false
      p.x += p.vx * sec
      p.y += p.vy * sec
      p.vy += p.gravity * sec
      p.vx *= 0.985
      p.rot += p.vrot * sec
      const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85
      if (p.shape === 'spark') {
        g.circle(p.x, p.y, p.size * (1 - t * 0.4)).fill({ color: p.color, alpha })
      } else {
        const rx = Math.cos(p.rot) * p.size
        const ry = Math.sin(p.rot) * p.size
        g.poly([p.x + rx, p.y + ry, p.x - ry * 0.55, p.y + rx * 0.55, p.x - rx, p.y - ry, p.x + ry * 0.55, p.y - rx * 0.55])
          .fill({ color: p.color, alpha })
      }
      return true
    })

    // 5. 得分金珠弧线飞向进度条
    this.orbs = this.orbs.filter((o) => {
      o.age += dt
      if (o.age < o.delay) return true
      const t = (o.age - o.delay) / o.dur
      if (t >= 1) {
        this.ripple(o.x1, o.y1 + 6, 0xf7dc82, 22, 260)
        return false
      }
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      const inv = 1 - ease
      const x = inv * inv * o.x0 + 2 * inv * ease * o.cx + ease * ease * o.x1
      const y = inv * inv * o.y0 + 2 * inv * ease * o.cy + ease * ease * o.y1
      g.circle(x, y, o.size * 1.9).fill({ color: 0xf4cf64, alpha: 0.26 })
      g.circle(x, y, o.size).fill({ color: 0xfff3c4, alpha: 0.95 })
      return true
    })

    // 6. 书法印章与漂浮文字
    this.stamps = this.stamps.filter((st) => {
      st.age += dt
      const t = st.age / st.dur
      if (t >= 1) {
        st.sprite.removeFromParent()
        st.sprite.destroy()
        return false
      }
      if (t < 0.16) {
        const k = t / 0.16
        const ease = 1 - Math.pow(1 - k, 3)
        st.sprite.scale.set(1.55 - 0.58 * ease)
        st.sprite.alpha = ease
        st.sprite.position.set(st.x, st.y)
      } else if (t < 0.26) {
        const k = (t - 0.16) / 0.1
        st.sprite.scale.set(0.97 + 0.03 * k)
        st.sprite.alpha = 1
        st.sprite.position.set(st.x, st.y)
      } else if (t < 0.72) {
        st.sprite.scale.set(1)
        st.sprite.alpha = 1
        st.sprite.position.set(st.x, st.y - ((t - 0.26) / 0.46) * (st.rise * 0.35))
      } else {
        const k = (t - 0.72) / 0.28
        st.sprite.scale.set(1 + k * 0.06)
        st.sprite.alpha = 1 - k
        st.sprite.position.set(st.x, st.y - st.rise * (0.35 + k * 0.65))
      }
      return true
    })

    // 7. 微震衰减
    let dx = 0
    let dy = 0
    this.shakes = this.shakes.filter((sh) => {
      sh.age += dt
      const t = sh.age / sh.dur
      if (t >= 1) return false
      const amp = sh.intensity * (1 - t)
      const phase = sh.age * 0.08
      dx += Math.sin(phase) * amp
      dy += Math.cos(phase * 1.3) * amp * 0.75
      return true
    })

    if (!this.active) this.lastNow = 0
    return { dx, dy }
  }

  clear() {
    this.ripples = []
    this.slashes = []
    this.sweeps = []
    this.particles = []
    this.orbs = []
    this.shakes = []
    for (const st of this.stamps) {
      st.sprite.removeFromParent()
      st.sprite.destroy()
    }
    this.stamps = []
    this.gfx.clear()
    this.lastNow = 0
  }

  destroy() {
    this.clear()
    for (const t of this.textures.values()) t.destroy(true)
    this.textures.clear()
    this.root.destroy({ children: true })
  }
}
