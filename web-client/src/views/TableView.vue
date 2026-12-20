<template>
  <div class="table-view" :style="{ '--hand-h': handCardH + 'px' }">
    <!-- 2D 平面牌桌背景 -->
    <div class="felt-bg">
      <div class="felt-surface">
        <div class="felt-emblem">三打哈</div>
        <div class="felt-ring"></div>
      </div>
    </div>

    <!-- 顶部栏 -->
    <header class="topbar glass">
      <div class="topbar-left">
        <div class="mini-logo">三打哈</div>
        <div class="meta-chips">
          <span class="chip">房间 {{ store.room.roomCode || '—' }}</span>
          <span class="chip hide-sm">底注 {{ store.room.baseStake }}</span>
          <span class="chip hide-sm">第 {{ store.room.roundNo || 1 }} 局</span>
          <span class="chip room-score-chip" :class="{ neg: store.myRoomScore < 0 }">本房 {{ fmtScore(store.myRoomScore) }} 分</span>
          <span v-if="store.game.phase" class="chip gold">{{ store.phaseLabel }}</span>
          <span v-if="store.game.trump" class="chip trump-chip">主牌 · {{ store.trumpLabel }}</span>
        </div>
      </div>
      <div v-if="store.game.dealerSeat >= 0" class="topbar-score">
        <div class="tbs-item">
          <label>庄分</label><b>{{ store.game.bidScore }}</b>
        </div>
        <div class="tbs-item xian">
          <label>闲家得分</label><b>{{ store.game.xianTrickPoints }}</b>
        </div>
        <div class="tbs-item">
          <label>庄家</label><b class="name">{{ store.seatName(store.game.dealerSeat) }}</b>
        </div>
      </div>
      <div class="topbar-right">
        <button class="btn-ghost" :class="{ 'is-on': showScores }" @click="openScores">积分榜</button>
        <button ref="trackerBtnRef" class="btn-ghost" :class="{ 'is-on': showTracker }" @click="showTracker = !showTracker">记牌器</button>
        <button class="btn-ghost" :class="{ 'is-on': isTrustee }" @click="store.toggleTrustee()">
          {{ isTrustee ? '取消托管' : '托管' }}
        </button>
        <button v-if="store.canSurrender" class="btn-ghost danger" @click="showSurrender = true">投降</button>
        <FullscreenButton />
        <button class="btn-ghost" @click="onExit">退出</button>
      </div>
    </header>

    <!-- 座位（2D：上/左/右/我） -->
    <div v-for="rel in [2, 1, 3, 0]" :key="rel" class="seat-wrap" :class="'rel-' + rel">
      <template v-if="seatInfo(seatOfRel(rel))">
        <div
          class="seat-badge glass"
          :class="{
            active: isPhaseActive && actorSeat === seatOfRel(rel),
            me: rel === 0,
            dealer: store.game.dealerSeat === seatOfRel(rel)
          }"
        >
          <div class="avatar-wrap">
            <div class="avatar">
              {{ avatarText(seatOfRel(rel)) }}
              <svg v-if="isPhaseActive && actorSeat === seatOfRel(rel)" class="timer-ring" viewBox="0 0 48 48">
                <circle class="ring-bg" cx="24" cy="24" r="21" />
                <circle
                  class="ring-fg"
                  :class="{ urgent: isUrgent }"
                  cx="24" cy="24" r="21"
                  :stroke-dasharray="CIRC"
                  :stroke-dashoffset="ringOffset"
                />
              </svg>
            </div>
            <span
              v-if="store.game.dealerSeat === seatOfRel(rel)"
              class="dealer-badge"
              aria-label="庄家"
            >庄</span>
          </div>
          <div class="seat-info">
            <div class="seat-name">
              <span class="nm">{{ seatInfo(seatOfRel(rel))!.nickname }}</span>
              <em v-if="seatOfRel(rel) === store.room.yourSeat" class="tag tag-me">我</em>
              <em v-if="seatInfo(seatOfRel(rel))!.robot" class="tag tag-ai">AI</em>
            </div>
            <div class="seat-sub">
              <span v-if="isPhaseActive && store.game.handCounts[seatOfRel(rel)] > 0" class="cards-left">
                {{ store.game.handCounts[seatOfRel(rel)] }} 张
              </span>
              <span class="seat-score" :class="{ neg: store.seatScore(seatOfRel(rel)) < 0, pos: store.seatScore(seatOfRel(rel)) > 0 }">
                {{ fmtScore(store.seatScore(seatOfRel(rel))) }} 分
              </span>
              <em v-if="store.game.trustee[seatOfRel(rel)] === 1" class="tag tag-trustee">托管</em>
              <em v-if="!seatInfo(seatOfRel(rel))!.robot && seatInfo(seatOfRel(rel))!.online === false" class="tag tag-offline">离线</em>
            </div>
          </div>
          <div v-if="bidBubble(seatOfRel(rel))" class="bid-bubble">{{ bidBubble(seatOfRel(rel)) }}</div>
        </div>
      </template>
    </div>

    <!-- 底牌占位 -->
    <div v-if="showBottomStack" class="bottom-stack">
      <span class="bs-label">底牌</span>
      <div class="bs-cards">
        <PlayingCard v-for="i in 8" :key="i" face-down :width="30" />
      </div>
    </div>

    <!-- 四人出牌区（平面，大牌面清晰可读） -->
    <div class="play-field">
      <div v-for="rel in [0, 1, 2, 3]" :key="rel" class="play-slot" :class="'slot-rel-' + rel">
        <div
          v-if="playCardsOf(seatOfRel(rel)).length"
          class="play-cards"
          :class="{ winner: store.game.awaitingNewTrick && store.game.trickWinnerSeat === seatOfRel(rel) }"
        >
          <PlayingCard
            v-for="id in playCardsOf(seatOfRel(rel))"
            :key="id"
            :card-id="id"
            :width="playWidthFor(seatOfRel(rel))"
          />
          <div
            v-if="showTrickScoreHint && store.game.trickWinnerSeat === seatOfRel(rel)"
            class="win-badge"
          >赢 +{{ store.game.trickWinnerPoints }} 分</div>
        </div>
      </div>
    </div>

    <!-- 本轮结果提示：仅闲家得分时提示，庄家得分或 0 分不提示 -->
    <transition name="toast">
      <div v-if="showTrickScoreHint" class="trick-banner glass">
        <b>{{ store.seatName(store.game.trickWinnerSeat) }}</b> 赢得本轮
        <em>+{{ store.game.trickWinnerPoints }} 分</em>
      </div>
    </transition>

    <!-- 出牌操作条：位于手牌上方 -->
    <div
      v-if="store.game.phase === 'PLAYING'"
      class="play-action-bar"
      :class="{ waiting: !(store.myTurn && !isTrustee) }"
    >
      <template v-if="store.myTurn && !isTrustee">
        <button class="btn-ghost" :disabled="!store.ui.selected.length" @click="store.clearSelection()">清空</button>
        <button class="btn-gold play-btn" :disabled="!canSubmit" @click="store.playSelected()">
          出牌
        </button>
        <button class="btn-ghost" :disabled="!store.sortedHand.length" @click="store.hintSelect()">提示</button>
      </template>
      <template v-else-if="store.myTurn && isTrustee">
        <span class="pab-status">托管中：AI 正在代你出牌…</span>
      </template>
      <template v-else>
        <span class="pab-status">{{ store.phaseLabel }} · 等待 {{ store.seatName(actorSeat) }} 出牌…</span>
      </template>
    </div>

    <!-- 我的手牌（20% 重叠紧凑排列；窄屏自动分 2~3 行避免溢出） -->
    <div v-if="store.sortedHand.length" class="hand-area">
      <div class="hand-scroll">
        <div class="hand-stack" :class="{ multi: handLayout.rows > 1 }">
          <div v-for="(rowCards, ri) in handLayout.chunks" :key="ri" class="hand-row">
            <PlayingCard
              v-for="(id, i) in rowCards"
              :key="id"
              :card-id="id"
              :width="handCardW"
              :selected="isSelected(id)"
              :clickable="canClickCards && !isDisabled(id)"
              :disabled="isDisabled(id)"
              :style="cardStyle(i, id)"
              @click="onCardClick(id)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- 记牌器（白金岛风格：整副牌剩余张数统计 + 历史出牌） -->
    <aside v-if="showTracker && store.game.phase" ref="trackerRef" class="tracker-panel glass">
      <div class="tracker-head">
        <span>记牌器</span>
        <em>剩余牌 · 出牌记录</em>
      </div>
      <div class="tracker-body">
        <div class="counter-grid">
          <div class="cg-row cg-head">
            <span class="cg-suit"></span>
            <span v-for="r in sideRanks" :key="r.label" class="cg-rank">{{ r.label }}</span>
          </div>
          <div v-for="s in suitRows" :key="s.key" class="cg-row">
            <span class="cg-suit" :class="s.color">{{ s.symbol }}</span>
            <span
              v-for="r in sideRanks"
              :key="r.label"
              class="cg-cell"
              :class="[s.color, { zero: cellCount(s.key, r.rank) === 0 }]"
            >{{ cellCount(s.key, r.rank) }}</span>
          </div>
          <div class="cg-row cg-trumps">
            <span class="cg-suit trump-label">常主</span>
            <span class="cg-cell cg-trump red" :class="{ zero: remainStats.big === 0 }" aria-label="大王">
              <svg class="mini-crown" viewBox="0 0 100 100"><path d="M18 70 L12 30 L34 49 L50 18 L66 49 L88 30 L82 70 Z" fill="currentColor"/><rect x="18" y="72" width="64" height="10" rx="4" fill="currentColor"/></svg>
              <b>{{ remainStats.big }}</b>
            </span>
            <span class="cg-cell cg-trump dark" :class="{ zero: remainStats.small === 0 }" aria-label="小王">
              <svg class="mini-crown" viewBox="0 0 100 100"><path d="M18 70 L12 30 L34 49 L50 18 L66 49 L88 30 L82 70 Z" fill="currentColor"/><rect x="18" y="72" width="64" height="10" rx="4" fill="currentColor"/></svg>
              <b>{{ remainStats.small }}</b>
            </span>
            <span class="cg-cell cg-trump" :class="{ zero: remainStats.seven === 0 }"><i>7</i><b>{{ remainStats.seven }}</b></span>
            <span class="cg-cell cg-trump" :class="{ zero: remainStats.two === 0 }"><i>2</i><b>{{ remainStats.two }}</b></span>
          </div>
        </div>
        <div class="history-col">
          <div class="history-title">历史出牌</div>
          <div class="tracker-list">
            <div v-if="!historyList.length" class="tracker-empty">暂无出牌记录，牌局开始后这里会记录每一轮出牌。</div>
            <div v-for="t in historyList" :key="t.trickNo" class="hist-trick">
              <div class="hist-head">
                <span>第 {{ t.trickNo }} 轮</span>
                <em>{{ shortSeatName(t.winnerSeat) }} 赢 +{{ t.points }}</em>
              </div>
              <div
                v-for="p in t.plays"
                :key="p.seat"
                class="hist-play"
                :class="{ win: p.seat === t.winnerSeat }"
              >
                <span class="hist-seat">{{ shortSeatName(p.seat) }}</span>
                <div class="hist-cards">
                  <PlayingCard v-for="id in p.cardIds" :key="id" :card-id="id" :width="22" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <!-- 抠底展示 -->
    <div v-if="store.ui.undercutReveal && !store.ui.resultVisible" class="reveal-panel">
      <div class="reveal-title">
        抠底成功 <b>× {{ store.ui.undercutReveal.multiplier }}</b>
        <span>底牌 {{ store.ui.undercutReveal.bottomPoints }} 分</span>
      </div>
      <div class="reveal-cards">
        <PlayingCard
          v-for="id in store.ui.undercutReveal.bottom || []"
          :key="id"
          :card-id="id"
          :width="revealCardW"
        />
      </div>
    </div>

    <!-- 扣底操作条：位于手牌上方，与出牌条一致只显示按钮 -->
    <div
      v-if="store.game.phase === 'BURY_BOTTOM'"
      class="play-action-bar"
      :class="{ waiting: !(store.canBury && !isTrustee) }"
    >
      <template v-if="store.canBury && !isTrustee">
        <button class="btn-ghost" :disabled="!store.ui.burySelected.length" @click="store.ui.burySelected = []">清空</button>
        <button class="btn-gold play-btn" :disabled="store.ui.burySelected.length !== 8" @click="store.confirmBury()">
          扣底
        </button>
      </template>
      <template v-else-if="store.canBury && isTrustee">
        <span class="pab-status">托管中：AI 正在代你扣底…</span>
      </template>
      <template v-else>
        <span class="pab-status">{{ store.phaseLabel }} · 等待 {{ store.seatName(store.game.dealerSeat) }} 扣底…</span>
      </template>
    </div>

    <!-- 叫分/定主操作区（手牌上方，与出牌按钮同位置） -->
    <div
      v-if="['BIDDING', 'DECLARE_TRUMP'].includes(store.game.phase)"
      class="action-dock above-hand"
    >
      <!-- 叫分 -->
      <div v-if="store.game.phase === 'BIDDING'" class="panel glass bid-panel">
        <template v-if="store.isMyBidTurn">
          <div class="bid-head">
            <span class="bid-current">当前最低 <b>{{ store.game.currentLowest ? store.game.currentLowest + ' 分' : '—' }}</b></span>
            <span class="panel-timer">剩余 <b>{{ remainingSec }}</b>s</span>
          </div>
          <div class="bid-options">
            <button
              v-for="v in bidOptions"
              :key="v"
              class="bid-chip"
              :class="{ hot: v === bidOptions[0] }"
              @click="store.bid(v)"
            >
              {{ v }}<small>分</small>
            </button>
            <button class="bid-chip bid-pass" :disabled="store.game.forcedBid" @click="store.bid(0)">不叫</button>
          </div>
        </template>
        <template v-else>
          <div class="panel-head center">
            <span class="panel-title">叫分抢庄</span>
            <span class="panel-sub">等待 {{ store.seatName(actorSeat) }} 叫分…</span>
          </div>
        </template>
      </div>

      <!-- 定主 -->
      <div v-else-if="store.game.phase === 'DECLARE_TRUMP'" class="panel glass">
        <template v-if="store.isMyDeclareTurn">
          <div class="panel-head">
            <span class="panel-title">庄家定主</span>
            <span class="panel-sub">选择主牌花色 · 庄分 {{ store.game.bidScore }}</span>
            <span class="panel-timer">剩余 <b>{{ remainingSec }}</b>s</span>
          </div>
          <div class="trump-options">
            <button
              v-for="t in trumpOptions"
              :key="t.key"
              class="trump-btn"
              :class="{ red: t.red, none: t.key === 'NONE' }"
              @click="store.declareTrump(t.key)"
            >
              <b>{{ t.symbol }}</b>
              <span>{{ t.label }}</span>
            </button>
          </div>
        </template>
        <template v-else>
          <div class="panel-head center">
            <span class="panel-title">庄家定主</span>
            <span class="panel-sub">等待 {{ store.seatName(store.game.dealerSeat) }} 选择主牌…</span>
          </div>
        </template>
      </div>
    </div>

    <!-- 我的身份（顶部右侧） -->
    <div class="me-chip glass">
      <span class="me-dot"></span>
      <span class="me-name">{{ store.mySeatInfo?.nickname || store.nickname }}</span>
      <span class="me-coin">本房 {{ fmtScore(store.myRoomScore) }} 分</span>
    </div>

    <!-- 断线重连遮罩 -->
    <div v-if="store.wsStatus !== 'open'" class="reconnect-mask">
      <div class="spinner"></div>
      <p>连接已断开，正在重连…</p>
    </div>

    <!-- 结算弹窗 -->
    <div v-if="store.ui.resultVisible && settlement" class="modal-mask result-mask">
      <div class="result-modal glass">
        <div class="result-main">
          <div class="result-head">
            <div class="result-banner" :class="myWin ? 'win' : 'lose'">{{ myWin ? '我方胜利' : '我方惜败' }}</div>
            <h2 class="grade-title">{{ settlement.gradeLabel }}</h2>
          </div>
          <div class="result-sub">
            <span>庄家 <b>{{ store.seatName(settlement.dealerSeat) }}</b></span>
            <span>庄分 <b>{{ settlement.bidScore }}</b></span>
            <template v-if="!settlement.surrender">
              <span>闲家得分 <b>{{ settlement.xianScore }}</b></span>
              <span>差值 <b>{{ settlement.delta >= 0 ? '+' : '' }}{{ settlement.delta }}</b></span>
            </template>
            <span v-else>庄家投降</span>
          </div>
          <div v-if="settlement.undercutMult > 0" class="result-detail">
            <span class="gold-pill">抠底 × {{ settlement.undercutMult }}</span>
            <span>底牌 {{ settlement.bottomPoints }} 分 · 闲家牌分 {{ settlement.trickPoints }}</span>
          </div>
          <div v-if="settlement.earlyFinish" class="result-detail">
            <span class="gold-pill">提前结束</span>
            <span>已锁定大光，余牌不再进行</span>
          </div>
          <div v-if="settlement.bottomCards && settlement.bottomCards.length" class="result-detail sub">
            <span class="label">底牌</span>
            <div class="bottom-cards">
              <PlayingCard v-for="id in settlement.bottomCards" :key="id" :card-id="id" :width="resultCardW" />
            </div>
          </div>
        </div>
        <div class="result-side">
          <div class="delta-list">
            <div
              v-for="s in resultSeats"
              :key="s.seat"
              class="delta-row"
              :class="{ me: s.seat === store.room.yourSeat }"
            >
              <span class="avatar-sm">{{ (s.nickname || '?').slice(0, 1) }}</span>
              <span class="dn">
                {{ s.nickname }}
                <em v-if="s.seat === settlement.dealerSeat" class="tag tag-dealer">庄</em>
              </span>
              <span class="dd" :class="s.coinDelta >= 0 ? 'plus' : 'minus'">
                {{ s.coinDelta >= 0 ? '+' : '' }}{{ s.coinDelta }}
              </span>
              <span class="room-total" :class="{ neg: (s.score || 0) < 0, pos: (s.score || 0) > 0 }">
                本房 {{ fmtScore(s.score || 0) }}
              </span>
            </div>
          </div>
          <div class="result-actions">
            <button class="btn-ghost" @click="store.backToLobby()">退出房间</button>
            <button
              v-if="store.room.ownerSeat === store.room.yourSeat"
              class="btn-gold"
              @click="store.startAgain()"
            >再来一局</button>
            <span v-else class="wait-owner">等待房主开始下一局…</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 投降确认 -->
    <div v-if="showSurrender" class="modal-mask" @click.self="showSurrender = false">
      <div class="confirm-modal glass">
        <h3>确认投降？</h3>
        <div class="panel-actions center">
          <button class="btn-ghost" @click="showSurrender = false">再想想</button>
          <button class="btn-danger" @click="doSurrender">确认投降</button>
        </div>
      </div>
    </div>

    <!-- 本房积分榜（所有人得分 + 房主重置） -->
    <div v-if="showScores" class="modal-mask" @click.self="closeScores">
      <div class="confirm-modal scores-modal glass">
        <h3>本房积分榜</h3>
        <p class="confirm-desc scores-desc">
          房间 {{ store.room.roomCode }} · 底注 {{ store.room.baseStake }} · 第 {{ store.room.roundNo || 1 }} 局
        </p>
        <div class="score-rows">
          <div
            v-for="s in allSeats"
            :key="s.seat"
            class="score-row"
            :class="{ me: s.seat === store.room.yourSeat }"
          >
            <span class="avatar-sm">{{ avatarText(s.seat) }}</span>
            <span class="sr-name">
              {{ s.nickname }}
              <em v-if="s.seat === store.game.dealerSeat" class="tag tag-dealer">庄</em>
              <em v-if="s.seat === store.room.yourSeat" class="tag tag-me">我</em>
              <em v-if="s.robot" class="tag tag-ai">AI</em>
            </span>
            <span class="sr-score" :class="{ pos: (s.score || 0) > 0, neg: (s.score || 0) < 0 }">
              {{ fmtScore(s.score || 0) }} 分
            </span>
          </div>
        </div>
        <div class="panel-actions center scores-actions">
          <template v-if="store.isRoomOwner && !resetArmed">
            <button class="btn-danger" :disabled="!canResetScores" @click="resetArmed = true">重置所有分</button>
            <button class="btn-ghost" @click="closeScores">关闭</button>
          </template>
          <template v-else-if="store.isRoomOwner && resetArmed">
            <button class="btn-danger" @click="doResetScores">确认重置（清零）</button>
            <button class="btn-ghost" @click="resetArmed = false">取消</button>
          </template>
          <button v-else class="btn-ghost" @click="closeScores">关闭</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../stores/game'
