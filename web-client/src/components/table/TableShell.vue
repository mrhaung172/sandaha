<template>
  <div class="table-shell" :class="'players-' + game.players">
    <!-- 顶栏：玩法名 + 局信息 | 玩法 HUD | 常用工具 + 菜单 -->
    <header class="tb-top">
      <div class="tb-title">
        <span class="brand-mark">{{ game.name }}</span>
        <span class="tb-meta">{{ meta }}</span>
      </div>
      <div class="tb-hud"><slot name="hud" /></div>
      <div class="tb-tools">
        <slot name="tools" />
        <button
          v-if="canTrustee"
          class="btn-ghost btn-sm"
          :class="{ 'is-on': isTrustee }"
          @click="$emit('toggle-trustee')"
        >{{ isTrustee ? '取消托管' : '托管' }}</button>
        <button ref="menuBtnRef" class="btn-ghost btn-sm tb-menu-btn" :class="{ 'is-on': menuOpen }" aria-label="菜单" @click="menuOpen = !menuOpen">
          <span class="burger" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
      </div>
      <div v-if="menuOpen" ref="menuRef" class="tb-menu surface">
        <div class="menu-head">
          <span>房号 <b class="num">{{ store.room.roomCode || '—' }}</b></span>
          <button class="btn-text" @click="copyCode">复制</button>
        </div>
        <button class="menu-item" @click="openScores">积分榜</button>
        <button class="menu-item" @click="openTheme">
          外观风格<span class="menu-val">{{ tableThemeName }}</span>
        </button>
        <button class="menu-item" @click="settings.sound = !settings.sound">
          音效<span class="menu-val">{{ settings.sound ? '开' : '关' }}</span>
        </button>
        <button v-if="fsSupported" class="menu-item" @click="toggleFullscreen">
          {{ isFullscreen ? '退出全屏' : '全屏' }}
        </button>
        <slot name="menu-extra" :close="closeMenu" />
        <button class="menu-item exit" @click="onExit">
          {{ inGame ? '暂离' : '退出房间' }}
          <small v-if="inGame">保留当前牌局</small>
        </button>
      </div>
    </header>

    <div class="tb-body">
    <div class="felt" aria-hidden="true"><span class="felt-mark">{{ game.name }}</span></div>
    <!-- 牌桌舞台：其他玩家座位 + 玩法自定义的出牌区 / 浮层 -->
    <main class="tb-stage">
      <template v-for="p in others" :key="p.seat">
        <SeatBadge
          :info="p.info"
          :side="p.side"
          class="seat-pos"
          :active="activeSeat === p.seat"
          :ratio="activeSeat === p.seat ? ratio : -1"
          :marker="markerSeat === p.seat ? game.markerLabel : ''"
          :hand-count="handCounts[p.seat] || 0"
          :trustee="trustee[p.seat] === 1"
        >
          <template v-if="$slots['seat-bubble']" #bubble><slot name="seat-bubble" :seat="p.seat" /></template>
        </SeatBadge>
      </template>
      <slot name="stage" :side-of="sideOf" />
    </main>

    <!-- 底部：我的座位 + 操作条 + 手牌 -->
    <footer class="tb-bottom">
      <div class="tb-action-row">
        <SeatBadge
          v-if="me"
          :info="me"
          side="bottom"
          class="seat-me"
          compact
          :active="activeSeat === store.room.yourSeat"
          :ratio="activeSeat === store.room.yourSeat ? ratio : -1"
          :urgent="urgent"
          :marker="markerSeat === store.room.yourSeat ? game.markerLabel : ''"
          :trustee="isTrustee"
        >
          <template v-if="$slots['seat-bubble']" #bubble><slot name="seat-bubble" :seat="store.room.yourSeat" /></template>
        </SeatBadge>
        <div class="tb-action"><slot name="action" /></div>
      </div>
      <div class="tb-hand"><slot name="hand" /></div>
    </footer>
    </div>

    <slot name="overlays" />

    <AppearanceModal v-if="showTheme" :focus="themeFocus" @close="showTheme = false" />

    <!-- 积分榜 -->
    <div v-if="showScores" class="modal-mask" @click.self="closeScores">
      <div class="modal surface">
        <div class="modal-head">
          <h3>积分榜</h3>
          <span class="muted">{{ meta }}</span>
        </div>
        <div class="score-list">
          <div v-for="s in allSeats" :key="s.seat" class="score-row" :class="{ me: s.seat === store.room.yourSeat }">
            <span class="avatar-sm">{{ initialOf(s.nickname) }}</span>
            <span class="sr-name">
              {{ s.nickname }}
              <em v-if="s.seat === store.room.yourSeat" class="tag tag-me">我</em>
              <em v-if="s.robot" class="tag tag-ai">AI</em>
            </span>
            <b class="num" :class="{ pos: (s.score || 0) > 0, neg: (s.score || 0) < 0 }">{{ fmt(s.score || 0) }}</b>
          </div>
        </div>
        <div class="modal-actions">
          <template v-if="store.isRoomOwner">
            <button v-if="!resetArmed" class="btn-text danger" :disabled="inGame" @click="resetArmed = true">
              {{ inGame ? '对局结束后可重置积分' : '重置所有积分' }}
            </button>
            <button v-else class="btn-danger btn-sm" @click="doReset">确认清零</button>
          </template>
          <button class="btn-ghost" @click="closeScores">关闭</button>
        </div>
      </div>
    </div>

    <!-- 断线重连 -->
    <div v-if="store.wsStatus !== 'open'" class="reconnect-mask">
      <div class="spinner"></div>
      <p>连接已断开，正在重连…</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/game'
