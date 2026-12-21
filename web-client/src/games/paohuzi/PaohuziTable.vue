<template>
  <TableShell
    v-if="p" class="phz" :game="gameDef('paohuzi')"
    :active-seat="isAutoStep ? -1 : g.turnSeat" :marker-seat="g.dealerSeat" :hand-counts="g.handCounts" :trustee="g.trustee"
    :deadline="g.deadline" :total-ms="25000" :in-game="g.phase === 'PLAYING'" @toggle-trustee="store.toggleTrustee()"
  >
    <template #hud>
      <div class="ph-hud">
        <span class="ph-pill">{{ room.redBlack ? '红黑' : '无红黑' }}</span>
        <span class="ph-pill ph-pts">胡息 <b>{{ p.points }}</b></span>
      </div>
    </template>
    <template #tools>
      <button class="btn-ghost btn-sm" @click="showRiver = true">牌河</button>
    </template>
    <template #seat-bubble="{ seat }">
      <div v-if="(seat === p.source && currentCard != null) || notice?.seat === seat" class="ph-badges">
        <span v-if="notice?.seat === seat" :key="'n-' + notice.key" class="ph-act-badge" :class="actionTone(notice.action)">
          {{ notice.action }}
        </span>
        <span v-if="seat === p.source && currentCard != null" class="ph-origin" :class="{ drawn: p.drawn }">
          {{ p.drawn ? '摸' : '出' }}
        </span>
      </div>
    </template>
    <template #stage="{ sideOf }">
      <div class="ph-board">
        <div class="ph-stock" :aria-label="`牌墩剩 ${p.remaining} 张`">
          <b class="num">{{ p.remaining }}</b><small>牌墩</small>
        </div>
        <transition name="ph-notice-fade">
          <div v-if="notice" :key="notice.key" class="ph-notice" :class="actionTone(notice.action)" role="status" aria-live="polite">
            <span class="ph-notice-who">{{ notice.mine ? '你' : name(notice.seat) }}</span>
            <strong class="ph-notice-act">{{ noticeLabel(notice) }}</strong>
            <span v-if="notice.cards.length" class="ph-notice-cards">
              <span v-for="(face, i) in notice.cards" :key="i" class="ph-mini"
                :class="{ red: red(face), hidden: face < 0, 'group-gap': i > 0 && i % 3 === 0 && notice.action === '吃' }">
                {{ text(face) }}
              </span>
            </span>
          </div>
        </transition>
        <div v-for="(cards, seat) in p.discards" :key="seat" class="ph-lane"
          :class="['ph-' + sideOf(seat), { dropping: p.autoDraw && seat === p.source }]"
          :style="{ '--count': cards.length }">
          <div v-if="cards.length" class="ph-yard" role="group" :aria-label="name(seat) + '的弃牌'">
            <span v-for="(face, i) in cards" :key="i" class="ph-mini" :class="{ red: red(face) }">{{ text(face) }}</span>
          </div>
          <div v-if="p.melds[seat].length" class="ph-groups">
            <span v-for="(group, i) in p.melds[seat]" :key="i" class="ph-meld"
              :class="{ fresh: notice?.seat === seat && i === p.melds[seat].length - 1 }"
              :title="labels[group.kind]">
              <span v-for="(face, j) in group.cards" :key="j" class="ph-mini" :class="{ red: red(face), hidden: face < 0 }">{{ text(face) }}</span>
            </span>
          </div>
          <div v-if="seat === p.source && currentCard != null" class="ph-current"
            :key="p.remaining + ':' + currentCard" role="img"
            :aria-label="name(seat) + (p.drawn ? '摸牌' : '出牌') + text(currentCard)">
            <span class="ph-tile" :class="{ red: red(currentCard), concealed: currentCard < 0, drawn: p.drawn }">{{ text(currentCard) }}</span>
          </div>
        </div>
      </div>
    </template>
    <template #action>
      <ActionBar v-if="store.canPlay" :timer-sec="seconds" :urgent="seconds <= 5">
        <button v-if="eats.length" class="btn-gold" @click="onEat">吃</button>
        <template v-for="(move, i) in p.choices" :key="i">
          <button v-if="move.action !== '出牌' && move.action !== '吃'" :class="move.action === '过' ? 'btn-ghost' : 'btn-gold'" @click="act(i)">
            {{ move.action }}
          </button>
        </template>
        <button v-if="discardable.size" class="btn-gold ph-play" :disabled="discardChoice < 0" @click="act(discardChoice)">
          {{ selected && discardChoice >= 0 ? `出 ${text(selected.face)}` : '出牌' }}
        </button>
      </ActionBar>
      <ActionBar v-else-if="!isAutoStep && g.turnSeat === room.yourSeat" status="托管中">
        <button class="btn-gold btn-sm" @click="store.toggleTrustee()">取消托管</button>
      </ActionBar>
      <ActionBar v-else-if="!isAutoStep && g.turnSeat >= 0" :status="`等待 ${name(g.turnSeat)}`" />
    </template>
    <template #hand>
      <!-- 回包前保留选中的同字副本位置，避免另一次点选或拖动改变扣牌的列。 -->
      <PaohuziHand :key="layoutId" v-model="selected" :layout-id="layoutId" :inert="store.playPending"
        :hand="g.hand" :discardable="discardable" :finished="g.phase === 'FINISHED'" />
    </template>
    <template #overlays>
      <div v-if="chooseEat || showRiver" class="modal-mask" @click.self="closePanels">
        <section class="modal surface ph-panel" role="dialog" aria-modal="true" :aria-label="chooseEat ? '选择吃法' : '牌河'">
          <div class="modal-head">
            <h3>{{ chooseEat ? '选择吃法' : '牌河' }}</h3>
            <button class="btn-text" @click="closePanels">关闭</button>
          </div>
          <template v-if="chooseEat">
            <div class="ph-eat-list">
              <button v-for="eat in eats" :key="eat.index" class="ph-eat btn-ghost" @click="act(eat.index)">
                <template v-for="(face, j) in eat.cards" :key="j">
                  <small v-if="j % 3 === 0" class="eat-tag">{{ j ? '比' : '吃' }}</small>
                  <span class="ph-mini" :class="{ red: red(face) }">{{ text(face) }}</span>
                </template>
              </button>
            </div>
          </template>
          <template v-else>
            <div v-for="(cards, s) in p.discards" :key="s" class="ph-river">
              <b>{{ name(s) }}</b><span v-if="!cards.length" class="muted">—</span>
              <span v-for="(face, i) in cards" :key="i" class="ph-mini" :class="{ red: red(face) }">{{ text(face) }}</span>
            </div>
          </template>
        </section>
      </div>
      <ResultModal v-if="store.ui.resultVisible && g.settlement" :win="p.winner === room.yourSeat" :rows="rows"
        :flag="p.winner < 0 ? '流局' : p.winner !== room.yourSeat && !g.settlement.perSeatDelta[room.yourSeat] ? '未扣分' : ''"
        :title="p.score?.pattern || '荒庄'">
        <template #summary>
          <template v-if="p.score">
            <span><b>{{ name(p.winner) }}</b> 胡牌</span>
            <span>{{ p.score.huxi }} 胡 · {{ p.score.units }} 份</span>
            <span v-if="p.score.payer >= 0">{{ name(p.score.payer) }} 点炮包三家</span>
          </template>
          <span v-else>牌墩已摸完</span>
        </template>
        <template v-if="p.score || room.status === 'SETTLING'" #detail>
          <template v-if="p.score">
            <div class="rd-line">
              <span v-if="room.redBlack">{{ p.score.reds }} 红 ×{{ p.score.multiplier }}</span>
              <span v-else>不带红黑</span>
              <span v-if="p.score.selfDraw">自摸 ×2</span>
              <span>底注 {{ room.baseStake }}</span>
            </div>
            <div class="rd-line">
              <span v-for="(group, i) in p.winning" :key="i" class="ph-meld" :title="labels[group.kind]">
                <span v-for="(face, j) in group.cards" :key="j" class="ph-mini" :class="{ red: red(face) }">{{ text(face) }}</span>
              </span>
            </div>
          </template>
          <div v-else class="rd-line">下局 {{ name(g.nextFirstBidSeat) }} 坐庄</div>
        </template>
      </ResultModal>
    </template>
  </TableShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/game'