import PlayingCard from '../components/PlayingCard.vue'
import FullscreenButton from '../components/FullscreenButton.vue'
import { CARDS } from '../data/cards'
import { sfx } from '../game/audio'

const store = useGameStore()
const now = ref(Date.now())
const winW = ref(window.innerWidth)
const winH = ref(window.innerHeight)
const showSurrender = ref(false)
const showScores = ref(false)
const resetArmed = ref(false)
const showTracker = ref(window.innerWidth >= 1100 && window.innerHeight >= 680)
const trackerRef = ref<HTMLElement | null>(null)
const trackerBtnRef = ref<HTMLButtonElement | null>(null)
let ticker: any = null

const CIRC = 2 * Math.PI * 21
const trumpOptions = [
  { key: 'SPADE', label: '黑桃', symbol: '♠', red: false },
  { key: 'HEART', label: '红桃', symbol: '♥', red: true },
  { key: 'CLUB', label: '梅花', symbol: '♣', red: false },
  { key: 'DIAMOND', label: '方片', symbol: '♦', red: true },
  { key: 'NONE', label: '无主', symbol: '★', red: false }
]

function onResize() {
  winW.value = window.innerWidth
  winH.value = window.innerHeight
  if ((winW.value < 1000 || winH.value < 620) && showTracker.value) showTracker.value = false
}

