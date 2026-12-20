<template>
  <div class="room-view">
    <div class="lobby-bg"></div>
    <div class="lobby-glow"></div>

    <header class="room-topbar glass">
      <button class="btn-ghost" @click="onLeave">← 离开房间</button>
      <div class="room-top-title">
        <span class="chip">房间 <b>{{ store.room.roomCode }}</b></span>
        <span class="chip">底注 {{ store.room.baseStake }}</span>
        <span class="chip gold">{{ store.room.fillAi ? '空位 AI 补齐' : '满 4 人开局' }}</span>
      </div>
      <div class="room-top-right">
        <FullscreenButton />
        <button class="btn-ghost" @click="copyCode">{{ copied ? '已复制 ✓' : '复制房间号' }}</button>
      </div>
    </header>

    <main class="room-main">
      <section class="room-hero">
        <div class="room-code-label">房间号</div>
        <div class="room-code">{{ store.room.roomCode }}</div>
      </section>

      <section class="room-seats">
        <div
          v-for="i in 4"
          :key="i"
          class="room-seat-card glass"
          :class="{
            empty: !seats[i - 1],
            me: seats[i - 1] && seats[i - 1]!.seat === store.room.yourSeat,
            owner: seats[i - 1] && seats[i - 1]!.seat === store.room.ownerSeat,
            ready: seats[i - 1] && (seats[i - 1]!.ready || seats[i - 1]!.seat === store.room.ownerSeat)
          }"
        >
          <div class="rs-head">
            <span class="rs-no">座位 {{ i }}</span>
            <span v-if="seats[i - 1] && (seats[i - 1]!.isOwner || seats[i - 1]!.seat === store.room.ownerSeat)" class="tag tag-owner">房主</span>
            <span v-if="seats[i - 1] && seats[i - 1]!.seat === store.room.yourSeat" class="tag tag-me">我</span>
            <span v-if="seats[i - 1] && seats[i - 1]!.robot" class="tag tag-ai">AI</span>
          </div>

          <template v-if="seats[i - 1]">
            <div class="rs-body">
              <div class="rs-avatar" :class="{ red: seats[i - 1]!.robot }">{{ avatarText(seats[i - 1]!) }}</div>
              <div class="rs-info">
                <div class="rs-name">{{ seats[i - 1]!.nickname }}</div>
                <div class="rs-meta">
                  <span class="rs-score" :class="scoreClass(seats[i - 1]!.score || 0)">本房 {{ fmtScore(seats[i - 1]!.score || 0) }} 分</span>
                  <span v-if="!seats[i - 1]!.robot" class="rs-online" :class="{ off: !seats[i - 1]!.online }">
                    {{ seats[i - 1]!.online ? '在线' : '离线' }}
                  </span>
                </div>
              </div>
            </div>
            <div class="rs-foot">
              <span
                v-if="!seats[i - 1]!.robot"
                class="rs-state"
                :class="{ ok: seats[i - 1]!.ready || seats[i - 1]!.seat === store.room.ownerSeat }"
              >{{ (seats[i - 1]!.ready || seats[i - 1]!.seat === store.room.ownerSeat) ? '已准备' : '未准备' }}</span>
              <span v-else class="rs-state ok">AI 已就绪</span>
              <button
                v-if="store.isRoomOwner && !seats[i - 1]!.robot && seats[i - 1]!.seat !== store.room.yourSeat && store.room.status === 'WAITING'"
                class="rs-kick"
                @click="kick(seats[i - 1]!.seat)"
              >移出</button>
            </div>
          </template>
          <template v-else>
            <div class="rs-empty-body">
              <div class="rs-empty-plus">+</div>
              <span>等待玩家加入</span>
            </div>
          </template>
        </div>
      </section>

      <section class="room-actions glass">
        <div class="room-status-line">
          <template v-if="store.isRoomOwner">
            <b>你是房主</b>
            <span>{{ startHint }}</span>
          </template>
          <template v-else>
            <b>等待房主开始游戏</b>
          </template>
        </div>
        <div class="room-btns">
          <template v-if="store.isRoomOwner">
            <button class="btn-gold room-start-btn" :disabled="!canStart" @click="startGame">
              开始游戏
            </button>
            <button class="btn-ghost" @click="showReset = true">重置所有分</button>
            <button class="btn-danger" @click="showDissolve = true">删除房间</button>
          </template>
          <template v-else>
            <button
              class="btn-gold room-start-btn"
              :class="{ 'is-ready': mySeat?.ready }"
              @click="toggleReady"
            >{{ mySeat?.ready ? '取消准备' : '准备' }}</button>
            <button class="btn-ghost" @click="onLeave">离开房间</button>
          </template>
        </div>
      </section>
    </main>

    <!-- 删除房间确认 -->
    <div v-if="showDissolve" class="modal-mask" @click.self="showDissolve = false">
      <div class="confirm-modal glass">
        <h3>删除房间？</h3>
        <p class="confirm-desc">删除后所有玩家将返回大厅，本房间的积分记录不再保留。</p>
        <div class="panel-actions center">
          <button class="btn-ghost" @click="showDissolve = false">取消</button>
          <button class="btn-danger" @click="doDissolve">确认删除</button>
        </div>
      </div>
    </div>

    <!-- 重置积分确认 -->
    <div v-if="showReset" class="modal-mask" @click.self="showReset = false">
      <div class="confirm-modal glass">
        <h3>重置所有积分？</h3>
        <div class="panel-actions center">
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
import FullscreenButton from '../components/FullscreenButton.vue'

const store = useGameStore()
const copied = ref(false)
const showDissolve = ref(false)
const showReset = ref(false)

const seats = computed<Array<SeatInfo | null>>(() => {
  const arr: Array<SeatInfo | null> = [null, null, null, null]
  for (const s of store.room.seats) {
    if (s.seat >= 0 && s.seat < 4) arr[s.seat] = s
  }
  return arr
})
const mySeat = computed(() => store.room.seats.find((s) => s.seat === store.room.yourSeat) || null)

const canStart = computed(() => {
  const list = store.room.seats
  if (!list.length) return false
  const full = list.length >= 4
  if (!store.room.fillAi && !full) return false
  return list.filter((s) => !s.robot && s.seat !== store.room.ownerSeat).every((s) => !!s.ready)
})

const startHint = computed(() => {
  const list = store.room.seats
  const full = list.length >= 4
  const notReady = list.filter((s) => !s.robot && s.seat !== store.room.ownerSeat && !s.ready)
  if (!store.room.fillAi && !full) return `还需 ${4 - list.length} 名玩家入座`
  if (notReady.length) return `等待 ${notReady.map((s) => s.nickname).join('、')} 准备`
  if (!full) return `空位将由 AI 补齐（${list.length}/4）`
  return '可以开始游戏'
})

function avatarText(s: SeatInfo): string {
  const n = s.nickname || ''
  if (s.robot && n.startsWith('AI·')) return n.slice(3, 4) || 'AI'
  return n.slice(0, 1) || '?'
}
function fmtScore(v: number): string {
  return v > 0 ? `+${v}` : String(v)
}
function scoreClass(v: number): string {
  if (v > 0) return 'pos'
  if (v < 0) return 'neg'
  return ''
}

function copyCode() {
  const code = store.room.roomCode
  sfx.play('click')
  const done = () => {
    copied.value = true
    store.toast('房间号已复制', 'success', 1600)
    setTimeout(() => { copied.value = false }, 1500)
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(code).then(done).catch(done)
  } else {
    done()
  }
}

function toggleReady() {
  sfx.play('click')
  const cur = !!mySeat.value?.ready
  store.setReady(!cur)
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
