<template>
  <component :is="table" />
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue'
import { useGameStore } from '../stores/game'
import type { GameId } from '../games/registry'
import SandahaTable from '../games/sandaha/SandahaTable.vue'

/** 玩法 → 牌桌模块。新玩法实现后在此登记即可，外壳（顶栏/座位/操作条/菜单/结算）自动复用 */
const TABLES: Partial<Record<GameId, Component>> = {
  sandaha: SandahaTable
}

const store = useGameStore()
const table = computed(() => TABLES[store.room.gameType as GameId] || SandahaTable)
</script>