const isTrustee = computed(() => store.game.trustee[store.room.yourSeat] === 1)
const isPhaseActive = computed(() => ['BIDDING', 'DECLARE_TRUMP', 'BURY_BOTTOM', 'PLAYING'].includes(store.game.phase))
const actorSeat = computed(() => {
  const p = store.game.phase
  if (p === 'BIDDING') return store.game.currentBidder
  if (p === 'DECLARE_TRUMP' || p === 'BURY_BOTTOM') return store.game.dealerSeat
  if (p === 'PLAYING') return store.game.turnSeat
  return -1
})
const totalSec = computed(() => {
  const p = store.game.phase
  if (p === 'BIDDING') return 20
  if (p === 'DECLARE_TRUMP' || p === 'BURY_BOTTOM') return 30
  return 25
})
const remainingMs = computed(() => Math.max(0, store.game.deadline - now.value))
const remainingSec = computed(() => Math.ceil(remainingMs.value / 1000))
const ringOffset = computed(() => {
  const total = totalSec.value * 1000
  const ratio = Math.min(1, remainingMs.value / total)
  return CIRC * (1 - ratio)
})
const isUrgent = computed(
  () => remainingMs.value > 0 && remainingMs.value <= 5000 && actorSeat.value === store.room.yourSeat
)

