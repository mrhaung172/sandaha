<template>
  <div class="action-bar" :class="{ mine: !!$slots.default, urgent }">
    <div v-if="status || timerSec !== null" class="ab-status">
      <span v-if="timerSec !== null" class="ab-timer num" :class="{ urgent }">{{ timerSec }}s</span>
      <span v-if="status" class="ab-text">{{ status }}</span>
    </div>
    <div v-if="$slots.default" class="ab-buttons"><slot /></div>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    /** 状态 / 规则提示文字 */
    status?: string
    /** 自己操作时的倒计时秒数；null 不显示 */
    timerSec?: number | null
    urgent?: boolean
  }>(),
  { status: '', timerSec: null, urgent: false }
)
</script>