import { gameDef } from '../registry'
import { now } from '../../game/settings'
import { sfx } from '../../game/audio'
import TableShell from '../../components/table/TableShell.vue'
import ActionBar from '../../components/table/ActionBar.vue'
import ResultModal from '../../components/table/ResultModal.vue'
import PaohuziHand from './PaohuziHand.vue'
import { faceText as text, isRed as red, type Position } from './hand'
import './paohuzi.css'

interface ActionNotice {
  key: number
  seat: number
  action: string
  cards: number[]
  mine: boolean
}

const NOTABLE_ACTIONS = new Set(['吃', '碰', '偎', '臭偎', '跑', '提', '起提', '胡'])
const QUAD_ACTIONS = new Set(['跑', '提', '起提'])

const store = useGameStore()
const { game: g, room } = store
const p = computed(() => g.paohuzi)
const labels = { CHI: '吃', PENG: '碰', KAN: '坎', WEI: '偎', PAO: '跑', TI: '提', PAIR: '将' }
const name = (seat: number) => seat === room.yourSeat ? '你' : room.seats.find(s => s.seat === seat)?.nickname.replace(/^AI·/, '') ?? ''
const layoutId = computed(() => `${g.gameId}/${room.yourSeat}`)
const selected = ref<(Position & { face: number }) | null>(null)
const chooseEat = ref(false)
const notice = ref<ActionNotice | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const isAutoStep = computed(() => !!(p.value?.autoDraw || p.value?.autoAction))
// 按钮顺序与服务端动作顺序不同，提交时保留原始下标。
const eats = computed(() => p.value?.choices.flatMap((move, index) =>
  move.action === '吃' ? [{ index, cards: move.cards }] : []) ?? [])
