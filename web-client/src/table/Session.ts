import { makeAutoObservable, reaction } from 'mobx'
import { store } from '../stores/game'
import { cardGroup } from '../data/cards'
import { playOptions } from '../games/sandaha/play'
import { sfx } from '../game/audio'
import { paohuziVoices } from '../game/voice'
import { screenState } from '../game/fullscreen'
import { dealColumns, syncColumns, moveCard, type Position } from '../games/paohuzi/hand'
import { hit, dropAt, pokerLayout, wordLayout, type Tile, type Drop } from './layout'

const { game: g, room, ui } = store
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
  hovered: string | null = null
  pressedKey: string | null = null
  touchPeek: { face: number; x: number; y: number } | null = null
  nudge: { key: string; at: number } | null = null
  previewSuit: string | null = null
  swipePlay = false
  swipeLift = 0
  drag: { tile: Tile; x: number; y: number; vx: number; drop: Drop | null; discard: boolean } | null = null
  down: { tile: Tile; id: number; x: number; y: number; add: boolean; wasSelected: boolean } | null = null
  visited = new Set<number>()
  lastTap: { key: string; at: number } | null = null
  notice: { seat: number; action: string; cards: number[]; step: number } | null = null

  constructor() {
    makeAutoObservable(this, { down: false, visited: false, lastTap: false }, { autoBind: true })
  }

  tileKey(t: Pick<Tile, 'col' | 'row' | 'face'>) {
    return this.words ? t.col + '-' + t.row : String(t.face)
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
  discardChoice(face: number) {
    return g.paohuzi?.choices.findIndex((m) => m.action === '出牌' && m.cards[0] === face) ?? -1
  }
  get basePlay() {
    return playOptions(
      g.hand,
      [],
      g.trump,
      g.leadGroup,
      g.mustPlayCount,
      g.currentTrick[0]?.pattern?.tractorLengths ?? [],
      g.selectable,
      store.isDealer && [0, 1, 2, 3].every((seat) => seat === room.yourSeat || g.baofuSeats.includes(seat))
    )
  }
  get hand() {
    if (this.words) {
      return wordLayout(
        this.width,
        this.height,
        this.columns,
        this.selected,
        this.discards.length ? this.discards : undefined
      )
    }
    // 跟单张或跟一对时保持所有合法候选牌亮起，支持一拍直接换牌/换对，不必先取消再点。
    let allowed: number[] | undefined = store.canPlay ? store.play.allowed : undefined
    if (store.canPlay && allowed) {
      if (g.mustPlayCount === 1) {
        allowed = this.basePlay.allowed
      } else if (g.mustPlayCount === 2 && this.basePlay.status === '跟一对') {
        allowed = this.basePlay.allowed
      }
    }
    return pokerLayout(
      this.width,
      this.height,
      store.sortedHand,
      store.canBury ? ui.burySelected : ui.selected,
      allowed,
      g.trump ?? 'NONE'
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
  get cursor() {
    if (this.drag) return 'grabbing'
    if (this.hovered) return this.words ? 'grab' : 'pointer'
    return 'default'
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
        if (paohuziVoices.has(a)) {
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
      () => {
        this.previewSuit = null
        this.cancel()
      }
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
    this.pressedKey = null
    this.touchPeek = null
    this.swipePlay = false
    this.swipeLift = 0
    this.visited.clear()
  }
  rightClick() {
    if (store.playPending || g.phase === 'FINISHED') return false
    if (this.words) {
      if (this.playable && this.choice >= 0) {
        store.paohuziAction(this.choice)
        return true
      }
      if (this.selected) {
        this.selected = null
        sfx.play('deselect')
        return true
      }
      return false
    }
    if (store.canPlay) {
      if (store.canSubmit) {
        store.playSelected()
        return true
      }
      if (ui.selected.length > store.play.mandatory.length) {
        store.clearSelection()
        sfx.play('deselect')
        return true
      }
    } else if (store.canBury && ui.burySelected.length > 0) {
      ui.burySelected = []
      sfx.play('deselect')
      return true
    }
    return false
  }
  hover(x: number, y: number) {
    if (this.down || this.drag || store.playPending || g.phase === 'FINISHED') {
      this.hovered = null
      return
    }
    const tile = hit(this.hand.tiles, x, y)
    if (!tile || (!this.words && (tile.disabled || !(store.canPlay || store.canBury)))) {
      this.hovered = null
      return
    }
    this.hovered = this.tileKey(tile)
  }
  clearHover() {
    this.hovered = null
  }
  setPreviewSuit(suit: string | null) {
    this.previewSuit = suit
  }
  tidyHand() {
    if (!this.words || store.playPending || g.phase === 'FINISHED') return
    this.cancel()
    this.selected = null
    this.columns = dealColumns(g.hand)
    this.save()
    sfx.play('click')
  }
  toggle(t: Tile) {
    if (store.playPending || t.disabled) return
    if (!this.words) {
      if (store.canPlay) {
        // 1. 跟单张：已选一张时点另一张合法牌，直接平滑换选（2 步变 1 步）
        if (g.mustPlayCount === 1) {
          if (ui.selected.length === 1 && ui.selected[0] === t.face) {
            ui.selected = []
            sfx.play('deselect')
          } else {
            ui.selected = [t.face]
            sfx.play('select')
          }
          return
        }
        // 2. 跟一对（规则强制成对）：单点对子任一张即整对抬起/换对/取消（4 步变 1 步）
        if (g.mustPlayCount === 2 && this.basePlay.status === '跟一对') {
          const partner = t.face ^ 1
          if (this.basePlay.allowed.includes(partner)) {
            const pair = [Math.min(t.face, partner), Math.max(t.face, partner)]
            const samePair = ui.selected.length === 2 && ui.selected.includes(pair[0]) && ui.selected.includes(pair[1])
            if (samePair) {
              ui.selected = []
              sfx.play('deselect')
            } else {
              ui.selected = pair
              sfx.play('select')
            }
            return
          }
        }
      }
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
    if (!tile) {
      // 点击空白绒面区域一键清选，免去抬手点“清空”按钮
      if (this.words && this.selected) {
        this.selected = null
        sfx.play('deselect')
      } else if (!this.words && store.canBury && ui.burySelected.length > 0) {
        ui.burySelected = []
        sfx.play('deselect')
      } else if (!this.words && store.canPlay && ui.selected.length > store.play.mandatory.length) {
        store.clearSelection()
        sfx.play('deselect')
      }
      return false
    }
    // 首出阶段已选单张时，点另一花色牌自动无缝切门（不再灰牌拦路）
    if (
      !this.words &&
      tile.disabled &&
      store.canPlay &&
      !g.mustPlayCount &&
      ui.selected.length === 1 &&
      cardGroup(tile.face, g.trump) !== cardGroup(ui.selected[0], g.trump)
    ) {
      ui.selected = [tile.face]
      sfx.play('select')
      this.hovered = null
      this.pressedKey = this.tileKey(tile)
      this.swipePlay = false
      this.swipeLift = 0
      this.down = { tile, id, x, y, add: true, wasSelected: false }
      this.visited.add(tile.face)
      return true
    }
    if (!this.words && (tile.disabled || !(store.canPlay || store.canBury))) {
      // 本人操作回合误点不可出灰牌：无打扰轻微左右晃动 + 闷木扣声
      if (tile.disabled && (store.canPlay || store.canBury)) {
        this.nudge = { key: this.tileKey(tile), at: performance.now() }
        sfx.play('nudge')
      }
      return false
    }
    this.hovered = null
    this.pressedKey = this.tileKey(tile)
    this.swipePlay = false
    this.swipeLift = 0
    this.down = { tile, id, x, y, add: !tile.selected, wasSelected: tile.selected }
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
      this.pressedKey = null
      this.selected = null
      const vx = this.drag ? Math.max(-18, Math.min(18, x - this.drag.x)) : 0
      const canDiscard = this.playable && this.discards.includes(down.tile.face)
      const discard = canDiscard && y < this.height - this.hand.height - 26
      if (discard && !this.drag?.discard) sfx.play('snap')
      this.drag = {
        tile: down.tile,
        x,
        y,
        vx,
        drop: discard ? null : dropAt(this.hand.tiles, x, y, down.tile),
        discard
      }
    } else {
      // 三打哈连续跟手橡胶阻尼上滑出牌：随手指上拉平滑抬起，越过阈值卡榫反馈，松手即出
      const dy = down.y - y
      const dx = Math.abs(x - down.x)
      if (store.canPlay && this.visited.size <= 1 && dy > 10 && dx < 48) {
        this.pressedKey = null
        if (!ui.selected.includes(down.tile.face)) store.toggleCard(down.tile.face)
        if (store.canSubmit) {
          this.swipeLift = Math.min(34, dy * 0.56)
          const ready = dy >= 44
          if (ready && !this.swipePlay) sfx.play('snap')
          this.swipePlay = ready
          return
        }
      }
      if (this.swipeLift > 0) {
        if (dy > 6 && dx < 54 && store.canSubmit) {
          this.swipeLift = Math.min(34, dy * 0.56)
          const ready = dy >= 44
          if (ready && !this.swipePlay) sfx.play('snap')
          this.swipePlay = ready
          return
        }
        this.swipeLift = 0
        this.swipePlay = false
      }
      const t = hit(this.hand.tiles, x, y)
      if (!t || t.disabled || this.visited.has(t.face)) return
      this.pressedKey = null
      this.visited.add(t.face)
      if (screenState.coarse) {
        this.touchPeek = { face: t.face, x: t.x + t.w / 2, y: t.y }
      }
      if (down.add !== t.selected) this.toggle(t)
    }
  }
  release(id: number) {
    const down = this.down
    if (!down || id !== down.id) return
    const now = performance.now()
    const key = this.tileKey(down.tile)
    const isDouble = !!this.lastTap && this.lastTap.key === key && now - this.lastTap.at < 360

    if (this.words && !store.playPending) {
      if (this.drag?.discard) {
        const idx = this.discardChoice(down.tile.face)
        if (idx >= 0) store.paohuziAction(idx)
        this.lastTap = null
      } else if (this.drag?.drop) {
        this.columns = moveCard(this.columns, down.tile, this.drag.drop)
        this.save()
        this.lastTap = null
      } else if (!this.drag) {
        if (isDouble && down.wasSelected && this.playable) {
          const idx = this.discardChoice(down.tile.face)
          if (idx >= 0) {
            store.paohuziAction(idx)
            this.lastTap = null
          } else {
            this.toggle(down.tile)
          }
        } else {
          this.toggle(down.tile)
          this.lastTap = { key, at: now }
        }
      }
    } else if (!this.words) {
      if (this.swipePlay && store.canSubmit) {
        store.playSelected()
        this.lastTap = null
      } else if (
        isDouble &&
        this.visited.size === 1 &&
        store.canPlay &&
        !store.playPending &&
        (!g.mustPlayCount || g.mustPlayCount === 1)
      ) {
        ui.selected = [down.tile.face]
        if (store.canSubmit) store.playSelected()
        this.lastTap = null
      } else if (this.visited.size === 1) {
        this.lastTap = { key, at: now }
      } else {
        this.lastTap = null
      }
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
