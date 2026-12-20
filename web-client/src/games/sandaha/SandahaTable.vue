<template>
  <TableShell
    :game="game"
    :meta="meta"
    :active-seat="isPhaseActive ? actorSeat : -1"
    :marker-seat="g.dealerSeat"
    :hand-counts="isPhaseActive ? g.handCounts : []"
    :trustee="g.trustee"
    :deadline="isPhaseActive ? g.deadline : 0"
    :total-ms="totalSec * 1000"
    :in-game="isPhaseActive"
    @toggle-trustee="store.toggleTrustee()"
  >
    <!-- 玩法 HUD：主牌 / 闲家得分进度 / 轮次 -->
    <template #hud>
      <div v-if="g.phase" class="sd-hud">
        <span v-if="g.trump" class="sd-trump" :class="trumpInfo.red ? 'red' : ''">
          <small>主</small><b>{{ trumpInfo.symbol }}</b>
        </span>
        <div v-if="g.dealerSeat >= 0 && g.bidScore" class="sd-progress" :title="`闲家得分 ${g.xianTrickPoints} / 庄分 ${g.bidScore}`">
          <div class="sdp-label">
            <span>闲家</span>
            <b class="num">{{ g.xianTrickPoints }}</b>
            <span class="muted">/ {{ g.bidScore }}</span>
          </div>
          <div class="sdp-bar"><i :style="{ width: progressPct + '%' }" :class="{ over: g.xianTrickPoints >= g.bidScore }"></i></div>
        </div>
        <span class="sd-phase">{{ store.phaseLabel }}</span>
      </div>
    </template>

    <template #tools>
      <button
        v-if="g.phase"
        ref="trackerBtnRef"
        class="btn-ghost btn-sm"
        :class="{ 'is-on': showTracker }"
        @click="showTracker = !showTracker"
      >记牌器</button>
    </template>

    <template #seat-bubble="{ seat }">
      <span v-if="bidBubble(seat)" class="bid-bubble">{{ bidBubble(seat) }}</span>
    </template>

    <!-- 出牌区 / 抠底展示 / 记牌器 -->
    <template #stage="{ sideOf }">
      <div class="play-field">
        <div v-for="p in plays" :key="p.seat" class="play-slot" :class="'slot-' + sideOf(p.seat)">
          <div class="play-cards" :class="{ winner: g.awaitingNewTrick && g.trickWinnerSeat === p.seat }">
            <PlayingCard v-for="id in p.cardIds" :key="id" :card-id="id" :width="playWidth(p.cardIds.length)" />
            <span v-if="showTrickScore && g.trickWinnerSeat === p.seat" class="win-badge">
              {{ shortName(p.seat) }} 赢 +{{ g.trickWinnerPoints }}
            </span>
          </div>
        </div>
      </div>

      <div v-if="store.ui.undercutReveal && !store.ui.resultVisible" class="reveal-panel surface">
        <div class="reveal-title">
          抠底成功 <b class="num">× {{ store.ui.undercutReveal.multiplier }}</b>
          <span>底牌 {{ store.ui.undercutReveal.bottomPoints }} 分</span>
        </div>
        <div class="reveal-cards">
          <PlayingCard v-for="id in store.ui.undercutReveal.bottom || []" :key="id" :card-id="id" :width="revealW" />
        </div>
      </div>

      <div v-if="showTracker && g.phase" ref="trackerRef" class="tracker-dock">
        <SandahaTracker />
      </div>
    </template>

    <!-- 统一操作条 -->
    <template #action>
      <!-- 叫分 -->
      <ActionBar
        v-if="g.phase === 'BIDDING' && store.isMyBidTurn && !isTrustee"
        :status="g.currentLowest ? `当前最低 ${g.currentLowest} 分` : '请叫分'"
        :timer-sec="mySec"
        :urgent="urgent"
      >
        <button class="btn-ghost" :disabled="g.forcedBid" @click="store.bid(0)">不叫</button>
        <div class="stepper">
          <button :disabled="bidValue <= minBid" aria-label="减 5 分" @click="stepBid(-5)">−</button>
          <b class="num">{{ bidValue }}</b>
          <button :disabled="bidValue >= maxBid" aria-label="加 5 分" @click="stepBid(5)">+</button>
        </div>
        <button class="btn-gold" @click="store.bid(bidValue)">叫 {{ bidValue }} 分</button>
      </ActionBar>

      <!-- 定主 -->
      <ActionBar
        v-else-if="g.phase === 'DECLARE_TRUMP' && store.isMyDeclareTurn && !isTrustee"
        status="选择主牌花色"
        :timer-sec="mySec"
        :urgent="urgent"
      >
        <button
          v-for="t in trumpOptions"
          :key="t.key"
          class="trump-btn"
          :class="{ red: t.red }"
          @click="store.declareTrump(t.key)"
        >
          <b>{{ t.symbol }}</b>
          <span>{{ t.label }}<em class="num">{{ suitCount(t.key) }}</em></span>
        </button>
        <button v-if="store.canSurrender" class="btn-text danger" @click="showSurrender = true">投降</button>
      </ActionBar>

      <!-- 扣底 -->
      <ActionBar
        v-else-if="g.phase === 'BURY_BOTTOM' && store.canBury && !isTrustee"
        status="选 8 张牌扣底"
        :timer-sec="mySec"
        :urgent="urgent"
      >
        <button class="btn-ghost" :disabled="!store.ui.burySelected.length" @click="store.ui.burySelected = []">清空</button>
        <button class="btn-gold" :disabled="store.ui.burySelected.length !== 8" @click="store.confirmBury()">
          扣底 {{ store.ui.burySelected.length }}/8
        </button>
        <button v-if="store.canSurrender" class="btn-text danger" @click="showSurrender = true">投降</button>
      </ActionBar>

      <!-- 出牌 -->
      <ActionBar v-else-if="store.canPlay" :status="playHint" :timer-sec="mySec" :urgent="urgent">
        <button class="btn-ghost" :disabled="store.ui.selected.length <= g.mandatory.length" @click="store.clearSelection()">清空</button>
        <button class="btn-gold play-btn" :disabled="!canSubmit" @click="store.playSelected()">
          出牌<template v-if="g.mustPlayCount"> {{ store.ui.selected.length }}/{{ g.mustPlayCount }}</template>
        </button>
        <button class="btn-ghost" @click="store.hintSelect()">提示</button>
        <button v-if="store.canSurrender" class="btn-text danger" @click="showSurrender = true">投降</button>
      </ActionBar>

      <!-- 托管中轮到我 -->
      <ActionBar v-else-if="isTrustee && actorSeat === store.room.yourSeat && isPhaseActive" status="托管中，AI 正在代你操作">
        <button class="btn-gold btn-sm" @click="store.toggleTrustee()">取消托管</button>
      </ActionBar>

      <!-- 等待他人 -->
      <ActionBar v-else-if="waitText" :status="waitText" />
    </template>

    <template #hand>
      <PokerHand
        v-if="store.sortedHand.length"
        :ids="store.sortedHand"
        :selected="g.phase === 'BURY_BOTTOM' ? store.ui.burySelected : store.ui.selected"
        :clickable="store.canBury || store.canPlay"
        :disabled-ids="disabledIds"
        @toggle="store.toggleCard"
      />
    </template>

    <template #overlays>
      <ResultModal
        v-if="store.ui.resultVisible && st"
        :win="myWin"
        :title="st.gradeLabel"
        :rows="resultRows"
      >
        <template #summary>
          <span>庄分 <b class="num">{{ st.bidScore }}</b></span>
          <template v-if="!st.surrender">
            <span>闲家得分 <b class="num">{{ st.xianScore }}</b></span>
          </template>
          <span v-else>庄家投降</span>
        </template>
        <template v-if="st.undercutMult > 0 || st.earlyFinish || st.bottomCards?.length" #detail>
          <div v-if="st.undercutMult > 0" class="rd-line">
            <span class="chip gold">抠底 × {{ st.undercutMult }}</span>
            <span class="muted">底牌 {{ st.bottomPoints }} 分 · 闲家牌分 {{ st.trickPoints }}</span>
          </div>
          <div v-if="st.earlyFinish" class="rd-line">
            <span class="chip gold">提前结束</span>
            <span class="muted">已锁定大光，余牌不再进行</span>
          </div>
          <div v-if="st.bottomCards?.length" class="rd-line">
            <span class="muted">底牌</span>
            <div class="rd-cards">
              <PlayingCard v-for="id in st.bottomCards" :key="id" class="mini" :card-id="id" :width="resultCardW" />
            </div>
          </div>
        </template>
      </ResultModal>

      <div v-if="showSurrender" class="modal-mask" @click.self="showSurrender = false">
        <div class="modal surface">
          <h3>确认投降？</h3>
          <p class="modal-desc">投降后本局按庄家失败结算。</p>
          <div class="modal-actions">
            <button class="btn-ghost" @click="showSurrender = false">再想想</button>
            <button class="btn-danger" @click="doSurrender">确认投降</button>
          </div>
        </div>
      </div>
    </template>
  </TableShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/game'
