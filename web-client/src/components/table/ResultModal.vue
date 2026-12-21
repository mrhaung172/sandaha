<template>
  <div class="modal-mask result-mask">
    <div class="modal surface result-modal" :class="showTotals ? 'final' : win ? 'win' : 'lose'">
      <div v-if="showTotals" class="result-head">
        <h2 class="result-title">总分榜</h2>
        <div class="result-summary">{{ store.room.totalRounds }} 局 · 底注 {{ store.room.baseStake }}</div>
      </div>
      <div v-else class="result-head">
        <span class="result-flag">{{ store.room.roundNo }}/{{ store.room.totalRounds }} 局 · {{ flag || (win ? '胜利' : '惜败') }}</span>
        <h2 class="result-title">{{ title }}</h2>
        <div v-if="$slots.summary" class="result-summary"><slot name="summary" /></div>
      </div>
      <div v-if="!showTotals && $slots.detail" class="result-detail"><slot name="detail" /></div>
      <div class="result-rows">
        <div v-for="r in displayedRows" :key="r.seat" class="result-row" :class="{ me: r.seat === store.room.yourSeat }">
          <span v-if="showTotals" class="avatar-sm num">{{ displayedRows.findIndex(x => x.total === r.total) + 1 }}</span>
          <span v-else class="avatar-sm">{{ (r.nickname || '?').replace(/^AI·/, '').slice(0, 1) }}</span>
          <span class="rr-name">
            {{ r.nickname }}
            <em v-if="!showTotals && r.marker" class="tag tag-dealer">{{ r.marker }}</em>
            <em v-if="r.robot" class="tag tag-ai">AI</em>
          </span>
          <b v-if="showTotals" class="rr-delta num" :class="{ pos: r.total > 0, neg: r.total < 0 }">{{ r.total > 0 ? '+' : '' }}{{ r.total }}</b>
          <template v-else>
            <b class="rr-delta num" :class="{ pos: r.delta > 0, neg: r.delta < 0 }">{{ r.delta > 0 ? '+' : '' }}{{ r.delta }}</b>
            <span class="rr-total num">累计 {{ r.total > 0 ? '+' : '' }}{{ r.total }}</span>
          </template>
        </div>
      </div>
      <div class="modal-actions">
        <template v-if="betweenRounds">
          <button class="btn-ghost" @click="store.pauseAndExit()">暂离</button>
          <button class="result-next" :class="ready ? 'btn-ghost is-on' : 'btn-gold'"
            :disabled="ready || !seconds || store.wsStatus !== 'open'" @click="store.readyNextRound()">
            <template v-if="seconds">
              {{ ready ? `已准备 ${readyCount}/${online.length}` : '下一局' }}
              <span class="num" role="timer">{{ seconds }}秒</span>
            </template>
            <template v-else>正在发牌…</template>
          </button>
        </template>
        <template v-else>
          <button class="btn-ghost" @click="lastRound = !lastRound">{{ showTotals ? '末局详情' : '总分榜' }}</button>
          <button class="btn-gold" @click="store.backToLobby()">返回大厅</button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { now } from '../../game/settings'
import { ws } from '../../api/ws'
import { useGameStore } from '../../stores/game'

export interface ResultRow {
  seat: number
  nickname: string
  delta: number
  total: number
  marker?: string
  robot?: boolean
}

const props = defineProps<{ win: boolean; flag?: string; title: string; rows: ResultRow[] }>()
const store = useGameStore()
const betweenRounds = computed(() => store.room.status === 'SETTLING')
const online = computed(() => store.room.seats.filter(s => !s.robot && s.online))
const readyCount = computed(() => online.value.filter(s => s.ready).length)
const ready = computed(() => store.mySeatInfo?.ready)
const seconds = computed(() => Math.min(8, Math.max(0, Math.ceil((store.game.deadline - ws.serverOffset - now.value) / 1000))))
const lastRound = ref(false)
const showTotals = computed(() => !betweenRounds.value && !lastRound.value)
const displayedRows = computed(() => showTotals.value ? [...props.rows].sort((a, b) => b.total - a.total) : props.rows)
</script>