// 得分提示：只有闲家赢得本轮且有分才提示
const showTrickScoreHint = computed(() => {
  const g = store.game
  return (
    g.awaitingNewTrick &&
    g.trickWinnerSeat >= 0 &&
    g.trickWinnerSeat !== g.dealerSeat &&
    g.trickWinnerPoints > 0
  )
})

// ---------- 手牌：20% 重叠排列，手机端加大牌面便于点选 ----------
const handLayout = computed(() => {
  const hand = store.sortedHand
  const n = Math.max(1, hand.length)
  const mobileLandscape = winH.value <= 480 && winW.value >= 500 && winW.value > winH.value
  const mobilePortrait = winW.value <= 640 && !mobileLandscape
  const tallPhone = mobilePortrait && winH.value >= 790
  const pad = winW.value <= 640 ? 16 : 32
  const avail = Math.min(winW.value - pad, 1480)
  // 手机横屏牌多时加大重叠，让单排牌面更宽大
  const overlap = mobileLandscape ? 0.3 : 0.2
  const reveal = 1 - overlap
  const fitFor = (perRow: number) => Math.floor(avail / (perRow * reveal + overlap))
  // 高屏竖屏手机优先用 3~4 行放大手牌；其余保持 2~3 行紧凑布局
  const targetMin = mobilePortrait ? (tallPhone ? 48 : 32) : 34
  const maxRows = tallPhone ? 4 : 3
  let rows = 1
  let perRow = n
  for (let r = 1; r <= maxRows; r++) {
    const pr = Math.ceil(n / r)
    rows = r
    perRow = pr
    if (fitFor(pr) >= targetMin) break
  }
  const fit = fitFor(perRow)
  let widthMax =
    winW.value >= 1600 ? 84 : winW.value >= 1300 ? 78 : winW.value >= 1000 ? 70 : winW.value >= 700 ? 58 : 54
  if (mobilePortrait || mobileLandscape) widthMax = 64
  let heightMax = Math.max(46, Math.floor((winH.value * 0.125) / 1.38))
  if (mobileLandscape) {
    heightMax =
      rows === 1
        ? Math.max(46, Math.floor((winH.value * 0.2) / 1.38))
        : Math.max(46, Math.floor((winH.value * 0.14) / 1.38))
  }
  const maxW = Math.min(widthMax, heightMax)
  const cw = Math.max(rows > 1 ? 28 : 24, Math.min(maxW, fit))
  const step = Math.floor(cw * reveal)
  const h = Math.round(cw * 1.38)
  const rowGap = rows > 1 ? 12 : 0
  const stackH = rows * h + (rows - 1) * rowGap
  const chunks: number[][] = []
  for (let i = 0; i < hand.length; i += perRow) chunks.push(hand.slice(i, i + perRow))
  if (!chunks.length) chunks.push([])
  return { cw, step, gap: step - cw, h, rows, rowGap, chunks, stackH }
})
const handCardW = computed(() => handLayout.value.cw)
const handCardH = computed(() => handLayout.value.stackH)
const canClickCards = computed(() => store.canBury || store.canPlay)
const playCardBaseW = computed(() =>
  Math.round(Math.max(44, Math.min(96, Math.min(winW.value / 15, winH.value / 9.5))))
)
const revealCardW = computed(() =>
  Math.round(Math.max(44, Math.min(88, Math.min(winW.value / 16, winH.value / 9))))
)
// 移动端横屏结算弹窗两栏布局中底牌栏较窄，按屏宽缩牌保证 8 张单排放下
const resultCardW = computed(() => {
  if (!(winH.value <= 480 && winW.value >= 500 && winW.value > winH.value)) return 46
  return winW.value >= 800 ? 36 : winW.value >= 660 ? 30 : 24
})

