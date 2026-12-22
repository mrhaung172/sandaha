import { makeAutoObservable, reaction } from 'mobx'
import { store } from '../stores/game'
import { sfx } from '../game/audio'
import { screenState } from '../game/fullscreen'
import { dealColumns, syncColumns, moveCard, type Position } from '../games/paohuzi/hand'
import { hit, dropAt, pokerLayout, wordLayout, type Tile, type Drop } from './layout'

const { game: g, room, ui } = store
const notices = ['吃', '碰', '偎', '跑', '提', '起提', '胡']
const layoutKey = 'sd_phz_hand'
export function name(seat: number) {
  if (seat === room.yourSeat) return '你'
  return room.seats.find((s) => s.seat === seat)?.nickname.replace(/^AI·/, '') || '座位' + (seat + 1)
}

export class Session {
  width = 0
  height = 0
  actionHeight = 46
  columns: number[][] = []
  selected: (Position & { face: number }) | null = null
  drag: { tile: Tile; x: number; y: number; drop: Drop | null } | null = null
  down: { tile: Tile; id: number; x: number; y: number; add: boolean } | null = null
  visited = new Set<number>()
  notice: { seat: number; action: string; cards: number[]; step: number } | null = null

  constructor() {
    makeAutoObservable(this, { down: false, visited: false }, { autoBind: true })
  }

  get words() {
    return room.gameType === 'paohuzi'
  }
  get playable() {
    return store.canPlay && !store.playPending
  }
  get discards() {
    return store.canPlay
      ? (g.paohuzi?.choices.filter((m) => m.action === '出牌').map((m) => m.cards[0]) ?? [])
      : []
  }
  get choice() {
    return g.paohuzi?.choices.findIndex((m) => m.action === '出牌' && m.cards[0] === this.selected?.face) ?? -1
  }
  get hand() {
    return this.words
      ? wordLayout(
          this.width,
          this.height,
          this.columns,
          this.selected,
          this.discards.length ? this.discards : undefined
        )
      : pokerLayout(
          this.width,
          this.height,
          store.sortedHand,
          store.canBury ? ui.burySelected : ui.selected,
          store.canPlay ? store.play.allowed : undefined
        )
  }
  get field() {
    return this.height - this.hand.height - this.actionHeight - 4
  }
  get actor() {
    if (g.paohuzi?.autoAction || g.paohuzi?.autoDraw) return -1
    if (g.phase === 'BIDDING') return g.currentBidder
    if (g.phase === 'DECLARE_TRUMP' || g.phase === 'BURY_BOTTOM') return g.dealerSeat
    return g.phase === 'PLAYING' ? g.turnSeat : -1
  }
  get seconds() {
    const t = room.timers
    switch (g.phase) {
      case 'BIDDING': return t.bidSec
      case 'DECLARE_TRUMP': return t.declareSec
      case 'BURY_BOTTOM': return t.burySec
      default: return t.playSec
    }
  }

