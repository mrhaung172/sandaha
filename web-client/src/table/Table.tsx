import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { gameDef } from '../games/registry'
import { settings, TABLE_THEMES } from '../game/settings'
import { sfx } from '../game/audio'
import { screenState, exitLandscapeFullscreen, lockLandscape } from '../game/fullscreen'
import { Appearance, Fullscreen, Modal, fmt, copyCode } from '../components/Controls'
import { Session, name } from './Session'
import { Board } from './Board'
import { Actions, trumps } from './Actions'
import { Tracker } from './Tracker'
import { Mini, Result } from './Result'
import '../styles/table.css'
import '../games/sandaha/sandaha.css'
import '../games/paohuzi/paohuzi.css'

const { game: g, room } = store
const Hud = observer(function Hud() {
  const t = trumps.find(([key]) => key === g.trump)
  if (g.paohuzi)
    return (
      <div className="ph-hud">
        <span className="ph-pill">{room.redBlack ? '红黑' : '无红黑'}</span>
        <span className="ph-pill ph-pts">
          胡息 <b>{g.paohuzi.points}</b>
        </span>
      </div>
    )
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
      <span className="sd-phase">{store.phaseLabel}</span>
    </div>
  )
})

type Panel = 'theme' | 'scores' | 'river' | null
const Table = observer(function Table() {
  const [s] = useState(() => new Session())
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState(false)
  const [panel, setPanel] = useState<Panel>(null)
  const wide = screenState.tableWidth >= 1100 && screenState.tableHeight >= 680
  const [tracker, setTracker] = useState(wide)
  const game = gameDef(room.gameType)
  const auto = g.trustee[room.yourSeat] === 1
  const inGame = room.status === 'PLAYING'
  const meta = room.roundNo + '/' + room.totalRounds + '局 · 底' + room.baseStake
  function open(p: Panel) {
    setMenu(false)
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
      if (!wide && !el.closest('.tracker-dock,.tracker-btn')) setTracker(false)
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [wide])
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
            <button className="btn-ghost btn-sm" onClick={() => open('river')}>
              牌河
            </button>
          ) : (
            <button
              aria-pressed={tracker}
              className={'btn-ghost btn-sm tracker-btn' + (tracker ? ' is-on' : '')}
              onClick={() => setTracker(!tracker)}
            >
              记牌器
            </button>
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
              {s.words ? '音效' : '音效与报牌'}<span className="menu-val">{settings.sound ? '开' : '关'}</span>
            </button>
            <Fullscreen menu close={() => setMenu(false)} />
            <button className="menu-item exit" onClick={() => store.pauseAndExit()}>
              {inGame ? '暂离' : '退出房间'}
              {inGame && <small>保留当前牌局</small>}
            </button>
          </div>
        )}
      </header>
      <main className="tb-body" ref={root}>
        <Board session={s} />
        <div className="tb-action-row" ref={bar} style={{ bottom: s.hand.height }}>
          <Actions key={g.gameId} session={s} />
        </div>
        {!s.words && tracker && (
          <div className="tracker-dock" style={{ maxHeight: Math.max(80, s.field - 20) }}>
            <Tracker />
          </div>
        )}
      </main>
      {panel === 'theme' && <Appearance close={() => open(null)} focus={game.id} />}
      {panel === 'scores' && (
        <Modal title="积分榜" close={() => open(null)}>
          <p className="modal-desc">{meta}</p>
          <div className="score-list">
            {room.seats.map((r) => (
              <div key={r.seat} className={'score-row' + (r.seat === room.yourSeat ? ' me' : '')}>
                <span className="avatar-sm">{r.nickname[0]}</span>
                <span className="sr-name">
                  {r.nickname}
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