const bidOptions = computed(() => {
  const cur = store.game.currentLowest
  let start = cur === 0 ? 80 : Math.min(80, cur - 5)
  if (store.game.forcedBid) start = Math.min(start, 70)
  const opts: number[] = []
  for (let v = start; v >= 5; v -= 5) opts.push(v)
  return opts
})
const canSubmit = computed(() => {
  const n = store.ui.selected.length
  if (n === 0) return false
  return store.game.mustPlayCount === 0 || n === store.game.mustPlayCount
})
const playsBySeat = computed(() => {
  const m: Record<number, number[]> = { 0: [], 1: [], 2: [], 3: [] }
  for (const p of store.game.tablePlays) {
    if (!m[p.seat]) m[p.seat] = []
    for (const id of p.cardIds) m[p.seat].push(id)
  }
  return m
})
function playCardsOf(seat: number): number[] {
  return playsBySeat.value[seat] || []
}
function playWidthFor(seat: number): number {
  const n = playCardsOf(seat).length
  const base = playCardBaseW.value
  if (n <= 2) return base
  if (n <= 4) return base - 10
  return base - 24
}
const showBottomStack = computed(
  () => ['DECLARE_TRUMP', 'BURY_BOTTOM', 'PLAYING'].includes(store.game.phase) && !store.ui.undercutReveal
)

