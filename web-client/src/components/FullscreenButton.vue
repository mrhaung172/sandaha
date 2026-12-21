<template>
  <button
    v-if="visible"
    class="btn-ghost fs-btn"
    :class="{ 'is-on': isFullscreen }"
    @click="onClick"
  >
    {{ isFullscreen ? '退出全屏' : '横屏全屏' }}
  </button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { enterLandscapeFullscreen, exitLandscapeFullscreen, isFullscreen } from '../game/fullscreen'
import { useGameStore } from '../stores/game'

const store = useGameStore()
const winW = ref(window.innerWidth)
const coarse = ref(window.matchMedia('(pointer: coarse)').matches)

const visible = computed(() => coarse.value || winW.value <= 950)

function onResize() {
  winW.value = window.innerWidth
  coarse.value = window.matchMedia('(pointer: coarse)').matches
}

async function onClick() {
  if (isFullscreen.value) {
    await exitLandscapeFullscreen()
    return
  }
  const ok = await enterLandscapeFullscreen()
  if (!ok) {
    // 大厅允许手动请求横屏，牌桌会自行适配方向。
    store.toast('当前浏览器不支持自动横屏，请关闭系统竖屏锁定后旋转手机', 'info', 3200)
  }
}

onMounted(() => window.addEventListener('resize', onResize))
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
</script>
