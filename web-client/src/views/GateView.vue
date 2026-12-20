<template>
  <div class="page auth-page">
    <div class="auth-wrap">
      <div class="auth-brand">
        <h1 class="brand-mark">{{ PLATFORM.name }}</h1>
        <p class="muted">{{ gameNames }}</p>
      </div>
      <form class="auth-card surface" @submit.prevent="onSubmit">
        <h2>访问验证</h2>
        <label class="auth-label" for="gate-password">访问密码</label>
        <input
          id="gate-password"
          v-model="password"
          class="field"
          type="password"
          inputmode="numeric"
          maxlength="64"
          autocomplete="off"
          placeholder="请输入访问密码"
          autofocus
          @focus="sfx.unlock()"
        />
        <button
          type="button"
          class="human-btn"
          :class="{ verified: humanVerified }"
          @pointerdown="onHumanDown"
          @pointerup="onHumanUp"
          @pointercancel="onHumanUp"
        >
          <span class="human-check">{{ humanVerified ? '✓' : '' }}</span>
          <span>{{ humanVerified ? '已确认真人' : '点击确认真人' }}</span>
        </button>
        <p v-if="errorText" class="auth-error">{{ errorText }}</p>
        <button class="btn-gold btn-lg btn-block" type="submit" :disabled="store.gateBusy">
          {{ store.gateBusy ? '验证中…' : '验证并进入' }}
        </button>
      </form>
    </div>
    <footer class="page-foot">{{ PLATFORM.footer }}</footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGameStore } from '../stores/game'
import { sfx } from '../game/audio'
import { GAMES, PLATFORM } from '../games/registry'

const store = useGameStore()
const gameNames = GAMES.map((g) => g.name).join(' · ')
const password = ref('')
const humanVerified = ref(false)
const pressStart = ref(0)
const pressMs = ref(0)
const localError = ref('')

const errorText = computed(() => localError.value || store.gateError)

watch(
  () => store.gateChallenge?.id,
  () => {
    humanVerified.value = false
    pressStart.value = 0
    pressMs.value = 0
  }
)
watch(password, () => {
  if (localError.value) localError.value = ''
})

function onHumanDown(e: PointerEvent) {
  if (humanVerified.value || !e.isTrusted) return
  sfx.unlock()
  pressStart.value = performance.now()
}

function onHumanUp(e: PointerEvent) {
  if (humanVerified.value || !pressStart.value || !e.isTrusted) return
  pressMs.value = Math.max(0, performance.now() - pressStart.value)
  pressStart.value = 0
  humanVerified.value = true
  localError.value = ''
  sfx.play('click')
}

async function onSubmit() {
  if (store.gateBusy) return
  if (!humanVerified.value) {
    localError.value = '请先点击“确认真人”'
    return
  }
  if (!password.value) {
    localError.value = '请输入访问密码'
    return
  }
  localError.value = ''
  const issuedAt = store.gateChallenge?.issuedAt || Date.now()
  const ok = await store.verifyGate(password.value, {
    clicked: humanVerified.value,
    pressMs: pressMs.value,
    elapsedMs: Math.max(0, Date.now() - issuedAt)
  })
  if (ok) sfx.play('click')
}
</script>
