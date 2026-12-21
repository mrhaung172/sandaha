<template>
  <div ref="root" class="ph-hand" role="group" aria-label="我的手牌"
    :class="{ choosing: discardable.size, dragging: drag, tall: columns.some(c => c.length === 4) }"
    :style="{ '--columns': columns.length }"
    @touchmove.prevent
    @pointermove="onMove" @pointerup="onUp" @pointercancel="cancel" @lostpointercapture="cancel">
    <div v-for="(group, col) in columns" :key="col" class="ph-stack" role="group"
      :aria-label="`第 ${col + 1} 列`"
      :class="{
        receiving: drop && 'col' in drop && drop.col === col,
        before: drop && 'gap' in drop && drop.gap === col,
        after: drop && 'gap' in drop && drop.gap === columns.length && col === columns.length - 1
      }">
      <button v-for="(face, row) in group" :key="row" type="button" class="ph-tile"
        :class="{
          red: isRed(face), locked: !discardable.has(face),
          chosen: selected?.col === col && selected.row === row,
          moving: drag?.col === col && drag.row === row,
          swapping: over?.col === col && over.row === row && swap,
          'insert-above': over?.col === col && over.row === row && !swap,
          'insert-below': over?.col === col && over.row === group.length && row === group.length - 1
        }"
        :aria-label="faceText(face) + (discardable.has(face) ? '，可出' : '，可理牌')"
        :aria-pressed="selected?.col === col && selected.row === row"
        aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
        title="拖到另一列合并，拖到空隙另起一列 · Shift + 方向键移动"
        @pointerdown="onDown($event, col, row)"
        @click="!$event.detail && pick(col, row)"
        @keydown.shift="onKey($event, col, row)"
      >{{ faceText(face) }}</button>
    </div>
    <span v-if="drag" class="ph-tile ph-ghost" aria-hidden="true" :class="{ red: isRed(drag.face) }"
      :style="{ left: drag.x + 'px', top: drag.y + 'px' }">{{ faceText(drag.face) }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { dealColumns, faceText, isRed, moveCard, syncColumns, type Position } from './hand'
import { sfx } from '../../game/audio'
import { rotateTable } from '../../game/fullscreen'

const props = defineProps<{
  layoutId: string
  hand: number[]
  discardable: Set<number>
  finished: boolean
}>()
const selected = defineModel<(Position & { face: number }) | null>({ required: true })
const root = ref<HTMLElement>()
const storageKey = 'sd_phz_hand'
const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
const columns = ref<number[][]>(saved?.id === props.layoutId
  ? syncColumns(saved.columns, props.hand)
  : dealColumns(props.hand))

watch([columns, () => props.finished], () => {
  if (props.finished) sessionStorage.removeItem(storageKey)
  else sessionStorage.setItem(storageKey, JSON.stringify({ id: props.layoutId, columns: columns.value }))
}, { immediate: true })

// 每次有人操作都会收到快照。牌没变时连正在进行的拖动也保留。
watch(() => props.hand.join(','), () => {
  cancel()
  columns.value = syncColumns(columns.value, props.hand, selected.value ?? undefined)
  selected.value = null
})

type Target = Position | { gap: number }
let down: (Position & { x: number, y: number, pointer: number }) | null = null
const drag = ref<(Position & { face: number, x: number, y: number }) | null>(null)
const drop = ref<Target | null>(null)
const over = computed(() => drop.value && 'col' in drop.value ? drop.value : null)
const swap = computed(() => over.value && over.value.col !== drag.value?.col && columns.value[over.value.col].length === 4)

function pick(col: number, row: number) {
  const face = columns.value[col][row]
  if (!props.discardable.has(face)) return
  const same = selected.value?.col === col && selected.value.row === row
  selected.value = same ? null : { col, row, face }
  sfx.play(same ? 'deselect' : 'select')
}

function onDown(e: PointerEvent, col: number, row: number) {
  if (!e.isPrimary || e.button !== 0 || props.finished) return
  down = { col, row, x: e.clientX, y: e.clientY, pointer: e.pointerId }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function targetAt(x: number, y: number, from: Position): Target | null {
  const stacks = [...root.value!.querySelectorAll<HTMLElement>('.ph-stack')]
  let end: number | null = null
  for (const [col, stack] of stacks.entries()) {
    const { offsetTop: top, offsetLeft: left, offsetWidth: width, offsetHeight: height } = stack
    if (y < top - 6 || y > top + height + 6) continue
    const edge = Math.min(7, width * 0.15)
    if (x < left + edge) return { gap: col }
    end = col + 1
    if (x > left + width - edge) continue
    const cards = [...stack.querySelectorAll('button')]
    const swap = col !== from.col && cards.length === 4
    const row = cards.findIndex(el => y < top + el.offsetTop + el.offsetHeight * (swap ? 1 : .5))
    return { col, row: row < 0 ? cards.length - Number(swap) : row }
  }
  return end === null ? null : { gap: end }
}

function onMove(e: PointerEvent) {
  if (!down || e.pointerId !== down.pointer) return
  if (!drag.value && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7) return
  selected.value = null
  const { col, row } = down
  // 把物理触点映射回手牌区，浮牌和落点共用同一套坐标。
  const rect = root.value!.getBoundingClientRect()
  const x = rotateTable.value ? e.clientY - rect.top : e.clientX - rect.left
  const y = rotateTable.value ? rect.right - e.clientX : e.clientY - rect.top
  drag.value = { col, row, face: columns.value[col][row], x, y }
  drop.value = targetAt(x, y, down)
}

function onUp(e: PointerEvent) {
  if (!down || e.pointerId !== down.pointer) return
  // 触摸拖动后浏览器可能不再合成 click，轻点直接在抬手时选牌。click 留给键盘和读屏操作。
  onMove(e)
  if (!drag.value) pick(down.col, down.row)
  else if (drop.value) columns.value = moveCard(columns.value, down, drop.value)
  cancel()
}

function cancel() {
  down = null
  drag.value = null
  drop.value = null
}

watch(rotateTable, cancel)

async function onKey(e: KeyboardEvent, col: number, row: number) {
  if (props.finished || !e.key.startsWith('Arrow')) return
  e.preventDefault()
  const group = columns.value[col]
  const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
  const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown'
  let dest = vertical ? col : col + step
  const target = columns.value[dest]
  let index = vertical ? row + step : Math.min(target?.length ?? 0, 3)
  let to: Target
  if (!target || (vertical && (index < 0 || index >= group.length))) {
    if (group.length === 1) return
    dest = col + Number(step > 0)
    index = 0
    to = { gap: dest }
  } else {
    to = { col: dest, row: index + Number(vertical && step > 0) }
    if (group.length === 1 && dest > col && target.length < 4) dest--
  }
  selected.value = null
  columns.value = moveCard(columns.value, { col, row }, to)
  await nextTick()
  root.value?.querySelectorAll('.ph-stack')[dest]?.querySelectorAll('button')[index]?.focus()
}
</script>
