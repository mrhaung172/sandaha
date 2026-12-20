<template>
  <div class="lobby login-view">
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

      <form class="lobby-card login-card" @submit.prevent="onSubmit">
        <div class="card-head">
          <div>
            <div class="card-title">玩家登录</div>
          </div>
        </div>

        <label class="field-label" for="login-username">用户名</label>
        <div class="input-wrap">
          <span class="input-icon">♠</span>
          <input
            id="login-username"
            v-model="username"
            maxlength="64"
            autocomplete="username"
            placeholder="输入用户名，如：阿湘"
            autofocus
            @focus="sfx.unlock()"
          />
        </div>

        <p v-if="store.authError" class="login-error">{{ store.authError }}</p>

        <button class="btn-gold login-submit" type="submit" :disabled="store.authBusy || !username.trim()">
          {{ store.authBusy ? '登录中…' : '进入游戏' }}
        </button>
      </form>
    </div>

    <footer class="lobby-foot">SANDAHA · 休闲娱乐 · 房间积分仅为虚拟数值</footer>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useGameStore } from '../stores/game'
import { sfx } from '../game/audio'

const store = useGameStore()
const username = ref(store.nickname || '')

const floaters = [
  { symbol: '♠', label: 'A', red: false, style: { left: '6%', top: '16%', animationDelay: '0s', animationDuration: '8s' } },
  { symbol: '♥', label: 'K', red: true, style: { left: '15%', top: '68%', animationDelay: '1.2s', animationDuration: '10s' } },
  { symbol: '♣', label: '7', red: false, style: { left: '82%', top: '12%', animationDelay: '0.6s', animationDuration: '9s' } },
  { symbol: '♦', label: 'A', red: true, style: { left: '88%', top: '62%', animationDelay: '2s', animationDuration: '11s' } },
  { symbol: '★', label: '王', red: true, style: { left: '74%', top: '78%', animationDelay: '1.5s', animationDuration: '12s' } },
  { symbol: '♠', label: '2', red: false, style: { left: '24%', top: '8%', animationDelay: '0.3s', animationDuration: '9.5s' } }
]

async function onSubmit() {
  const ok = await store.login(username.value)
  if (ok) sfx.play('click')
}
</script>