// ---------- 记牌器（整副牌剩余张数统计 + 历史） ----------
const playedCardSet = computed(() => {
  const s = new Set<number>()
  for (const t of store.game.historyTricks) for (const p of t.plays) for (const id of p.cardIds) s.add(id)
  for (const p of store.game.tablePlays) for (const id of p.cardIds) s.add(id)
  return s
})
const myHandSet = computed(() => new Set(store.game.hand))
const sideRanks = [
  { label: 'A', rank: 14 }, { label: 'K', rank: 13 }, { label: 'Q', rank: 12 }, { label: 'J', rank: 11 },
  { label: '10', rank: 10 }, { label: '9', rank: 9 }, { label: '8', rank: 8 }, { label: '6', rank: 6 }, { label: '5', rank: 5 }
]
const suitRows = [
  { key: 'SPADE', symbol: '♠', color: 'dark' },
  { key: 'HEART', symbol: '♥', color: 'red' },
  { key: 'CLUB', symbol: '♣', color: 'dark' },
  { key: 'DIAMOND', symbol: '♦', color: 'red' }
]
const remainStats = computed(() => {
  const played = playedCardSet.value
  const mine = myHandSet.value
  const grid: Record<string, number> = {}
  let big = 0, small = 0, seven = 0, two = 0
  for (const c of CARDS) {
    if (played.has(c.id) || mine.has(c.id)) continue
    if (c.suit === 'JOKER') {
      if (c.rank === 21) big++
      else small++
      continue
    }
    if (c.rank === 17) { seven++; continue }
    if (c.rank === 15) { two++; continue }
    const k = `${c.suit}-${c.rank}`
    grid[k] = (grid[k] || 0) + 1
  }
  return { grid, big, small, seven, two }
})
function cellCount(suit: string, rank: number): number {
  return remainStats.value.grid[`${suit}-${rank}`] || 0
}
const historyList = computed(() => [...store.game.historyTricks].reverse())
function shortSeatName(seat: number): string {
  if (seat === store.room.yourSeat) return '我'
  const s = store.room.seats.find((x) => x.seat === seat)
  return s ? s.nickname.replace(/^AI·/, '') : '?'
}

