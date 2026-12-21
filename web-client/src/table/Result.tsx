import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { faceText, isRed } from '../games/paohuzi/hand'
import { fmt, PreviewCard } from '../components/Controls'
import { name } from './Session'
import { useSeconds } from './useSeconds'

const { game: g, room } = store
const labels = { CHI: '吃', PENG: '碰', KAN: '坎', WEI: '偎', PAO: '跑', TI: '提', PAIR: '将' }

export function Mini({ face }: { face: number }) {
  return (
    <span
      className={'ph-mini' + (face < 0 ? ' hidden' : isRed(face) ? ' red' : '')}
      aria-label={face < 0 ? '牌背' : undefined}
    >
      {faceText(face)}
    </span>
  )
}

const NextRound = observer(function NextRound() {
  const seconds = Math.min(8, useSeconds(g.deadline))
  const ready = store.mySeatInfo?.ready
  const online = room.seats.filter((s) => !s.robot && s.online)
  return (
    <>
      <button className="btn-ghost" onClick={() => store.pauseAndExit()}>
        暂离
      </button>
      <button
        className={'result-next ' + (ready ? 'btn-ghost is-on' : 'btn-gold')}
        disabled={ready || !seconds || store.wsStatus !== 'open'}
        onClick={() => store.readyNextRound()}
      >
        {seconds ? (
          <>
            {ready ? '已准备 ' + online.filter((s) => s.ready).length + '/' + online.length : '下一局'}
            <span className="num" role="timer">
              {seconds}秒
            </span>
          </>
        ) : (
          '正在发牌…'
        )}
      </button>
    </>
  )
})

export const Result = observer(function Result() {
  const [detail, setDetail] = useState(false)
  const between = room.status === 'SETTLING'
  const totals = !between && !detail
  const ph = g.paohuzi
  const st = g.settlement
  const score = ph?.score
  const rows = [...room.seats].sort((a, b) => (totals ? (b.score ?? 0) - (a.score ?? 0) : a.seat - b.seat))
  const delta = st.perSeatDelta[room.yourSeat]
  const title = ph ? score?.pattern || '荒庄' : st.gradeLabel
  const flag = ph && ph.winner < 0 ? '流局' : delta > 0 ? '胜利' : delta < 0 ? '惜败' : '未扣分'
  return (
    <div className="modal-mask result-mask">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={totals ? '总分榜' : '本局结算'}
        className={'modal surface result-modal ' + (totals ? 'final' : delta >= 0 ? 'win' : 'lose')}
      >
        {totals ? (
          <div className="result-head">
            <h2 className="result-title">总分榜</h2>
            <div className="result-summary">
              {room.totalRounds} 局 · 底注 {room.baseStake}
            </div>
          </div>
        ) : (
          <>
            <div className="result-head">
              <span className="result-flag">
                {room.roundNo}/{room.totalRounds} 局 · {flag}
              </span>
              <h2 className="result-title">{title}</h2>
              <div className="result-summary">
                {ph ? (
                  score ? (
                    <>
                      <span>
                        <b>{name(ph.winner)}</b> 胡牌
                      </span>
                      <span>
                        {score.huxi} 胡 · {score.units} 份
                      </span>
                      {score.payer >= 0 && <span>{name(score.payer)} 点炮包三家</span>}
                    </>
                  ) : (
                    '牌墩已摸完'
                  )
                ) : (
                  <>
                    <span>
                      庄分 <b>{st.bidScore}</b>
                    </span>
                    {st.surrender ? (
                      '庄家投降'
                    ) : (
                      <span>
                        闲家得分 <b>{st.xianScore}</b>
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
            {ph ? (
              score ? (
                <div className="result-detail">
                  <div className="rd-line">
                    <span>{room.redBlack ? score.reds + ' 红 ×' + score.multiplier : '不带红黑'}</span>
                    {score.selfDraw && <span>自摸 ×2</span>}
                    <span>底注 {room.baseStake}</span>
                  </div>
                  <div className="rd-line">
                    {ph.winning.map((m, i) => (
                      <span key={i} className="ph-meld" title={labels[m.kind]}>
                        {m.cards.map((face, j) => (
                          <Mini key={j} face={face} />
                        ))}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                between && <div className="result-detail">下局 {name(g.nextFirstBidSeat)} 坐庄</div>
              )
            ) : (
              !!(st.bottomCards?.length || st.undercutMult || st.earlyFinish) && (
                <div className="result-detail">
                  {st.undercutMult > 0 && (
                    <div className="rd-line">
                      <span className="chip gold">抠底 × {st.undercutMult}</span>底牌 {st.bottomPoints} 分 ·
                      闲家牌分 {st.trickPoints}
                    </div>
                  )}
                  {st.earlyFinish && <div className="rd-line">已锁定大光，提前结束</div>}
                  {!!st.bottomCards?.length && (
                    <div className="rd-line">
                      底牌
                      <div className="rd-cards">
                        {st.bottomCards.map((id: number) => (
                          <PreviewCard key={id} id={id} width={26} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            )}
          </>
        )}
        <div className="result-rows">
          {rows.map((r) => {
            const total = r.score ?? 0
            const value = totals ? total : st.perSeatDelta[r.seat]
            const nick = r.nickname.replace(/^AI·/, '')
            return (
              <div key={r.seat} className={'result-row' + (r.seat === room.yourSeat ? ' me' : '')}>
                <span className="avatar-sm">
                  {totals ? rows.findIndex((x) => (x.score ?? 0) === total) + 1 : nick[0]}
                </span>
                <span className="rr-name">
                  {nick}
                  {!totals && r.seat === g.dealerSeat && <em className="tag tag-dealer">庄</em>}
                  {r.robot && <em className="tag tag-ai">AI</em>}
                </span>
                <b className={'rr-delta num ' + (value > 0 ? 'pos' : value < 0 ? 'neg' : '')}>{fmt(value)}</b>
                {!totals && <span className="rr-total num">累计 {fmt(total)}</span>}
              </div>
            )
          })}
        </div>
        <div className="modal-actions">
          {between ? (
            <NextRound />
          ) : (
            <>
              <button className="btn-ghost" onClick={() => setDetail(!detail)}>
                {totals ? '末局详情' : '总分榜'}
              </button>
              <button className="btn-gold" onClick={() => store.backToLobby()}>
                返回大厅
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
})
