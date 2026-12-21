<template>
  <div :class="{ 'table-viewport': atTable, 'table-rotated': atTable && rotateTable }">
    <div v-if="!store.gateChecked" class="auth-checking">正在检查访问权限…</div>
    <GateView v-else-if="!store.gatePassed" />
    <div v-else-if="!store.authChecked" class="auth-checking">正在检查登录状态…</div>
    <LoginView v-else-if="!store.loggedIn" />
    <LobbyView v-else-if="store.view === 'lobby'" />
    <RoomView v-else-if="store.view === 'room'" />
    <TableView v-else />
    <transition name="toast">
      <div v-if="store.ui.toast" :key="store.ui.toastId" class="toast" :class="'toast-' + store.ui.toastKind">
        {{ store.ui.toast }}
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { rotateTable } from './game/fullscreen'
import { useGameStore } from './stores/game'
import GateView from './views/GateView.vue'
import LoginView from './views/LoginView.vue'
import LobbyView from './views/LobbyView.vue'
import RoomView from './views/RoomView.vue'
import TableView from './views/TableView.vue'
import { applyMock, mockScene } from './dev/mock'

const store = useGameStore()
const atTable = computed(() => store.loggedIn && store.view === 'table')
onMounted(() => {
  const scene = mockScene()
  if (scene) applyMock(scene)
  else store.init()
})
</script>
