<template>
  <div class="lobby">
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

    <div class="lobby-inner">
      <div class="brand">
        <div class="brand-badge">HUNAN · SANDAHA</div>
        <h1 class="brand-title">三打哈</h1>
        <p class="brand-sub">湖湘夜色 · 鎏金牌桌</p>
      </div>

      <div class="lobby-card glass lobby-card-wide">
        <div class="card-head">
          <div>
            <div class="card-title">游戏大厅</div>
          </div>
          <div class="lobby-head-actions">
            <FullscreenButton />
          </div>
        </div>

        <div v-if="store.pausedRoom" class="paused-box">
          <div class="paused-info">
            <b>有未完成的对局</b>
            <span>房间 {{ store.pausedRoom.roomCode }} · 底注 {{ store.pausedRoom.baseStake }} · 第 {{ store.pausedRoom.roundNo }} 局</span>
          </div>
          <button class="btn-gold resume-btn" @click="resumePaused">继续对局</button>
        </div>

        <div class="lobby-user-row">
          <div class="lobby-user-info">
            <span class="lobby-user-label">当前玩家</span>
            <b class="lobby-user-name">{{ store.nickname || '—' }}</b>
          </div>
          <div class="lobby-user-actions">
            <button class="btn-ghost" @click="openRecords">我的战绩</button>
            <button class="btn-ghost" @click="onLogout">退出登录</button>
          </div>
        </div>

        <div class="lobby-columns">
        <!-- 多人房间 -->
        <div class="lobby-section">
          <div class="lobby-section-head">
            <span class="lobby-section-title">多人房间</span>
          </div>

          <div class="mp-config-row">
            <div class="mp-field">
              <span class="mp-label">底注</span>
              <div class="mp-stakes">
                <button
                  v-for="s in stakes"
                  :key="s"
                  class="mp-stake-btn"
                  :class="{ active: stake === s }"
                  @click="pickStake(s)"
                >{{ s }}</button>
              </div>
            </div>
            <label class="mp-check">
              <input type="checkbox" v-model="fillAi" />
              <span>空位由 AI 补齐</span>
            </label>
          </div>

          <div class="mp-action-row">
            <button class="btn-gold mp-create-btn" :disabled="busy" @click="onCreateRoom">
              创建房间
            </button>
            <button class="btn-ghost mp-quick-btn" :disabled="busy" @click="onQuickJoin">
              快速加入
            </button>
          </div>

          <div class="join-code-row">
            <input
              v-model="joinCode"
              class="join-code-input"
              maxlength="24"
              placeholder="输入房间号加入，如 123456"
              @keyup.enter="onJoinByCode"
            />
            <button class="btn-ghost join-code-btn" :disabled="busy" @click="onJoinByCode">加入房间</button>
          </div>
        </div>

        <!-- 房间列表 -->
        <div class="lobby-section">
          <div class="lobby-section-head">
            <span class="lobby-section-title">公开房间</span>
            <div class="room-search-box">
              <input
                v-model="roomKeyword"
                class="room-search-input"
                placeholder="搜索房间号 / 房主"
                @keyup.enter="fetchRooms"
              />
              <button class="btn-ghost room-refresh-btn" @click="fetchRooms" :disabled="roomsLoading">
                {{ roomsLoading ? '刷新中' : '搜索' }}
              </button>
            </div>
          </div>

          <div class="room-list">
            <div v-if="roomsLoading && !rooms.length" class="room-list-empty">正在加载房间列表…</div>
            <div v-else-if="!rooms.length" class="room-list-empty">
              暂无等待中的房间
            </div>
            <div v-for="r in rooms" :key="r.roomId" class="room-item">
              <div class="room-item-main">
                <div class="room-item-code">
                  <b>{{ r.roomCode }}</b>
                  <span class="room-item-owner">房主 {{ r.owner }}</span>
                </div>
                <div class="room-item-meta">
                  <span>底注 {{ r.baseStake }}</span>
                  <span>{{ r.humans }} 人 · {{ r.total }}/4 座</span>
                  <span v-if="r.fillAi" class="room-tag-ai">AI 补齐</span>
                  <span v-if="r.roundNo > 0" class="room-tag-ai">第 {{ r.roundNo + 1 }} 局</span>
                </div>
              </div>
              <div class="room-item-actions">
                <button class="btn-gold room-item-join" :disabled="busy" @click="onJoinRoom(r)">加入</button>
                <button class="btn-ghost room-item-del" @click="onDeleteRoom(r)">删除</button>
              </div>
            </div>
          </div>
        </div>
        </div>

        <!-- 人机练习 -->
        <div class="lobby-section solo-section">
          <div class="lobby-section-head">
            <span class="lobby-section-title">人机练习</span>
          </div>
          <button class="btn-ghost solo-start-btn" :disabled="busy" @click="onSolo">
            开始人机对局（底注 {{ stake }}）
          </button>
        </div>
      </div>
    </div>

    <!-- 我的房间战绩弹窗 -->
    <div v-if="showRecords" class="modal-mask" @click.self="showRecords = false">
      <div class="records-modal glass">
        <div class="records-head">
          <div>
            <h3>我的房间战绩</h3>
          </div>
          <div class="records-head-actions">
            <input
              v-model="recordKeyword"
              class="records-search-input"
              placeholder="按房间号筛选"
            />
            <button class="btn-ghost" :disabled="recordsLoading" @click="loadRecords">
              {{ recordsLoading ? '加载中' : '刷新' }}
            </button>
            <button class="btn-ghost" @click="showRecords = false">关闭</button>
          </div>
        </div>
        <div class="records-body">
          <div v-if="recordsLoading && !roomRecords.length" class="records-empty">正在加载战绩…</div>
          <div v-else-if="recordsError" class="records-empty">{{ recordsError }}</div>
          <div v-else-if="!filteredRoomRecords.length" class="records-empty">
            {{ roomRecords.length ? '没有匹配的房间' : '暂无房间战绩记录' }}
          </div>
          <div v-for="rm in filteredRoomRecords" :key="rm.roomId" class="record-room">
            <button class="record-room-head" type="button" @click="toggleRecordRoom(rm.roomId)">
              <div class="record-room-main">
                <b>房间 {{ rm.roomCode || rm.roomId }}</b>
                <span>底注 {{ rm.baseStake }} · {{ rm.rounds }} 局</span>
              </div>
              <div class="record-room-side">
                <em class="record-total" :class="{ neg: rm.totalScore < 0, pos: rm.totalScore > 0 }">
                  {{ fmtScore(rm.totalScore) }} 分
                </em>
                <span class="record-time">{{ fmtTime(rm.lastPlayedAt) }}</span>
                <i class="record-caret" :class="{ open: expandedRooms.includes(rm.roomId) }">▾</i>
              </div>
            </button>
            <div v-if="expandedRooms.includes(rm.roomId)" class="record-rounds">
              <div v-if="rm.players && rm.players.length" class="record-players">
                <div
                  v-for="p in rm.players"
                  :key="p.key"
                  class="record-player"
                  :class="{ me: p.isMe }"
                >
                  <span class="rp-avatar">{{ (p.nickname || '?').slice(0, 1) }}</span>
                  <span class="rp-name">
                    {{ p.nickname }}
                    <em v-if="p.isMe" class="rp-tag me">我</em>
                    <em v-else-if="p.isRobot" class="rp-tag ai">AI</em>
                  </span>
                  <span class="rp-total" :class="{ pos: p.totalScore > 0, neg: p.totalScore < 0 }">
                    {{ fmtWinLoss(p.totalScore) }}
                  </span>
                </div>
              </div>
              <div v-if="rm.players && rm.players.length" class="record-detail-label">逐局明细</div>
              <div v-for="r in rm.records" :key="r.gameId + '-' + r.roundNo + '-' + r.seat" class="record-round">
                <span class="rr-round">第 {{ r.roundNo }} 局</span>
                <span class="rr-role">{{ r.isDealer ? '庄家' : '闲家' }}</span>
                <span class="rr-delta" :class="{ neg: r.delta < 0, pos: r.delta > 0 }">{{ fmtScore(r.delta) }}</span>
                <span class="rr-after">本房累计 {{ fmtScore(r.scoreAfter) }}</span>
                <span class="rr-time">{{ fmtTime(r.playedAt) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 已存在未完成对局时的确认弹窗 -->
    <div v-if="showNewConfirm" class="modal-mask" @click.self="showNewConfirm = false">
      <div class="confirm-modal glass">
        <h3>已存在未完成的对局</h3>
        <p class="confirm-desc">
          房间 {{ store.pausedRoom?.roomCode }} · 底注 {{ store.pausedRoom?.baseStake }} · 第 {{ store.pausedRoom?.roundNo }} 局
          <br />强制新开会结束当前对局。
        </p>
        <div class="panel-actions center paused-actions">
          <button class="btn-ghost" @click="showNewConfirm = false">取消</button>
          <button class="btn-gold" @click="continueOld">继续旧对局</button>
          <button class="btn-danger" @click="forceNew">强制新开</button>
        </div>
      </div>
    </div>

    <footer class="lobby-foot">SANDAHA · 休闲娱乐 · 房间积分仅为虚拟数值</footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore, type RoomSummary } from '../stores/game'
import { sfx } from '../game/audio'
import FullscreenButton from '../components/FullscreenButton.vue'

interface RoomScoreRecord {
  gameId: string
  roundNo: number
  seat: number
  delta: number
  scoreAfter: number
  isDealer: boolean
  bidScore: number
  xianScore: number
  grade: string
  playedAt: number
}
interface RoomPlayer {
  key: string
  userId: number
  seat: number
  nickname: string
  isMe: boolean
  isRobot: boolean
  totalScore: number
  rounds: number
}
interface RoomScoreGroup {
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
const stake = ref(10)
const stakes = [10, 20, 50]
const fillAi = ref(true)
const joinCode = ref('')
const roomKeyword = ref('')
const rooms = ref<RoomSummary[]>([])
const roomsLoading = ref(false)
const busy = ref(false)
const showNewConfirm = ref(false)
const showRecords = ref(false)
const recordsLoading = ref(false)
const recordsError = ref('')
const recordKeyword = ref('')
const roomRecords = ref<RoomScoreGroup[]>([])
const expandedRooms = ref<string[]>([])
let pendingAction: (() => void) | null = null
let pollTimer: any = null
let busyTimer: any = null

const floaters = [
  { symbol: '♠', label: 'A', red: false, style: { left: '6%', top: '16%', animationDelay: '0s', animationDuration: '8s' } },
  { symbol: '♥', label: 'K', red: true, style: { left: '15%', top: '68%', animationDelay: '1.2s', animationDuration: '10s' } },
  { symbol: '♣', label: '7', red: false, style: { left: '82%', top: '12%', animationDelay: '0.6s', animationDuration: '9s' } },
  { symbol: '♦', label: 'A', red: true, style: { left: '88%', top: '62%', animationDelay: '2s', animationDuration: '11s' } },
  { symbol: '★', label: '王', red: true, style: { left: '74%', top: '78%', animationDelay: '1.5s', animationDuration: '12s' } },
  { symbol: '♠', label: '2', red: false, style: { left: '24%', top: '8%', animationDelay: '0.3s', animationDuration: '9.5s' } }
]

function pickStake(s: number) {
  sfx.unlock()
  sfx.play('click')
  stake.value = s
}
function setBusy(v: boolean) {
  busy.value = v
  clearTimeout(busyTimer)
  if (v) busyTimer = setTimeout(() => { busy.value = false }, 2500)
}

const filteredRoomRecords = computed(() => {
  const kw = recordKeyword.value.trim().toLowerCase()
  if (!kw) return roomRecords.value
  return roomRecords.value.filter((r) =>
    (r.roomCode || '').toLowerCase().includes(kw) || r.roomId.toLowerCase().includes(kw)
  )
})

function fmtScore(v: number): string {
  return v > 0 ? `+${v}` : String(v)
}
function fmtWinLoss(v: number): string {
  if (v > 0) return `赢 +${v} 分`
  if (v < 0) return `输 ${v} 分`
  return '平 0 分'
}
function fmtTime(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function toggleRecordRoom(roomId: string) {
  const idx = expandedRooms.value.indexOf(roomId)
  if (idx >= 0) expandedRooms.value.splice(idx, 1)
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
    if (!expandedRooms.value.length && roomRecords.value.length) {
      expandedRooms.value = [roomRecords.value[0].roomId]
    }
  } catch {
    recordsError.value = '网络异常，请稍后重试'
  } finally {
    recordsLoading.value = false
  }
}
function openRecords() {
  sfx.unlock()
  sfx.play('click')
  showRecords.value = true
  loadRecords()
}
function onLogout() {
  sfx.unlock()
  sfx.play('click')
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
    store.createRoom(stake.value, fillAi.value)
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
    const room = list.find((r) => r.humans < 4 && r.total < 4) || list.find((r) => r.humans < 4) || list[0]
    if (room) {
      store.joinRoom(room.roomCode)
      return
    }
  } catch { /* ignore */ }
  store.createRoom(stake.value, true)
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
    store.startSolo(stake.value)
  })
}
function forceNew() {
  showNewConfirm.value = false
  store.abandonPausedRoom()
  const fn = pendingAction
  pendingAction = null
  if (fn) fn()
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
  const url = '/api/v1/rooms' + (keyword ? `?keyword=${encodeURIComponent(keyword)}` : '')
  const res = await fetch(url)
  const data = await res.json()
  const list: RoomSummary[] = Array.isArray(data?.rooms) ? data.rooms : []
  return list
}
async function fetchRooms() {
  roomsLoading.value = true
  try {
    rooms.value = await loadRooms(roomKeyword.value.trim())
  } catch {
    rooms.value = []
  } finally {
    roomsLoading.value = false
  }
}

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
  window.addEventListener('beforeunload', () => clearInterval(pollTimer))
})

onBeforeUnmount(() => {
  clearInterval(pollTimer)
  clearTimeout(busyTimer)
})
</script>
