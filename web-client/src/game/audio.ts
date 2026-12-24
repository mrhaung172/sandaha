import { CARD_BY_ID, type CardMeta } from '../data/cards.ts'

/** 服务端 CARD_PLAYED 下发的牌型摘要（RoomActor#patternSummary） */
export interface CardPatternInfo {
  group?: number
  cards?: number
  isThrow?: boolean
  tractorPairs?: number
  pairs?: number
  singles?: number
  tractorLengths?: number[]
  typeLabel?: string
}

/** CARD_PLAYED 出牌事件：用于合成与牌型/牌值/座位对应的拟人出牌音 */
export interface CardPlayInfo {
  seat: number
  yourSeat: number
  cardIds: number[]
  kind?: number
  pattern?: CardPatternInfo | null
  trump?: string | null
}

interface SeatProfile {
  pan: number
  pitch: number
  bright: number
  gain: number
  wet: number
  tempo: number
  voicePitch: number
  voiceFormant: number
  voiceGain: number
}

// 四家各有"手劲/音色/距离/方位"：自己近景清脆，右家偏亮手快，对家沉稳偏远，左家手劲大
const SEAT_PROFILES: SeatProfile[] = [
  { pan: 0.04, pitch: 1.02, bright: 1.06, gain: 1.0, wet: 0.3, tempo: 1.0, voicePitch: 156, voiceFormant: 1.06, voiceGain: 0.86 },
  { pan: 0.42, pitch: 1.12, bright: 1.15, gain: 0.84, wet: 0.4, tempo: 1.09, voicePitch: 190, voiceFormant: 1.15, voiceGain: 0.78 },
  { pan: 0.0, pitch: 0.86, bright: 0.79, gain: 0.76, wet: 0.58, tempo: 0.92, voicePitch: 104, voiceFormant: 0.92, voiceGain: 0.95 },
  { pan: -0.42, pitch: 0.94, bright: 0.99, gain: 0.93, wet: 0.4, tempo: 0.96, voicePitch: 128, voiceFormant: 0.98, voiceGain: 1.0 }
]

type VoiceKind = 'hm' | 'hei' | 'ha'

interface VoiceShape {
  f0: [number, number]
  formants: Array<[number, number, number]>
  breath: number
  dur: number
  gain: number
}

// 短促发力声：哼（闭口闷哼）、嘿（短促发力）、哈（张口呼气）
const VOICE_SHAPES: Record<VoiceKind, VoiceShape> = {
  hm: { f0: [1.0, 0.84], formants: [[300, 5, 1], [720, 8, 0.34], [2300, 10, 0.08]], breath: 0.16, dur: 0.17, gain: 0.21 },
  hei: { f0: [1.0, 0.8], formants: [[480, 7, 1], [1900, 9, 0.56], [2750, 10, 0.2]], breath: 0.3, dur: 0.15, gain: 0.18 },
  ha: { f0: [1.02, 0.76], formants: [[760, 5, 1], [1260, 7, 0.5], [2550, 9, 0.16]], breath: 0.58, dur: 0.2, gain: 0.16 }
}

function isJoker(c: CardMeta): boolean {
  return c.suit === 'JOKER'
}

function cardWeight(c: CardMeta, trump: string | null): number {
  if (isJoker(c)) return c.rank === 21 ? 1 : 0.94
  if (c.rank === 17) return 0.7 // 7 常主
  if (c.rank === 15) return 0.64 // 2 常主
  if (trump && trump !== 'NONE' && c.suit === trump) return 0.56
  return 0.3 + Math.max(0, Math.min(1, (c.rank - 5) / 9)) * 0.18
}

/** 轻量 WebAudio 合成音效，无需外部音频资源。 */
export class Sfx {
  private ctx: BaseAudioContext | null = null
  private bus: GainNode | null = null
  private wetIn: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private voiceCache = new Map<string, Promise<AudioBuffer | null>>()
  private voicePending: Array<{ clips: Promise<(AudioBuffer | null)[]>; baofu: boolean }> = []
  private voiceGain: GainNode | null = null
  private silent = false
  private selectChain = 0
  private lastSelectAt = 0