const showRiver = ref(false)
const seconds = computed(() => Math.max(0, Math.min(25, Math.ceil((g.deadline - now.value) / 1000))))
const discardable = computed(() => new Set(store.canPlay ? p.value?.choices.filter(m => m.action === '出牌').map(m => m.cards[0]) : []))
const discardChoice = computed(() => p.value?.choices.findIndex(m => m.action === '出牌' && m.cards[0] === selected.value?.face) ?? -1)
const currentCard = computed(() => {
  const v = p.value
  if (!v || v.source < 0) return
  if (v.face !== -1) return v.face // -2 为其他玩家不可见的暗偎
  if (v.autoDraw) return v.discards[v.source].at(-1)
})
const rows = computed(() => room.seats.map(s => ({
  seat: s.seat, nickname: s.nickname, robot: s.robot, delta: g.settlement.perSeatDelta[s.seat],
  total: s.score ?? 0, marker: s.seat === g.dealerSeat ? '庄' : ''
})))

function actionTone(action: string) {
  if (action === '吃') return 'tone-chi'
  if (action === '碰') return 'tone-peng'
  if (action === '偎' || action === '臭偎') return 'tone-wei'
  return 'tone-quad'
}
function noticeLabel(n: ActionNotice) {
  if (n.action === '偎' && !n.mine) return '暗偎'
  return n.action
}
function clearNotice() {
  if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null }
  notice.value = null
}
function showNotice(seat: number, action: string, cards: number[], step: number) {
  if (noticeTimer) clearTimeout(noticeTimer)
  notice.value = { key: step, seat, action, cards, mine: seat === room.yourSeat }
  noticeTimer = setTimeout(() => {
    notice.value = null
    noticeTimer = null
  }, 2600)
}

function onEat() {
  if (eats.value.length === 1) act(eats.value[0].index)
  else chooseEat.value = true
}
function act(i: number) {
  chooseEat.value = false
  store.paohuziAction(i)
}
function closePanels() {
  chooseEat.value = false
  showRiver.value = false
}

watch(layoutId, () => {
  selected.value = null
  clearNotice()
})
watch(p, (next, previous) => {
  chooseEat.value = false
  if (g.settlement || store.canPlay) showRiver.value = false
  if (!next) {
    clearNotice()
    return
  }
  const stepped = !previous || previous.step !== next.step
  if (stepped && next.lastSeat >= 0 && NOTABLE_ACTIONS.has(next.lastAction)) {
    const cards = next.lastCards?.length
      ? next.lastCards
      : (next.melds[next.lastSeat]?.at(-1)?.cards ?? [])
    showNotice(next.lastSeat, next.lastAction, cards, next.step)
  }
  if (!g.settlement) {
    if (!next.step) sfx.play('deal')
    else if (stepped) {
      if (QUAD_ACTIONS.has(next.lastAction)) sfx.play('phz-quad')
      else if (NOTABLE_ACTIONS.has(next.lastAction)) sfx.play('phz-meld')
      else sfx.play(store.canPlay ? 'turn' : 'click')
    }
  }
}, { immediate: true })

function key(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (!store.playPending) selected.value = null
    closePanels()
  }
  if ((e.target as HTMLElement)?.closest('button:not(.ph-tile[aria-pressed="true"])')) return
  if (e.key === 'Enter' && discardChoice.value >= 0 && !document.querySelector('.modal-mask, .tb-menu, .reconnect-mask')) {
    e.preventDefault()
    act(discardChoice.value)
  }
}
onMounted(() => window.addEventListener('keydown', key))
onBeforeUnmount(() => {
  clearNotice()
  window.removeEventListener('keydown', key)
})
</script>
