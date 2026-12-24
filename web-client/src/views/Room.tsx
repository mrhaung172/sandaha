import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { gameDef, seatSides } from '../games/registry'
import { avatarStyle, Fullscreen, Modal, copyCode } from '../components/Controls'

export const Room = observer(function Room() {
  const r = store.room
  const g = gameDef(r.gameType)
  const [deleting, setDeleting] = useState(false)
  const absent = r.seats.filter((s) => !s.robot && !s.online)
  const waiting = r.seats.filter((s) => !s.ready && !s.robot && s.seat !== r.ownerSeat)
  const lack = g.players - r.seats.length
  const ready = !lack && !absent.length && !waiting.length
  const sides = seatSides(g.players)
  const status = lack
    ? '差 ' + lack + ' 人开局'
    : absent.length
      ? '等待 ' + absent.map((s) => s.nickname).join('、') + ' 上线'
      : waiting.length
        ? '等待 ' + waiting.map((s) => s.nickname).join('、') + ' 准备'
        : store.isRoomOwner
          ? '全员就绪'
          : '等待房主开局'
  return (
    <div className="page room-page">
      <div className="huxiang-bg" aria-hidden />
      <header className="page-top">
        <button className="btn-text" onClick={() => store.leaveRoom()}>
          ← 离开房间
        </button>
        <span className="room-title">
          <b className="brand-mark">
            {g.name}
            {g.id === 'paohuzi' && (r.redBlack ? ' · 带红黑' : ' · 不带红黑')}
          </b>
          <span className="muted">
            底注 {r.baseStake} · {r.totalRounds} 局
          </span>
        </span>
        <Fullscreen />
      </header>
      <main className="room-main">
        <section className="room-table" aria-label="牌桌座位预览">
          <div className="rt-felt">
            <div className="rt-watermark" aria-hidden>
              <span>湖湘</span>
              <small>雅 集</small>
            </div>
            <div className="room-hero">
              <span className="rh-label">房间号</span>
              <button className="room-code" title="复制房间号" onClick={copyCode}>
                <b className="num">{r.roomCode}</b>
                <i>复制</i>
              </button>
            </div>
          </div>
          {Array.from({ length: g.players }, (_, i) => {
            const side = sides[(i - r.yourSeat + g.players) % g.players]
            const s = r.seats.find((a) => a.seat === i)
            if (!s)
              return (
                <button
                  type="button"
                  key={i}
                  className={'room-seat surface empty pos-' + side}
                  title="复制房间号邀请好友"
                  onClick={copyCode}
                >
                  <span className="rs-plus">+</span>
                  <span className="muted">邀友入座</span>
                </button>
              )
            const me = i === r.yourSeat,
              owner = i === r.ownerSeat
            const ok = s.robot || s.ready || owner
            return (
              <div
                key={i}
                className={'room-seat surface pos-' + side + (me ? ' me' : '') + (ok ? ' ready' : '')}
              >
                <span className="avatar-sm rs-avatar" style={avatarStyle(s.nickname)}>
                  {s.nickname[0]}
                </span>
                <div className="rs-name">
                  <b>{s.nickname}</b>
                  {owner && <em className="tag tag-owner">房主</em>}
                  {me && <em className="tag tag-me">我</em>}
                </div>
                <span className={'rs-state ' + (!s.online ? 'off' : ok ? 'ok' : '')}>
                  {!s.online ? '离线' : ok ? '已准备' : '未准备'}
                </span>
                {store.isRoomOwner && !me && !s.robot && (
                  <button className="btn-text danger rs-kick" onClick={() => store.kickPlayer(i)}>
                    移出
                  </button>
                )}
              </div>
            )
          })}
        </section>
        <section className="room-bar surface">
          <span className="rb-status">{status}</span>
          <div className="rb-actions">
            {store.isRoomOwner ? (
              <>
                <button className="btn-text danger" onClick={() => setDeleting(true)}>
                  删除房间
                </button>
                <button disabled={!ready} className="btn-gold btn-lg" onClick={() => store.startRoomGame()}>
                  开始游戏
                </button>
              </>
            ) : (
              <button
                className={'btn-lg ' + (store.mySeatInfo?.ready ? 'btn-ghost' : 'btn-gold')}
                onClick={() => store.setReady(!store.mySeatInfo?.ready)}
              >
                {store.mySeatInfo?.ready ? '取消准备' : '准备'}
              </button>
            )}
          </div>
        </section>
      </main>
      {deleting && (
        <Modal title="删除房间？" close={() => setDeleting(false)}>
          <p className="modal-desc">房间将解散，所有玩家返回大厅。</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => setDeleting(false)}>
              取消
            </button>
            <button
              className="btn-danger"
              onClick={() => {
                setDeleting(false)
                store.dissolveRoom()
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
})
