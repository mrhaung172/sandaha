import { useEffect, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { CARD_BY_ID } from '../data/cards'
import { useSeconds } from './useSeconds'
import { sfx } from '../game/audio'
import { faceText } from '../games/paohuzi/hand'
import { name, type Session } from './Session'
import { Modal } from '../components/Controls'
import { Mini } from './Result'

export const trumps = [
  ['SPADE', '黑桃', '♠'],
  ['HEART', '红桃', '♥'],
  ['CLUB', '梅花', '♣'],
  ['DIAMOND', '方片', '♦'],
  ['NONE', '无主', '★']
]
const { game: g, room, ui } = store

function Bid({ max, forced }: { max: number; forced: boolean }) {
  const [bid, setBid] = useState(max)
  return (
    <>
      <button className="btn-ghost" disabled={forced} onClick={() => store.bid(0)}>
        不叫
      </button>
      <div className="stepper">
        <button disabled={bid <= 5} aria-label="减 5 分" onClick={() => setBid(bid - 5)}>
          −
        </button>
        <b className="num">{bid}</b>
        <button disabled={bid >= max} aria-label="加 5 分" onClick={() => setBid(bid + 5)}>
          +
        </button>
      </div>
      <button className="btn-gold" onClick={() => store.bid(bid)}>
        叫 {bid}
      </button>
    </>
  )
}

export const Actions = observer(function Actions({ session: s }: { session: Session }) {
  const [surrender, setSurrender] = useState(false)
  const [eatStep, setEatStep] = useState(-1)
  const seconds = useSeconds(s.actor >= 0 ? g.deadline : 0)
  const mine = s.actor === room.yourSeat
  const trustee = g.trustee[room.yourSeat] === 1
  const called = g.bigCalls.includes(room.yourSeat)
  const ph = g.paohuzi
  const eats = ph?.choices.flatMap((move, index) => (move.action === '吃' ? [{ ...move, index }] : [])) ?? []
  useEffect(() => {
    if (mine && !trustee && seconds > 0 && seconds <= 5) sfx.play('tick')
  }, [mine, trustee, seconds])
  useEffect(() => {
    if (!store.canSurrender) setSurrender(false)
  }, [store.canSurrender])

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target instanceof Element && e.target.closest('input,textarea,button')) ||
        document.querySelector('.modal-mask,.tb-menu,.reconnect-mask')
      )
        return
      if (e.key === 'Escape') {
        if (s.words) {
          if (!store.playPending) s.selected = null
        } else if (store.canBury) ui.burySelected = []
        else if (store.canPlay) store.clearSelection()
      } else if (e.key === 'Enter' && !e.repeat) {
        if (s.words && s.choice >= 0) store.paohuziAction(s.choice)
        else if (store.canBury && ui.burySelected.length === 8) store.confirmBury()
        else if (!s.words && store.canSubmit) store.playSelected()
      } else if (e.key === ' ' && !s.words && store.canPlay) {
        e.preventDefault()
        store.hintSelect()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [s])
  if (s.actor < 0) return null
  let title = ''
  let controls: ReactNode = null
  if (!mine) title = '等待 ' + name(s.actor)
  else if (trustee) {
    title = '托管中'
    controls = (
      <button className="btn-gold" onClick={() => store.toggleTrustee()}>
        取消托管
      </button>
    )
  } else if (ph) {
    controls = (
      <>
        {eats.length > 0 && (
          <button
            className="btn-gold"
            disabled={store.playPending}
            onClick={() => (eats.length === 1 ? store.paohuziAction(eats[0].index) : setEatStep(ph.step))}
          >
            吃
          </button>
        )}
        {ph.choices.map(
          (move, i) =>
            move.action !== '出牌' &&
            move.action !== '吃' && (
              <button
                key={i}
                className={move.action === '过' ? 'btn-ghost' : 'btn-gold'}
                disabled={store.playPending}
                onClick={() => store.paohuziAction(i)}
              >
                {move.action}
              </button>
            )
        )}
        {s.discards.length > 0 && (
          <button
            className="btn-gold ph-play"
            disabled={s.choice < 0 || store.playPending}
            onClick={() => store.paohuziAction(s.choice)}
          >
            {s.selected && s.choice >= 0 ? '出 ' + faceText(s.selected.face) : '出牌'}
          </button>
        )}
      </>
    )
  } else if (store.isMyBidTurn) {
    title = g.currentLowest ? '最低 ' + g.currentLowest : '叫分'
    const max = Math.min(g.forcedBid ? 70 : 80, g.currentLowest ? g.currentLowest - 5 : 80)
    controls = <Bid key={max} max={max} forced={g.forcedBid} />
  } else if (store.isMyDeclareTurn) {
    title = '定主'
    controls = trumps.map(([key, label, symbol]) => (
      <button
        key={key}
        className={'trump-btn' + (['HEART', 'DIAMOND'].includes(key) ? ' red' : '')}
        onClick={() => store.declareTrump(key)}
      >
        <b className={'suit-' + key.toLowerCase()}>{symbol}</b>
        <span>
          {label}
          <em className="num">
            {
              g.hand.filter((id) => {
                const c = CARD_BY_ID[id]
                return key === 'NONE' ? c.isConstantTrump : c.suit === key && !c.isConstantTrump
              }).length
            }
          </em>
        </span>
      </button>
    ))
  } else if (store.canBury) {
    title = '扣底'
    controls = (
      <>
        <button
          className="btn-ghost"
          disabled={!ui.burySelected.length}
          onClick={() => {
            ui.burySelected = []
          }}
        >
          清空
        </button>
        <button
          className="btn-gold"
          disabled={ui.burySelected.length !== 8}
          onClick={() => store.confirmBury()}
        >
          扣底 {ui.burySelected.length}/8
        </button>
      </>
    )
  } else if (store.canPlay) {
    title = store.throwRejected ? '甩牌失败，请重选' : store.play.status
    controls = (
      <>
        <button
          className="btn-ghost"
          disabled={ui.selected.length <= store.play.mandatory.length}
          onClick={() => store.clearSelection()}
        >
          清空
        </button>
        <button className="btn-gold play-btn" disabled={!store.canSubmit} onClick={() => store.playSelected()}>
          出牌{g.mustPlayCount ? ' ' + ui.selected.length + '/' + g.mustPlayCount : ''}
        </button>
        {store.play.choices ? (
          <>
            <button className="btn-ghost" disabled={store.playPending} onClick={() => store.hintSelect('side')}>
              选副牌
            </button>
            <button className="btn-ghost" disabled={store.playPending} onClick={() => store.hintSelect('trump')}>
              选主牌
            </button>
          </>
        ) : (
          <button className="btn-ghost" disabled={store.playPending} onClick={() => store.hintSelect()}>
            提示
          </button>
        )}
      </>
    )
  }
  return (
    <>
      <div className={'action-bar' + (mine ? ' mine' : '')}>
        <div className="ab-status">
          {mine && !trustee && (
            <span className={'ab-timer num' + (seconds === 0 ? ' expired' : seconds <= 5 ? ' urgent' : '')}>
              {seconds ? seconds + 's' : '请操作'}
            </span>
          )}
          {title && <span className="ab-text" role="status">{title}</span>}
        </div>
        {(controls || store.canCallBig) && (
          <div className="ab-buttons">
            {controls}
            {store.canCallBig && (
              <button
                className="btn-ghost is-on call-big"
                disabled={called || store.wsStatus !== 'open'}
                title="向闲家队友示意我能大"
                onClick={() => store.callBig()}
              >
                {called ? '已喊大' : '喊大'}
              </button>
            )}
            {!ph && mine && store.canSurrender && (
              <button className="btn-text danger" onClick={() => setSurrender(true)}>
                投降
              </button>
            )}
          </div>
        )}
      </div>
      {surrender && store.canSurrender && (
        <Modal title="确定投降？" close={() => setSurrender(false)}>
          <p className="modal-desc">投降后本局立即结束，按投降规则扣分。</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => setSurrender(false)}>
              再想想
            </button>
            <button
              className="btn-danger"
              onClick={() => {
                setSurrender(false)
                store.surrender()
              }}
            >
              确认投降
            </button>
          </div>
        </Modal>
      )}
      {ph && eatStep === ph.step && eats.length > 1 && (
        <Modal title="选择吃法" close={() => setEatStep(-1)} style="ph-panel">
          <div className="ph-eat-list">
            {eats.map((m) => (
              <button
                className="btn-ghost ph-eat"
                key={m.index}
                onClick={() => {
                  setEatStep(-1)
                  store.paohuziAction(m.index)
                }}
              >
                {m.cards.map((f, i) => (
                  <span key={i}>
                    {i % 3 === 0 && <small className="eat-tag">{i ? '比' : '吃'}</small>}
                    <Mini face={f} />
                  </span>
                ))}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
})