  connect() {
    let layoutId = ''
    let timer: ReturnType<typeof setTimeout>
    const stopHand = reaction(
      () => (this.words && g.gameId ? [g.gameId, room.yourSeat, g.hand.join(','), g.phase].join('/') : ''),
      (key) => {
        this.cancel()
        const id = g.gameId + '/' + room.yourSeat
        if (!key || g.phase === 'FINISHED') {
          if (key) sessionStorage.removeItem(layoutKey)
          this.selected = null
          return
        }
        if (id !== layoutId) {
          layoutId = id
          this.selected = null
          const saved = JSON.parse(sessionStorage.getItem(layoutKey) || 'null')
          this.columns = saved?.id === id ? syncColumns(saved.columns, g.hand) : dealColumns(g.hand)
        } else {
          this.columns = syncColumns(this.columns, g.hand, this.selected ?? undefined)
          this.selected = null
        }
        this.save()
      },
      { fireImmediately: true }
    )
    const stopNotice = reaction(
      () => g.gameId + '/' + g.paohuzi?.step,
      () => {
        const p = g.paohuzi
        if (!p || !p.step || g.settlement) {
          if (p && !p.step && !g.settlement) sfx.play('deal')
          this.notice = null
          return
        }
        const a = p.lastAction
        clearTimeout(timer)
        this.notice = null
        if (notices.includes(a)) {
          this.notice = { action: a, seat: p.lastSeat, step: p.step, cards: p.lastCards ?? [] }
          timer = setTimeout(() => {
            this.notice = null
          }, 2600)
          sfx.play(['提', '跑', '起提'].includes(a) ? 'phz-quad' : 'phz-meld')
        } else sfx.play(this.playable ? 'turn' : 'click')
      },
      { fireImmediately: true }
    )
    const stopDrag = reaction(
      () => [g.gameId, g.phase, this.words ? null : g.turnSeat, screenState.rotated].join('/'),
      () => this.cancel()
    )
    return () => {
      stopHand()
      stopNotice()
      stopDrag()
      clearTimeout(timer)
    }
  }
  save() {
    sessionStorage.setItem(
      layoutKey,
      JSON.stringify({ id: g.gameId + '/' + room.yourSeat, columns: this.columns })
    )
  }
  resize(w: number, h: number, a: number) {
    this.width = w
    this.height = h
    this.actionHeight = a
  }
  cancel() {
    this.drag = null
    this.down = null
    this.visited.clear()
  }
  toggle(t: Tile) {
    if (store.playPending || t.disabled) return
    if (!this.words) {
      store.toggleCard(t.face)
      return
    }
    if (!this.playable || !this.discards.includes(t.face)) return
    this.selected = t.selected ? null : { col: t.col, row: t.row, face: t.face }
    sfx.play(this.selected ? 'select' : 'deselect')
  }
  press(id: number, x: number, y: number) {
    if (this.down || store.playPending || g.phase === 'FINISHED') return false
    const tile = hit(this.hand.tiles, x, y)
    if (!tile || (!this.words && (tile.disabled || !(store.canPlay || store.canBury)))) return false
    this.down = { tile, id, x, y, add: !tile.selected }
    if (!this.words) {
      this.toggle(tile)
      this.visited.add(tile.face)
    }
    return true
  }
  move(id: number, x: number, y: number) {
    const down = this.down
    if (!down || id !== down.id) return
    if (this.words) {
      if (!this.drag && Math.hypot(x - down.x, y - down.y) < 7) return
      this.selected = null
      this.drag = { tile: down.tile, x, y, drop: dropAt(this.hand.tiles, x, y, down.tile) }
    } else {
      const t = hit(this.hand.tiles, x, y)
      if (!t || t.disabled || this.visited.has(t.face)) return
      this.visited.add(t.face)
      if (down.add !== t.selected) this.toggle(t)
    }
  }
  release(id: number) {
    if (!this.down || id !== this.down.id) return
    if (this.words && !store.playPending) {
      if (this.drag?.drop) {
        this.columns = moveCard(this.columns, this.down.tile, this.drag.drop)
        this.save()
      } else if (!this.drag) this.toggle(this.down.tile)
    }
    this.cancel()
  }
  shift(t: Tile, key: string) {
    if (!this.words || store.playPending) return
    const vertical = key === 'ArrowUp' || key === 'ArrowDown'
    const step = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
    const col = vertical ? t.col : t.col + step
    const group = this.columns[col]
    const row = vertical ? t.row + step : Math.min(t.row, 3)
    let target: Drop
    if (!group || (vertical && (row < 0 || row >= group.length))) {
      if (this.columns[t.col].length === 1) return
      target = { gap: t.col + Number(step > 0) }
    } else target = { col, row: row + Number(vertical && step > 0) }
    this.selected = null
    this.columns = moveCard(this.columns, t, target)
    this.save()
  }
}
