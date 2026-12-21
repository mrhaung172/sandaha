import { defineStore, acceptHMRUpdate } from 'pinia'
import { computed, reactive, ref } from 'vue'
import { ws } from '../api/ws'
import { sortHand, cardGroup } from '../data/cards'
import { playOptions } from '../games/sandaha/play'
import type { PaohuziView } from '../games/paohuzi/types'
import type { GameId } from '../games/registry'
import { sfx } from '../game/audio'
import { announceBid, announceCardPlay } from '../game/voice'

export type ViewName = 'lobby' | 'room' | 'table'

export interface SeatInfo {
  seat: number
  userId: number
  nickname: string
  robot: boolean
  aiLevel?: string
  online: boolean
  score?: number
  ready?: boolean
  isOwner?: boolean
}

export interface RoomSummary {
  gameType: GameId
  redBlack: boolean
  roomId: string
  roomCode: string
  baseStake: number
  status: string
  roundNo: number
  ownerSeat: number
  ownerUserId?: number
  owner: string
  fillAi: boolean
  humans: number
  total: number
  createdAt: number
}

export interface UiState {
  selected: number[]
  burySelected: number[]
  toast: string
  toastKind: 'info' | 'error' | 'success' | 'gold'
  toastId: number
  resultVisible: boolean
  undercutReveal: any
  lastBidResult: any
  lastPlayed: any
  lastTrickResult: any
  playTick: number
  trickTick: number
  undercutTick: number
  snapshotTick: number
  logs: string[]
}

const LS = {
  nick: 'sd_nick',
  room: 'sd_room',
  paused: 'sd_paused',
  uid: 'sd_uid'
}

export interface PausedRoomInfo {
  gameType: string
  roomId: string
  roomCode: string
  baseStake: number
  roundNo: number
}

function loadPausedRoom(): PausedRoomInfo | null {
  try {
    const raw = localStorage.getItem(LS.paused)
    if (!raw) return null
    const v = JSON.parse(raw)
    if (v && typeof v.roomId === 'string' && v.roomId) return v
  } catch { /* ignore */ }
  return null
}