  constructor(injectedCtx: BaseAudioContext | null = null) {
    if (injectedCtx) {
      this.ctx = injectedCtx
      this.ensureGraph()
    }
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext
        if (AC) this.ctx = new AC()
        this.ensureGraph()
      }
      const isOffline = typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext
      if (this.ctx && !isOffline && this.ctx.state === 'suspended') void (this.ctx as AudioContext).resume()
    } catch {
      /* ignore */
    }
  }

  // ---------- 基础发声图：总线压缩 + 小房间混响 + 白噪声源 ----------

  private ensureGraph() {
    const ctx = this.ctx
    if (!ctx || this.bus) return
    const master = ctx.createGain()
    master.gain.value = 0.96
    let tail: AudioNode = master
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -18
      comp.knee.value = 18
      comp.ratio.value = 5
      comp.attack.value = 0.003
      comp.release.value = 0.14
      master.connect(comp)
      tail = comp
    }
    tail.connect(ctx.destination)
    this.bus = master

    if (typeof ctx.createConvolver === 'function') {
      const conv = ctx.createConvolver()
      conv.buffer = this.buildRoomIR()
      const wet = ctx.createGain()
      wet.gain.value = 0.24
      const wetIn = ctx.createGain()
      wetIn.connect(conv)
      conv.connect(wet)
      wet.connect(tail)
      this.wetIn = wetIn
    }

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    this.noiseBuf = noise
  }

  /** 短促的桌面早期反射，让拍牌声有"围坐一桌"的空间感 */
  private buildRoomIR(): AudioBuffer {
    const ctx = this.ctx!
    const len = Math.floor(ctx.sampleRate * 0.3)
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch)
      for (let i = 0; i < len; i++) {
        const k = i / len
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 3.4) * 0.6
      }
    }
    return buf
  }

  /** 每条声部一个带声像与混响发送的输出口 */
  private out(pan: number, wet: number): AudioNode {
    const ctx = this.ctx!
    const input = ctx.createGain()
    let tailNode: AudioNode = input
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.value = Math.max(-1, Math.min(1, pan))
      input.connect(panner)
      tailNode = panner
    }
    tailNode.connect(this.bus || ctx.destination)
    if (wet > 0 && this.wetIn) {
      const send = ctx.createGain()
      send.gain.value = wet
      tailNode.connect(send)
      send.connect(this.wetIn)
    }
    return input
  }

  private burst(
    out: AudioNode,
    t: number,
    dur: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    gain: number,
    attack = 0.002,
    freqEnd?: number
  ) {
    if (this.muted || !this.ctx || !this.noiseBuf) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.setValueAtTime(Math.max(20, freq), t)
    filter.Q.value = q
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + Math.max(0.0005, attack))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(filter)
    filter.connect(g)
    g.connect(out)
    const maxOff = Math.max(0, this.noiseBuf.duration - (dur + 0.03))
    src.start(t, Math.random() * maxOff, dur + 0.03)
  }

  private thump(out: AudioNode, t: number, f0: number, f1: number, dur: number, gain: number) {
    if (this.muted || !this.ctx) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(Math.max(20, f0), t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(g)
    g.connect(out)
    osc.start(t)
    osc.stop(t + dur + 0.03)
  }

  /**
   * 人工合成"手拍纸牌落在桌面上"的四层物理声：
   * 指尖搓牌气流 → 纸牌脆响 + 高频瞬态 → 手掌/指节的低频闷响 → 木桌共振尾音。
   * 每次带随机抖动，避免机械重复。
   */
  private cardSlap(out: AudioNode, t: number, prof: SeatProfile, weight: number, gainMul = 1, soft = false) {
    const jitter = 0.94 + Math.random() * 0.12
    const pitch = prof.pitch * jitter * (1 - 0.1 * weight)
    const bright = prof.bright * (0.94 + Math.random() * 0.12) * (1 + 0.08 * weight)
    const amp = 0.48 * prof.gain * gainMul * (0.9 + Math.random() * 0.2)
    if (soft) {
      // 垫牌：轻轻放下，只有纸面滑动与一点轻响
      this.burst(out, t - 0.02, 0.05, 'bandpass', 2100 * bright, 0.8, amp * 0.22, 0.015, 900 * bright)
      this.burst(out, t, 0.1, 'bandpass', 1000 * bright, 0.9, amp * 0.42, 0.008, 480)
      this.burst(out, t + 0.008, 0.06, 'lowpass', 330 * pitch, 0.7, amp * 0.2, 0.01)
      this.thump(out, t, 118 * pitch, 74 * pitch, 0.07, amp * 0.2)
      return
    }
    // 1) 纸牌离手的气流/搓牌声
    this.burst(out, t - 0.03, 0.04, 'bandpass', 2300 * bright, 0.7, amp * 0.16, 0.018, 1000 * bright)
    // 2) 纸牌拍击的脆响与高频瞬态
    this.burst(out, t, 0.05, 'bandpass', 2500 * bright, 1.1, amp * 0.78, 0.0015, 1100 * bright)
    this.burst(out, t, 0.016, 'highpass', 4200 * bright, 0.7, amp * 0.32, 0.001)
    // 3) 手掌带下来的低频闷响（牌越重越沉）
    const body = 150 * prof.pitch * jitter * (1 - 0.16 * weight)
    this.thump(out, t, body, (66 + 6 * weight) * prof.pitch, 0.09, amp * (0.5 + 0.28 * weight))
    this.thump(out, t + 0.004, 88 * prof.pitch, 52 * prof.pitch, 0.13, amp * (0.16 + 0.2 * weight))
    // 4) 木桌共振余韵
    this.burst(out, t + 0.006, 0.12, 'bandpass', 320 * pitch, 1.3, amp * 0.2, 0.008, 210 * pitch)
  }

  /** 拟人发力呼喝：锯齿声门 + 共振峰滤波 + 气声，短促不抢拍牌声 */
  private voice(out: AudioNode, t: number, kind: VoiceKind, prof: SeatProfile, ampMul = 1) {
    if (this.muted || !this.ctx || !this.noiseBuf) return
    const ctx = this.ctx
    const def = VOICE_SHAPES[kind]
    const f0 = prof.voicePitch * (0.96 + Math.random() * 0.08)
    const dur = def.dur * (0.94 + Math.random() * 0.12)
    const amp = def.gain * prof.voiceGain * ampMul * (0.9 + Math.random() * 0.2)

    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(f0 * def.f0[0], t)
    osc.frequency.exponentialRampToValueAtTime(f0 * def.f0[1], t + dur)
    const vib = ctx.createOscillator()
    vib.frequency.value = 5.5 + Math.random() * 2
    const vibGain = ctx.createGain()
    vibGain.gain.value = f0 * 0.014
    vib.connect(vibGain)
    vibGain.connect(osc.frequency)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, t)
    env.gain.exponentialRampToValueAtTime(Math.max(0.0003, amp), t + 0.022)
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * 0.6), t + dur * 0.5)
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 3200
    env.connect(lp)
    lp.connect(out)

    for (const [freq, q, g] of def.formants) {
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = freq * prof.voiceFormant
      bp.Q.value = q
      const fg = ctx.createGain()
      fg.gain.value = g
      osc.connect(bp)
      bp.connect(fg)
      fg.connect(env)
    }

    const breath = ctx.createBufferSource()
    breath.buffer = this.noiseBuf
    const bGain = ctx.createGain()
    bGain.gain.value = def.breath
    breath.connect(bGain)
    bGain.connect(env)

    osc.start(t)
    osc.stop(t + dur + 0.03)
    vib.start(t)
    vib.stop(t + dur + 0.03)
    breath.start(t, Math.random() * 0.6, dur + 0.03)
  }

  /** 分牌（5 / 10 / K）的小清脆提示音：轻、不盖过拍牌声 */
  private ping(out: AudioNode, t: number, freq: number, gain: number) {
    if (this.muted || !this.ctx) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t)
    const osc2 = ctx.createOscillator()
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(freq * 2.02, t)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    const g2 = ctx.createGain()
    g2.gain.value = 0.22
    osc.connect(g)
    osc2.connect(g2)
    g2.connect(g)
    g.connect(out)
    osc.start(t)
    osc.stop(t + 0.25)
    osc2.start(t)
    osc2.stop(t + 0.25)
  }

  private playPoints(out: AudioNode, t: number, cards: CardMeta[], gainMul = 1) {
    const notes: number[] = []
    for (const c of cards) {
      if (!c.points) continue
      // 5 → E6，10 → G6，K → A6
      notes.push(c.rank === 5 ? 1318.5 : c.rank === 10 ? 1568 : 1760)
    }
    notes.slice(0, 3).forEach((f, i) => this.ping(out, t + i * 0.055, f, 0.05 * gainMul * (i === 0 ? 1 : 0.85)))
  }

  /** 随牌型 / 牌值 / 座位变化的主入口 */
  playCards(info: CardPlayInfo) {
    this.unlock()
    if (this.muted || !this.ctx || !this.noiseBuf) return
    const ctx = this.ctx
    const rel = (((info.seat - info.yourSeat) % 4) + 4) % 4
    const prof = SEAT_PROFILES[rel] || SEAT_PROFILES[0]
    const t0 = ctx.currentTime + 0.06
    const cards = (info.cardIds || [])
      .map((id) => CARD_BY_ID[id])
      .filter((c): c is CardMeta => !!c)
    const n = Math.max(1, cards.length)
    const pat = info.pattern || {}
    const kind = info.kind ?? 0
    const trump = info.trump || null

    let weight = 0.3
    for (const c of cards) weight = Math.max(weight, cardWeight(c, trump))
    const pointSum = cards.reduce((s, c) => s + (c.points || 0), 0)

    const isKill = kind === 1
    const isDiscard = kind === 2 || kind === 3
    const isThrow = !!pat.isThrow && n >= 2 && !isKill
    const tractorPairs = pat.tractorPairs ?? 0
    const pairs = pat.pairs ?? 0
    const singles = pat.singles ?? 0
    const isPair = n === 2 && pairs === 1 && tractorPairs === 0
    const isTractor = !isThrow && !isDiscard && !isKill && tractorPairs >= 2 && n >= 4

    const out = this.out(prof.pan, prof.wet)

    if (isDiscard) {
      // 垫牌：轻放滑落，张数多时像顺着桌面摊开，不做重拍
      const count = Math.min(n, 4)
      const gap = 0.046 / prof.tempo
      for (let i = 0; i < count; i++) {
        this.cardSlap(out, t0 + i * gap, prof, weight * 0.5, 0.7, true)
      }
      if (pointSum > 0) this.playPoints(out, t0 + count * gap + 0.04, cards, 0.8)
      return
    }

    if (isThrow) {
      // 甩牌：一把牌扇开的"哗" + 连串落牌 + 收尾重拍按住，配一声呼喝
      const count = Math.min(n, 12)
      const spread = Math.min(0.34, 0.16 + n * 0.016)
      this.burst(out, t0 - 0.04, spread * 0.8, 'bandpass', 3600 * prof.bright, 0.6, 0.1 * prof.gain, 0.03, 900)
      this.burst(out, t0, spread, 'highpass', 1800 * prof.bright, 0.5, 0.06 * prof.gain, 0.02, 900)
      for (let i = 0; i < count; i++) {
        const k = i / Math.max(1, count - 1)
        this.cardSlap(out, t0 + k * spread, prof, weight * (0.7 + 0.3 * k), 0.62 + 0.28 * k, false)
      }
      const tEnd = t0 + spread + 0.035
      this.cardSlap(out, tEnd, prof, Math.min(1, weight + 0.25), 1.05, false)
      this.thump(out, tEnd, 96 * prof.pitch, 46 * prof.pitch, 0.22, 0.22 * prof.gain)
      this.voice(out, t0 + 0.01, 'ha', prof)
      if (pointSum > 0) this.playPoints(out, tEnd + 0.07, cards)
      return
    }

    if (isKill) {
      // 毙牌：重手劈下 + 木桌闷响，配一声闭口闷哼
      const heavyWeight = Math.min(1, Math.max(weight, 0.85))
      const subCount = tractorPairs >= 2 ? Math.min(tractorPairs + pairs + singles, 4) : n >= 2 ? Math.min(n, 4) : 1
      const gap = (tractorPairs >= 2 ? 0.05 : 0.06) / prof.tempo
      if (subCount === 1) {
        this.cardSlap(out, t0, prof, heavyWeight, 1.28, false)
      } else {
        for (let i = 0; i < subCount; i++) {
          const k = i / Math.max(1, subCount - 1)
          this.cardSlap(out, t0 + i * gap, prof, heavyWeight, 0.86 + 0.4 * k, false)
        }
      }
      const tHit = t0 + (subCount - 1) * gap
      this.thump(out, tHit, 92 * prof.pitch, 42 * prof.pitch, 0.28, 0.3 * prof.gain)
      this.burst(out, tHit + 0.008, 0.18, 'bandpass', 240 * prof.pitch, 1.2, 0.16 * prof.gain, 0.008, 130)
      this.voice(out, t0 + 0.02, 'hm', prof)
      if (pointSum > 0) this.playPoints(out, tHit + 0.07, cards)
      return
    }

    if (isTractor) {
      // 拖拉机/连对：一串紧凑连拍、逐渐加力，长连对带短促"嘿"
      const beats = Math.min(6, Math.max(2, tractorPairs + pairs + Math.min(singles, 2)))
      const gap = (0.052 + 0.004 * beats) / prof.tempo
      this.burst(out, t0 - 0.02, gap * beats * 0.9, 'bandpass', 3000 * prof.bright, 0.6, 0.055 * prof.gain, 0.03, 900)
      for (let i = 0; i < beats; i++) {
        const k = i / Math.max(1, beats - 1)
        this.cardSlap(out, t0 + i * gap, prof, weight * (0.8 + 0.2 * k), 0.66 + 0.34 * k, false)
      }
      const tEnd = t0 + (beats - 1) * gap
      this.thump(out, tEnd, 110 * prof.pitch, 54 * prof.pitch, 0.14, 0.16 * prof.gain)
      if (beats >= 3) this.voice(out, t0 + gap * 0.6, 'hei', prof, 0.8)
      if (pointSum > 0) this.playPoints(out, tEnd + 0.07, cards)
      return
    }

    if (isPair) {
      // 对子：两下紧挨的"啪啪"
      const gap = (0.058 + Math.random() * 0.012) / prof.tempo
      this.cardSlap(out, t0, prof, weight, 0.86, false)
      this.cardSlap(out, t0 + gap, prof, weight, 1.02, false)
      if (weight >= 0.9) {
        this.thump(out, t0 + gap, 92 * prof.pitch, 44 * prof.pitch, 0.24, 0.2 * prof.gain)
        this.voice(out, t0 + gap + 0.03, 'hm', prof, 0.85)
      }
      if (pointSum > 0) this.playPoints(out, t0 + gap + 0.06, cards)
      return
    }

    if (n === 1) {
      // 单张：按牌值分轻重
      this.cardSlap(out, t0, prof, weight, 1, false)
      if (weight >= 0.9) {
        // 大小王：落牌如砸桌，低频"咚" + 短促"嘿"
        const t1 = t0 + 0.01
        this.thump(out, t1, 100 * prof.pitch, 44 * prof.pitch, 0.26, 0.26 * prof.gain)
        this.burst(out, t1 + 0.01, 0.2, 'bandpass', 210 * prof.pitch, 1.2, 0.14 * prof.gain, 0.01, 120)
        this.voice(out, t0 + 0.035, 'hei', prof, 0.8)
      } else if (weight >= 0.64) {
        // 常主 7 / 2：叠一层木质牌堆共鸣
        this.burst(out, t0 + 0.006, 0.16, 'bandpass', 190 * prof.pitch, 9, 0.14 * prof.gain, 0.01, 165)
      }
      if (pointSum > 0) this.playPoints(out, t0 + 0.055, cards)
      return
    }

    // 其余组合牌：错落摊下，张数越多节奏越密
    const beats = Math.min(6, Math.max(2, n))
    const gap = 0.048 / prof.tempo
    this.burst(out, t0 - 0.02, beats * gap, 'bandpass', 2800 * prof.bright, 0.6, 0.05 * prof.gain, 0.025, 900)
    for (let i = 0; i < beats; i++) {
      const k = i / Math.max(1, beats - 1)
      this.cardSlap(out, t0 + i * gap, prof, weight * (0.8 + 0.2 * k), 0.64 + 0.28 * k, false)
    }
    if (pointSum > 0) this.playPoints(out, t0 + (beats - 1) * gap + 0.07, cards)
  }

  speak(key: string) {
    this.speakSequence([key])
  }

  set muted(value: boolean) {
    this.silent = value
    if (value) this.stopVoice()
  }

  get muted() {
    return this.silent
  }

  stopVoice() {
    this.voicePending.length = 0
    this.voiceGain?.disconnect()
    this.voiceGain = null
  }

  /** 换轮时丢掉排队中的普通报牌，保留还没播出的报副。 */
  speakSequence(keys: string[], newTrick = false) {
    this.unlock()
    if (this.muted || !this.ctx || !keys.length) return
    if (newTrick) this.voicePending = this.voicePending.filter(item => item.baofu)
    const item = { clips: Promise.all(keys.map(key => this.loadVoice(key))), baofu: keys.includes('pat_baofu') }
    // 队友喊大要赶在出分前听到。
    if (keys[0] === 'call_big') this.voicePending.unshift(item)
    else this.voicePending.push(item)
    void this.pumpVoice()
  }

  private async pumpVoice() {
    const ctx = this.ctx
    if (!ctx || this.voiceGain || !this.voicePending.length) return
    const gain = ctx.createGain()
    this.voiceGain = gain
    const clips = (await this.voicePending.shift()!.clips).filter((clip): clip is AudioBuffer => clip !== null)
    if (this.voiceGain !== gain) return

    const finish = () => {
      if (this.voiceGain !== gain) return
      gain.disconnect()
      this.voiceGain = null
      void this.pumpVoice()
    }
    if (!clips.length) return finish()
    gain.gain.value = 0.92
    gain.connect(this.bus || ctx.destination)
    let t = ctx.currentTime + 0.01
    for (const [i, clip] of clips.entries()) {
      const src = ctx.createBufferSource()
      src.buffer = clip
      src.connect(gain)
      if (i === clips.length - 1) src.onended = finish
      src.start(t)
      t += clip.duration + 0.06
    }
  }

  private loadVoice(key: string): Promise<AudioBuffer | null> {
    let pending = this.voiceCache.get(key)
    if (pending) return pending
    pending = (async () => {
      try {
        const res = await fetch(`/audio/voice/${key}.mp3`)
        if (!res.ok) return null
        const data = await res.arrayBuffer()
        if (!this.ctx) return null
        return await this.ctx.decodeAudioData(data)
      } catch {
        return null
      }
    })()
    this.voiceCache.set(key, pending)
    return pending
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slideTo?: number) {
    if (this.muted || !this.ctx) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t0)
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(g).connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + dur + 0.03)
  }

  private noise(dur: number, gain: number, delay = 0, freq = 1600) {
    if (this.muted || !this.ctx) return
    const ctx = this.ctx
    const len = Math.floor(ctx.sampleRate * dur)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = ctx.createBufferSource()
    src.buffer = buf
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = freq
    filter.Q.value = 0.8
    const g = ctx.createGain()
    g.gain.value = gain
    src.connect(filter).connect(g).connect(ctx.destination)
    src.start(ctx.currentTime + delay)
  }

  /** 极轻手机微触感反馈（仅触屏且允许振动时生效，8–14ms 极度克制） */
  haptic(ms = 8) {
    if (this.silent) return
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms)
      }
    } catch {
      /* ignore */
    }
  }

  play(name: string) {
    this.unlock()
    switch (name) {
      case 'click':
        this.noise(0.022, 0.028, 0, 2200)
        this.tone(540, 0.036, 'triangle', 0.032, 0, 620)
        break
      case 'select': {
        // 连续滑选呈现五声音阶微升 + 纸张轻擦声，单点清脆干练
        const now = performance.now()
        this.selectChain = now - this.lastSelectAt < 340 ? Math.min(7, this.selectChain + 1) : 0
        this.lastSelectAt = now
        const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51]
        const base = scale[this.selectChain]
        this.noise(0.028, 0.042, 0, 2100 + this.selectChain * 120)
        this.tone(base, 0.055, 'sine', 0.038, 0, base * 1.12)
        this.haptic(6)
        break
      }
      case 'deselect':
        this.selectChain = 0
        this.noise(0.024, 0.032, 0, 1350)
        this.tone(420, 0.05, 'sine', 0.03, 0, 320)
        break
      case 'snap':
        // 上滑越过出牌阈值时的清脆卡榫提示
        this.noise(0.024, 0.04, 0, 2600)
        this.tone(920, 0.045, 'triangle', 0.035, 0, 1180)
        this.haptic(10)
        break
      case 'nudge':
        // 误点不可出牌时的极轻木扣闷响，克制不打扰
        this.noise(0.03, 0.028, 0, 620)
        this.tone(185, 0.055, 'sine', 0.032, 0, 145)
        this.haptic(8)
        break
      case 'deal':
        for (let i = 0; i < 5; i++) this.noise(0.04, 0.035, i * 0.055, 1800 + i * 200)
        break
      case 'card':
        this.playCards({ seat: 0, yourSeat: 0, cardIds: [], kind: 0, pattern: { cards: 1 }, trump: null })
        break
      case 'kill':
        this.playCards({ seat: 0, yourSeat: 0, cardIds: [], kind: 1, pattern: { cards: 1 }, trump: null })
        break
      case 'turn':
        this.tone(880, 0.12, 'sine', 0.06)
        this.tone(1320, 0.16, 'sine', 0.04, 0.09)
        break
      case 'phz-meld':
        this.noise(0.055, 0.06, 0, 1500)
        this.tone(587, 0.11, 'triangle', 0.065, 0.02)
        this.tone(784, 0.14, 'triangle', 0.055, 0.09)
        break
      case 'phz-quad':
        this.noise(0.06, 0.075, 0, 1300)
        this.noise(0.06, 0.065, 0.07, 1750)
        this.tone(523, 0.13, 'triangle', 0.07, 0.03)
        this.tone(659, 0.15, 'triangle', 0.065, 0.1)
        this.tone(1047, 0.2, 'sine', 0.06, 0.17)
        break
      case 'bid':
        this.tone(520, 0.1, 'triangle', 0.07, 0, 700)
        break
      case 'trump':
        this.tone(392, 0.2, 'sine', 0.07)
        this.tone(587, 0.28, 'sine', 0.06, 0.1)
        break
      case 'win':
        ;[523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.07, i * 0.11))
        break
      case 'lose':
        ;[392, 330, 262].forEach((f, i) => this.tone(f, 0.34, 'sine', 0.07, i * 0.13))
        break
      case 'undercut':
        this.noise(0.25, 0.05, 0, 2600)
        ;[784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.3, 'sine', 0.055, i * 0.07))
        break
      case 'tick':
        this.tone(1200, 0.04, 'square', 0.025)
        break
      case 'error':
        this.tone(220, 0.15, 'square', 0.035)
        break
      default:
        break
    }
  }
}

export const sfx = new Sfx()
