<template>
  <div class="page auth-page">
    <div class="auth-wrap">
      <div class="auth-brand">
        <h1 class="brand-mark">{{ PLATFORM.name }}</h1>
        <p class="muted">{{ gameNames }}</p>
      </div>
      <form class="auth-card surface" @submit.prevent="onSubmit">
        <h2>玩家登录</h2>
        <label class="auth-label" for="login-username">用户名</label>
        <input
          id="login-username"
          v-model="username"
          class="field"
          maxlength="64"
          autocomplete="username"
          placeholder="输入用户名，如：阿湘"
          autofocus
          @focus="sfx.unlock()"
        />
        <p v-if="store.authError" class="auth-error">{{ store.authError }}</p>
        <button class="btn-gold btn-lg btn-block" type="submit" :disabled="store.authBusy || !username.trim()">
          {{ store.authBusy ? '登录中…' : '进入游戏' }}
        </button>
      </form>
    </div>
    <footer class="page-foot">{{ PLATFORM.footer }}</footer>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useGameStore } from '../stores/game'
import { sfx } from '../game/audio'
import { GAMES, PLATFORM } from '../games/registry'

const store = useGameStore()
const username = ref(store.nickname || '')
const gameNames = GAMES.map((g) => g.name).join(' · ')

async function onSubmit() {
  const ok = await store.login(username.value)
  if (ok) sfx.play('click')
}
</script>
