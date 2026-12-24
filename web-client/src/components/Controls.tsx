import { type ReactNode, useEffect, type CSSProperties } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { screenState, enterLandscapeFullscreen, exitLandscapeFullscreen } from '../game/fullscreen'
import { settings, TABLE_THEMES, POKER_THEMES, PAOHUZI_THEMES } from '../game/settings'
import { sfx } from '../game/audio'
import { CARD_BY_ID, cardText } from '../data/cards'

export const fmt = (v: number) => (v > 0 ? '+' + v : String(v))

const DOM_AVATAR_GRADIENTS = [
  'radial-gradient(circle at 35% 30%, #2d6a58, #0f2d25)',
  'radial-gradient(circle at 35% 30%, #2a5a78, #0e2233)',
  'radial-gradient(circle at 35% 30%, #7d2f33, #331115)',
  'radial-gradient(circle at 35% 30%, #356648, #132a1c)',
  'radial-gradient(circle at 35% 30%, #75532b, #2e1d0d)',
  'radial-gradient(circle at 35% 30%, #3b4e6e, #162033)',
  'radial-gradient(circle at 35% 30%, #6e3b2e, #2b130e)',
  'radial-gradient(circle at 35% 30%, #3b424d, #14181e)'
]

/** 与牌桌 Pixi 头像一致的湖湘 8 色映射，统一大厅 / 房间 / 结算 / 积分榜视觉 */
export function avatarStyle(nickname: string): CSSProperties {
  const s = (nickname || '湘').replace(/^AI·/, '')
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return { background: DOM_AVATAR_GRADIENTS[(h >>> 0) % DOM_AVATAR_GRADIENTS.length] }
}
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

export function RulesModal({ gameId, close }: { gameId: string; close: () => void }) {
  const isPhz = gameId === 'paohuzi'
  return (
    <Modal title={isPhz ? '跑胡子 · 规则速查' : '三打哈 · 规则速查'} close={close} style="rules-modal">
      {isPhz ? (
        <div className="rules-body">
          <section className="rule-sec">
            <h4>核心规则</h4>
            <p>四人一桌，1–10 大小写字牌各 4 张（共 80 张），二七十 / 贰柒拾为红字，<strong>6 胡息起胡</strong>。</p>
          </section>
          <section className="rule-sec">
            <h4>胡息速查表</h4>
            <div className="rule-grid">
              <span>小字碰 <b>1胡</b></span>
              <span>大字碰 <b>3胡</b></span>
              <span>小字偎/坎 <b>3胡</b></span>
              <span>大字偎/坎 <b>6胡</b></span>
              <span>小字跑 <b>6胡</b></span>
              <span>大字跑 <b>9胡</b></span>
              <span>小字提 <b>9胡</b></span>
              <span>大字提 <b>12胡</b></span>
              <span>小字一二三/二七十 <b>3胡</b></span>
              <span>大字壹贰叁/贰柒拾 <b>6胡</b></span>
            </div>
          </section>
          <section className="rule-sec">
            <h4>快捷操作</h4>
            <p>拖拽字牌可自由理牌分列；轮到出牌时支持<strong>上拖出牌</strong>或<strong>双击字牌快速出牌</strong>。</p>
          </section>
        </div>
      ) : (
        <div className="rules-body">
          <section className="rule-sec">
            <h4>主牌大小顺序</h4>
            <p className="rule-order">大王 &gt; 小王 &gt; 主 7 &gt; 副 7 &gt; 主 2 &gt; 副 2 &gt; 主花色 A → 5</p>
            <p>主牌左上角带有鎏金「<strong>主</strong>」标与顶边金线；无主时仅大小王、7、2 为常主。</p>
          </section>
          <section className="rule-sec">
            <h4>分牌与胜负</h4>
            <p>每副牌 <strong>5（5分）、10（10分）、K（10分）</strong>，两副共 200 分（牌面左下角有金色菱标）。闲家得分达到庄分即垮庄，末轮闲家赢牌可按牌型<strong>抠底翻倍</strong>。</p>
          </section>
          <section className="rule-sec">
            <h4>快捷操作</h4>
            <p>支持滑动连续选牌、<strong>上滑出牌</strong>、<strong>双击出单张</strong>；桌面端可用 <code>空格</code> 提示选牌、<code>Enter</code> 出牌、<code>Esc</code> 清空。</p>
          </section>
        </div>
      )}
    </Modal>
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
