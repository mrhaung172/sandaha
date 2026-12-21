<template>
  <div class="page room-page">
    <header class="page-top">
      <button class="btn-text" @click="onLeave">← 离开房间</button>
      <span class="room-title">
        <b class="brand-mark">{{ game.name }}<template v-if="game.id === 'paohuzi'"> · {{ store.room.redBlack ? '带红黑' : '不带红黑' }}</template></b>
        <span class="muted">底注 {{ store.room.baseStake }} · {{ store.room.fillAi ? '空位 AI 补齐' : `满 ${game.players} 人开局` }}</span>
      </span>
      <FullscreenButton class="btn-sm" />
    </header>

    <main class="room-main">
      <section class="room-hero">
        <span class="muted">房间号</span>
        <button class="room-code" title="复制房间号" @click="copyCode">
          <b class="num">{{ store.room.roomCode }}</b>
          <i>{{ copied ? '已复制' : '复制' }}</i>
        </button>
        <p class="muted">点击复制，发给好友加入</p>
      </section>

      <section class="room-seats" :style="{ '--n': game.players }">
        <div
          v-for="(s, i) in seats"
          :key="i"
          class="room-seat surface"
          :class="{ empty: !s, me: s && s.seat === store.room.yourSeat, ready: s && isReady(s) }"
        >
          <template v-if="s">
            <span class="avatar-sm rs-avatar">{{ initial(s) }}</span>
            <div class="rs-name">
              <b>{{ s.nickname.replace(/^AI·/, '') }}</b>
              <em v-if="s.seat === store.room.ownerSeat" class="tag tag-owner">房主</em>
              <em v-if="s.seat === store.room.yourSeat" class="tag tag-me">我</em>
              <em v-if="s.robot" class="tag tag-ai">AI</em>
            </div>
            <span class="rs-score num" :class="{ pos: (s.score || 0) > 0, neg: (s.score || 0) < 0 }">本房 {{ fmtScore(s.score || 0) }}</span>
            <span class="rs-state" :class="{ ok: isReady(s), off: !s.robot && s.online === false }">
              {{ !s.robot && s.online === false ? '离线' : isReady(s) ? '已准备' : '未准备' }}
            </span>
            <button
              v-if="store.isRoomOwner && !s.robot && s.seat !== store.room.yourSeat && store.room.status === 'WAITING'"
              class="btn-text danger rs-kick"
              @click="kick(s.seat)"
            >移出</button>
          </template>
          <template v-else>
            <span class="rs-plus">+</span>
            <span class="muted">{{ store.room.fillAi ? 'AI 补位' : '等待加入' }}</span>
          </template>
        </div>
      </section>

      <section class="room-bar surface">
        <span class="rb-status">{{ statusText }}</span>
        <div class="rb-actions">
          <template v-if="store.isRoomOwner">
            <button class="btn-text" @click="showReset = true">重置积分</button>
            <button class="btn-text danger" @click="showDissolve = true">删除房间</button>
            <button class="btn-gold btn-lg" :disabled="!canStart" @click="startGame">开始游戏</button>
          </template>
          <button
            v-else
            class="btn-lg"
            :class="mySeat?.ready ? 'btn-ghost' : 'btn-gold'"
            @click="toggleReady"
          >{{ mySeat?.ready ? '取消准备' : '准备' }}</button>
        </div>
      </section>
    </main>

    <div v-if="showDissolve" class="modal-mask" @click.self="showDissolve = false">
      <div class="modal surface">
        <h3>删除房间？</h3>
        <p class="modal-desc">所有玩家将返回大厅，本房间积分记录不再保留。</p>
        <div class="modal-actions">
          <button class="btn-ghost" @click="showDissolve = false">取消</button>
          <button class="btn-danger" @click="doDissolve">确认删除</button>
        </div>
      </div>
    </div>
    <div v-if="showReset" class="modal-mask" @click.self="showReset = false">
      <div class="modal surface">
        <h3>重置所有积分？</h3>
        <p class="modal-desc">房间内所有玩家的本房积分将清零。</p>
        <div class="modal-actions">
          <button class="btn-ghost" @click="showReset = false">取消</button>
          <button class="btn-danger" @click="doReset">确认重置</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGameStore, type SeatInfo } from '../stores/game'
import { sfx } from '../game/audio'
import { gameDef } from '../games/registry'
import FullscreenButton from '../components/FullscreenButton.vue'

const store = useGameStore()
const game = computed(() => gameDef(store.room.gameType))
const copied = ref(false)
const showDissolve = ref(false)
const showReset = ref(false)

const seats = computed<Array<SeatInfo | null>>(() => {
  const arr: Array<SeatInfo | null> = Array.from({ length: game.value.players }, () => null)
  for (const s of store.room.seats) if (s.seat >= 0 && s.seat < arr.length) arr[s.seat] = s
  return arr
})
const mySeat = computed(() => store.room.seats.find((s) => s.seat === store.room.yourSeat) || null)
function isReady(s: SeatInfo) {
  return s.robot || !!s.ready || s.seat === store.room.ownerSeat
}

const notReady = computed(() => store.room.seats.filter((s) => !s.robot && s.seat !== store.room.ownerSeat && !s.ready))
const isFull = computed(() => store.room.seats.length >= game.value.players)
const canStart = computed(() => {
  if (!store.room.seats.length) return false
  if (!store.room.fillAi && !isFull.value) return false
  return notReady.value.length === 0
})
const statusText = computed(() => {
  const n = game.value.players
  const list = store.room.seats
  if (!store.room.fillAi && !isFull.value) return `还差 ${n - list.length} 人`
  if (notReady.value.length) return `等待 ${notReady.value.map((s) => s.nickname).join('、')} 准备`
  if (!store.isRoomOwner) return mySeat.value?.ready ? '等待房主开局' : '请准备'
  if (!isFull.value) return `${list.length}/${n} 人 · 空位 AI 补齐`
  return '全员就绪'
})

function initial(s: SeatInfo) {
  return (s.nickname || '?').replace(/^AI·/, '').slice(0, 1)
}
function fmtScore(v: number) {
  return v > 0 ? `+${v}` : String(v)
}
function copyCode() {
  sfx.play('click')
  navigator.clipboard?.writeText(store.room.roomCode).catch(() => {})
  copied.value = true
  store.toast('房间号已复制', 'success', 1600)
  setTimeout(() => { copied.value = false }, 1500)
}
function toggleReady() {
  sfx.play('click')
  store.setReady(!mySeat.value?.ready)
}
function startGame() {
  if (!canStart.value) return
  sfx.play('click')
  store.startRoomGame()
}
function kick(seat: number) {
  sfx.play('click')
  store.kickPlayer(seat)
}
function doDissolve() {
  showDissolve.value = false
  store.dissolveRoom()
}
function doReset() {
  showReset.value = false
  store.resetScores()
}
function onLeave() {
  sfx.play('click')
  store.leaveRoom()
}
</script>
