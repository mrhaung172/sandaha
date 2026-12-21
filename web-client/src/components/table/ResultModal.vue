<template>
  <div class="modal-mask result-mask">
    <div class="modal surface result-modal" :class="win ? 'win' : 'lose'">
      <div class="result-head">
        <span class="result-flag">{{ flag || (win ? '胜利' : '惜败') }}</span>
        <h2 class="result-title">{{ title }}</h2>
        <div v-if="$slots.summary" class="result-summary"><slot name="summary" /></div>
      </div>
      <div v-if="$slots.detail" class="result-detail"><slot name="detail" /></div>
      <div class="result-rows">
        <div v-for="r in rows" :key="r.seat" class="result-row" :class="{ me: r.seat === store.room.yourSeat }">
          <span class="avatar-sm">{{ (r.nickname || '?').replace(/^AI·/, '').slice(0, 1) }}</span>
          <span class="rr-name">
            {{ r.nickname }}
            <em v-if="r.marker" class="tag tag-dealer">{{ r.marker }}</em>
            <em v-if="r.robot" class="tag tag-ai">AI</em>
          </span>
          <b class="rr-delta num" :class="r.delta >= 0 ? 'pos' : 'neg'">{{ r.delta >= 0 ? '+' : '' }}{{ r.delta }}</b>
          <span class="rr-total num">累计 {{ r.total > 0 ? '+' : '' }}{{ r.total }}</span>
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" @click="store.backToLobby()">退出房间</button>
        <button v-if="store.isRoomOwner" class="btn-gold" @click="store.startAgain()">再来一局</button>
        <span v-else class="muted wait-owner">等待房主开始下一局…</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useGameStore } from '../../stores/game'

export interface ResultRow {
  seat: number
  nickname: string
  delta: number
  total: number
  marker?: string
  robot?: boolean
}

defineProps<{ win: boolean; flag?: string; title: string; rows: ResultRow[] }>()
const store = useGameStore()
</script>
