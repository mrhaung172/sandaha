<template>
  <TableShell
    v-if="p" class="phz" :game="gameDef('paohuzi')" :meta="`第${room.roundNo}局 · 底${room.baseStake}`"
    :active-seat="g.turnSeat" :marker-seat="g.dealerSeat" :hand-counts="g.handCounts" :trustee="g.trustee"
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
    <template #stage="{ sideOf }">
      <div class="ph-heart">
        <div class="ph-stock" :aria-label="`牌墩剩 ${p.remaining} 张`">
          <b class="num">{{ p.remaining }}</b><small>牌墩</small>
        </div>
        <div class="ph-current" :key="p.step" aria-live="polite">
          <span v-if="centerCard != null" class="ph-tile" :class="{ red: red(centerCard) }">{{ text(centerCard) }}</span>
          <strong v-else>{{ p.lastAction || '庄' }}</strong>
          <small>{{ centerLabel }}</small>
        </div>
      </div>
      <div v-for="(row, seat) in p.melds" :key="seat" class="ph-groups" :class="'ph-' + sideOf(seat)">
        <span v-for="(group, i) in row" :key="i" class="ph-meld" :title="labels[group.kind]">
          <span v-for="(face, j) in group.cards" :key="j" class="ph-mini" :class="{ red: red(face), hidden: face < 0 }">{{ text(face) }}</span>
        </span>
      </div>
    </template>
    <template #action>
      <ActionBar v-if="store.canPlay" :timer-sec="seconds" :urgent="seconds <= 5">
        <button v-if="eats.length" class="btn-gold" @click="onEat">吃</button>
        <template v-for="(move, i) in p.choices" :key="i">
          <button v-if="move.action !== '出牌' && move.action !== '吃'" :class="move.action === '过' ? 'btn-ghost' : 'btn-gold'" @click="act(i)">
            {{ move.action }}<template v-if="move.action === '起提'"> {{ text(move.cards[0]) }}</template>
          </button>
        </template>
        <button v-if="discardable.size" class="btn-gold ph-play" :disabled="discardChoice < 0" @click="act(discardChoice)">
          {{ selected && discardChoice >= 0 ? `出 ${text(selected.face)}` : '出牌' }}
        </button>
      </ActionBar>
      <ActionBar v-else-if="g.turnSeat === room.yourSeat" status="托管中">
        <button class="btn-gold btn-sm" @click="store.toggleTrustee()">取消托管</button>
      </ActionBar>
      <ActionBar v-else-if="g.turnSeat >= 0" :status="`等待 ${name(g.turnSeat)}`" />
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
        <template #detail>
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

const store = useGameStore()
const { game: g, room } = store
const p = computed(() => g.paohuzi)
const labels = { CHI: '吃', PENG: '碰', KAN: '坎', WEI: '偎', PAO: '跑', TI: '提', PAIR: '将' }
const name = (seat: number) => seat === room.yourSeat ? '你' : room.seats.find(s => s.seat === seat)?.nickname.replace(/^AI·/, '') ?? ''
const layoutId = computed(() => `${g.gameId}/${room.yourSeat}`)
const selected = ref<(Position & { face: number }) | null>(null)
const chooseEat = ref(false)
// 按钮顺序与服务端动作顺序不同，提交时保留原始下标。
const eats = computed(() => p.value?.choices.flatMap((move, index) =>
  move.action === '吃' ? [{ index, cards: move.cards }] : []) ?? [])
const showRiver = ref(false)
const seconds = computed(() => Math.max(0, Math.min(25, Math.ceil((g.deadline - now.value) / 1000))))
const discardable = computed(() => new Set(store.canPlay ? p.value?.choices.filter(m => m.action === '出牌').map(m => m.cards[0]) : []))
const discardChoice = computed(() => p.value?.choices.findIndex(m => m.action === '出牌' && m.cards[0] === selected.value?.face) ?? -1)
const centerCard = computed(() => {
  const v = p.value
  if (!v) return
  if (v.face === -2) return
  if (v.face >= 0) return v.face
  if (['出牌', '摸牌', '过'].includes(v.lastAction)) return v.discards[v.source]?.at(-1)
})
const centerLabel = computed(() => {
  const v = p.value
  if (!v) return ''
  if (centerCard.value != null) return name(v.source) + (v.drawn ? ' 翻牌' : ' 打出')
  return v.lastSeat < 0 ? name(g.dealerSeat) + ' 首出' : name(v.lastSeat)
})
const rows = computed(() => room.seats.map(s => ({
  seat: s.seat, nickname: s.nickname, robot: s.robot, delta: g.settlement.perSeatDelta[s.seat],
  total: s.score ?? 0, marker: s.seat === g.dealerSeat ? '庄' : ''
})))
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
watch(layoutId, () => { selected.value = null })
watch(p, (next, previous) => {
  chooseEat.value = false
  if (g.settlement || store.canPlay) showRiver.value = false
  if (next && !g.settlement) {
    if (!next.step) sfx.play('deal')
    else if (previous?.step !== next.step) sfx.play(store.canPlay ? 'turn' : 'click')
  }
})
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
onBeforeUnmount(() => window.removeEventListener('keydown', key))
</script>
