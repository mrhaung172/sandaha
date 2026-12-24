import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { gameDef } from '../games/registry'
import { settings, TABLE_THEMES } from '../game/settings'
import { sfx } from '../game/audio'
import { screenState, exitLandscapeFullscreen, lockLandscape } from '../game/fullscreen'
import { Appearance, avatarStyle, Fullscreen, Modal, PreviewCard, RulesModal, fmt, copyCode } from '../components/Controls'
import { Session, name } from './Session'
import { Board } from './Board'
import { Actions, trumps } from './Actions'
import { Tracker } from './Tracker'
import { Mini, Result } from './Result'
import '../styles/table.css'
import '../games/sandaha/sandaha.css'
import '../games/paohuzi/paohuzi.css'

import { faceText } from '../games/paohuzi/hand'
import type { Meld } from '../games/paohuzi/types'

const { game: g, room } = store
const meldLabels: Record<Meld['kind'], string> = {
  CHI: '吃',
  PENG: '碰',
  KAN: '坎',
  WEI: '偎',
  PAO: '跑',
  TI: '提',
  PAIR: '将'
}
function meldHuxi(m: Meld): number {
  const big = m.cards[0] >= 10
  switch (m.kind) {
    case 'TI': return big ? 12 : 9
    case 'PAO': return big ? 9 : 6
    case 'WEI':
    case 'KAN': return big ? 6 : 3
    case 'PENG': return big ? 3 : 1
    case 'CHI': {
      const r = [...m.cards].map((f) => f % 10).sort((a, b) => a - b).join(',')
      return r === '0,1,2' || r === '1,6,9' ? (big ? 6 : 3) : 0
    }
    default: return 0
  }
}

