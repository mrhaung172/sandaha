import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { store, type RoomSummary } from '../stores/game'
import { api } from '../api/wire'
import { GAMES, PLATFORM, gameDef, type GameId } from '../games/registry'
import { sfx } from '../game/audio'
import { Appearance, avatarStyle, Fullscreen, Modal, RulesModal, fmt } from '../components/Controls'

function GameArt({ id }: { id: GameId }) {
  if (id === 'sandaha') {
    return (
      <svg className="gt-art" viewBox="0 0 88 64" aria-hidden>
        <g transform="translate(48,36) rotate(-14)">
          <rect x="-15" y="-22" width="30" height="42" rx="4" fill="#f7eed7" fillOpacity="0.16" stroke="#d4af37" strokeOpacity="0.4" />
        </g>
        <g transform="translate(60,34) rotate(8)">
          <rect x="-15" y="-22" width="30" height="42" rx="4" fill="#fffaf0" fillOpacity="0.22" stroke="#f0d37c" strokeOpacity="0.55" />
          <text x="0" y="6" textAnchor="middle" fontSize="16" fill="#e55252" fillOpacity="0.72">♥</text>
        </g>
      </svg>
    )
  }
  if (id === 'paohuzi') {
    return (
      <svg className="gt-art" viewBox="0 0 88 64" aria-hidden>
        <g transform="translate(50,36) rotate(-10)">
          <rect x="-10" y="-22" width="20" height="44" rx="3" fill="#f5e9cc" fillOpacity="0.16" stroke="#d4af37" strokeOpacity="0.38" />
        </g>
        <g transform="translate(64,34) rotate(6)">
          <rect x="-10" y="-22" width="20" height="44" rx="3" fill="#fff9eb" fillOpacity="0.24" stroke="#f0d37c" strokeOpacity="0.55" />
          <text x="0" y="6" textAnchor="middle" fontSize="14" fontFamily="STKaiti,KaiTi,serif" fill="#e04646" fillOpacity="0.78">拾</text>
        </g>
      </svg>
    )
  }
  return (
    <svg className="gt-art" viewBox="0 0 88 64" aria-hidden>
      <circle cx="62" cy="36" r="22" fill="none" stroke="#d4af37" strokeOpacity="0.18" strokeDasharray="3 3" />
    </svg>
  )
}

interface RoomScoreRecord {
  gameId: string
  roundNo: number
  seat: number
  delta: number
  scoreAfter: number
  isDealer: boolean
  playedAt: number
}
interface RoomPlayer {
  key: string
  nickname: string
  isMe: boolean
  isRobot: boolean
  totalScore: number
}
interface RoomScoreGroup {
  gameType: string
  roomId: string
  roomCode: string
  baseStake: number
  totalScore: number
  rounds: number
  lastPlayedAt: number
  records: RoomScoreRecord[]
  players?: RoomPlayer[]
}

