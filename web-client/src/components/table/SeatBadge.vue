<template>
  <div class="seat" :class="['seat-' + side, { active, compact, offline: offline }]">
    <div class="seat-avatar">
      <span class="seat-initial">{{ initial }}</span>
      <svg v-if="active && ratio >= 0" class="seat-ring" viewBox="0 0 48 48" aria-hidden="true">
        <circle class="ring-bg" cx="24" cy="24" r="22" />
        <circle
          class="ring-fg"
          :class="{ urgent }"
          cx="24" cy="24" r="22"
          :stroke-dasharray="CIRC"
          :stroke-dashoffset="CIRC * (1 - ratio)"
        />
      </svg>
      <span v-if="marker" class="seat-marker">{{ marker }}</span>
    </div>
    <div class="seat-info">
      <div class="seat-name">
        <span class="nm">{{ displayName }}</span>
        <em v-if="info.robot" class="tag tag-ai">AI</em>
        <em v-if="trustee" class="tag tag-trustee">托管</em>
        <em v-if="offline" class="tag tag-offline">离线</em>
      </div>
      <div class="seat-sub">
        <span v-if="handCount > 0" class="seat-count num">{{ handCount }}张</span>
        <span class="seat-score num" :class="{ pos: score > 0, neg: score < 0 }">{{ fmt(score) }}</span>
      </div>
    </div>
    <div v-if="$slots.bubble" class="seat-bubble"><slot name="bubble" /></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { SeatInfo } from '../../stores/game'
import type { SeatSide } from '../../games/registry'

const props = withDefaults(
  defineProps<{
    info: SeatInfo
    side: SeatSide
    active?: boolean
    /** 倒计时剩余比例 0~1；<0 表示不显示 */
    ratio?: number
    urgent?: boolean
    marker?: string
    handCount?: number
    trustee?: boolean
    compact?: boolean
  }>(),
  { active: false, ratio: -1, urgent: false, marker: '', handCount: 0, trustee: false, compact: false }
)

const CIRC = 2 * Math.PI * 22
const displayName = computed(() => (props.info.nickname || '').replace(/^AI·/, ''))
const initial = computed(() => displayName.value.slice(0, 1) || '?')
const score = computed(() => props.info.score ?? 0)
const offline = computed(() => !props.info.robot && props.info.online === false)
function fmt(v: number) {
  return v > 0 ? `+${v}` : String(v)
}
</script>
