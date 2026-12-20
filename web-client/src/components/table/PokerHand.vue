<template>
  <div
    ref="rootRef"
    class="hand"
    :class="{ multi: layout.rows > 1, interactive: clickable }"
    :style="{ '--hide': String(HIDE), '--lift': layout.rows > 1 ? '-10px' : '-18px' }"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @pointerleave="onLeave"
  >
    <div v-for="(row, ri) in layout.chunks" :key="ri" class="hand-row">
      <PlayingCard
        v-for="(id, i) in row"
        :key="id"
        :data-cid="id"
        :card-id="id"
        :width="layout.cw"
        :selected="selectedSet.has(id)"
        :clickable="clickable && !isDisabled(id)"
        :disabled="isDisabled(id)"
        :style="{ marginLeft: i === 0 ? '0px' : layout.gap + 'px', zIndex: i + 1 }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import PlayingCard from '../PlayingCard.vue'

const props = withDefaults(
  defineProps<{
    ids: number[]
    selected: number[]
    clickable?: boolean
    disabledIds?: number[] | null
  }>(),
  { clickable: false, disabledIds: null }
)
const emit = defineEmits<{ (e: 'toggle', id: number): void }>()

/** 相邻牌被覆盖的比例：牌面中心标识始终在可见区域内 */
const HIDE = 0.22
const rootRef = ref<HTMLElement | null>(null)
const availW = ref(window.innerWidth - 24)
const winH = ref(window.innerHeight)
const winW = ref(window.innerWidth)

const selectedSet = computed(() => new Set(props.selected))
const disabledSet = computed(() => (props.disabledIds ? new Set(props.disabledIds) : null))
function isDisabled(id: number) {
  return !!disabledSet.value?.has(id)
}

const layout = computed(() => {
  const ids = props.ids
  const n = Math.max(1, ids.length)
  const h = winH.value
  const phoneLandscape = h <= 500 && winW.value > h
  const portrait = winW.value <= 640 && !phoneLandscape
  const reveal = 1 - HIDE
  const fitFor = (perRow: number) => Math.floor(availW.value / (perRow * reveal + HIDE))
  const targetMin = portrait ? (h >= 780 ? 50 : 40) : 36
  const maxRows = portrait ? (h >= 780 ? 4 : 3) : phoneLandscape ? 1 : 2
  let rows = 1
  let perRow = n
  for (let r = 1; r <= maxRows; r++) {
    rows = r
    perRow = Math.ceil(n / r)
    if (fitFor(perRow) >= targetMin) break
  }
  const widthCap = portrait ? 64 : winW.value >= 1600 ? 88 : winW.value >= 1200 ? 80 : 72
  const heightCap = phoneLandscape
    ? Math.floor((h * 0.22) / 1.38)
    : Math.max(46, Math.floor((h * (rows > 1 ? 0.1 : 0.13)) / 1.38))
  const cw = Math.max(26, Math.min(widthCap, heightCap, fitFor(perRow)))
  const step = Math.floor(cw * reveal)
  const chunks: number[][] = []
  for (let i = 0; i < ids.length; i += perRow) chunks.push(ids.slice(i, i + perRow))
  return { cw, gap: step - cw, rows, chunks }
})

// ---------- 点选 + 滑动多选 ----------
let dragMode: 'add' | 'remove' | null = null
const touched = new Set<number>()

function idAt(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest('[data-cid]') as HTMLElement | null
  if (!el || !rootRef.value?.contains(el)) return null
  const v = Number(el.dataset.cid)
  return Number.isFinite(v) ? v : null
}
function canToggle(id: number) {
  return props.clickable && !isDisabled(id)
}
function onDown(e: PointerEvent) {
  if (!props.clickable) return
  const id = idAt(e.clientX, e.clientY)
  if (id === null || !canToggle(id)) return
  dragMode = selectedSet.value.has(id) ? 'remove' : 'add'
  touched.clear()
  touched.add(id)
  emit('toggle', id)
  // 触屏默认会把指针捕获到起始元素，释放后才能在滑动中命中其他牌
  ;(e.target as Element).releasePointerCapture?.(e.pointerId)
}
function onMove(e: PointerEvent) {
  if (!dragMode) return
  const id = idAt(e.clientX, e.clientY)
  if (id === null || touched.has(id) || !canToggle(id)) return
  touched.add(id)
  const isSel = selectedSet.value.has(id)
  if ((dragMode === 'add' && !isSel) || (dragMode === 'remove' && isSel)) emit('toggle', id)
}
function onUp() {
  dragMode = null
  touched.clear()
}
function onLeave(e: PointerEvent) {
  if (e.pointerType === 'mouse') onUp()
}

let ro: ResizeObserver | null = null
function onResize() {
  winH.value = window.innerHeight
  winW.value = window.innerWidth
}
onMounted(() => {
  window.addEventListener('resize', onResize)
  window.addEventListener('pointerup', onUp)
  const parent = rootRef.value?.parentElement
  if (parent) {
    ro = new ResizeObserver(([entry]) => {
      availW.value = Math.max(200, Math.min(entry.contentRect.width - 8, 1480))
    })
    ro.observe(parent)
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  window.removeEventListener('pointerup', onUp)
  ro?.disconnect()
})
</script>
