/**
 * 开发期 UI 预览：无需后端，通过 URL 参数 `?mock=<scene>` 注入各阶段牌局状态，
 * 方便在浏览器里逐个检查大厅/房间/牌桌各状态的布局与交互。
 * 仅在 `import.meta.env.DEV` 下生效，生产构建会被 tree-shake。
 *
 * scene: lobby | room | bidding | declare | bury | playing | follow | slough | waiting | result | paohuzi
 */
import { ws } from '../api/ws'
import { sortHand } from '../data/cards'
import { restoreTablePlays } from '../game/voice'
import { store } from '../stores/game'
import { normalizeSettings, settings } from '../game/settings'

export function mockScene(): string {
  return new URLSearchParams(location.search).get('mock') || ''
}

function shuffled(seed: number): number[] {
  const ids = Array.from({ length: 92 }, (_, i) => i)
  let s = seed
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  return ids
}

export function applyMock(scene: string) {
  const q = new URLSearchParams(location.search)
  const override: Record<string, string> = {}
  if (q.get('table')) override.tableTheme = q.get('table')!
  if (q.get('poker')) override.pokerTheme = q.get('poker')!
  if (q.get('paohuzi')) override.paohuziTheme = q.get('paohuzi')!
  if (Object.keys(override).length) {
    Object.assign(settings, normalizeSettings({ ...settings, ...override }))
  }
  // 拦截所有发包，避免触发真实连接与重连
  ws.send = (cmd: number, data: Record<string, any> = {}) => {
    console.info('[mock] send', cmd, data)
  }
  ws.connect = () => {}
  const realFetch = window.fetch.bind(window)
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/v1/gate/status')) return Response.json({ ok: true, passed: true })
    if (url.startsWith('/api/v1/auth/me')) return Response.json({ ok: true, authenticated: false })
    if (url.startsWith('/api/v1/rooms')) {
      const rooms = [
        { roomId: 'a', roomCode: '512608', baseStake: 1, status: 'WAITING', roundNo: 0, ownerSeat: 0, ownerUserId: 9, owner: '长沙伢子', totalRounds: 8, humans: 2, total: 2, createdAt: 0 },
        { roomId: 'b', roomCode: '730114', baseStake: 10, status: 'WAITING', roundNo: 0, ownerSeat: 0, ownerUserId: 1, owner: '湘江老王', totalRounds: 16, humans: 3, total: 3, createdAt: 0 },
        { roomId: 'c', roomCode: '288391', baseStake: 5, status: 'WAITING', roundNo: 0, ownerSeat: 0, ownerUserId: 7, owner: '岳阳楼', totalRounds: 32, humans: 1, total: 1, createdAt: 0 }
      ]
      return new Response(JSON.stringify({ rooms }), { headers: { 'Content-Type': 'application/json' } })
    }
    return realFetch(input, init)
  }) as typeof fetch
  store.userId = 1
  store.gateChecked = true
  store.gatePassed = true
  store.authChecked = true
  store.loggedIn = true
  store.nickname = '湘江老王'
  store.wsStatus = 'open'

  const room = store.room
  room.roomId = 'r-mock'
  room.roomCode = '836215'
  room.baseStake = 5
  room.ownerSeat = 0
  room.yourSeat = 0
  room.roundNo = 3
  room.totalRounds = 8
  room.seats = [
    { seat: 0, userId: 1, nickname: '湘江老王', robot: false, online: true, score: 120, ready: true },
    { seat: 1, userId: 2, nickname: '铁牛', robot: false, online: true, score: -60, ready: true },
    { seat: 2, userId: 3, nickname: '岳麓山下的风', robot: false, online: true, score: 40, ready: scene !== 'room' },
    { seat: 3, userId: 4, nickname: '橘子洲头', robot: false, online: scene !== 'playing', score: -100, ready: false }
  ]
  if (scene === 'room') {
    room.status = 'WAITING'
    room.roundNo = 0
    room.seats = room.seats.slice(0, 3)
    store.view = 'room'
    return
  }
  if (scene === 'lobby' || !scene) {
    store.view = 'lobby'
    return
  }

  room.status = 'PLAYING'
  store.view = 'table'
  const deck = shuffled(7)
  const g = store.game
  const hands = [deck.slice(0, 21), deck.slice(21, 42), deck.slice(42, 63), deck.slice(63, 84)]
  const bottom = deck.slice(84, 92)
  g.gameId = 'g-mock'
  g.handCounts = [21, 21, 21, 21]
  g.hand = hands[0]
  g.deadline = Date.now() + 1000 * (scene === 'bury' ? room.timers.burySec : room.timers.playSec)
  g.trustee = [0, 0, 0, 0]

  if (scene === 'paohuzi' || scene === 'paohuzi-mid' || scene === 'paohuzi-alert') {
    room.gameType = 'paohuzi'
    g.phase = 'PLAYING'
    g.gameId = 'phz-preview'
    g.dealerSeat = g.turnSeat = 0
    if (scene === 'paohuzi-alert') {
      g.hand = [0, 3, 4, 4, 4, 6, 9, 10, 11, 12, 13]
      g.handCounts = [11, 8, 8, 8]
      g.turnSeat = 1
      g.paohuzi = {
        step: 26, remaining: 16, points: 4, face: -1, source: 1, drawn: false, autoDraw: false, autoAction: false,
        lastSeat: 1, lastAction: '碰', lastCards: [16, 16, 16],
        melds: [
          [{ kind: 'PENG', cards: [19, 19, 19] }, { kind: 'PENG', cards: [1, 1, 1] }],
          [{ kind: 'PENG', cards: [16, 16, 16] }],
          [{ kind: 'CHI', cards: [11, 12, 13] }, { kind: 'PENG', cards: [4, 4, 4] }],
          [{ kind: 'CHI', cards: [8, 8, 18] }]
        ],
        discards: [[4, 18], [13], [8, 12, 1], [19, 14, 0]],
        choices: [],
        winner: -1, winning: [], score: null
      }
      return
    }
    if (scene === 'paohuzi-mid') {
      g.hand = [1, 4, 4, 4, 6, 9, 10, 11, 12, 13, 19]
      g.handCounts = [11, 8, 8, 8]
      g.paohuzi = {
        step: 12, remaining: 18, points: 9, face: 4, source: 3, drawn: true, autoDraw: false, autoAction: false,
        lastSeat: 3, lastAction: '摸牌', lastCards: [],
        melds: [
          [{ kind: 'CHI', cards: [1, 6, 9] }, { kind: 'PENG', cards: [15, 15, 15] }],
          [{ kind: 'CHI', cards: [10, 11, 12] }],
          [{ kind: 'CHI', cards: [3, 4, 5] }, { kind: 'PENG', cards: [7, 7, 7] }],
          [{ kind: 'CHI', cards: [1, 2, 3] }]
        ],
        discards: [[0, 8], [2, 14], [18], [4]],
        choices: [
          { action: '吃', cards: [3, 4, 5] },
          { action: '碰', cards: [4, 4, 4] },
          { action: '过', cards: [] }
        ],
        winner: -1, winning: [], score: null
      }
      return
    }
    g.hand = [1, 4, 4, 4, 5, 5, 6, 7, 9, 10, 11, 12, 13, 17, 19]
    g.handCounts = [15, 14, 14, 14]
    g.paohuzi = {
      step: 0, remaining: 23, points: 0, face: -1, source: 0, drawn: false, autoDraw: false, autoAction: false,
      lastSeat: -1, lastAction: '', lastCards: [], melds: [[], [], [], []], discards: [[], [], [], []],
      choices: [...new Set(g.hand)].filter(f => f !== 4).map(f => ({ action: '出牌', cards: [f] })),
      winner: -1, winning: [], score: null
    }
    return
  }

  if (scene === 'bidding') {
    g.phase = 'BIDDING'
    g.currentBidder = 0
    g.currentLowest = 75
    g.bidActions = [-1, 0, 75, -1]
    return
  }
  g.dealerSeat = 0
  g.bidScore = 65
  if (scene === 'declare') {
    g.phase = 'DECLARE_TRUMP'
    g.hand = [...hands[0], ...bottom]
    g.handCounts = [29, 21, 21, 21]
    g.bidActions = [65, 0, 70, 0]
    return
  }
  g.trump = 'HEART'
  if (scene === 'bury') {
    g.phase = 'BURY_BOTTOM'
    g.hand = [...hands[0], ...bottom]
    g.handCounts = [29, 21, 21, 21]
    store.ui.burySelected = sortHand(g.hand, 'HEART').slice(-3)
    return
  }

  // 出牌阶段：已过 6 轮
  g.phase = 'PLAYING'
  g.trickNo = 7
  g.firstPlayDone = true
  g.xianTrickPoints = 35
  const played = 6
  const hist = []
  for (let t = 0; t < played; t++) {
    const plays = [0, 1, 2, 3].map((seat) => ({ seat, cardIds: [hands[seat][20 - t]] }))
    hist.push({ trickNo: t + 1, winnerSeat: t % 4, points: t % 3 === 0 ? 10 : 0, plays })
  }
  g.historyTricks = hist
  for (let s = 0; s < 4; s++) hands[s] = hands[s].slice(0, 21 - played)
  g.hand = hands[0]
  g.handCounts = [15, 15, 15, 15]

  if (scene === 'result') {
    g.phase = 'FINISHED'
    room.status = 'FINISHED'
    room.roundNo = room.totalRounds
    g.settlement = {
      dealerSeat: 0, bidScore: 65, xianScore: 40, delta: -25, xianWin: false,
      gradeLabel: '小胜', surrender: false, undercutMult: 0, bottomPoints: 15, trickPoints: 40,
      earlyFinish: false, bottomCards: bottom, perSeatDelta: { 0: 60, 1: -20, 2: -20, 3: -20 }
    }
    store.ui.resultVisible = true
    return
  }
  if (scene === 'waiting') {
    g.turnSeat = 2
    g.currentTrick = [{ seat: 1, cardIds: [hands[1][0]] }]
    g.tablePlays = restoreTablePlays(g.currentTrick, g.trump)
    return
  }
  if (scene === 'slough') {
    // 黑桃 55 首出，已有玩家用红桃 66 毙牌，我断黑桃，可留红桃 88 溜副牌。
    g.dealerSeat = 1
    g.turnSeat = 0
    g.hand = [20, 26, 27, 36, 40, 44, 46, 48, 50, 56, 66, 72, 75, 78, 80]
    g.handCounts = [15, 13, 13, 13]
    g.currentTrick = [
      { seat: 1, cardIds: [0, 1], kind: 0, pattern: { group: 1, pairs: 1 } },
      { seat: 2, cardIds: [24, 25], kind: 1, pattern: { group: 0, pairs: 1 } },
      { seat: 3, cardIds: [2, 3], kind: 0, pattern: { group: 1, pairs: 1 } }
    ]
    g.tablePlays = restoreTablePlays(g.currentTrick, g.trump)
    return
  }
  if (scene === 'follow') {
    // 右家首出一对，轮到我跟
    g.turnSeat = 0
    g.currentTrick = [86, 40, 90].map((id, i) => ({
      seat: i + 1, cardIds: [id, id + 1], kind: 0, pattern: { group: 0, pairs: 1 }
    }))
    g.tablePlays = restoreTablePlays(g.currentTrick, g.trump)
    g.handCounts = [15, 13, 13, 13]
    g.selectable = sortHand(g.hand, 'HEART').slice(0, 6)
    return
  }
  // playing：我首出
  g.turnSeat = 0
  g.selectable = null
  store.ui.selected = [sortHand(g.hand, 'HEART')[3]]
}
