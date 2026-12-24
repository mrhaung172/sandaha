import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { Application } from 'pixi.js'
import { store } from '../stores/game'
import { screenState } from '../game/fullscreen'
import { cardText } from '../data/cards'
import { faceText } from '../games/paohuzi/hand'
import { localPoint } from './layout'
import { mountScene } from './scene'
import type { Session } from './Session'

export const Board = observer(function Board({ session: s }: { session: Session }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const app = new Application()
    const canvas = ref.current!
    let left = false
    let dispose: (() => void) | undefined
    async function open() {
      await app.init({
        canvas,
        preference: ['webgl', 'canvas'],
        backgroundAlpha: 0,
        autoStart: false,
        autoDensity: true,
        resolution: screenState.pixelRatio,
        antialias: true
      })
      if (left) {
        app.destroy(false, { children: true })
        return
      }
      const remove = mountScene(app, s)
      dispose = () => {
        remove()
        app.destroy(false, { children: true })
      }
      canvas.dataset.renderer = app.renderer.name
      setLoading(false)
    }
    open().catch((err) => {
      console.error(err)
      if (!left) setFailed(true)
    })
    return () => {
      left = true
      dispose?.()
    }
  }, [s])

  function point(e: PointerEvent<HTMLCanvasElement>) {
    return localPoint(e.currentTarget.getBoundingClientRect(), screenState.rotated, e.clientX, e.clientY)
  }
  const hand = s.hand
  const p = store.game.paohuzi
  return (
    <>
      <canvas
        ref={ref}
        className="game-board"
        style={{ cursor: s.cursor }}
        aria-label={s.words ? '跑胡子牌桌' : '三打哈牌桌'}
        tabIndex={-1}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          const { x, y } = point(e)
          e.currentTarget.focus({ preventScroll: true })
          if (s.press(e.pointerId, x, y)) {
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
          }
        }}
        onPointerMove={(e) => {
          const { x, y } = point(e)
          if (s.down) s.move(e.pointerId, x, y)
          else if (e.pointerType === 'mouse') s.hover(x, y)
        }}
        onPointerLeave={s.clearHover}
        onPointerUp={(e) => s.release(e.pointerId)}
        onPointerCancel={s.cancel}
        onLostPointerCapture={s.cancel}
        onContextMenu={(e) => {
          if (s.rightClick()) e.preventDefault()
        }}
      />
      {loading && (
        <div role="status" className="board-loading">
          {failed ? (
            <>
              <span>牌桌加载失败</span>
              <button className="btn-gold" onClick={() => location.reload()}>
                重新加载
              </button>
              <button className="btn-ghost" onClick={() => store.pauseAndExit()}>
                返回大厅
              </button>
            </>
          ) : (
            <div className="spinner" aria-label="加载中" />
          )}
        </div>
      )}
      {/* 键盘和读屏使用与精灵命中相同的位置，不重复绘制牌面。 */}
      <div role="group" aria-label="我的手牌" className="hand-keys">
        {hand.tiles.map((t, i) => (
          <button
            key={s.words ? t.col + '-' + t.row : t.face}
            style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
            aria-label={s.words ? '第' + (t.col + 1) + '列 ' + faceText(t.face) : cardText(t.face)}
            aria-pressed={t.selected}
            disabled={store.playPending || (!s.words && (t.disabled || !(store.canPlay || store.canBury)))}
            onClick={() => s.toggle(t)}
            onKeyDown={(e) => {
              if (s.words && e.shiftKey && e.key.startsWith('Arrow')) {
                e.preventDefault()
                s.shift(t, e.key)
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                const next = e.currentTarget.parentElement?.children[
                  i + (e.key === 'ArrowLeft' ? -1 : 1)
                ] as HTMLButtonElement
                next?.focus()
              }
            }}
          />
        ))}
      </div>
      <div className="sr-board" aria-live="polite">
        {store.room.seats.map((a) => (
          <span key={a.seat}>
            {a.nickname} {a.score}分 {store.game.baofuSeats.includes(a.seat) ? '已报副' : ''} {s.actor === a.seat ? '行动中' : ''}
          </span>
        ))}
        {s.notice && store.seatName(s.notice.seat) + s.notice.action}
        {store.game.bigCalls.map(seat => store.seatName(seat) + '喊大').join('，')}
        {p && p.face >= 0 && store.seatName(p.source) + (p.drawn ? '摸' : '出') + faceText(p.face)}
        {store.game.tablePlays
          .map((t) => [store.seatName(t.seat), t.label, ...t.cardIds.map(cardText)].filter(Boolean).join(' '))
          .join('，')}
      </div>
    </>
  )
})