import { gameDef } from '../registry'
import { CARD_BY_ID } from '../../data/cards'
import { sfx } from '../../game/audio'
import { now } from '../../game/settings'
import TableShell from '../../components/table/TableShell.vue'
import ActionBar from '../../components/table/ActionBar.vue'
import PokerHand from '../../components/table/PokerHand.vue'
import ResultModal, { type ResultRow } from '../../components/table/ResultModal.vue'
import PlayingCard from '../../components/PlayingCard.vue'
import SandahaTracker from './SandahaTracker.vue'

const store = useGameStore()
const g = store.game
const game = gameDef('sandaha')

const winW = ref(window.innerWidth)
const winH = ref(window.innerHeight)
const wideScreen = () => window.innerWidth >= 1100 && window.innerHeight >= 680
const showTracker = ref(wideScreen())
const trackerRef = ref<HTMLElement | null>(null)
const trackerBtnRef = ref<HTMLElement | null>(null)
const showSurrender = ref(false)

const TRUMPS = [
  { key: 'SPADE', label: '黑桃', symbol: '♠', red: false },
  { key: 'HEART', label: '红桃', symbol: '♥', red: true },
  { key: 'CLUB', label: '梅花', symbol: '♣', red: false },
  { key: 'DIAMOND', label: '方片', symbol: '♦', red: true },
  { key: 'NONE', label: '无主', symbol: '★', red: false }
]
const trumpOptions = TRUMPS

