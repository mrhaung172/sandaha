<template>
  <div class="page lobby">
    <header class="page-top">
      <span class="brand-mark brand-lg">{{ PLATFORM.name }}</span>
      <div class="user-box">
        <span class="avatar-sm">{{ (store.nickname || '?').slice(0, 1) }}</span>
        <b class="user-name">{{ store.nickname || '—' }}</b>
        <button class="btn-text" @click="openTheme">外观</button>
        <button class="btn-text" @click="openRecords">战绩</button>
        <button class="btn-text" @click="onLogout">退出</button>
        <FullscreenButton class="btn-sm" />
      </div>
    </header>

    <main class="lobby-main">
      <div v-if="store.pausedRoom" class="paused-banner surface">
        <div class="pb-text">
          <b>{{ gameDef(store.pausedRoom.gameType).name }} · 对局未结束</b>
          <span class="muted">房间 {{ store.pausedRoom.roomCode }} · 底注 {{ store.pausedRoom.baseStake }} · {{ store.pausedRoom.roundNo }}/{{ store.pausedRoom.totalRounds }} 局</span>
        </div>
        <button class="btn-gold" @click="resumePaused">继续对局</button>
      </div>

      <!-- 玩法切换 -->
      <nav class="game-tabs" aria-label="选择玩法">
        <button
          v-for="gm in GAMES"
          :key="gm.id"
          class="game-tab"
          :class="{ active: gm.id === selected.id, soon: gm.status === 'soon' }"
          :aria-pressed="gm.id === selected.id"
          @click="pickGame(gm)"
        >
          <span class="gt-glyph">{{ gm.glyph }}</span>
          <span class="gt-text">
            <b>{{ gm.name }}</b>
            <small>{{ gm.status === 'soon' ? '即将上线' : `${gm.players} 人 · ${gm.tagline}` }}</small>
          </span>
        </button>
      </nav>

      <div class="lobby-grid">
        <!-- 开始游戏 -->
        <section class="surface lobby-start">
          <h2 class="sec-title">开始游戏</h2>
          <div class="ls-row">
            <span class="ls-label">底注</span>
            <div class="seg" role="group" aria-label="底注">
              <button v-for="s in stakes" :key="s" :aria-pressed="stake === s" :class="{ active: stake === s }" @click="pickStake(s)">{{ s }}</button>
            </div>
          </div>
          <div class="ls-row">
            <span class="ls-label">局数</span>
            <div class="seg" role="group" aria-label="局数">
              <button v-for="n in [8, 16, 32]" :key="n" :aria-pressed="totalRounds === n" :class="{ active: totalRounds === n }" @click="totalRounds = n">{{ n }}</button>
            </div>
            <label v-if="selected.id === 'paohuzi'" class="check">
              <input v-model="redBlack" type="checkbox" />带红黑
            </label>
          </div>
          <div class="ls-actions">
            <button class="btn-gold btn-lg ls-quick" :disabled="busy" @click="onQuickJoin">
              快速开始<small>匹配空位或开新桌</small>
            </button>
            <button class="btn-ghost btn-lg" :disabled="busy" @click="onCreateRoom">创建房间</button>
            <button class="btn-ghost btn-lg" :disabled="busy" @click="onSolo">人机练习</button>
          </div>
          <form class="ls-join" @submit.prevent="onJoinByCode">
            <input v-model="joinCode" class="field" maxlength="24" inputmode="numeric" placeholder="房间号" />
            <button class="btn-ghost" type="submit" :disabled="busy">加入</button>
          </form>
        </section>

        <!-- 公开房间 -->
        <section class="surface lobby-rooms">
          <div class="lr-head">
            <h2 class="sec-title">公开房间 <span class="muted num">{{ rooms.length || '' }}</span></h2>
            <input v-model="roomKeyword" class="field field-sm" placeholder="搜房号 / 房主" />
          </div>
          <div class="room-list">
            <div v-if="roomsLoading && !rooms.length" class="empty">加载中…</div>
            <div v-else-if="!rooms.length" class="empty">暂无公开房间</div>
            <div v-for="r in rooms" :key="r.roomId" class="room-item">
              <div class="ri-main">
                <div class="ri-top"><b class="num">{{ r.roomCode }}</b><span class="muted">{{ r.owner }}</span></div>
                <div class="ri-meta">
                  <span>底注 {{ r.baseStake }}</span>
                  <span>{{ r.totalRounds }} 局</span>
                  <span v-if="r.gameType === 'paohuzi'">{{ r.redBlack ? '带红黑' : '不带红黑' }}</span>
                  <span>{{ r.total }}/{{ selected.players }} 人</span>
                </div>
              </div>
              <button v-if="isMine(r)" class="btn-text danger" @click="onDeleteRoom(r)">删除</button>
              <button class="btn-gold btn-sm" :disabled="busy" @click="onJoinRoom(r)">加入</button>
            </div>
          </div>
        </section>
      </div>
    </main>

    <footer class="page-foot">{{ PLATFORM.footer }}</footer>

    <AppearanceModal v-if="showTheme" @close="showTheme = false" />

    <!-- 战绩 -->
    <div v-if="showRecords" class="modal-mask" @click.self="showRecords = false">
      <div class="modal surface records-modal">
        <div class="modal-head">
          <h3>我的战绩</h3>
          <button class="btn-text" @click="showRecords = false">关闭</button>
        </div>
        <div class="records-tools">
          <input v-model="recordKeyword" class="field field-sm" placeholder="按房间号筛选" />
          <button class="btn-ghost btn-sm" :disabled="recordsLoading" @click="loadRecords">{{ recordsLoading ? '加载中' : '刷新' }}</button>
        </div>
        <div class="records-body">
          <div v-if="recordsLoading && !roomRecords.length" class="empty">正在加载战绩…</div>
          <div v-else-if="recordsError" class="empty">{{ recordsError }}</div>
          <div v-else-if="!filteredRoomRecords.length" class="empty">{{ roomRecords.length ? '没有匹配的房间' : '暂无战绩记录' }}</div>
          <div v-for="rm in filteredRoomRecords" :key="rm.roomId" class="record-room">
            <button class="record-head" type="button" @click="toggleRecordRoom(rm.roomId)">
              <span class="rh-main">
                <b>{{ gameDef(rm.gameType).name }} · {{ rm.roomCode || rm.roomId }}</b>
                <span class="muted">底注 {{ rm.baseStake }} · {{ rm.rounds }} 局 · {{ fmtTime(rm.lastPlayedAt) }}</span>
              </span>
              <b class="num" :class="{ neg: rm.totalScore < 0, pos: rm.totalScore > 0 }">{{ fmtScore(rm.totalScore) }}</b>
              <i class="caret" :class="{ open: expandedRooms.includes(rm.roomId) }">▾</i>
            </button>
            <div v-if="expandedRooms.includes(rm.roomId)" class="record-body">
              <div v-if="rm.players && rm.players.length" class="record-players">
                <span v-for="p in rm.players" :key="p.key" class="rp" :class="{ me: p.isMe }">
                  {{ p.nickname }}<em v-if="p.isRobot" class="tag tag-ai">AI</em>
                  <b class="num" :class="{ pos: p.totalScore > 0, neg: p.totalScore < 0 }">{{ fmtScore(p.totalScore) }}</b>
                </span>
              </div>
              <div v-for="r in rm.records" :key="r.gameId + '-' + r.roundNo + '-' + r.seat" class="record-round">
                <span>第 {{ r.roundNo }} 局</span>
                <span class="muted">{{ r.isDealer ? '庄家' : '闲家' }}</span>
                <b class="num" :class="{ neg: r.delta < 0, pos: r.delta > 0 }">{{ fmtScore(r.delta) }}</b>
                <span class="muted num">累计 {{ fmtScore(r.scoreAfter) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 已有未完成对局 -->
    <div v-if="showNewConfirm" class="modal-mask" @click.self="showNewConfirm = false">
      <div class="modal surface">
        <h3>对局还没结束</h3>
        <p class="modal-desc">
          房间 {{ store.pausedRoom?.roomCode }} · {{ store.pausedRoom?.roundNo }}/{{ store.pausedRoom?.totalRounds }} 局<br />开新桌将放弃原对局，无法从大厅继续。
        </p>
        <div class="modal-actions">
          <button class="btn-text danger" @click="forceNew">放弃并新开</button>
          <button class="btn-gold" @click="continueOld">继续旧对局</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore, type RoomSummary } from '../stores/game'
import { sfx } from '../game/audio'
import { GAMES, PLATFORM, gameDef, DEFAULT_GAME, type GameDef } from '../games/registry'
import FullscreenButton from '../components/FullscreenButton.vue'
import AppearanceModal from '../components/AppearanceModal.vue'

interface RoomScoreRecord {
  gameId: string
  roundNo: number
  seat: number
  delta: number
  scoreAfter: number
  isDealer: boolean
  playedAt: number
}
interface RoomPlayer {
  key: string
  nickname: string
  isMe: boolean
  isRobot: boolean
  totalScore: number
}
interface RoomScoreGroup {
  gameType: string
  roomId: string
  roomCode: string
  baseStake: number
  totalScore: number
  rounds: number
  lastPlayedAt: number
  records: RoomScoreRecord[]
  players?: RoomPlayer[]
}

const store = useGameStore()
const selected = ref<GameDef>(gameDef(localStorage.getItem('sd_game') || DEFAULT_GAME))
const stakes = [1, 5, 10]
const stake = ref(Number(localStorage.getItem('sd_stake')) || 10)
if (!stakes.includes(stake.value)) stake.value = 10
const totalRounds = ref(8)
const redBlack = ref(true)
const joinCode = ref('')
const roomKeyword = ref('')
const rooms = ref<RoomSummary[]>([])
const roomsLoading = ref(false)
const busy = ref(false)
const showNewConfirm = ref(false)
const showRecords = ref(false)
const showTheme = ref(false)
const recordsLoading = ref(false)
const recordsError = ref('')
const recordKeyword = ref('')
const roomRecords = ref<RoomScoreGroup[]>([])
const expandedRooms = ref<string[]>([])
let pendingAction: (() => void) | null = null
let pollTimer: any = null
let busyTimer: any = null
let searchTimer: any = null

function pickGame(gm: GameDef) {
  if (busy.value || gm.id === selected.value.id) return
  sfx.unlock()
  if (gm.status !== 'live') {
    store.toast(`${gm.name} 即将上线，敬请期待`, 'info', 1800)
    return
  }
  sfx.play('click')
  selected.value = gm
  rooms.value = []
  fetchRooms()
  localStorage.setItem('sd_game', gm.id)
}
function pickStake(s: number) {
  sfx.unlock()
  sfx.play('click')
  stake.value = s
  localStorage.setItem('sd_stake', String(s))
}
function setBusy(v: boolean) {
  busy.value = v
  clearTimeout(busyTimer)
  if (v) busyTimer = setTimeout(() => { busy.value = false }, 2500)
}
function isMine(r: RoomSummary) {
  return !!r.ownerUserId && r.ownerUserId === store.userId
}

const filteredRoomRecords = computed(() => {
  const kw = recordKeyword.value.trim().toLowerCase()
  if (!kw) return roomRecords.value
  return roomRecords.value.filter((r) => (r.roomCode || '').toLowerCase().includes(kw) || r.roomId.toLowerCase().includes(kw))
})
function fmtScore(v: number) {
  return v > 0 ? `+${v}` : String(v)
}
function fmtTime(ms: number) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function toggleRecordRoom(roomId: string) {
  const i = expandedRooms.value.indexOf(roomId)
  if (i >= 0) expandedRooms.value.splice(i, 1)
  else expandedRooms.value.push(roomId)
}
async function loadRecords() {
  recordsLoading.value = true
  recordsError.value = ''
  try {
    const res = await fetch('/api/v1/users/me/room-scores', { credentials: 'same-origin' })
    if (res.status === 401) {
      recordsError.value = '登录已失效，请重新登录'
      return
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data?.ok) {
      recordsError.value = data?.msg || '加载战绩失败'
      return
    }
    roomRecords.value = Array.isArray(data.rooms) ? data.rooms : []
    if (!expandedRooms.value.length && roomRecords.value.length) expandedRooms.value = [roomRecords.value[0].roomId]
  } catch {
    recordsError.value = '网络异常，请稍后重试'
  } finally {
    recordsLoading.value = false
  }
}
function openTheme() {
  sfx.unlock()
  sfx.play('click')
  showTheme.value = true
}
function openRecords() {
  sfx.unlock()
  sfx.play('click')
  showRecords.value = true
  loadRecords()
}
function onLogout() {
  sfx.unlock()
  showRecords.value = false
  store.logout()
}

function guardPaused(action: () => void) {
  if (busy.value) return
  sfx.unlock()
  if (store.pausedRoom) {
    pendingAction = action
    showNewConfirm.value = true
    return
  }
  action()
}
function onCreateRoom() {
  guardPaused(() => {
    setBusy(true)
    store.createRoom(stake.value, totalRounds.value, selected.value.id, redBlack.value)
  })
}
function onQuickJoin() {
  guardPaused(() => {
    setBusy(true)
    quickJoin()
  })
}
async function quickJoin() {
  try {
    const list = await loadRooms('')
    const room = list.find((r) => r.total < selected.value.players &&
      r.baseStake === stake.value && r.totalRounds === totalRounds.value &&
      (selected.value.id !== 'paohuzi' || r.redBlack === redBlack.value))
    if (room) {
      store.joinRoom(room.roomCode)
      return
    }
  } catch { /* ignore */ }
  store.createRoom(stake.value, totalRounds.value, selected.value.id, redBlack.value)
}
function onJoinByCode() {
  const code = joinCode.value.trim()
  if (!code) {
    store.toast('请输入房间号', 'error', 1600)
    return
  }
  guardPaused(() => {
    setBusy(true)
    store.joinRoom(code)
  })
}
function onJoinRoom(r: RoomSummary) {
  guardPaused(() => {
    setBusy(true)
    store.joinRoom(r.roomCode)
  })
}
function onDeleteRoom(r: RoomSummary) {
  sfx.unlock()
  sfx.play('click')
  store.deleteRoom(r.roomCode)
  rooms.value = rooms.value.filter((x) => x.roomCode !== r.roomCode)
  store.toast(`房间 ${r.roomCode} 已删除`, 'info', 1800)
  setTimeout(fetchRooms, 500)
}
function onSolo() {
  guardPaused(() => {
    setBusy(true)
    store.createRoom(stake.value, totalRounds.value, selected.value.id, redBlack.value, true)
  })
}
function forceNew() {
  showNewConfirm.value = false
  store.abandonPausedRoom()
  const fn = pendingAction
  pendingAction = null
  fn?.()
}
function resumePaused() {
  sfx.unlock()
  store.resumePausedGame()
}
function continueOld() {
  showNewConfirm.value = false
  pendingAction = null
  resumePaused()
}

async function loadRooms(keyword: string): Promise<RoomSummary[]> {
  const url = '/api/v1/rooms?' + new URLSearchParams({ gameType: selected.value.id, keyword })
  const res = await fetch(url)
  const data = await res.json()
  return Array.isArray(data?.rooms) ? data.rooms : []
}
async function fetchRooms() {
  const gameType = selected.value.id
  roomsLoading.value = true
  try {
    const list = await loadRooms(roomKeyword.value.trim())
    if (gameType === selected.value.id) rooms.value = list
  } catch {
    if (gameType === selected.value.id) rooms.value = []
  } finally {
    if (gameType === selected.value.id) roomsLoading.value = false
  }
}

watch(roomKeyword, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(fetchRooms, 300)
})
watch(
  () => store.view,
  (v) => {
    if (v === 'lobby') {
      setBusy(false)
      fetchRooms()
    }
  }
)
onMounted(() => {
  fetchRooms()
  pollTimer = setInterval(() => {
    if (store.view === 'lobby' && !document.hidden) fetchRooms()
  }, 6000)
})
onBeforeUnmount(() => {
  clearInterval(pollTimer)
  clearTimeout(busyTimer)
  clearTimeout(searchTimer)
})
</script>
