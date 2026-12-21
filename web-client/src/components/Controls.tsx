import { type ReactNode, useEffect, type CSSProperties } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { screenState, enterLandscapeFullscreen, exitLandscapeFullscreen } from '../game/fullscreen'
import { settings, TABLE_THEMES, POKER_THEMES, PAOHUZI_THEMES } from '../game/settings'
import { sfx } from '../game/audio'
import { CARD_BY_ID, cardText } from '../data/cards'

export const fmt = (v: number) => (v > 0 ? '+' + v : String(v))
export async function copyCode() {
  const code = store.room.roomCode
  try {
    await navigator.clipboard.writeText(code)
    store.toast('房间号已复制', 'success', 1500)
  } catch {
    window.prompt('复制房间号', code)
  }
}
export function Modal({
  title,
  close,
  children,
  style = ''
}: {
  title: string
  close: () => void
  children: ReactNode
  style?: string
}) {
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [close])
  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section role="dialog" aria-modal="true" aria-label={title} className={'modal surface ' + style}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn-text" onClick={close}>
            关闭
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export const Fullscreen = observer(function Fullscreen({
  menu = false,
  close
}: {
  menu?: boolean
  close?: () => void
}) {
  if (!screenState.coarse && screenState.width > 950) return null
  return (
    <button
      className={menu ? 'menu-item' : 'btn-ghost fs-btn btn-sm'}
      onClick={async () => {
        close?.()
        if (screenState.fullscreen) await exitLandscapeFullscreen()
        else if (!(await enterLandscapeFullscreen()))
          store.toast('当前浏览器不支持自动横屏，请关闭竖屏锁定后旋转手机')
      }}
    >
      {screenState.fullscreen ? '退出全屏' : '横屏全屏'}
    </button>
  )
})

// 仅用于外观预览、记牌器和结算弹窗，牌桌使用 Pixi 纹理。
export function PreviewCard({ id, width = 40 }: { id: number; width?: number }) {
  const c = CARD_BY_ID[id]
  const joker = c.suit === 'JOKER'
  const rank = joker ? c.label[0] : c.label
  const isRed = joker ? c.rank === 21 : c.suit === 'HEART' || c.suit === 'DIAMOND'
  const corner = (
    <>
      <span className={'cr-rank' + (rank === '10' ? ' wide' : '')}>{rank}</span>
      <span className="cr-suit">{c.suitSymbol}</span>
    </>
  )
  return (
    <div
      className={
        'pcard ' + (isRed ? 'red' : 'dark') + ' suit-' + c.suit.toLowerCase() + (width < 36 ? ' mini' : '')
      }
      role="img"
      aria-label={cardText(id)}
      style={{ '--cw': width + 'px', width, height: width * 1.38 } as CSSProperties}
    >
      <div className="pc-frame" />
      <div className="pc-corner tl">{corner}</div>
      <div className="pc-center face-center">
        <span className="center-rank">{rank}</span>
        <span className="center-suit">{c.suitSymbol}</span>
      </div>
      <div className="pc-corner br">{corner}</div>
    </div>
  )
}

export const Appearance = observer(function Appearance({
  focus,
  close
}: {
  focus?: string
  close: () => void
}) {
  return (
    <Modal title="外观风格" close={close} style="theme-modal">
      <div className="theme-preview">
        <div className="tp-felt" />
        <div className="tp-stage">
          {focus !== 'paohuzi' && (
            <div className="tp-group tp-poker">
              {[16, 38, 58, 74].map((id) => (
                <PreviewCard key={id} id={id} />
              ))}
            </div>
          )}
          {focus !== 'sandaha' && (
            <div className="tp-group tp-tiles">
              <span className="ph-tile red">二</span>
              <span className="ph-tile">伍</span>
              <span className="ph-tile red">拾</span>
            </div>
          )}
        </div>
      </div>
      <div className="theme-sections">
        <div className="theme-sec">
          <div className="ts-label">桌面</div>
          <div className="theme-grid">
            {TABLE_THEMES.map((t) => (
              <button
                key={t.id}
                className={'theme-opt' + (settings.tableTheme === t.id ? ' active' : '')}
                aria-pressed={settings.tableTheme === t.id}
                onClick={() => {
                  settings.tableTheme = t.id
                  sfx.play('click')
                }}
              >
                <span className="to-swatch" style={{ background: t.swatch, borderColor: t.rim }} />
                {t.name}
              </button>
            ))}
          </div>
        </div>
        {focus !== 'paohuzi' && (
          <div className="theme-sec">
            <div className="ts-label">扑克牌面</div>
            <div className="theme-grid">
              {POKER_THEMES.map((t) => (
                <button
                  key={t.id}
                  className={'theme-opt' + (settings.pokerTheme === t.id ? ' active' : '')}
                  aria-pressed={settings.pokerTheme === t.id}
                  onClick={() => {
                    settings.pokerTheme = t.id
                    sfx.play('click')
                  }}
                >
                  <span className={'to-card pk-' + t.id} aria-hidden>
                    <b>A</b>
                    <i>♥</i>
                  </span>
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {focus !== 'sandaha' && (
          <div className="theme-sec">
            <div className="ts-label">字牌牌面</div>
            <div className="theme-grid">
              {PAOHUZI_THEMES.map((t) => (
                <button
                  key={t.id}
                  className={'theme-opt' + (settings.paohuziTheme === t.id ? ' active' : '')}
                  aria-pressed={settings.paohuziTheme === t.id}
                  onClick={() => {
                    settings.paohuziTheme = t.id
                    sfx.play('click')
                  }}
                >
                  <span className={'to-tile pz-' + t.id} aria-hidden>
                    柒
                  </span>
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
})