const meta = computed(() => `第 ${store.room.roundNo || 1} 局 · 底注 ${store.room.baseStake}`)
const isTrustee = computed(() => g.trustee[store.room.yourSeat] === 1)
const isPhaseActive = computed(() => ['BIDDING', 'DECLARE_TRUMP', 'BURY_BOTTOM', 'PLAYING'].includes(g.phase))
const actorSeat = computed(() => {
  if (g.phase === 'BIDDING') return g.currentBidder
  if (g.phase === 'DECLARE_TRUMP' || g.phase === 'BURY_BOTTOM') return g.dealerSeat
  if (g.phase === 'PLAYING') return g.turnSeat
  return -1
})
const totalSec = computed(() => (g.phase === 'BIDDING' ? 20 : g.phase === 'PLAYING' ? 25 : 30))
const remainMs = computed(() => Math.max(0, g.deadline - now.value))
const mySec = computed(() => (g.deadline ? Math.ceil(remainMs.value / 1000) : null))
const urgent = computed(() => remainMs.value > 0 && remainMs.value <= 5000)

const trumpInfo = computed(() => TRUMPS.find((t) => t.key === g.trump) || TRUMPS[4])
const progressPct = computed(() => (g.bidScore ? Math.min(100, (g.xianTrickPoints / g.bidScore) * 100) : 0))

// ---------- 叫分步进器 ----------
const maxBid = computed(() => {
  const cur = g.currentLowest
  let start = cur === 0 ? 80 : Math.min(80, cur - 5)
  if (g.forcedBid) start = Math.min(start, 70)
  return start
})
const minBid = 5
const bidValue = ref(80)
watch(
  () => [store.isMyBidTurn, maxBid.value],
  () => { bidValue.value = maxBid.value },
  { immediate: true }
)
function stepBid(d: number) {
  bidValue.value = Math.max(minBid, Math.min(maxBid.value, bidValue.value + d))
  sfx.play('click')
}

// ---------- 定主：各花色手牌张数 ----------
function suitCount(key: string) {
  const hand = g.hand
  if (key === 'NONE') return hand.filter((id) => CARD_BY_ID[id]?.isConstantTrump).length
  return hand.filter((id) => {
    const c = CARD_BY_ID[id]
    return c && c.suit === key && !c.isConstantTrump
  }).length
}