const Hud = observer(function Hud() {
  const [showHuxi, setShowHuxi] = useState(false)
  const t = trumps.find(([key]) => key === g.trump)
  useEffect(() => {
    setShowHuxi(false)
  }, [g.paohuzi?.step])
  useEffect(() => {
    if (!showHuxi) return
    const off = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.ph-pts-wrap')) setShowHuxi(false)
    }
    document.addEventListener('pointerdown', off, true)
    return () => document.removeEventListener('pointerdown', off, true)
  }, [showHuxi])
  if (g.paohuzi) {
    const myMelds = g.paohuzi.melds[room.yourSeat] ?? []
    const meldPts = myMelds.reduce((sum, m) => sum + meldHuxi(m), 0)
    const handPts = Math.max(0, g.paohuzi.points - meldPts)
    return (
      <div className="ph-hud">
        <div className="ph-pts-wrap">
          <button
            type="button"
            className={'ph-pill ph-pts' + (showHuxi ? ' open' : '')}
            aria-expanded={showHuxi}
            title="点击查看胡息明细"
            onClick={() => setShowHuxi((v) => !v)}
          >
            胡息 <b>{g.paohuzi.points}</b>
          </button>
          {showHuxi && (
            <div className="ph-huxi-pop surface" role="region" aria-label="胡息明细">
              {myMelds.length === 0 && handPts === 0 && <div className="ph-hx-empty">暂未成胡息</div>}
              {myMelds.map((m, i) => {
                const pts = meldHuxi(m)
                return (
                  <div className="ph-hx-row" key={i}>
                    <span>
                      <em>{meldLabels[m.kind]}</em> {m.cards.map((f) => faceText(f)).join('')}
                    </span>
                    <b className="num">{pts ? '+' + pts + '胡' : '0胡'}</b>
                  </div>
                )
              })}
              {handPts > 0 && (
                <div className="ph-hx-row">
                  <span>
                    <em>手牌</em> 坎/提
                  </span>
                  <b className="num">+{handPts}胡</b>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="sd-hud">
      {t && (
        <span className={'sd-trump' + (['HEART', 'DIAMOND'].includes(t[0]) ? ' red' : '')}>
          <small>主</small>
          <b className={'suit-' + t[0].toLowerCase()}>{t[2]}</b>
        </span>
      )}
      {g.dealerSeat >= 0 && g.bidScore > 0 && (
        <div className="sd-progress">
          <div className="sdp-label">
            闲 <b className="num">{g.xianTrickPoints}</b> / {g.bidScore}
          </div>
          <div className="sdp-bar">
            <i
              className={g.xianTrickPoints >= g.bidScore ? 'over' : ''}
              style={{ width: Math.min(100, (g.xianTrickPoints / g.bidScore) * 100) + '%' }}
            />
          </div>
        </div>
      )}
      {g.phase === 'PLAYING' && <span className="sd-phase">{store.phaseLabel}</span>}
    </div>
  )
})

type Panel = 'theme' | 'scores' | 'river' | 'rules' | null
const Table = observer(function Table() {
  const [s] = useState(() => new Session())
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState(false)
  const [lastTrickOpen, setLastTrickOpen] = useState(false)
  const [panel, setPanel] = useState<Panel>(null)
  const [tracker, setTracker] = useState(() => screenState.tableWidth >= 1100 && screenState.tableHeight >= 680)
  const game = gameDef(room.gameType)
  const auto = g.trustee[room.yourSeat] === 1
  const inGame = room.status === 'PLAYING'
  const meta =
    room.roundNo +
    '/' +
    room.totalRounds +
    '局 · 底' +
    room.baseStake +
    (s.words ? (room.redBlack ? ' · 红黑' : ' · 无红黑') : '')
  const prevTrick = !s.words ? g.historyTricks.at(-1) ?? null : null
  function open(p: Panel) {
    setMenu(false)
    setLastTrickOpen(false)
    setPanel(p)
  }
  useLayoutEffect(() => {
    const disconnect = s.connect()
    const host = root.current!,
      actions = bar.current!
    function resize() {
      s.resize(host.clientWidth, host.clientHeight, actions.offsetHeight)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    ro.observe(actions)
    const phone = screenState.phone,
      wasFull = screenState.fullscreen
    if (phone) void lockLandscape()
    return () => {
      ro.disconnect()
      disconnect()
      if (phone) void exitLandscapeFullscreen(!wasFull)
    }
  }, [s])
  useEffect(() => {
    function close(e: PointerEvent) {
      const el = e.target as Element
      if (!el.closest('.tb-menu,.tb-menu-btn')) setMenu(false)
      if (!el.closest('.last-trick-pop,.last-trick-btn')) setLastTrickOpen(false)
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [])
  useEffect(() => {
    if (tracker || !prevTrick) setLastTrickOpen(false)
  }, [tracker, prevTrick?.trickNo])
  useEffect(() => {
    if (store.ui.resultVisible) open(null)
  }, [store.ui.resultVisible])
  useEffect(() => {
    if (panel === 'river' && store.canPlay) setPanel(null)
  }, [g.paohuzi?.step])
  return (
    <div className={'table-shell ' + (s.words ? 'phz' : 'sandaha')}>
      <header className="tb-top">
        <div className="tb-title">
          <span className="brand-mark">{game.name}</span>
          <span className="tb-meta">{meta}</span>
        </div>
        <div className="tb-hud">
          <Hud />
        </div>
        <div className="tb-tools">
          {s.words ? (
            <>
              <button className="btn-ghost btn-sm" title="按牌型自动整理手牌" onClick={() => s.tidyHand()}>
                理牌
              </button>
              <button className="btn-ghost btn-sm" onClick={() => open('river')}>
                牌河
              </button>
            </>
          ) : (
            <>
              {!tracker && prevTrick && (
                <button
                  className={'btn-ghost btn-sm last-trick-btn' + (lastTrickOpen ? ' is-on' : '')}
                  aria-expanded={lastTrickOpen}
                  onClick={() => setLastTrickOpen((v) => !v)}
                >
                  上轮
                </button>
              )}
              <button
                aria-expanded={tracker}
                aria-controls={tracker ? 'card-tracker' : undefined}
                className={'btn-ghost btn-sm tracker-btn' + (tracker ? ' is-on' : '')}
                onClick={() => setTracker(shown => !shown)}
              >
                记牌器
              </button>
            </>
          )}
          {inGame && (
            <button
              className={'btn-ghost btn-sm' + (auto ? ' is-on' : '')}
              onClick={() => store.toggleTrustee()}
            >
              {auto ? '取消托管' : '托管'}
            </button>
          )}
          <button
            className="btn-ghost btn-sm tb-menu-btn"
            aria-label="菜单"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <span className="burger" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </button>
        </div>
        {menu && (
          <div className="tb-menu surface">
            <div className="menu-head">
              <span>
                房号 <b className="num">{room.roomCode}</b>
              </span>
              <button className="btn-text" onClick={copyCode}>
                复制
              </button>
            </div>
            <button className="menu-item" onClick={() => open('scores')}>
              积分榜
            </button>
            <button className="menu-item" onClick={() => open('rules')}>
              规则速查
            </button>
            <button className="menu-item" onClick={() => open('theme')}>
              外观风格
              <span className="menu-val">{TABLE_THEMES.find((t) => t.id === settings.tableTheme)?.name}</span>
            </button>
            <button
              className="menu-item"
              onClick={() => {
                settings.sound = !settings.sound
                if (settings.sound) sfx.unlock()
              }}
            >
              音效与报牌<span className="menu-val">{settings.sound ? '开' : '关'}</span>
            </button>
            <Fullscreen menu close={() => setMenu(false)} />
            <button className="menu-item exit" onClick={() => store.pauseAndExit()}>
              {inGame ? '暂离' : '退出房间'}
              {inGame && <small>保留当前牌局</small>}
            </button>
          </div>
        )}
        {lastTrickOpen && prevTrick && (
          <div className="last-trick-pop surface" role="region" aria-label="上一轮出牌">
            <div className="ltp-head">
              <span>第 {prevTrick.trickNo} 轮</span>
              <em>
                {name(prevTrick.winnerSeat)} 赢{prevTrick.points ? ' +' + prevTrick.points + '分' : ''}
              </em>
            </div>
            <div className="ltp-rows">
              {prevTrick.plays.map((p) => (
                <div className={'th-play' + (p.seat === prevTrick.winnerSeat ? ' win' : '')} key={p.seat}>
                  <span className="th-seat">{name(p.seat)}</span>
                  <div className="ts-cards">
                    {p.cardIds.map((id) => (
                      <PreviewCard key={id} id={id} width={22} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </header>
      <main className="tb-body">
        <div className="tb-stage" ref={root}>
          <Board session={s} />
          <div className="tb-action-row" ref={bar} style={{ bottom: s.hand.height }}>
            <Actions key={g.gameId} session={s} />
          </div>
        </div>
        {!s.words && tracker && <Tracker />}
      </main>
      {panel === 'theme' && <Appearance close={() => open(null)} focus={game.id} />}
      {panel === 'rules' && <RulesModal gameId={game.id} close={() => open(null)} />}
      {panel === 'scores' && (
        <Modal title="积分榜" close={() => open(null)}>
          <p className="modal-desc">{meta}</p>
          <div className="score-list">
            {room.seats.map((r) => (
              <div key={r.seat} className={'score-row' + (r.seat === room.yourSeat ? ' me' : '')}>
                <span className="avatar-sm" style={avatarStyle(r.nickname)}>
                  {r.nickname[0]}
                </span>
                <span className="sr-name">
                  <span className="sr-nick">{r.nickname}</span>
                  {r.seat === room.yourSeat && <em className="tag tag-me">我</em>}
                  {r.robot && <em className="tag tag-ai">AI</em>}
                </span>
                <b className={'num ' + ((r.score ?? 0) < 0 ? 'neg' : 'pos')}>{fmt(r.score ?? 0)}</b>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {panel === 'river' && (
        <Modal title="牌河" close={() => open(null)} style="ph-panel">
          {g.paohuzi?.discards.map((cards, seat) => (
            <div className="ph-river" key={seat}>
              <b>{name(seat)}</b>
              {cards.length ? cards.map((f, i) => <Mini key={i} face={f} />) : '—'}
            </div>
          ))}
        </Modal>
      )}
      {store.ui.resultVisible && g.settlement && <Result key={g.gameId} />}
      {store.wsStatus !== 'open' && (
        <div className="reconnect-mask">
          <div className="spinner" />
          <p>连接已断开，正在重连…</p>
        </div>
      )}
    </div>
  )
})
export default Table