export const useGameStore = defineStore('game', () => {
  // ---------- 登录/连接 ----------
  const token = ref('')
  const nickname = ref(localStorage.getItem(LS.nick) || '')
  const userId = ref(0)
  const coin = ref(0)
  const view = ref<ViewName>('lobby')
  const wsStatus = ref<'disconnected' | 'connecting' | 'open'>('disconnected')
  const loggedIn = ref(false)
  const authChecked = ref(false)
  const authBusy = ref(false)
  const authError = ref('')
  const gateChecked = ref(false)
  const gatePassed = ref(false)
  const gateBusy = ref(false)
  const gateError = ref('')
  const gateChallenge = ref<{ id: string; issuedAt: number } | null>(null)
  const pausedRoom = ref<PausedRoomInfo | null>(loadPausedRoom())
  let wired = false
  let wantCreate: { baseStake: number; aiSeats: number; fillAi: boolean; autoStart: boolean; gameType: GameId; redBlack: boolean } | null = null
  let pendingJoin: string | null = null
  let enteringMode: 'auto' | 'solo' | 'room' = 'auto'
  let expectingRoomEntry = false
  let resumeRoomId = ''
  let toastTimer: any = null
  let finishSeq = 0
  let trickToken = 0

  // ---------- 房间 ----------
  const room = reactive({
    roomId: '',
    roomCode: '',
    baseStake: 10,
    ruleProfileId: 'hunan_standard',
    ownerSeat: 0,
    ownerUserId: 0,
    yourSeat: 0,
    roundNo: 0,
    status: 'WAITING',
    fillAi: true,
    /** 玩法标识（服务端未下发时默认三打哈），用于选择牌桌模块 */
    gameType: 'sandaha',
    redBlack: true,
    seats: [] as SeatInfo[]
  })

  // ---------- 对局 ----------
  const game = reactive({
    paohuzi: null as PaohuziView | null,
    phase: '',
    gameId: '',
    dealerSeat: -1,
    bidScore: 0,
    firstBidSeat: 0,
    currentLowest: 0,
    currentBidder: -1,
    bidActions: [-1, -1, -1, -1] as number[],
    forcedBid: false,
    trump: null as string | null,
    hand: [] as number[],
    handCounts: [0, 0, 0, 0] as number[],
    bottom: [] as number[],
    /** 庄家自己扣下的 8 张底牌（仅庄家可见，记牌器中展示） */
    myBuried: [] as number[],
    currentTrick: [] as Array<{ seat: number; cardIds: number[]; kind?: number; pattern?: any }>,
    // 2D 牌桌展示用：本轮打出的牌保留一段时间，直到下一轮新牌打出
    tablePlays: [] as Array<{ seat: number; cardIds: number[]; kind?: number; pattern?: any }>,
    awaitingNewTrick: false,
    trickWinnerSeat: -1,
    trickWinnerPoints: 0,
    // 可出牌提示（服务端私有下发）：selectable=null 表示全部可选；mandatory 为必须选中的牌
    selectable: null as number[] | null,
    mandatory: [] as number[],
    leadGroup: -1,
    mustPlayCount: 0,
    // 历史出牌记录（记牌器）
    historyTricks: [] as Array<{
      trickNo: number
      winnerSeat: number
      points: number
      plays: Array<{ seat: number; cardIds: number[] }>
    }>,
    trickNo: 0,
    turnSeat: -1,
    deadline: 0,
    trustee: [0, 0, 0, 0] as number[],
    online: [0, 0, 0, 0] as number[],
    xianTrickPoints: 0,
    zhuangTrickPoints: 0,
    firstPlayDone: false,
    settlement: null as any,
    nextFirstBidSeat: 0,
    surrender: false
  })

  const ui = reactive<UiState>({
    selected: [],
    burySelected: [],
    toast: '',
    toastKind: 'info',
    toastId: 0,
    resultVisible: false,
    undercutReveal: null,
    lastBidResult: null,
    lastPlayed: null,
    lastTrickResult: null,
    playTick: 0,
    trickTick: 0,
    undercutTick: 0,
    snapshotTick: 0,
    logs: []
  })

  // ---------- computed ----------
  const sortedHand = computed(() => sortHand(game.hand, game.trump))
  const isDealer = computed(() => game.dealerSeat === room.yourSeat)
  const myTurn = computed(() => game.phase === 'PLAYING' && game.turnSeat === room.yourSeat)
  const canPlay = computed(() => myTurn.value && game.trustee[room.yourSeat] !== 1)
  const playPending = ref(false)
  const play = computed(() => playOptions(
    game.hand, ui.selected, game.trump, game.leadGroup, game.mustPlayCount,
    game.currentTrick[0]?.pattern?.tractorLengths ?? [], game.selectable
  ))
  const canSubmit = computed(() => canPlay.value && wsStatus.value === 'open' && !playPending.value && play.value.canSubmit)
  const canBury = computed(() => game.phase === 'BURY_BOTTOM' && isDealer.value && game.trustee[room.yourSeat] !== 1)
  const isMyBidTurn = computed(() => game.phase === 'BIDDING' && game.currentBidder === room.yourSeat)
  const isMyDeclareTurn = computed(() => game.phase === 'DECLARE_TRUMP' && isDealer.value)
  const canSurrender = computed(() => {
    if (!isDealer.value || game.trustee[room.yourSeat] === 1) return false
    if (game.surrender) return false
    if (game.phase === 'DECLARE_TRUMP' || game.phase === 'BURY_BOTTOM') return true
    return game.phase === 'PLAYING' && !game.firstPlayDone && game.currentTrick.length === 0
  })
  const mySeatInfo = computed(() => room.seats.find((s) => s.seat === room.yourSeat) || null)
  const myRoomScore = computed(() => mySeatInfo.value?.score ?? 0)
  const isRoomOwner = computed(() => room.ownerSeat === room.yourSeat)
  function seatScore(seat: number): number {
    const s = room.seats.find((x) => x.seat === seat)
    return s?.score ?? 0
  }
  const phaseLabel = computed(() => {
    switch (game.phase) {
      case 'BIDDING': return '叫分'
      case 'DECLARE_TRUMP': return '定主'
      case 'BURY_BOTTOM': return '扣底'
      case 'PLAYING': return `第${game.trickNo}轮`
      case 'FINISHED': return '已结束'
      default: return ''
    }
  })
  const trumpLabel = computed(() => {
    if (!game.trump) return ''
    if (game.trump === 'NONE') return '无主'
    const map: Record<string, string> = { SPADE: '黑桃 ♠', HEART: '红桃 ♥', CLUB: '梅花 ♣', DIAMOND: '方片 ♦' }
    return map[game.trump] || game.trump
  })

  // ---------- toast ----------
  function toast(text: string, kind: UiState['toastKind'] = 'info', dur = 2600) {
    ui.toast = text
    ui.toastKind = kind
    ui.toastId++
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { if (ui.toast === text) ui.toast = '' }, dur)
  }

  function pushLog(text: string) {
    ui.logs.unshift(text)
    if (ui.logs.length > 30) ui.logs.pop()
  }

  function seatName(seat: number): string {
    const s = room.seats.find((x) => x.seat === seat)
    if (!s) return `座位${seat + 1}`
    return s.seat === room.yourSeat ? `${s.nickname}(我)` : s.nickname
  }

  // ---------- 启动与登录 ----------
  function init() {
    if (wired) return
    wired = true
    ws.onStatus((s) => { wsStatus.value = s })
    ws.onOpen(() => { wsStatus.value = 'open'; doLogin() })
    ws.onMessage(handleMessage)
    checkGate()
  }

  async function refreshGateChallenge() {
    try {
      const res = await fetch('/api/v1/gate/status', { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (data?.passed) {
        gatePassed.value = true
        gateChallenge.value = null
        return
      }
      gatePassed.value = false
      gateChallenge.value = data?.challenge
        ? { id: data.challenge.id, issuedAt: data.challenge.issuedAt }
        : null
    } catch { /* ignore */ }
  }

  async function checkGate() {
    gateError.value = ''
    try {
      const res = await fetch('/api/v1/gate/status', { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      gatePassed.value = !!data?.passed
      gateChallenge.value = data?.challenge
        ? { id: data.challenge.id, issuedAt: data.challenge.issuedAt }
        : null
      if (gatePassed.value) restoreSession()
    } catch {
      gatePassed.value = false
      gateError.value = '网络异常，请稍后重试'
    } finally {
      gateChecked.value = true
    }
  }

  async function verifyGate(password: string, proof: { clicked: boolean; pressMs: number; elapsedMs: number }) {
    if (gateBusy.value) return false
    const pwd = password ?? ''
    if (!pwd) {
      gateError.value = '请输入访问密码'
      return false
    }
    if (!gateChallenge.value) await refreshGateChallenge()
    if (gatePassed.value) return true
    if (!gateChallenge.value) {
      gateError.value = '验证已过期，请刷新重试'
      return false
    }
    gateBusy.value = true
    gateError.value = ''
    try {
      const res = await fetch('/api/v1/gate/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: pwd,
          challengeId: gateChallenge.value.id,
          clicked: !!proof.clicked,
          pressMs: Math.round(proof.pressMs || 0),
          elapsedMs: Math.round(proof.elapsedMs || 0)
        })
      })
      const data = await res.json().catch(() => ({}))
      if (data?.challenge) {
        gateChallenge.value = { id: data.challenge.id, issuedAt: data.challenge.issuedAt }
      }
      if (!res.ok || !data?.ok) {
        gateError.value = data?.msg || '验证失败，请重试'
        return false
      }
      gatePassed.value = true
      gateError.value = ''
      gateChallenge.value = null
      authChecked.value = false
      restoreSession()
      return true
    } catch {
      gateError.value = '网络异常，请稍后重试'
      return false
    } finally {
      gateBusy.value = false
    }
  }

  async function restoreSession() {
    try {
      const res = await fetch('/api/v1/auth/me', { credentials: 'same-origin' })
      if (res.status === 403) {
        gatePassed.value = false
        await refreshGateChallenge()
        return
      }
      const data = await res.json()
      if (data?.authenticated && data.user) {
        applyUser(data.user, data.token || '')
        connectAfterAuth()
      }
    } catch { /* 网络异常时停留在登录页 */ } finally {
      authChecked.value = true
    }
  }

  function applyUser(user: any, tkn = '') {
    const uid = Number(user?.id ?? user?.userId ?? 0)
    const prevUid = Number(localStorage.getItem(LS.uid) || '0')
    if (uid && prevUid !== uid) {
      clearPaused()
      localStorage.removeItem(LS.room)
    }
    if (uid) localStorage.setItem(LS.uid, String(uid))
    userId.value = uid
    nickname.value = user?.nickname || user?.username || ''
    coin.value = Number(user?.coin ?? 0)
    if (tkn) token.value = tkn
    if (nickname.value) localStorage.setItem(LS.nick, nickname.value)
    loggedIn.value = true
  }

  function connectAfterAuth() {
    const storedRoom = localStorage.getItem(LS.room) || ''
    if (storedRoom) {
      resumeRoomId = storedRoom
      expectingRoomEntry = true
    }
    ws.connect()
  }

  async function login(rawUsername: string) {
    const name = rawUsername.trim()
    if (!name) {
      authError.value = '请输入用户名'
      return false
    }
    authBusy.value = true
    authError.value = ''
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: name })
      })
      if (res.status === 403) {
        gatePassed.value = false
        gateChecked.value = true
        await refreshGateChallenge()
        return false
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        authError.value = data?.msg || '登录失败，请重试'
        return false
      }
      applyUser(data.user, data.token || '')
      connectAfterAuth()
      return true
    } catch {
      authError.value = '网络异常，请稍后重试'
      return false
    } finally {
      authBusy.value = false
    }
  }

  async function logout() {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' })
    } catch { /* ignore */ }
    ws.close()
    loggedIn.value = false
    token.value = ''
    userId.value = 0
    coin.value = 0
    goLobbyLocal()
    clearPaused()
    localStorage.removeItem(LS.room)
    localStorage.removeItem(LS.uid)
  }

  function doLogin() {
    const data: Record<string, any> = {}
    if (token.value) data.token = token.value
    const resume = resumeRoomId || ((view.value === 'table' || view.value === 'room') && room.roomId ? room.roomId : '')
    if (resume) data.resumeRoomId = resume
    ws.send(1001, data)
  }

  function savePaused(info: PausedRoomInfo) {
    pausedRoom.value = info
    localStorage.setItem(LS.paused, JSON.stringify(info))
  }

  function clearPaused() {
    pausedRoom.value = null
    localStorage.removeItem(LS.paused)
  }

  function startSolo(baseStake: number, gameType: GameId = 'sandaha', redBlack = true) {
    wantCreate = { baseStake, aiSeats: 3, fillAi: true, autoStart: true, gameType, redBlack }
    pendingJoin = null
    beginEntry('solo')
  }

  function beginEntry(mode: 'solo' | 'room') {
    if (!loggedIn.value) {
      toast('请先登录', 'error', 1800)
      return
    }
    sfx.unlock()
    enteringMode = mode
    expectingRoomEntry = true
    resumeRoomId = ''
    localStorage.removeItem(LS.room)
    if (wsStatus.value === 'open') doLogin()
    else ws.connect()
  }

  /** 创建多人房间（等待其他玩家加入） */
  function createRoom(baseStake: number, fillAi: boolean, gameType: GameId = 'sandaha', redBlack = true) {
    wantCreate = { baseStake, aiSeats: 0, fillAi, autoStart: false, gameType, redBlack }
    pendingJoin = null
    beginEntry('room')
  }

  /** 通过房间号/房间ID加入多人房间 */
  function joinRoom(code: string) {
    const c = code.trim()
    if (!c) { toast('请输入房间号', 'error', 1600); return }
    wantCreate = null
    pendingJoin = c
    beginEntry('room')
  }

  /** 离开房间（等待中/已结束）：回到大厅 */
  function leaveRoom() {
    try { ws.send(1005, {}) } catch { /* ignore */ }
    goLobbyLocal()
  }

  function setReady(ready: boolean) {
    ws.send(1004, { ready })
  }
  function kickPlayer(seat: number) {
    ws.send(1006, { seat })
  }
  function dissolveRoom() {
    ws.send(1007, {})
  }
  function deleteRoom(roomCode: string) {
    ws.send(1013, { roomCode })
  }
  function resetScores() {
    ws.send(1014, {})
  }
  function startRoomGame() {
    ws.send(1008, {})
  }

  /** 放弃暂离的旧对局（强制新开/加入新房间时） */
  function abandonPausedRoom() {
    const old = pausedRoom.value
    if (old) {
      try { ws.send(1005, { roomId: old.roomId }) } catch { /* ignore */ }
    }
    clearPaused()
  }

  function resetGameState() {
    playPending.value = false
    game.paohuzi = null
    finishSeq++
    trickToken++
    game.tablePlays = []
    game.awaitingNewTrick = false
    game.trickWinnerSeat = -1
    game.trickWinnerPoints = 0
    game.selectable = null
    game.mandatory = []
    game.leadGroup = -1
    game.mustPlayCount = 0
    game.historyTricks = []
    game.phase = ''
    game.gameId = ''
    game.dealerSeat = -1
    game.bidScore = 0
    game.firstBidSeat = 0
    game.currentLowest = 0
    game.currentBidder = -1
    game.bidActions = [-1, -1, -1, -1]
    game.forcedBid = false
    game.trump = null
    game.hand = []
    game.handCounts = [0, 0, 0, 0]
    game.bottom = []
    game.myBuried = []
    game.currentTrick = []
    game.trickNo = 0
    game.turnSeat = -1
    game.deadline = 0
    game.trustee = [0, 0, 0, 0]
    game.xianTrickPoints = 0
    game.zhuangTrickPoints = 0
    game.firstPlayDone = false
    game.settlement = null
    game.nextFirstBidSeat = 0
    game.surrender = false
    ui.selected = []
    ui.burySelected = []
    ui.resultVisible = false
    ui.undercutReveal = null
    ui.lastBidResult = null
    ui.lastPlayed = null
    ui.lastTrickResult = null
  }

  function goLobbyLocal() {
    expectingRoomEntry = false
    enteringMode = 'auto'
    view.value = 'lobby'
    resumeRoomId = ''
    localStorage.removeItem(LS.room)
    resetGameState()
    room.roomId = ''
    room.roomCode = ''
    room.seats = []
    room.status = 'WAITING'
    room.roundNo = 0
    room.fillAi = true
  }

  function backToLobby() {
    try { ws.send(1005, {}) } catch { /* ignore */ }
    goLobbyLocal()
  }

  /** 对局中退出：暂离保留对局，大厅显示“继续对局”按钮 */
  function pauseAndExit() {
    const active = ['BIDDING', 'DECLARE_TRUMP', 'BURY_BOTTOM', 'PLAYING'].includes(game.phase)
    if (!room.roomId || !active) {
      backToLobby()
      return
    }
    savePaused({
      gameType: room.gameType,
      roomId: room.roomId,
      roomCode: room.roomCode,
      baseStake: room.baseStake,
      roundNo: room.roundNo || 1
    })
    try { ws.send(1012, {}) } catch { /* ignore */ }
    goLobbyLocal()
  }

  /** 从大厅回到暂离的旧对局 */
  function resumePausedGame() {
    const info = pausedRoom.value
    if (!info) return
    expectingRoomEntry = true
    enteringMode = 'auto'
    resumeRoomId = info.roomId
    if (wsStatus.value === 'open') doLogin()
    else ws.connect()
  }

  /** 强制新开：先结束/放弃旧对局，再创建新房间 */
  function startSoloForce(baseStake: number) {
    abandonPausedRoom()
    startSolo(baseStake)
  }

  // ---------- 操作 ----------
  function bid(score: number) {
    // 叫分音效由 BID_RESULT 广播统一播报（“80分” / “不叫”）
    ws.send(1101, { score })
  }
  function declareTrump(trump: string) {
    sfx.play('trump')
    ws.send(1102, { trump })
  }
  function confirmBury() {
    if (ui.burySelected.length !== 8) {
      toast('请选择 8 张牌扣底', 'error')
      return
    }
    sfx.play('click')
    ws.send(1103, { cardIds: [...ui.burySelected] })
  }
  function applyProvisionalHint() {
    if (!(game.phase === 'PLAYING' && game.turnSeat === room.yourSeat)) {
      game.selectable = null
      game.mandatory = []
      return
    }
    if (game.leadGroup >= 0 && game.mustPlayCount > 0) {
      const hg = game.hand.filter((id) => cardGroup(id, game.trump) === game.leadGroup)
      if (hg.length >= game.mustPlayCount) {
        game.selectable = hg
        game.mandatory = []
      } else {
        game.selectable = [...game.hand]
        game.mandatory = hg
      }
    } else {
      game.selectable = [...game.hand]
      game.mandatory = []
    }
    ui.selected = game.mandatory.length ? [...game.mandatory] : []
  }

  function toggleCard(id: number) {
    if (canBury.value) {
      const idx = ui.burySelected.indexOf(id)
      if (idx >= 0) {
        ui.burySelected.splice(idx, 1)
        sfx.play('deselect')
      } else if (ui.burySelected.length < 8) {
        ui.burySelected.push(id)
        sfx.play('select')
      } else {
        toast('最多扣 8 张底牌', 'info', 1500)
      }
      return
    }
    if (canPlay.value && !playPending.value) {
      if (game.mandatory.includes(id)) {
        toast('该牌为必出牌，不能取消', 'info', 1200)
        return
      }
      if (!play.value.allowed.includes(id)) return
      const idx = ui.selected.indexOf(id)
      if (idx >= 0) {
        ui.selected.splice(idx, 1)
        sfx.play('deselect')
      } else {
        const need = game.mustPlayCount
        if (need > 0 && ui.selected.length >= need) {
          const replaceIdx = [...ui.selected].reverse().findIndex((x) => !game.mandatory.includes(x))
          if (replaceIdx >= 0) {
            ui.selected.splice(ui.selected.length - 1 - replaceIdx, 1)
          } else {
            return
          }
        }
        ui.selected.push(id)
        sfx.play('select')
      }
    }
  }
  function clearSelection() {
    ui.selected = [...game.mandatory]
  }
  function hintSelect() {
    if (!canPlay.value || playPending.value || !play.value.suggested.length) return
    ui.selected = [...play.value.suggested]
    sfx.play('click')
  }
  function playSelected() {
    if (!canSubmit.value) return
    playPending.value = true
    ws.send(1104, { cardIds: [...ui.selected] })
  }

  function paohuziAction(choice: number) {
    if (!canPlay.value || !game.paohuzi || playPending.value || wsStatus.value !== 'open') return
    playPending.value = true
    ws.send(1110, { gameId: game.gameId, step: game.paohuzi.step, choice })
  }

  function surrender() {
    ws.send(1105, {})
  }
  function toggleTrustee() {
    const cur = game.trustee[room.yourSeat] === 1
    ws.send(1106, { auto: !cur })
  }
  function startAgain() {
    ui.resultVisible = false
    ws.send(1008, {})
  }

  // ---------- 消息处理 ----------
  function handleMessage(cmd: number, data: any, msgRoomId: string) {
    // 防御：忽略不属于当前房间的广播（退房/新建房间后旧房间残留事件）
    if (msgRoomId) {
      if (room.roomId) {
        if (msgRoomId !== room.roomId) return
      } else {
        if (!expectingRoomEntry) return
        if (cmd !== 2001 && cmd !== 2040) return
      }
    }
    switch (cmd) {
      case 1001: { // LOGIN_OK
        if (data.token) token.value = data.token
        userId.value = data.userId
        coin.value = data.coin
        if (data.nickname) {
          nickname.value = data.nickname
          localStorage.setItem(LS.nick, data.nickname)
        }
        loggedIn.value = true
        // 恢复成功后服务端主动发房间状态和快照，不重复拉取以免清空刚选好的牌。
        if (data.resumed === false) {
          if (pausedRoom.value?.roomId === resumeRoomId) clearPaused()
          goLobbyLocal()
          toast('无法恢复原房间，请重新加入', 'info')
          break
        }
        if (wantCreate) {
          const wc = wantCreate
          wantCreate = null
          ws.send(1002, wc)
        } else if (pendingJoin) {
          const code = pendingJoin
          pendingJoin = null
          ws.send(1003, { roomCode: code })
        }
        break
      }
      case 2001: { // ROOM_STATE
        applyRoomState(data)
        if (data.seats?.some((s: SeatInfo) => s.userId === userId.value && !s.robot)) {
          expectingRoomEntry = false
          resumeRoomId = ''
          clearPaused()
          localStorage.setItem(LS.room, room.roomId)
          if (data.status === 'WAITING') {
            // 人机练习首帧不切到房间等待页，等 GAME_START 直接进牌桌
            if (enteringMode !== 'solo') view.value = 'room'
          } else {
            view.value = 'table'
            enteringMode = 'auto'
          }
        }
        break
      }
      case 2010: { // GAME_START
        view.value = 'table'
        enteringMode = 'auto'
        if (room.roomId) localStorage.setItem(LS.room, room.roomId)
        clearPaused()
        resetGameState()
        room.roundNo = data.roundNo
        room.status = 'PLAYING'
        if (data.roomCode) room.roomCode = data.roomCode
        if (typeof data.baseStake === 'number') room.baseStake = data.baseStake
        if (Array.isArray(data.seats)) room.seats = data.seats
        game.phase = 'BIDDING'
        game.gameId = data.gameId || ''
        game.firstBidSeat = data.firstBidSeat
        game.currentLowest = 0
        game.bidActions = [-1, -1, -1, -1]
        ui.resultVisible = false
        break
      }
      case 2011: { // DEAL
        game.hand = data.hand || []
        game.handCounts = data.handCounts || [0, 0, 0, 0]
        game.firstBidSeat = data.firstBidSeat
        game.deadline = data.deadline || 0
        game.phase = 'BIDDING'
        ui.selected = []
        ui.burySelected = []
        sfx.play('deal')
        break
      }
      case 2012: { // BID_TURN
        game.phase = 'BIDDING'
        game.currentBidder = data.seat
        game.currentLowest = data.currentLowest ?? 0
        game.deadline = data.deadline || 0
        game.forcedBid = !!data.forced
        if (data.seat === room.yourSeat) sfx.play('turn')
        break
      }
      case 2013: { // BID_RESULT
        game.bidActions[data.seat] = data.score
        if (data.score > 0) game.currentLowest = data.currentLowest ?? data.score
        ui.lastBidResult = { ...data }
        pushLog(`${seatName(data.seat)} ${data.score > 0 ? '叫 ' + data.score + ' 分' : '不叫'}`)
        announceBid(data.score)
        break
      }
      case 2014: { // DEALER_DECIDED
        game.dealerSeat = data.dealerSeat
        game.bidScore = data.bidScore
        game.phase = 'DECLARE_TRUMP'
        game.deadline = data.deadline || 0
        toast(`${seatName(data.dealerSeat)} 成为庄家，庄分 ${data.bidScore}${data.allPass ? '（全部不叫）' : ''}`, 'gold', 2800)
        pushLog(`${seatName(data.dealerSeat)} 做庄，庄分 ${data.bidScore}`)
        break
      }
      case 2015: { // BOTTOM_TAKEN
        game.phase = 'DECLARE_TRUMP'
        game.deadline = data.deadline || 0
        if (data.hand) game.hand = data.hand
        if (data.bottom) game.bottom = data.bottom
        if (data.handCounts) game.handCounts = data.handCounts
        break
      }
      case 2016: { // TRUMP_DECLARED
        game.trump = data.trump
        game.phase = 'BURY_BOTTOM'
        game.deadline = data.deadline || 0
        sfx.play('trump')
        const t = data.trump === 'NONE' ? '无主' : ({ SPADE: '黑桃', HEART: '红桃', CLUB: '梅花', DIAMOND: '方片' } as any)[data.trump]
        toast(`庄家定主：${t}`, 'gold', 2200)
        pushLog(`主牌：${t}`)
        break
      }
      case 2017: { // BOTTOM_BURIED
        game.phase = 'PLAYING'
        game.deadline = data.deadline || 0
        if (data.hand && game.dealerSeat === room.yourSeat) {
          const after = new Set<number>(data.hand)
          game.myBuried = game.hand.filter((id) => !after.has(id))
          game.bottom = game.myBuried
        }
        if (data.hand) game.hand = data.hand
        if (data.handCounts) game.handCounts = data.handCounts
        game.currentTrick = []
        game.trickNo = 1
        game.firstPlayDone = false
        game.turnSeat = game.dealerSeat
        game.leadGroup = -1
        game.mustPlayCount = 0
        game.selectable = null
        game.mandatory = []
        ui.burySelected = []
        ui.selected = []
        break
      }
      case 2020: { // PLAY_TURN
        playPending.value = false
        game.phase = 'PLAYING'
        game.turnSeat = data.seat
        if (data.trickNo) game.trickNo = data.trickNo
        game.deadline = data.deadline || 0
        if (data.newTrick) game.currentTrick = []
        game.leadGroup = typeof data.leadGroup === 'number' ? data.leadGroup : -1
        game.mustPlayCount = typeof data.mustPlayCount === 'number' ? data.mustPlayCount : 0
        game.selectable = null
        game.mandatory = []
        if (data.seat === room.yourSeat) {
          ui.selected = []
          applyProvisionalHint()
          sfx.play('turn')
        } else {
          ui.selected = []
        }
        break
      }
      case 2025: { // LEGAL_HINT（仅当前出牌玩家收到）
        if (typeof data.seat === 'number' && data.seat !== room.yourSeat) break
        game.selectable = Array.isArray(data.selectable) ? data.selectable : null
        game.mandatory = Array.isArray(data.mandatory) ? data.mandatory : []
        if (typeof data.leadGroup === 'number') game.leadGroup = data.leadGroup
        if (typeof data.mustPlayCount === 'number') game.mustPlayCount = data.mustPlayCount
        if (game.phase === 'PLAYING' && game.turnSeat === room.yourSeat && game.selectable) {
          const allowed = game.selectable
          ui.selected = ui.selected.filter((id) => allowed.includes(id) && !game.mandatory.includes(id))
          for (const m of game.mandatory) if (!ui.selected.includes(m)) ui.selected.push(m)
        }
        break
      }
      case 2026: { // TURN_DEADLINE（重连/取消托管后重置回合计时）
        if (data.deadline) game.deadline = data.deadline
        break
      }
      case 2021: { // CARD_PLAYED
        const actual: number[] = data.cardIds || []
        const isLead = game.currentTrick.length === 0
        game.firstPlayDone = true
        game.turnSeat = -1
        if (game.awaitingNewTrick) {
          // 新一轮的第一张牌打出：清掉上一轮展示牌
          trickToken++
          game.tablePlays = []
          game.awaitingNewTrick = false
          game.trickWinnerSeat = -1
          game.trickWinnerPoints = 0
        }
        game.currentTrick.push({ seat: data.seat, cardIds: actual, kind: data.kind, pattern: data.pattern })
        game.tablePlays.push({ seat: data.seat, cardIds: actual, kind: data.kind, pattern: data.pattern })
        if (data.handCounts) game.handCounts = data.handCounts
        if (data.seat === room.yourSeat) {
          game.hand = game.hand.filter((id) => !actual.includes(id))
          ui.selected = []
          game.selectable = null
          game.mandatory = []
          game.leadGroup = -1
          game.mustPlayCount = 0
        }
        if (data.downgraded) toast(`甩牌失败，已改出${data.pattern.typeLabel}`, 'info', 2200)
        ui.lastPlayed = { ...data, seq: ui.playTick + 1 }
        ui.playTick++
        // 解析器也把跟不出对子、连对时的散牌归到 isThrow，只有首出才播报甩牌。
        const pattern = !isLead && data.pattern?.isThrow ? null : data.pattern
        sfx.playCards({
          seat: data.seat,
          yourSeat: room.yourSeat,
          cardIds: actual,
          kind: data.kind,
          pattern,
          trump: game.trump
        })
        announceCardPlay({ cardIds: actual, kind: data.kind, pattern, trump: game.trump, isLead })
        break
      }
      case 2022: { // TRICK_RESULT
        game.currentTrick = []
        game.selectable = null
        game.mandatory = []
        game.leadGroup = -1
        game.mustPlayCount = 0
        ui.selected = []
        game.historyTricks.push({
          trickNo: data.trickNo,
          winnerSeat: data.winnerSeat,
          points: data.trickPoints,
          plays: (data.plays || []).map((p: any) => ({ seat: p.seat, cardIds: [...(p.cardIds || [])] }))
        })
        game.awaitingNewTrick = true
        game.trickWinnerSeat = data.winnerSeat
        game.trickWinnerPoints = data.trickPoints
        const tok = ++trickToken
        if (!data.gameFinished) {
          setTimeout(() => {
            if (tok === trickToken && game.awaitingNewTrick) {
              game.tablePlays = []
              game.awaitingNewTrick = false
              game.trickWinnerSeat = -1
              game.trickWinnerPoints = 0
            }
          }, 1500)
        }
        if (data.handCounts) game.handCounts = data.handCounts
        game.xianTrickPoints = data.xianTrickPoints ?? game.xianTrickPoints
        game.zhuangTrickPoints = data.zhuangTrickPoints ?? game.zhuangTrickPoints
        game.turnSeat = data.nextLeaderSeat ?? -1
        if (!data.gameFinished) {
          game.deadline = data.nextDeadline || 0
          pushLog(`第 ${data.trickNo} 轮：${seatName(data.winnerSeat)} 赢 ${data.trickPoints} 分`)
        }
        ui.lastTrickResult = { ...data, seq: ui.trickTick + 1 }
        ui.trickTick++
        break
      }
      case 2023: { // TRUSTEE_STATE
        game.trustee[data.seat] = data.auto ? 1 : 0
        if (data.seat === room.yourSeat) toast(data.auto ? '已开启托管，AI 将代你出牌' : '已取消托管', 'info', 2000)
        break
      }
      case 2024: { // UNDERCUT_REVEAL
        ui.undercutReveal = { ...data, seq: ui.undercutTick + 1 }
        ui.undercutTick++
        sfx.play('undercut')
        toast(`抠底成功！底牌 ${data.bottomPoints} 分 × ${data.multiplier}`, 'gold', 3000)
        break
      }
      case 2018: { // SURRENDER_ACCEPTED
        game.surrender = true
        toast('庄家投降', 'info', 2000)
        break
      }
      case 2030: { // GAME_OVER
        if (room.gameType === 'paohuzi') {
          const delta = data.settlement.perSeatDelta[room.yourSeat]
          if (delta) sfx.play(delta > 0 ? 'win' : 'lose')
          break // 跑胡子的胡牌分组和结算随私人快照一起更新
        }
        game.phase = 'FINISHED'
        room.status = 'FINISHED'
        game.settlement = data.settlement
        game.nextFirstBidSeat = data.nextFirstBidSeat ?? 0
        if (Array.isArray(data.seats)) {
          const prev = new Map(room.seats.map((s) => [s.seat, s]))
          room.seats = data.seats.map((s: any) => ({ ...(prev.get(s.seat) || {}), ...s }))
        }
        ui.resultVisible = false
        const mySeq = ++finishSeq
        setTimeout(() => {
          if (finishSeq === mySeq && game.phase === 'FINISHED' && game.settlement) ui.resultVisible = true
        }, ui.undercutReveal ? 1600 : 900)
        const st = data.settlement
        if (st) {
          const myIsXian = room.yourSeat !== st.dealerSeat
          const iWin = myIsXian === st.xianWin
          sfx.play(iWin ? 'win' : 'lose')
          pushLog(`结算：${st.gradeLabel}，闲家 ${st.xianScore} 分（庄分 ${st.bidScore}）${st.earlyFinish ? ' · 大光提前结束' : ''}`)
          if (st.earlyFinish) toast('已锁定大光，本局提前结束', 'gold', 2800)
        }
        break
      }
      case 2005: { // ROOM_DISSOLVED
        toast(data.reason || '房间已解散', 'info', 2600)
        if (pausedRoom.value?.roomId === data.roomId) clearPaused()
        goLobbyLocal()
        break
      }
      case 2006: { // ROOM_KICKED
        toast(data.reason || '你已被移出房间', 'error', 3000)
        if (pausedRoom.value?.roomId === data.roomId) clearPaused()
        goLobbyLocal()
        break
      }
      case 2007: { // SCORE_RESET
        if (Array.isArray(data.seats)) {
          const prev = new Map(room.seats.map((s) => [s.seat, s]))
          room.seats = data.seats.map((s: any) => ({ ...(prev.get(s.seat) || {}), ...s }))
        }
        toast('房间所有积分已重置为 0', 'info', 2200)
        break
      }
      case 2040: { // GAME_SNAPSHOT
        applySnapshot(data)
        break
      }
      case 9001: { // ERROR
        playPending.value = false
        const msg = data.msg || '操作失败'
        toast(msg, 'error', 2600)
        sfx.play('error')
        if (data.code === 10001) {
          loggedIn.value = false
          token.value = ''
          ws.close()
          goLobbyLocal()
          authChecked.value = true
          break
        }
        if ([20001, 20002, 20003, 20004, 20005, 20007, 50000].includes(data.code) && view.value === 'lobby') {
          expectingRoomEntry = false
          enteringMode = 'auto'
          resumeRoomId = ''
          pendingJoin = null
          wantCreate = null
        }
        if (game.phase === 'FINISHED' && game.settlement && !ui.resultVisible) {
          ui.resultVisible = true
        }
        break
      }
      case 2100: { // KICKED
        toast(data.reason || '连接已被顶替', 'error', 3000)
        ws.close()
        goLobbyLocal()
        break
      }
      default:
        break
    }
  }

  function applyRoomState(data: any) {
    room.roomId = data.roomId || room.roomId
    room.roomCode = data.roomCode || ''
    room.baseStake = data.baseStake ?? room.baseStake
    room.ruleProfileId = data.ruleProfileId || 'hunan_standard'
    room.ownerSeat = data.ownerSeat ?? 0
    room.ownerUserId = data.ownerUserId ?? room.ownerUserId
    room.yourSeat = data.yourSeat ?? 0
    room.roundNo = data.roundNo ?? room.roundNo
    room.status = data.status || room.status
    room.fillAi = data.fillAi ?? room.fillAi
    room.gameType = data.gameType || 'sandaha'
    room.redBlack = data.redBlack ?? true
    room.seats = data.seats || []
  }

  function applySnapshot(data: any) {
    playPending.value = false
    applyRoomState(data)
    if (!data.phase) {
      // 等待中的房间快照（对局尚未开始）：停留在房间等待页
      expectingRoomEntry = false
      resumeRoomId = ''
      clearPaused()
      if (room.roomId) localStorage.setItem(LS.room, room.roomId)
      if (room.status === 'WAITING' && enteringMode !== 'solo') view.value = 'room'
      ui.snapshotTick++
      return
    }
    game.phase = data.phase || 'BIDDING'
    game.paohuzi = data.paohuzi ?? null
    game.gameId = data.gameId || ''
    game.dealerSeat = data.dealerSeat ?? -1
    game.bidScore = data.bidScore ?? 0
    game.firstBidSeat = data.firstBidSeat ?? 0
    game.currentLowest = data.currentLowest ?? 0
    game.currentBidder = data.currentBidder ?? -1
    game.forcedBid = !!data.forced
    game.bidActions = data.bidActions || [-1, -1, -1, -1]
    game.trump = data.trump ?? null
    game.hand = data.hand || []
    game.handCounts = data.handCounts || [0, 0, 0, 0]
    game.bottom = data.bottom || []
    game.myBuried = isDealer.value && game.phase === 'PLAYING' ? game.bottom : []
    game.currentTrick = data.currentTrick || []
    game.tablePlays = (data.currentTrick || []).map((t: any) => ({
      seat: t.seat, cardIds: t.cardIds || [], kind: t.kind, pattern: t.pattern
    }))
    game.awaitingNewTrick = false
    game.trickWinnerSeat = -1
    game.trickWinnerPoints = 0
    game.historyTricks = (data.history || []).map((h: any) => ({
      trickNo: h.trickNo,
      winnerSeat: h.winnerSeat,
      points: h.points,
      plays: (h.plays || []).map((p: any) => ({ seat: p.seat, cardIds: [...(p.cardIds || [])] }))
    }))
    game.selectable = Array.isArray(data.selectable) ? data.selectable : null
    game.mandatory = Array.isArray(data.mandatory) ? data.mandatory : []
    const lead0 = (data.currentTrick || [])[0]
    game.leadGroup = typeof data.leadGroup === 'number' ? data.leadGroup
      : (lead0 && lead0.pattern ? lead0.pattern.group : -1)
    game.mustPlayCount = typeof data.mustPlayCount === 'number' ? data.mustPlayCount
      : (lead0 ? (lead0.cardIds ? lead0.cardIds.length : 0) : 0)
    trickToken++
    game.trickNo = data.trickNo ?? 0
    game.turnSeat = data.turnSeat ?? -1
    game.deadline = data.deadline ?? 0
    game.trustee = data.trustee || [0, 0, 0, 0]
    game.online = data.online || [0, 0, 0, 0]
    game.xianTrickPoints = data.xianTrickPoints ?? 0
    game.zhuangTrickPoints = data.zhuangTrickPoints ?? 0
    game.firstPlayDone = !!data.firstPlayDone
    game.settlement = data.settlement ?? null
    game.nextFirstBidSeat = data.nextFirstBidSeat ?? 0
    game.surrender = !!data.surrender
    ui.selected = []
    ui.burySelected = []
    ui.lastPlayed = null
    ui.lastTrickResult = null
    ui.undercutReveal = null
    finishSeq++
    ui.resultVisible = game.phase === 'FINISHED' && !!game.settlement
    if (!game.paohuzi && game.phase === 'PLAYING' && game.turnSeat === room.yourSeat) {
      if (game.selectable == null) {
        applyProvisionalHint()
      } else if (game.mandatory.length) {
        ui.selected = [...game.mandatory]
      }
    }
    view.value = 'table'
    localStorage.setItem(LS.room, room.roomId)
    resumeRoomId = ''
    clearPaused()
    ui.snapshotTick++
  }

  return {
    // state
    nickname, userId, coin, view, wsStatus, loggedIn, authChecked, authBusy, authError,
    gateChecked, gatePassed, gateBusy, gateError, gateChallenge, pausedRoom,
    room, game, ui,
    // computed
    sortedHand, isDealer, myTurn, canPlay, play, playPending, canSubmit, canBury, isMyBidTurn, isMyDeclareTurn, canSurrender,
    mySeatInfo, myRoomScore, isRoomOwner, seatScore, phaseLabel, trumpLabel,
    // actions
    init, verifyGate, login, logout, startSolo, startSoloForce, pauseAndExit, resumePausedGame, clearPaused, abandonPausedRoom,
    createRoom, joinRoom, leaveRoom, setReady, kickPlayer, dissolveRoom, startRoomGame,
    deleteRoom, resetScores,
    bid, declareTrump, confirmBury, toggleCard, clearSelection, hintSelect, playSelected, paohuziAction,
    surrender, toggleTrustee, startAgain, backToLobby, toast, seatName
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useGameStore, import.meta.hot))
}
