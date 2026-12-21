<template>
  <component :is="table" />
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, type Component } from 'vue'
import { exitLandscapeFullscreen, isFullscreen, lockLandscape, phone } from '../game/fullscreen'
import { useGameStore } from '../stores/game'
import type { GameId } from '../games/registry'
import SandahaTable from '../games/sandaha/SandahaTable.vue'
import PaohuziTable from '../games/paohuzi/PaohuziTable.vue'

/** 玩法 → 牌桌模块。新玩法实现后在此登记即可，外壳（顶栏/座位/操作条/菜单/结算）自动复用 */
const TABLES: Partial<Record<GameId, Component>> = {
  sandaha: SandahaTable,
  paohuzi: PaohuziTable
}

const store = useGameStore()
const table = computed(() => TABLES[store.room.gameType as GameId] || SandahaTable)

const wasFullscreen = isFullscreen.value
const onPhone = phone.value
onMounted(() => {
  if (onPhone) void lockLandscape()
})
onBeforeUnmount(() => {
  if (onPhone) void exitLandscapeFullscreen(!wasFullscreen)
})
</script>
