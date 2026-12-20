<template>
  <div class="lobby login-view gate-view">
    <div class="lobby-bg"></div>
    <div class="lobby-glow"></div>
    <div class="float-cards" aria-hidden="true">
      <span
        v-for="(c, i) in floaters"
        :key="i"
        class="float-card"
        :class="c.red ? 'red' : 'dark'"
        :style="c.style"
      >
        <b>{{ c.symbol }}</b><i>{{ c.label }}</i>
      </span>
    </div>

    <div class="lobby-inner login-inner">
      <div class="brand">
        <div class="brand-badge">HUNAN · SANDAHA</div>
        <h1 class="brand-title">三打哈</h1>
        <p class="brand-sub">湖湘夜色 · 鎏金牌桌</p>
      </div>

      <form class="lobby-card login-card gate-card" @submit.prevent="onSubmit">
        <div class="card-head">
          <div>
            <div class="card-title">访问验证</div>
            <div class="card-subtitle">请输入访问密码，并点击确认你是真人</div>
          </div>
        </div>

        <label class="field-label" for="gate-password">访问密码</label>
        <div class="input-wrap">
          <span class="input-icon">✦</span>
          <input
            id="gate-password"
            v-model="password"
            type="password"
            inputmode="numeric"
            maxlength="64"
            autocomplete="off"
            placeholder="请输入访问密码"
            autofocus
            @focus="sfx.unlock()"
          />
        </div>

        <div class="gate-human-wrap">
          <button
            type="button"
            class="gate-human-btn"
            :class="{ verified: humanVerified }"
            @pointerdown="onHumanDown"
            @pointerup="onHumanUp"
            @pointercancel="onHumanUp"
          >            <span class="gate-check">{{ humanVerified ? '✓' : '' }}</span>
            <span class="gate-human-label">{{ humanVerified ? '已确认真人' : '点击确认真人' }}</span>
          </button>
        </div>

        <p v-if="errorText" class="login-error">{{ errorText }}</p>

        <button class="btn-gold login-submit" type="submit" :disabled="store.gateBusy">
          {{ store.gateBusy ? '验证中…' : '验证并进入' }}
        </button>
      </form>
    </div>

    <footer class="lobby-foot">SANDAHA · 休闲娱乐 · 房间积分仅为虚拟数值</footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGameStore } from '../stores/game'
import { sfx } from '../game/audio'

const store = useGameStore()
const password = ref('')
const humanVerified = ref(false)
const pressStart = ref(0)
const pressMs = ref(0)
const localError = ref('')

const floaters = [
  { symbol: '♠', label: 'A', red: false, style: { left: '6%', top: '16%', animationDelay: '0s', animationDuration: '8s' } },
  { symbol: '♥', label: 'K', red: true, style: { left: '15%', top: '68%', animationDelay: '1.2s', animationDuration: '10s' } },
  { symbol: '♣', label: '7', red: false, style: { left: '82%', top: '12%', animationDelay: '0.6s', animationDuration: '9s' } },
  { symbol: '♦', label: 'A', red: true, style: { left: '88%', top: '62%', animationDelay: '2s', animationDuration: '11s' } },
  { symbol: '★', label: '王', red: true, style: { left: '74%', top: '78%', animationDelay: '1.5s', animationDuration: '12s' } },
  { symbol: '♠', label: '2', red: false, style: { left: '24%', top: '8%', animationDelay: '0.3s', animationDuration: '9.5s' } }
]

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