const settlement = computed(() => store.game.settlement)
const myWin = computed(() => {
  const st = store.game.settlement
  if (!st) return false
  return (store.room.yourSeat !== st.dealerSeat) === st.xianWin
})
const resultSeats = computed(() => {
  const st = store.game.settlement
  return [...(store.room.seats || [])]
    .map((s) => ({ ...s, coinDelta: st?.perSeatDelta?.[s.seat] ?? 0, score: store.seatScore(s.seat) }))
    .sort((a, b) => a.seat - b.seat)
})
function fmtScore(v: number): string {
  return v > 0 ? `+${v}` : String(v)
}
const allSeats = computed(() => [...store.room.seats].sort((a, b) => a.seat - b.seat))
const canResetScores = computed(
  () => store.game.phase === 'FINISHED' || !store.game.phase || store.room.status === 'FINISHED'
)
function openScores() {
  resetArmed.value = false
  showScores.value = true
}
function closeScores() {
  resetArmed.value = false
  showScores.value = false
}
function doResetScores() {
  store.resetScores()
  resetArmed.value = false
}

function seatOfRel(rel: number): number {
  return (store.room.yourSeat + rel) % 4
}
function seatInfo(seat: number) {
  return store.room.seats.find((s) => s.seat === seat)
}
function avatarText(seat: number): string {
  const info = seatInfo(seat)
  if (!info) return '?'
  const n = info.nickname || ''
  if (info.robot && n.startsWith('AI·')) return n.slice(3, 4) || 'AI'
  return n.slice(0, 1) || '?'
}
function bidBubble(seat: number): string {
  if (!['BIDDING', 'DECLARE_TRUMP'].includes(store.game.phase)) return ''
  const a = store.game.bidActions[seat]
  if (a === undefined || a === -1) return ''
  return a === 0 ? '不叫' : `${a} 分`
}
function isSelected(id: number): boolean {
  return store.game.phase === 'BURY_BOTTOM'
    ? store.ui.burySelected.includes(id)
    : store.ui.selected.includes(id)
}
function isDisabled(id: number): boolean {
  if (!store.canPlay) return false
  const sel = store.game.selectable
  if (!Array.isArray(sel)) return false
  return !sel.includes(id)
}
function cardStyle(i: number, _id: number) {
  return {
    marginLeft: i === 0 ? '0px' : `${handLayout.value.gap}px`,
    zIndex: i + 1,
    animationDelay: `${Math.min(i * 18, 360)}ms`
  }
}
function onCardClick(id: number) {
  if (!canClickCards.value || isDisabled(id)) return
  store.toggleCard(id)
}
function doSurrender() {
  showSurrender.value = false
  sfx.play('click')
  store.surrender()
}
function onExit() {
  if (['BIDDING', 'DECLARE_TRUMP', 'BURY_BOTTOM', 'PLAYING'].includes(store.game.phase)) {
    store.pauseAndExit()
  } else {
    store.backToLobby()
  }
}

let lastTickSec = -1
watch(remainingSec, (val) => {
  if (isUrgent.value && val > 0 && val <= 5 && val !== lastTickSec) {
    lastTickSec = val
    sfx.play('tick')
  }
  if (!isUrgent.value || val > 5) lastTickSec = -1
})

function onDocPointerDown(e: PointerEvent) {
  if (!showTracker.value) return
  const target = e.target as Node | null
  if (!target) return
  if (trackerRef.value?.contains(target)) return
  if (trackerBtnRef.value?.contains(target)) return
  showTracker.value = false
}

onMounted(() => {
  window.addEventListener('resize', onResize)
  document.addEventListener('pointerdown', onDocPointerDown, true)
  ticker = setInterval(() => {
    now.value = Date.now()
  }, 100)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  clearInterval(ticker)
})
</script>
