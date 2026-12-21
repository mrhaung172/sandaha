<template>
  <div
    class="pcard"
    :class="[faceDown ? 'pback' : [colorClass, suitClass], { selected, clickable, disabled }]"
    :style="rootStyle"
    :aria-label="title"
    @click="handleClick"
  >
    <template v-if="!faceDown && meta">
      <div class="pc-frame" aria-hidden="true"></div>
      <template v-if="meta.suit === 'JOKER'">
        <div class="pc-corner tl" aria-hidden="true">
          <span class="cr-rank joker-tag">{{ meta.rank === 21 ? '大' : '小' }}</span>
          <span class="cr-suit">★</span>
        </div>
        <div class="pc-center joker-center">
          <svg class="joker-svg" viewBox="0 0 100 100" aria-hidden="true">
            <path d="M18 70 L12 30 L34 49 L50 18 L66 49 L88 30 L82 70 Z" fill="currentColor" />
            <rect x="18" y="72" width="64" height="10" rx="4" fill="currentColor" />
            <circle cx="12" cy="27" r="5.5" fill="currentColor" />
            <circle cx="50" cy="15" r="5.5" fill="currentColor" />
            <circle cx="88" cy="27" r="5.5" fill="currentColor" />
            <path d="M50 34 l4.2 8.6 9.5 1.4 -6.9 6.7 1.6 9.4 -8.4 -4.4 -8.4 4.4 1.6 -9.4 -6.9 -6.7 9.5 -1.4z" class="joker-star" />
          </svg>
        </div>
        <div class="pc-corner br" aria-hidden="true">
          <span class="cr-rank joker-tag">{{ meta.rank === 21 ? '大' : '小' }}</span>
          <span class="cr-suit">★</span>
        </div>
      </template>
      <template v-else>
        <div class="pc-corner tl" aria-hidden="true">
          <span class="cr-rank" :class="{ wide: meta.label.length > 1 }">{{ meta.label }}</span>
          <span class="cr-suit">{{ meta.suitSymbol }}</span>
        </div>
        <div class="pc-center face-center">
          <span class="center-rank" :class="{ wide: meta.label.length > 1 }">{{ meta.label }}</span>
          <span class="center-suit">{{ meta.suitSymbol }}</span>
        </div>
        <div class="pc-corner br" aria-hidden="true">
          <span class="cr-rank" :class="{ wide: meta.label.length > 1 }">{{ meta.label }}</span>
          <span class="cr-suit">{{ meta.suitSymbol }}</span>
        </div>
      </template>
    </template>
    <template v-else-if="faceDown">
      <div class="pback-pattern"></div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { CARD_BY_ID } from '../data/cards'

const props = withDefaults(
  defineProps<{
    cardId?: number | null
    width?: number
    selected?: boolean
    faceDown?: boolean
    clickable?: boolean
    disabled?: boolean
  }>(),
  { width: 64, selected: false, faceDown: false, clickable: false, disabled: false }
)

const emit = defineEmits<{ (e: 'click'): void }>()

const meta = computed(() => (props.cardId == null ? null : CARD_BY_ID[props.cardId] || null))
const title = computed(() => {
  if (props.faceDown || !meta.value) return ''
  if (meta.value.suit === 'JOKER') return meta.value.rank === 21 ? '大王' : '小王'
  return `${meta.value.suitSymbol}${meta.value.label}`
})
const rootStyle = computed(() => ({
  '--cw': props.width + 'px',
  width: props.width + 'px',
  height: Math.round(props.width * 1.38) + 'px'
}))
const colorClass = computed(() => {
  const m = meta.value
  if (!m) return ''
  if (m.suit === 'JOKER') return m.rank === 21 ? 'red' : 'dark'
  return m.color === '#c8102e' ? 'red' : 'dark'
})
const suitClass = computed(() => (meta.value ? 'suit-' + meta.value.suit.toLowerCase() : ''))
function handleClick() {
  if (props.clickable && !props.disabled) emit('click')
}
</script>
