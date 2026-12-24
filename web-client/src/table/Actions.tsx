import { useEffect, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { CARD_BY_ID, cardGroup, cardLevel, sumPoints } from '../data/cards'
import { selectionPreview } from '../games/sandaha/play'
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
  // 快捷减分档位不与最高叫分重复展示，视线收束到「不叫」与主按钮「叫 X」
  const presets = [max - 5, max - 10, max - 15].filter((v) => v >= 5)
  return (
    <>
      <button className="btn-ghost" disabled={forced} onClick={() => store.bid(0)}>
        不叫
      </button>
      {presets.length > 0 && (
        <div className="bid-presets" role="group" aria-label="快捷叫分">
          {presets.map((v) => (
            <button
              key={v}
              type="button"
              className={'bid-chip num' + (bid === v ? ' active' : '')}
              aria-pressed={bid === v}
              onClick={() => {
                setBid(v)
                sfx.play('click')
              }}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      <div className="bid-combo">
        <button
          type="button"
          className="bid-step"
          disabled={bid <= 5}
          aria-label="减 5 分"
          onClick={() => {
            setBid(bid - 5)
            sfx.play('click')
          }}
        >
          −
        </button>
        <button className="btn-gold bid-confirm" onClick={() => store.bid(bid)}>
          叫 <span className="num">{bid}</span>
        </button>
        <button
          type="button"
          className="bid-step"
          disabled={bid >= max}
          aria-label="加 5 分"
          onClick={() => {
            setBid(bid + 5)
            sfx.play('click')
          }}
        >
          +
        </button>
      </div>
    </>
  )
}

function smartFillBury() {
  const picked = new Set(ui.burySelected)
  if (picked.size >= 8) return
  const trump = g.trump
  const counts = new Map<number, number>()
  for (const id of g.hand) counts.set(id >> 1, (counts.get(id >> 1) ?? 0) + 1)
  const candidates = g.hand
    .filter((id) => !picked.has(id))
    .sort((a, b) => {
      const ca = CARD_BY_ID[a]
      const cb = CARD_BY_ID[b]
      const score = (id: number, c: typeof ca) => {
        const isTrump = cardGroup(id, trump) === 0 ? 10000 : 0
        const isPair = (counts.get(id >> 1) ?? 0) >= 2 ? 1200 : 0
        const pts = c.points * 35
        return isTrump + isPair + pts + cardLevel(id, trump)
      }
      return score(a, ca) - score(b, cb)
    })
  const need = 8 - picked.size
  ui.burySelected = [...ui.burySelected, ...candidates.slice(0, need)]
  sfx.play('select')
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
  const showEatPopover = !!ph && eatStep === ph.step && eats.length > 1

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
        if (showEatPopover) setEatStep(-1)
        else if (s.words) {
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
  }, [s, showEatPopover])

  if (s.actor < 0) return null
  if (!mine && !store.canCallBig) return null
  let title = ''
  let badge = ''
  let controls: ReactNode = null
  if (!mine) title = ''
  else if (trustee) {
    title = '托管中'
    controls = (
      <button className="btn-gold" onClick={() => store.toggleTrustee()}>
        取消托管
      </button>
    )
  } else if (ph) {
    const others = ph.choices
      .map((move, i) => ({ move, i }))
      .filter(({ move }) => move.action !== '出牌' && move.action !== '吃')
    const passBtn = others.find(({ move }) => move.action === '过')
    const activeBtns = others.filter(({ move }) => move.action !== '过')
    controls = (
      <>
        {passBtn && (
          <button
            className="btn-ghost"
            disabled={store.playPending}
            onClick={() => {
              setEatStep(-1)
              store.paohuziAction(passBtn.i)
            }}
          >
            过
          </button>
        )}
        {eats.length > 0 && (
          <button
            className={'btn-gold' + (showEatPopover ? ' is-open' : '')}
            disabled={store.playPending}
            aria-expanded={eats.length > 1 ? showEatPopover : undefined}
            onClick={() =>
              eats.length === 1
                ? store.paohuziAction(eats[0].index)
                : setEatStep(showEatPopover ? -1 : ph.step)
            }
          >
            吃
          </button>
        )}
        {activeBtns.map(({ move, i }) => (
          <button
            key={i}
            className={move.action === '胡' ? 'btn-hu' : 'btn-gold'}
            disabled={store.playPending}
            onClick={() => {
              setEatStep(-1)
              store.paohuziAction(i)
            }}
          >
            {move.action}
          </button>
        ))}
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
    const suitCounts = trumps.map(([key]) => {
      const cards = g.hand.filter((id) => {
        const c = CARD_BY_ID[id]
        return key === 'NONE' ? c.isConstantTrump : c.suit === key && !c.isConstantTrump
      })
      return { key, count: cards.length, pts: sumPoints(cards) }
    })
    const bestSuit = suitCounts
      .filter((x) => x.key !== 'NONE')
      .sort((a, b) => b.count - a.count || b.pts - a.pts)[0]
    const recommended = bestSuit && bestSuit.count >= 4 ? bestSuit.key : null
    controls = trumps.map(([key, label, symbol], idx) => {
      const count = suitCounts[idx].count
      const isRec = key === recommended
      return (
        <button
          key={key}
          className={
            'trump-btn' + (['HEART', 'DIAMOND'].includes(key) ? ' red' : '') + (isRec ? ' recommended' : '')
          }
          onPointerEnter={() => s.setPreviewSuit(key)}
          onPointerLeave={() => s.setPreviewSuit(null)}
          onFocus={() => s.setPreviewSuit(key)}
          onBlur={() => s.setPreviewSuit(null)}
          onClick={() => {
            s.setPreviewSuit(null)
            store.declareTrump(key)
          }}
        >
          {isRec && <i className="rec-tag">荐</i>}
          <b className={'suit-' + key.toLowerCase()}>{symbol}</b>
          <span>
            {label}
            <em className="num">{count}</em>
          </span>
        </button>
      )
    })
  } else if (store.canBury) {
    title = '扣底'
    const buryPts = sumPoints(ui.burySelected)
    if (ui.burySelected.length > 0) badge = `含 ${buryPts} 分`
    controls = (
      <>
        {ui.burySelected.length > 0 && (
          <button
            className="btn-ghost"
            onClick={() => {
              ui.burySelected = []
            }}
          >
            清空
          </button>
        )}
        {ui.burySelected.length < 8 && (
          <button
            className="btn-ghost"
            title="自动补选低分副牌散张"
            onClick={smartFillBury}
          >
            选低牌
          </button>
        )}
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
    title = store.play.status
    if (ui.selected.length > 0 && store.canSubmit) {
      const preview = selectionPreview(ui.selected, g.trump, g.leadGroup)
      // 省略无新增信息的“单张”或与状态栏“跟一对”重复的“对子”
      if (preview && preview !== '单张' && !(preview === '对子' && title === '跟一对')) {
        badge = preview
      }
    }
    controls = (
      <>
        {ui.selected.length > store.play.mandatory.length && (
          <button className="btn-ghost" onClick={() => store.clearSelection()}>
            清空
          </button>
        )}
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
    <div className="action-wrap">
      {showEatPopover && (
        <div className="ph-eat-popover surface" role="dialog" aria-label="选择吃法">
          <div className="pep-head">
            <span>选择吃法</span>
            <button type="button" className="btn-text" onClick={() => setEatStep(-1)}>
              取消
            </button>
          </div>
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
                  <span key={i} className="ph-eat-item">
                    {i % 3 === 0 && <small className="eat-tag">{i ? '比' : '吃'}</small>}
                    <Mini face={f} />
                  </span>
                ))}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className={'action-bar' + (mine ? ' mine' : '')}>
        {(mine || title || badge) && (
          <div className="ab-status">
            {mine && !trustee && (
              <span className={'ab-timer num' + (seconds === 0 ? ' expired' : seconds <= 5 ? ' urgent' : '')}>
                {seconds ? seconds + 's' : '请操作'}
              </span>
            )}
            {title && (
              <span className="ab-text" role="status">
                {title}
              </span>
            )}
            {badge && <span className="ab-badge">{badge}</span>}
          </div>
        )}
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
    </div>
  )
})
