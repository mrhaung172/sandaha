<template>
  <div :class="{ 'table-viewport': atTable, 'table-rotated': atTable && rotateTable }">
    <main v-if="showWeChatGuide" class="page wechat-guide">
      <svg class="wechat-arrow" viewBox="0 0 80 80" fill="none" stroke="currentColor"
           stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6 72Q65 69 69 7M51 23L69 7L78 29" />
      </svg>
      <div class="auth-brand">
        <h1 class="brand-mark">{{ PLATFORM.name }}</h1>
      </div>
      <h2>请用默认浏览器打开</h2>
      <p>点右上角 <span role="img" aria-label="更多">•••</span>，选择「在浏览器打开」</p>
      <button type="button" class="btn-ghost" @click="start">继续在微信中访问</button>
    </main>
    <div v-else-if="!store.gateChecked" class="auth-checking">正在检查访问权限…</div>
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
import { computed, onMounted, ref } from 'vue'
import { rotateTable } from './game/fullscreen'
import { PLATFORM } from './games/registry'
import { useGameStore } from './stores/game'
import GateView from './views/GateView.vue'
import LoginView from './views/LoginView.vue'
import LobbyView from './views/LobbyView.vue'
import RoomView from './views/RoomView.vue'
import TableView from './views/TableView.vue'
import { applyMock, mockScene } from './dev/mock'

const store = useGameStore()
const atTable = computed(() => store.loggedIn && store.view === 'table')
const showWeChatGuide = ref(/MicroMessenger|WeChatWin|MacWeChat/i.test(navigator.userAgent))

function start() {
  showWeChatGuide.value = false
  const scene = mockScene()
  if (scene) applyMock(scene)
  else store.init()
}

onMounted(() => {
  if (!showWeChatGuide.value) start()
})
</script>