function Records({ close }: { close: () => void }) {
  const [rooms, setRooms] = useState<RoomScoreGroup[]>([])
  const [filter, setFilter] = useState('')
  const [opened, setOpened] = useState<string[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  async function load() {
    setBusy(true)
    try {
      const { ok, data } = await api('users/me/room-scores')
      if (!ok || !data.ok) throw new Error()
      setError('')
      setRooms(data.rooms)
      if (data.rooms.length) setOpened((prev) => (prev.length ? prev : [data.rooms[0].roomId]))
    } catch {
      setError('加载战绩失败')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const filtered = rooms.filter((r) =>
    (r.roomCode || r.roomId).toLowerCase().includes(filter.trim().toLowerCase())
  )
  return (
    <Modal title="我的战绩" close={close} style="records-modal">
      <div className="records-tools">
        <input
          className="field field-sm"
          placeholder="按房间号筛选"
          aria-label="按房间号筛选"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button className="btn-ghost btn-sm" disabled={busy} onClick={load}>
          {busy ? '加载中' : '刷新'}
        </button>
      </div>
      <div className="records-body">
        {!filtered.length && (
          <div className="empty">
            {busy ? '正在加载战绩…' : error || (rooms.length ? '没有匹配的房间' : '暂无战绩记录')}
          </div>
        )}
        {filtered.map((r) => {
          const open = opened.includes(r.roomId)
          return (
            <div className="record-room" key={r.roomId}>
              <button
                className="record-head"
                aria-expanded={open}
                onClick={() => setOpened(open ? opened.filter((x) => x !== r.roomId) : [...opened, r.roomId])}
              >
                <span className="rh-main">
                  <b>
                    {gameDef(r.gameType).name} · {r.roomCode || r.roomId}
                  </b>
                  <span className="muted">
                    底注 {r.baseStake} · {r.rounds} 局 · {new Date(r.lastPlayedAt).toLocaleString('zh-CN')}
                  </span>
                </span>
                <b className={'num ' + tone(r.totalScore)}>{fmt(r.totalScore)}</b>
                <i className={'caret' + (open ? ' open' : '')}>▾</i>
              </button>
              {open && (
                <div className="record-body">
                  <div className="record-players">
                    {r.players?.map((p) => (
                      <span key={p.key} className={'rp' + (p.isMe ? ' me' : '')}>
                        {p.nickname}
                        {p.isRobot && <em className="tag tag-ai">AI</em>}
                        <b className={'num ' + tone(p.totalScore)}>{fmt(p.totalScore)}</b>
                      </span>
                    ))}
                  </div>
                  {r.records.map((a) => (
                    <div className="record-round" key={a.gameId}>
                      <span>第 {a.roundNo} 局</span>
                      <span className="muted">{a.isDealer ? '庄家' : '闲家'}</span>
                      <b className={'num ' + tone(a.delta)}>{fmt(a.delta)}</b>
                      <span className="muted num">累计 {fmt(a.scoreAfter)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
function tone(v: number) {
  return v > 0 ? 'pos' : v < 0 ? 'neg' : ''
}

async function loadRooms(gameType: GameId, keyword = ''): Promise<RoomSummary[]> {
  const { data } = await api('rooms', { query: { gameType, keyword } })
  return data.rooms || []
}

function Options({
  label,
  items,
  value,
  set
}: {
  label: string
  items: number[]
  value: number
  set: (n: number) => void
}) {
  return (
    <>
      <span className="ls-label">{label}</span>
      <div role="group" aria-label={label} className="seg">
        {items.map((n) => (
          <button
            key={n}
            className={n === value ? 'active' : ''}
            aria-pressed={n === value}
            onClick={() => {
              set(n)
              sfx.play('click')
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </>
  )
}

const stakes = [1, 5, 10]
export const Lobby = observer(function Lobby() {
  const [selected, select] = useState(() => gameDef(localStorage.getItem('sd_game')))
  const [stake, setStake] = useState(() => {
    const n = Number(localStorage.getItem('sd_stake'))
    return stakes.includes(n) ? n : 10
  })
  const [total, setTotal] = useState(8)
  const [red, setRed] = useState(true)
  const [keyword, setKeyword] = useState('')
  const [code, setCode] = useState('')
  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [panel, setPanel] = useState<'records' | 'theme' | 'rules' | null>(null)
  const [deleting, setDeleting] = useState('')
  const [pending, setPending] = useState<(() => void) | null>(null)
  const paused = store.pausedRoom
  const locked = useRef(false)

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const items = await loadRooms(selected.id, keyword.trim())
        if (active) setRooms(items)
      } catch {
        if (active) setRooms([])
      } finally {
        if (active) setLoading(false)
      }
    }
    const first = setTimeout(refresh, keyword ? 300 : 0)
    const interval = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 6000)
    return () => {
      active = false
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [selected, keyword])
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => {
      locked.current = false
      setBusy(false)
    }, 2500)
    return () => clearTimeout(t)
  }, [busy])
  function enter(action: () => void) {
    if (locked.current) return
    sfx.unlock()
    function run() {
      locked.current = true
      setBusy(true)
      action()
    }
    if (paused) setPending(() => run)
    else run()
  }
  const create = (solo = false) => store.createRoom(stake, total, selected.id, red, solo)
  async function quick() {
    const list = await loadRooms(selected.id).catch(() => [])
    if (store.view !== 'lobby' || !store.loggedIn) return
    const room = list.find(
      (r) =>
        r.total < selected.players &&
        r.baseStake === stake &&
        r.totalRounds === total &&
        (selected.id !== 'paohuzi' || r.redBlack === red)
    )
    if (room) store.joinRoom(room.roomCode)
    else create()
  }
  return (
    <div className="page lobby">
      <div className="huxiang-bg" aria-hidden />
      <header className="page-top lobby-top">
        <div className="lt-brand">
          <div className="brand-crest">
            <span className="seal-mark">湘</span>
            <span className="brand-mark brand-lg">{PLATFORM.name}</span>
          </div>
          <div className="lt-user">
            <span className="avatar-sm" style={avatarStyle(store.nickname)}>
              {store.nickname[0]}
            </span>
            <b className="user-name">{store.nickname}</b>
            <Fullscreen />
          </div>
        </div>
        <div className="user-box lt-nav">
          <button className="btn-text" onClick={() => setPanel('rules')}>
            规则
          </button>
          <button className="btn-text" onClick={() => setPanel('theme')}>
            外观
          </button>
          <button className="btn-text" onClick={() => setPanel('records')}>
            战绩
          </button>
          <button className="btn-text" onClick={() => store.logout()}>
            退出
          </button>
        </div>
      </header>
      <main className="lobby-main">
        {paused && (
          <div className="paused-banner surface">
            <div className="pb-text">
              <b>{gameDef(paused.gameType).name} · 对局未结束</b>
              <span className="muted">
                房间 {paused.roomCode} · 底注 {paused.baseStake} · {paused.roundNo}/{paused.totalRounds} 局
              </span>
            </div>
            <button className="btn-gold" onClick={() => store.resumePausedGame()}>
              继续对局
            </button>
          </div>
        )}
        <nav className="game-tabs" aria-label="选择玩法">
          {GAMES.map((g) => (
            <button
              key={g.id}
              disabled={busy}
              className={'game-tab' + (g === selected ? ' active' : '') + (g.status === 'soon' ? ' soon' : '')}
              aria-pressed={g === selected}
              onClick={() => {
                sfx.unlock()
                if (g.status === 'soon') return store.toast(g.name + ' 即将上线')
                if (g !== selected) {
                  select(g)
                  setRooms([])
                  setLoading(true)
                  localStorage.setItem('sd_game', g.id)
                  sfx.play('click')
                }
              }}
            >
              <GameArt id={g.id} />
              <span className="gt-glyph">{g.glyph}</span>
              <span className="gt-text">
                <b>{g.name}</b>
                <small>{g.status === 'soon' ? '即将上线' : g.players + ' 人 · ' + g.tagline}</small>
              </span>
            </button>
          ))}
        </nav>
        <div className="lobby-grid">
          <section className="surface lobby-start">
            <h2 className="sec-title">开设牌局</h2>
            <div className="ls-row">
              <Options
                label="底注"
                items={stakes}
                value={stake}
                set={(n) => {
                  setStake(n)
                  localStorage.setItem('sd_stake', String(n))
                }}
              />
            </div>
            <div className="ls-row">
              <Options label="局数" items={[8, 16, 32]} value={total} set={setTotal} />
              {selected.id === 'paohuzi' && (
                <label className="check">
                  <input type="checkbox" checked={red} onChange={(e) => setRed(e.target.checked)} />
                  带红黑
                </label>
              )}
            </div>
            <div className="ls-actions">
              <button className="btn-gold btn-lg ls-quick" disabled={busy} onClick={() => enter(quick)}>
                快速开始
              </button>
              <button className="btn-ghost btn-lg" disabled={busy} onClick={() => enter(() => create())}>
                创建房间
              </button>
              <button className="btn-ghost btn-lg" disabled={busy} onClick={() => enter(() => create(true))}>
                人机练习
              </button>
            </div>
            <form
              className="ls-join"
              onSubmit={(e) => {
                e.preventDefault()
                if (code.trim()) enter(() => store.joinRoom(code.trim()))
                else store.toast('请输入房间号', 'error')
              }}
            >
              <input
                className="field"
                maxLength={24}
                inputMode="numeric"
                aria-label="房间号"
                placeholder="房间号"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button className="btn-ghost" disabled={busy}>
                加入
              </button>
            </form>
          </section>
          <section className="surface lobby-rooms">
            <div className="lr-head">
              <h2 className="sec-title">
                公开房间 <span className="muted num">{rooms.length || ''}</span>
              </h2>
              <input
                className="field field-sm"
                placeholder="搜房号 / 房主"
                aria-label="搜房号或房主"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
            <div className="room-list">
              {!rooms.length && <div className="empty">{loading ? '加载中…' : '暂无公开房间'}</div>}
              {rooms.map((r) => (
                <div key={r.roomId} className="room-item">
                  <div className="ri-main">
                    <div className="ri-top">
                      <b className="num">{r.roomCode}</b>
                      <span className="muted">{r.owner}</span>
                    </div>
                    <div className="ri-meta">
                      <span>底注 {r.baseStake}</span>
                      <span>{r.totalRounds} 局</span>
                      {r.gameType === 'paohuzi' && <span>{r.redBlack ? '带红黑' : '不带红黑'}</span>}
                      <span className="ri-seats" aria-label={r.total + '/' + selected.players + ' 人'}>
                        {Array.from({ length: selected.players }, (_, idx) => (
                          <i key={idx} className={idx < r.total ? 'on' : ''} />
                        ))}
                        <em>
                          {r.total}/{selected.players}
                        </em>
                      </span>
                    </div>
                  </div>
                  {r.ownerUserId === store.userId && (
                    <button className="btn-text danger" onClick={() => setDeleting(r.roomCode)}>
                      删除
                    </button>
                  )}
                  <button
                    className="btn-gold btn-sm"
                    disabled={busy}
                    onClick={() => enter(() => store.joinRoom(r.roomCode))}
                  >
                    加入
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
      <footer className="page-foot">{PLATFORM.footer}</footer>
      {panel === 'theme' && <Appearance close={() => setPanel(null)} />}
      {panel === 'records' && <Records close={() => setPanel(null)} />}
      {panel === 'rules' && <RulesModal gameId={selected.id} close={() => setPanel(null)} />}
      {deleting && (
        <Modal title={'删除房间 ' + deleting + '？'} close={() => setDeleting('')}>
          <p className="modal-desc">房间将解散，所有玩家返回大厅。</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => setDeleting('')}>
              取消
            </button>
            <button
              className="btn-danger"
              onClick={() => {
                store.deleteRoom(deleting)
                setRooms(rooms.filter((r) => r.roomCode !== deleting))
                setDeleting('')
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
      {pending && (
        <Modal title="对局还没结束" close={() => setPending(null)}>
          <p className="modal-desc">
            房间 {paused?.roomCode} · {paused?.roundNo}/{paused?.totalRounds} 局<br />
            开新桌将放弃原对局，无法从大厅继续。
          </p>
          <div className="modal-actions">
            <button
              className="btn-text danger"
              onClick={() => {
                store.abandonPausedRoom()
                setPending(null)
                pending()
              }}
            >
              放弃并新开
            </button>
            <button
              className="btn-gold"
              onClick={() => {
                setPending(null)
                store.resumePausedGame()
              }}
            >
              继续旧对局
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
})
