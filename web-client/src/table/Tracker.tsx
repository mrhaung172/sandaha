import { observer } from 'mobx-react-lite'
import { store } from '../stores/game'
import { CARDS, rankLabel, sumPoints } from '../data/cards'
import { PreviewCard } from '../components/Controls'
import { name } from './Session'
import { trumps } from './Actions'
const ranks = [14, 13, 12, 11, 10, 9, 8, 6, 5]

export const Tracker = observer(function Tracker() {
  const g = store.game
  const seen = new Set([...g.hand, ...g.myBuried])
  for (const t of g.historyTricks) for (const p of t.plays) for (const id of p.cardIds) seen.add(id)
  for (const p of g.tablePlays) for (const id of p.cardIds) seen.add(id)
  const left = CARDS.filter((c) => !seen.has(c.id))
  return (
    <aside className="tracker surface" id="card-tracker" aria-label="记牌器">
      <div className="tracker-grid">
        <div className="ts-title">余牌</div>
        <div className="tg-row tg-head">
          <span />
          {ranks.map((r) => (
            <span key={r} className={r === 13 || r === 10 || r === 5 ? 'is-score' : undefined}>
              {rankLabel(r)}
            </span>
          ))}
        </div>
        {trumps.slice(0, 4).map(([key, , symbol]) => {
          const isTrumpRow = g.trump === key
          const css = ' suit-' + key.toLowerCase() + (['DIAMOND', 'HEART'].includes(key) ? ' red' : '')
          return (
            <div className={'tg-row' + (isTrumpRow ? ' is-trump' : '')} key={key}>
              <span className={'tg-suit' + css} title={isTrumpRow ? '主花色' : undefined}>
                {symbol}
                {isTrumpRow && <i className="tg-trump-mark">主</i>}
              </span>
              {ranks.map((r) => {
                const count = left.filter((c) => c.suit === key && c.rank === r).length
                const score = r === 13 || r === 10 || r === 5
                return (
                  <span
                    key={r}
                    className={'tg-cell num' + css + (count ? '' : ' zero') + (score ? ' is-score' : '')}
                  >
                    {count}
                  </span>
                )
              })}
            </div>
          )
        })}
        <div className="tg-row tg-trumps">
          <span className="tg-suit">常主</span>
          {[21, 20, 17, 15].map((r) => {
            const count = left.filter((c) => c.rank === r).length
            return (
              <span className={'tg-cell wide' + (count ? '' : ' zero')} key={r}>
                {rankLabel(r)} <b>{count}</b>
              </span>
            )
          })}
        </div>
      </div>
      {(!!g.myBuried.length || !!g.historyTricks.length) && (
        <div className="tracker-side">
          {!!g.myBuried.length && (
            <div className="tracker-buried">
              <div className="ts-title">
                底牌 <em>{sumPoints(g.myBuried)} 分</em>
              </div>
              <div className="ts-cards">
                {g.myBuried.map((id) => (
                  <PreviewCard key={id} id={id} width={22} />
                ))}
              </div>
            </div>
          )}
          {!!g.historyTricks.length && (
            <>
              <div className="ts-title">出牌记录</div>
              <div className="tracker-history" role="region" aria-label="出牌记录" tabIndex={0}>
                {[...g.historyTricks].reverse().map((t) => (
                  <div className="th-trick" key={t.trickNo}>
                    <div className="th-head">
                      <span>第 {t.trickNo} 轮</span>
                      <em>
                        {name(t.winnerSeat)} 赢 {t.points ? '+' + t.points : ''}
                      </em>
                    </div>
                    {t.plays.map((p) => (
                      <div className={'th-play' + (p.seat === t.winnerSeat ? ' win' : '')} key={p.seat}>
                        <span className="th-seat">{name(p.seat)}</span>
                        <div className="ts-cards">
                          {p.cardIds.map((id) => (
                            <PreviewCard key={id} id={id} width={20} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  )
})