// ---------- 出牌 ----------
const canSubmit = computed(() => {
  const n = store.ui.selected.length
  if (!n) return false
  return g.mustPlayCount === 0 || n === g.mustPlayCount
})
const playHint = computed(() => {
  if (!g.mustPlayCount) return '首出：任意牌型'
  if (g.mandatory.length) return '首门不足，必出牌已选中'
  return '跟牌：只能出亮着的牌'
})
const disabledIds = computed(() => {
  if (!store.canPlay || !Array.isArray(g.selectable)) return null
  const allow = new Set(g.selectable)
  return g.hand.filter((id) => !allow.has(id))
})
const waitText = computed(() => {
  if (!isPhaseActive.value || actorSeat.value < 0) return g.phase === 'FINISHED' ? '本局结束' : ''
  const who = shortName(actorSeat.value)
  switch (g.phase) {
    case 'BIDDING': return `等待 ${who} 叫分`
    case 'DECLARE_TRUMP': return `等待 ${who} 定主`
    case 'BURY_BOTTOM': return `等待 ${who} 扣底`
    default: return `等待 ${who} 出牌`
  }
})

const plays = computed(() => {
  const m = new Map<number, number[]>()
  for (const p of g.tablePlays) m.set(p.seat, [...(m.get(p.seat) || []), ...p.cardIds])
  return [...m.entries()].map(([seat, cardIds]) => ({ seat, cardIds }))
})
const playBase = computed(() => Math.round(Math.max(40, Math.min(92, Math.min(winW.value / 15, winH.value / 9.5)))))
function playWidth(n: number) {
  return n <= 2 ? playBase.value : n <= 4 ? playBase.value - 8 : playBase.value - 18
}
const revealW = computed(() => Math.round(Math.max(40, Math.min(80, Math.min(winW.value / 16, winH.value / 9)))))
const resultCardW = computed(() => (winH.value <= 500 ? 26 : 34))
const showTrickScore = computed(
  () => g.awaitingNewTrick && g.trickWinnerSeat >= 0 && g.trickWinnerSeat !== g.dealerSeat && g.trickWinnerPoints > 0
)

function bidBubble(seat: number) {
  if (!['BIDDING', 'DECLARE_TRUMP'].includes(g.phase)) return ''
  const a = g.bidActions[seat]
  if (a === undefined || a === -1) return ''
  return a === 0 ? '不叫' : `${a}分`
}
function shortName(seat: number) {
  if (seat === store.room.yourSeat) return '你'
  const s = store.room.seats.find((x) => x.seat === seat)
  return s ? s.nickname.replace(/^AI·/, '') : `座位${seat + 1}`
}

// ---------- 结算 ----------
const st = computed(() => g.settlement)
const myWin = computed(() => !!st.value && (store.room.yourSeat !== st.value.dealerSeat) === st.value.xianWin)
const resultRows = computed<ResultRow[]>(() =>
  [...store.room.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((s) => ({
      seat: s.seat,
      nickname: s.nickname.replace(/^AI·/, ''),
      robot: s.robot,
      delta: st.value?.perSeatDelta?.[s.seat] ?? 0,
      total: s.score ?? 0,
      marker: s.seat === st.value?.dealerSeat ? '庄' : ''
    }))
)

function doSurrender() {
  showSurrender.value = false
  sfx.play('click')
  store.surrender()
}

// ---------- 倒计时提示音 ----------
let lastTick = -1
watch(mySec, (v) => {
  const mine = actorSeat.value === store.room.yourSeat && isPhaseActive.value
  if (mine && urgent.value && v && v <= 5 && v !== lastTick) {
    lastTick = v
    sfx.play('tick')
  }
  if (!urgent.value) lastTick = -1
})

// ---------- 快捷键（桌面）：Enter 出牌/扣底，Space 提示，Esc 清空 ----------
function onKey(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (store.canPlay) {
    if (e.key === 'Enter' && canSubmit.value) { e.preventDefault(); store.playSelected() }
    else if (e.key === ' ') { e.preventDefault(); store.hintSelect() }
    else if (e.key === 'Escape') store.clearSelection()
  } else if (store.canBury && !isTrustee.value) {
    if (e.key === 'Enter' && store.ui.burySelected.length === 8) { e.preventDefault(); store.confirmBury() }
    else if (e.key === 'Escape') store.ui.burySelected = []
  }
}

// 记牌器在窄屏是浮层：点外部收起；宽屏常驻
function onDocDown(e: PointerEvent) {
  if (!showTracker.value || wideScreen()) return
  const t = e.target as Node
  if (trackerRef.value?.contains(t) || trackerBtnRef.value?.contains(t)) return
  showTracker.value = false
}
function onResize() {
  winW.value = window.innerWidth
  winH.value = window.innerHeight
}
onMounted(() => {
  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onDocDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', onDocDown, true)
})
</script>