import { seatSides, type GameDef, type SeatSide } from '../../games/registry'
import { now, settings, TABLE_THEMES } from '../../game/settings'
import { enterLandscapeFullscreen, exitLandscapeFullscreen, isFullscreen } from '../../game/fullscreen'
import SeatBadge from './SeatBadge.vue'
import AppearanceModal from '../AppearanceModal.vue'

const props = withDefaults(
  defineProps<{
    game: GameDef
    meta: string
    /** 当前行动座位（显示倒计时环），-1 无 */
    activeSeat?: number
    /** 坐庄 / 地主座位 */
    markerSeat?: number
    handCounts?: number[]
    trustee?: number[]
    deadline?: number
    totalMs?: number
    /** 对局进行中（影响退出方式、托管按钮、积分重置） */
    inGame?: boolean
  }>(),
  { activeSeat: -1, markerSeat: -1, handCounts: () => [], trustee: () => [], deadline: 0, totalMs: 25000, inGame: false }
)
defineEmits<{ (e: 'toggle-trustee'): void }>()

const store = useGameStore()
const menuOpen = ref(false)
const menuRef = ref<HTMLElement | null>(null)
const menuBtnRef = ref<HTMLElement | null>(null)
const showScores = ref(false)
const showTheme = ref(false)
const resetArmed = ref(false)
const themeFocus = computed<'all' | 'sandaha' | 'paohuzi'>(() =>
  props.game.id === 'paohuzi' ? 'paohuzi' : props.game.id === 'sandaha' ? 'sandaha' : 'all'
)
const tableThemeName = computed(() => TABLE_THEMES.find((t) => t.id === settings.value.tableTheme)?.name || '')
// 触屏和窄窗口提供可选全屏，牌桌方向独立控制。
const fsSupported = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 950

const n = computed(() => props.game.players)
const sides = computed(() => seatSides(n.value))
function sideOf(seat: number): SeatSide {
  const rel = (seat - store.room.yourSeat + n.value) % n.value
  return sides.value[rel] || 'top'
}
const me = computed(() => store.room.seats.find((s) => s.seat === store.room.yourSeat) || null)
const others = computed(() =>
  store.room.seats
    .filter((s) => s.seat !== store.room.yourSeat)
    .map((info) => ({ seat: info.seat, info, side: sideOf(info.seat) }))
)
const allSeats = computed(() => [...store.room.seats].sort((a, b) => a.seat - b.seat))
const isTrustee = computed(() => props.trustee[store.room.yourSeat] === 1)
const canTrustee = computed(() => props.inGame)

const remainMs = computed(() => Math.max(0, props.deadline - now.value))
const ratio = computed(() => (props.deadline ? Math.min(1, remainMs.value / props.totalMs) : -1))
const urgent = computed(() => remainMs.value > 0 && remainMs.value <= 5000)

function fmt(v: number) {
  return v > 0 ? `+${v}` : String(v)
}
function initialOf(name: string) {
  return (name || '?').replace(/^AI·/, '').slice(0, 1)
}
function closeMenu() {
  menuOpen.value = false
}
function openScores() {
  closeMenu()
  resetArmed.value = false
  showScores.value = true
}
function openTheme() {
  closeMenu()
  showTheme.value = true
}
function closeScores() {
  showScores.value = false
  resetArmed.value = false
}
function doReset() {
  store.resetScores()
  resetArmed.value = false
}
function copyCode() {
  const code = store.room.roomCode
  navigator.clipboard?.writeText(code).catch(() => {})
  store.toast(`房间号 ${code} 已复制`, 'success', 1600)
  closeMenu()
}
async function toggleFullscreen() {
  closeMenu()
  if (isFullscreen.value) return exitLandscapeFullscreen()
  await enterLandscapeFullscreen()
  if (!isFullscreen.value) store.toast('当前浏览器不支持全屏', 'info', 2200)
}
function onExit() {
  closeMenu()
  if (props.inGame) store.pauseAndExit()
  else store.backToLobby()
}
function onDocDown(e: PointerEvent) {
  if (!menuOpen.value) return
  const t = e.target as Node
  if (menuRef.value?.contains(t) || menuBtnRef.value?.contains(t)) return
  closeMenu()
}
onMounted(() => document.addEventListener('pointerdown', onDocDown, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocDown, true))
</script>
