<template>
  <aside class="tracker surface">
    <div class="tracker-grid">
      <div class="tg-row tg-head">
        <span></span>
        <span v-for="r in sideRanks" :key="r.label">{{ r.label }}</span>
      </div>
      <div v-for="s in suitRows" :key="s.key" class="tg-row">
        <span class="tg-suit" :class="[s.color, s.suitClass]">{{ s.symbol }}</span>
        <span
          v-for="r in sideRanks"
          :key="r.label"
          class="tg-cell num"
          :class="[s.color, s.suitClass, { zero: cell(s.key, r.rank) === 0 }]"
        >{{ cell(s.key, r.rank) }}</span>
      </div>
      <div class="tg-row tg-trumps">
        <span class="tg-suit">常主</span>
        <span class="tg-cell wide red" :class="{ zero: stats.big === 0 }">大王 <b class="num">{{ stats.big }}</b></span>
        <span class="tg-cell wide" :class="{ zero: stats.small === 0 }">小王 <b class="num">{{ stats.small }}</b></span>
        <span class="tg-cell wide" :class="{ zero: stats.seven === 0 }">7 <b class="num">{{ stats.seven }}</b></span>
        <span class="tg-cell wide" :class="{ zero: stats.two === 0 }">2 <b class="num">{{ stats.two }}</b></span>
      </div>
      <p class="tracker-note">余牌（不含手牌）</p>
    </div>

    <div class="tracker-side">
      <div v-if="store.game.myBuried.length" class="tracker-buried">
        <div class="ts-title">底牌 <em class="num">{{ buriedPoints }} 分</em></div>
        <div class="ts-cards">
          <PlayingCard v-for="id in store.game.myBuried" :key="id" class="mini" :card-id="id" :width="22" />
        </div>
      </div>
      <div class="ts-title">出牌记录</div>
      <div class="tracker-history">
        <div v-if="!history.length" class="tracker-empty">暂无记录</div>
        <div v-for="t in history" :key="t.trickNo" class="th-trick">
          <div class="th-head">
            <span>第 {{ t.trickNo }} 轮</span>
            <em>{{ shortName(t.winnerSeat) }} 赢<template v-if="t.points"> +{{ t.points }}</template></em>
          </div>
          <div v-for="p in t.plays" :key="p.seat" class="th-play" :class="{ win: p.seat === t.winnerSeat }">
            <span class="th-seat">{{ shortName(p.seat) }}</span>
            <div class="ts-cards">
              <PlayingCard v-for="id in p.cardIds" :key="id" class="mini" :card-id="id" :width="20" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGameStore } from '../../stores/game'
import { CARDS, sumPoints } from '../../data/cards'
import PlayingCard from '../../components/PlayingCard.vue'

const store = useGameStore()

const sideRanks = [
  { label: 'A', rank: 14 }, { label: 'K', rank: 13 }, { label: 'Q', rank: 12 }, { label: 'J', rank: 11 },
  { label: '10', rank: 10 }, { label: '9', rank: 9 }, { label: '8', rank: 8 }, { label: '6', rank: 6 }, { label: '5', rank: 5 }
]
const suitRows = [
  { key: 'SPADE', symbol: '♠', color: 'dark', suitClass: 'suit-spade' },
  { key: 'HEART', symbol: '♥', color: 'red', suitClass: 'suit-heart' },
  { key: 'CLUB', symbol: '♣', color: 'dark', suitClass: 'suit-club' },
  { key: 'DIAMOND', symbol: '♦', color: 'red', suitClass: 'suit-diamond' }
]

const stats = computed(() => {
  const seen = new Set<number>(store.game.hand)
  for (const t of store.game.historyTricks) for (const p of t.plays) for (const id of p.cardIds) seen.add(id)
  for (const p of store.game.tablePlays) for (const id of p.cardIds) seen.add(id)
  for (const id of store.game.myBuried) seen.add(id)
  const grid: Record<string, number> = {}
  let big = 0, small = 0, seven = 0, two = 0
  for (const c of CARDS) {
    if (seen.has(c.id)) continue
    if (c.suit === 'JOKER') { if (c.rank === 21) big++; else small++; continue }
    if (c.rank === 17) { seven++; continue }
    if (c.rank === 15) { two++; continue }
    const k = `${c.suit}-${c.rank}`
    grid[k] = (grid[k] || 0) + 1
  }
  return { grid, big, small, seven, two }
})
function cell(suit: string, rank: number) {
  return stats.value.grid[`${suit}-${rank}`] || 0
}
const buriedPoints = computed(() => sumPoints(store.game.myBuried))
const history = computed(() => [...store.game.historyTricks].reverse())
function shortName(seat: number) {
  if (seat === store.room.yourSeat) return '我'
  const s = store.room.seats.find((x) => x.seat === seat)
  return s ? s.nickname.replace(/^AI·/, '') : '?'
}
</script>
