import { defineStore, acceptHMRUpdate } from 'pinia'
import { computed, reactive, ref } from 'vue'
import { ws } from '../api/ws'
import { sortHand, cardGroup, cardLevel, CARD_BY_ID } from '../data/cards'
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

// ---------- 出牌提示：合法选牌计算（与服务端 MoveValidator/PatternParser 一致） ----------
function hintCost(id: number, trump: string | null): number {
  const c = CARD_BY_ID[id]
  let cost = 0
  if (cardGroup(id, trump) === 0) cost += 1000
  if (c) cost += c.points * 50 + cardLevel(id, trump)
  return cost
}

function matchTractors(leadLengths: number[], candLengths: number[]): number {
  const rem = [...candLengths]
  let matched = 0
  for (const need of leadLengths) {
    for (let j = 0; j < rem.length; j++) {
      if (rem[j] >= need) {
        rem[j] -= need
        matched += need
        break
      }
    }
  }
  return matched
}

/** 从首门手牌中选 need 张，达到规则要求的最大结构评分（拖拉机/对子优先），同分取低代价牌 */
function pickBestFollow(hg: number[], need: number, leadTractors: number[], trump: string | null): number[] {
  const byType = new Map<number, number[]>()
  for (const id of hg) {
    const key = Math.floor(id / 2)
    const arr = byType.get(key)
    if (arr) arr.push(id)
    else byType.set(key, [id])
  }
  const types = [...byType.values()].map((cards) => ({
    cards: [...cards].sort((a, b) => a - b),
    level: cardLevel(cards[0], trump)
  }))
  const t = types.length
  const avail = types.map((x) => Math.min(2, x.cards.length))
  const levels = types.map((x) => x.level)
  const suffix = new Array<number>(t + 1).fill(0)
  for (let i = t - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + avail[i]
  const chosen = new Array<number>(t).fill(0)
  let bestMatched = -1
  let bestPairs = -1
  let bestCost = Infinity
  let bestVec: number[] | null = null
  let nodes = 0

  const evaluate = () => {
    const pairsAt = new Array<number>(15).fill(0)
    let totalPairs = 0
    let cost = 0
    for (let i = 0; i < t; i++) {
      const c = chosen[i]
      if (!c) continue
      if (c === 2) {
        pairsAt[levels[i]]++
        totalPairs++
      }
      for (let k = 0; k < c; k++) cost += hintCost(types[i].cards[k], trump)
    }
    const candTractors: number[] = []
    let l = 0
    while (l < pairsAt.length) {
      if (pairsAt[l] >= 1) {
        const start = l
        while (l < pairsAt.length && pairsAt[l] >= 1) l++
        const len = l - start
        if (len >= 2) candTractors.push(len)
      } else {
        l++
      }
    }
    candTractors.sort((a, b) => b - a)
    const matched = matchTractors(leadTractors, candTractors)
    const better = matched > bestMatched
      || (matched === bestMatched && (totalPairs > bestPairs
        || (totalPairs === bestPairs && cost < bestCost)))
    if (better) {
      bestMatched = matched
      bestPairs = totalPairs
      bestCost = cost
      bestVec = chosen.slice()
    }
  }

  const dfs = (idx: number, remaining: number) => {
    if (nodes++ > 250000) return
    if (remaining === 0) {
      evaluate()
      return
    }
    if (idx >= t || suffix[idx] < remaining) return
    const maxTake = Math.min(avail[idx], remaining)
    for (let c = 0; c <= maxTake; c++) {
      chosen[idx] = c
      dfs(idx + 1, remaining - c)
    }
    chosen[idx] = 0
  }
  dfs(0, need)

  if (!bestVec) return hg.slice(0, need)
  const vec = bestVec
  const out: number[] = []
  for (let i = 0; i < t; i++) {
    for (let k = 0; k < vec[i]; k++) out.push(types[i].cards[k])
  }
  return out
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
  let wantCreate: { baseStake: number; aiSeats: number; fillAi: boolean; autoStart: boolean } | null = null
  let pendingJoin: string | null = null
  let enteringMode: 'auto' | 'solo' | 'room' = 'auto'
  let expectingRoomEntry = false
  let resumeRoomId = ''
  let resumeTimer: any = null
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
    seats: [] as SeatInfo[]
  })

  // ---------- 对局 ----------
  const game = reactive({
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
  const canBury = computed(() => game.phase === 'BURY_BOTTOM' && isDealer.value)
  const isMyBidTurn = computed(() => game.phase === 'BIDDING' && game.currentBidder === room.yourSeat)
  const isMyDeclareTurn = computed(() => game.phase === 'DECLARE_TRUMP' && isDealer.value)
  const canSurrender = computed(() => {
    if (!isDealer.value) return false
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
      case 'BIDDING': return '叫分抢庄'
      case 'DECLARE_TRUMP': return '庄家定主'
      case 'BURY_BOTTOM': return '庄家扣底'
      case 'PLAYING': return `第 ${game.trickNo} 轮`
      case 'FINISHED': return '本局结束'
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

  function startSolo(baseStake: number) {
    if (!loggedIn.value) {
      toast('请先登录', 'error', 1800)
      return
    }
    sfx.unlock()
    wantCreate = { baseStake, aiSeats: 3, fillAi: true, autoStart: true }
    pendingJoin = null
    enteringMode = 'solo'
    expectingRoomEntry = true
    resumeRoomId = ''
    localStorage.removeItem(LS.room)
    if (wsStatus.value === 'open') {
      doLogin()
    } else {
      ws.connect()
    }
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
  function createRoom(baseStake: number, fillAi: boolean) {
    wantCreate = { baseStake, aiSeats: 0, fillAi, autoStart: false }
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
    clearTimeout(resumeTimer)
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
    if (canPlay.value) {
      if (game.mandatory.includes(id)) {
        toast('该牌为必出牌，不能取消', 'info', 1200)
        return
      }
      if (Array.isArray(game.selectable) && !game.selectable.includes(id)) {
        return
      }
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
    if (!canPlay.value) return
    const hand = game.hand
    if (!hand.length) return
    const trump = game.trump
    const need = game.mustPlayCount
    let chosen: number[]
    if (game.leadGroup < 0 || need <= 0) {
      // 首出：任选一张单张都合法，提示最小代价的一张
      let best = hand[0]
      let bestCost = hintCost(best, trump)
      for (const id of hand) {
        const cost = hintCost(id, trump)
        if (cost < bestCost || (cost === bestCost && id < best)) {
          best = id
          bestCost = cost
        }
      }
      chosen = [best]
    } else {
      const hg = hand.filter((id) => cardGroup(id, trump) === game.leadGroup)
      if (hg.length < need) {
        // 首门不足：首门牌全出，再按低代价补齐
        chosen = [...hg]
        const picked = new Set(chosen)
        const fillers = hand
          .filter((id) => !picked.has(id))
          .sort((a, b) => hintCost(a, trump) - hintCost(b, trump) || a - b)
        for (const id of fillers) {
          if (chosen.length >= need) break
          chosen.push(id)
        }
      } else {
        // 首门充足：仅从服务端可选牌中挑选，并满足最大结构评分
        const allowed = Array.isArray(game.selectable) ? new Set(game.selectable) : null
        const pool = allowed ? hg.filter((id) => allowed.has(id)) : hg
        const target = pool.length >= need ? pool : hg
        const leadPattern = game.currentTrick[0]?.pattern
        const leadTractors: number[] = Array.isArray(leadPattern?.tractorLengths)
          ? leadPattern.tractorLengths
          : []
        chosen = pickBestFollow(target, need, leadTractors, trump)
      }
    }
    if (chosen.length) {
      ui.selected = chosen
      sfx.play('click')
    }
  }
  function playSelected() {
    if (!canPlay.value || ui.selected.length === 0) return
    // 出牌音效由 CARD_PLAYED 广播按牌型/牌值统一触发，避免点击声与落牌声叠在一起
    ws.send(1104, { cardIds: [...ui.selected] })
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
        if (wantCreate) {
          const wc = wantCreate
          wantCreate = null
          ws.send(1002, { aiSeats: wc.aiSeats, baseStake: wc.baseStake, fillAi: wc.fillAi, autoStart: wc.autoStart })
        } else if (pendingJoin) {
          const code = pendingJoin
          pendingJoin = null
          ws.send(1003, { roomCode: code })
        }
        if (view.value === 'table' && room.roomId) {
          // 断线重连/服务重启后主动拉取一次最新房间状态与快照，避免错过恢复竞态
          ws.send(1009, { roomId: room.roomId })
        }
        if (resumeRoomId) {
          const rid = resumeRoomId
          clearTimeout(resumeTimer)
          resumeTimer = setTimeout(() => {
            if (view.value === 'lobby' && resumeRoomId === rid) {
              resumeRoomId = ''
              expectingRoomEntry = false
              enteringMode = 'auto'
              localStorage.removeItem(LS.room)
              if (pausedRoom.value?.roomId === rid) {
                clearPaused()
                toast('原对局已结束或不存在', 'info', 2400)
              }
            }
          }, 1500)
        }
        break
      }
      case 2001: { // ROOM_STATE
        applyRoomState(data)
        if (data.seats?.some((s: SeatInfo) => s.userId === userId.value && !s.robot)) {
          expectingRoomEntry = false
          resumeRoomId = ''
          clearTimeout(resumeTimer)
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
        if (data.downgraded) toast('甩牌失败，已自动降级为最小牌', 'info', 2200)
        ui.lastPlayed = { ...data, seq: ui.playTick + 1 }
        ui.playTick++
        sfx.playCards({
          seat: data.seat,
          yourSeat: room.yourSeat,
          cardIds: actual,
          kind: data.kind,
          pattern: data.pattern,
          trump: game.trump
        })
        announceCardPlay({ cardIds: actual, kind: data.kind, pattern: data.pattern, trump: game.trump, isLead })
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
    room.gameType = data.gameType || room.gameType || 'sandaha'
    room.seats = data.seats || []
  }

  function applySnapshot(data: any) {
    applyRoomState(data)
    if (!data.phase) {
      // 等待中的房间快照（对局尚未开始）：停留在房间等待页
      expectingRoomEntry = false
      resumeRoomId = ''
      clearTimeout(resumeTimer)
      clearPaused()
      if (room.roomId) localStorage.setItem(LS.room, room.roomId)
      if (room.status === 'WAITING') view.value = 'room'
      ui.snapshotTick++
      return
    }
    game.phase = data.phase || 'BIDDING'
    game.gameId = data.gameId || ''
    game.dealerSeat = data.dealerSeat ?? -1
    game.bidScore = data.bidScore ?? 0
    game.firstBidSeat = data.firstBidSeat ?? 0
    game.currentLowest = data.currentLowest ?? 0
    game.currentBidder = data.currentBidder ?? -1
    game.bidActions = data.bidActions || [-1, -1, -1, -1]
    game.trump = data.trump ?? null
    game.hand = data.hand || []
    game.handCounts = data.handCounts || [0, 0, 0, 0]
    game.bottom = data.bottom || []
    {
      const handSet = new Set<number>(game.hand)
      const buriedKnown = game.dealerSeat === room.yourSeat && game.phase !== 'DECLARE_TRUMP' && game.phase !== 'BURY_BOTTOM'
      game.myBuried = buriedKnown && game.bottom.length === 8 && !game.bottom.some((id) => handSet.has(id))
        ? [...game.bottom]
        : []
    }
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
    if (game.phase === 'PLAYING' && game.turnSeat === room.yourSeat) {
      if (game.selectable == null) {
        applyProvisionalHint()
      } else if (game.mandatory.length) {
        ui.selected = [...game.mandatory]
      }
    }
    view.value = 'table'
    localStorage.setItem(LS.room, room.roomId)
    resumeRoomId = ''
    clearTimeout(resumeTimer)
    clearPaused()
    ui.snapshotTick++
  }

  return {
    // state
    nickname, userId, coin, view, wsStatus, loggedIn, authChecked, authBusy, authError,
    gateChecked, gatePassed, gateBusy, gateError, gateChallenge, pausedRoom,
    room, game, ui,
    // computed
    sortedHand, isDealer, myTurn, canPlay, canBury, isMyBidTurn, isMyDeclareTurn, canSurrender,
    mySeatInfo, myRoomScore, isRoomOwner, seatScore, phaseLabel, trumpLabel,
    // actions
    init, verifyGate, login, logout, startSolo, startSoloForce, pauseAndExit, resumePausedGame, clearPaused, abandonPausedRoom,
    createRoom, joinRoom, leaveRoom, setReady, kickPlayer, dissolveRoom, startRoomGame,
    deleteRoom, resetScores,
    bid, declareTrump, confirmBury, toggleCard, clearSelection, hintSelect, playSelected,
    surrender, toggleTrustee, startAgain, backToLobby, toast, seatName
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useGameStore, import.meta.hot))
}
