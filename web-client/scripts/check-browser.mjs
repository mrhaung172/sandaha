import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// 使用本机 Chrome；只访问本机预览数据，不登录或写入正式牌局。
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' })
let browser
const errors = []
try {
  await server.listen()
  const url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: process.env.NO_WEBGL ? ['--disable-webgl'] : ['--enable-unsafe-swiftshader']
  })
  for (const [width, height] of [
    [1280, 800],
    [568, 320],
    [390, 844]
  ]) {
    const mobile = width < 1000
    const deviceScaleFactor = height > width ? 3 : mobile ? 1 : 2
    const p = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor,
      isMobile: mobile,
      hasTouch: mobile
    })
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text())
    })
    const cards = p.locator('.hand-keys button')
    async function load(scene) {
      await p.goto(url + '?mock=' + scene)
      await p.waitForSelector('canvas[data-renderer]')
      assert.equal(await p.locator('canvas').count(), 1)
      assert.ok(
        await p.locator('.game-board').evaluate(
          (canvas) =>
            canvas.width === Math.round(canvas.clientWidth * devicePixelRatio) &&
            canvas.height === Math.round(canvas.clientHeight * devicePixelRatio)
        ),
        '牌桌画布应按屏幕实际像素密度渲染'
      )
      await p.evaluate(async () => {
        const { ws } = await import('/src/api/ws.ts')
        window.sent = []
        ws.send = (cmd, data) => sent.push({ cmd, data })
      })
    }
    async function point(i, poker = false) {
      const b = await cards.nth(i).boundingBox()
      const x = b.x + b.width * (poker && width > height ? 0.2 : 0.5)
      const y = b.y + b.height * (poker && height > width ? 0.2 : 0.5)
      assert.ok(await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.matches('canvas'), [x, y]))
      return { x, y }
    }
    async function drag(points) {
      if (mobile) {
        const client = await p.context().newCDPSession(p)
        for (const [i, pt] of points.entries())
          await client.send('Input.dispatchTouchEvent', {
            type: i ? 'touchMove' : 'touchStart',
            touchPoints: [pt]
          })
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await client.detach()
      } else {
        await p.mouse.move(points[0].x, points[0].y)
        await p.mouse.down()
        for (const pt of points.slice(1)) await p.mouse.move(pt.x, pt.y)
        await p.mouse.up()
      }
    }
    await p.goto(url + '?mock=lobby')
    await p.locator('.lobby-start').waitFor()
    assert.equal(await p.locator('canvas').count(), 0)
    await p.locator('.game-tab').nth(1).click()
    assert.ok(await p.getByLabel('带红黑').isChecked())
    await load('bury')
    assert.equal(await cards.count(), 29)
    await drag(await Promise.all([0, 1, 2, 3, 4].map((i) => point(i, true))))
    await p.getByText('扣底 8/8').waitFor()
    await p.keyboard.press('Enter')
    assert.equal(await p.evaluate(() => sent.at(-1).cmd), 1103)

    // 不能试甩探牌，选拖拉机的中间步骤仍可继续点牌。
    await load('playing')
    await p.evaluate(async () => {
      const { store } = await import('/src/stores/game.ts')
      window.gameStore = store
      store.game.hand = [22, 23, 24, 25, 0, 2]
      store.game.baofuSeats = [1, 2]
      store.ui.selected = [22, 24]
    })
    const play = p.locator('button.play-btn')
    await p.getByText('三家报副后庄家才能甩主').waitFor()
    assert.ok(await play.isDisabled())
    await p.locator('.game-board').focus()
    await p.keyboard.press('Enter')
    assert.deepEqual(await p.evaluate(() => sent), [])
    await p.evaluate(() => {
      gameStore.toggleCard(23)
      gameStore.toggleCard(25)
    })
    assert.ok(await play.isEnabled())
    await p.evaluate(() => {
      gameStore.ui.selected = [22, 24]
      gameStore.game.dealerSeat = 1
      gameStore.game.baofuSeats = [0, 2, 3]
    })
    assert.ok(await play.isDisabled())
    await p.evaluate(() => {
      gameStore.game.dealerSeat = 0
      gameStore.game.baofuSeats = [3, 1, 2]
    })
    await p.getByText('甩主', { exact: true }).waitFor()
    await play.click()
    assert.deepEqual(await p.evaluate(() => sent), [{ cmd: 1104, data: { cardIds: [22, 24] } }])

    await load('follow')
    // 庄家同时看到八张底牌和多轮记录。记牌器必须在画布之外，展开时仍可选牌。
    const tracker = p.locator('.tracker')
    const toggle = p.getByRole('button', { name: '记牌器' })
    if (!(await tracker.count())) await toggle.click()
    await p.evaluate(async () => {
      const { store } = await import('/src/stores/game.ts')
      store.game.myBuried = [26, 34, 22, 36, 78, 32, 76, 72]
    })
    await tracker.locator('.tracker-buried .pcard').nth(7).waitFor()
    await p.waitForFunction(() => {
      const board = document.querySelector('.game-board')
      return board.clientWidth === board.parentElement.clientWidth && board.clientHeight === board.parentElement.clientHeight
    })
    const boardBox = await p.locator('.game-board').boundingBox()
    const panelBox = await tracker.boundingBox()
    assert.ok(boardBox.x + boardBox.width <= panelBox.x || boardBox.y + boardBox.height <= panelBox.y ||
      panelBox.y + panelBox.height <= boardBox.y, '记牌器不能覆盖牌桌')
    assert.ok(await tracker.evaluate(panel => {
      const history = panel.querySelector('.tracker-history')
      const area = history.scrollHeight > history.clientHeight ? history : panel
      area.scrollTop = area.scrollHeight
      return area.scrollTop > 0 && panel.scrollWidth === panel.clientWidth
    }), '历史记录可滚动且不横向溢出')
    const played = await p.locator('.sr-board').textContent()
    assert.match(played, /铁牛 钓主·对子/)
    assert.equal(played.match(/钓主/g).length, 1)
    assert.equal(played.match(/对子/g).length, 3)
    if (!mobile) {
      // 连续收到三手牌，验证报副等五段真实录音都能解码并播完。
      await p.evaluate(async () => {
        const { Sfx } = await import('/src/game/audio.ts')
        const ctx = new AudioContext()
        await ctx.resume()
        const sound = new Sfx(ctx)
        const source = ctx.createBufferSource.bind(ctx)
        window.ended = 0
        ctx.createBufferSource = () => {
          const node = source()
          node.addEventListener('ended', () => {
            if (++window.ended === 5) void ctx.close()
          })
          return node
        }
        sound.speakSequence(['pat_diaozhu', 'pat_tractor'], true)
        sound.speak('p_5')
        sound.speakSequence(['pat_discard', 'pat_baofu'])
      })
      await p.waitForFunction(() => window.ended === 5)
    }
    const allowed = await cards.evaluateAll((list) => list.findIndex((c) => !c.disabled))
    const pt = await point(allowed, true)
    if (mobile) await p.touchscreen.tap(pt.x, pt.y)
    else await p.mouse.click(pt.x, pt.y)
    assert.equal(await cards.nth(allowed).getAttribute('aria-pressed'), 'true')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await toggle.click()
    await tracker.waitFor({ state: 'detached' })
    assert.equal(await cards.nth(allowed).getAttribute('aria-pressed'), 'true')
    await p.locator('.game-board').focus()
    await p.keyboard.press('Space')
    await p.waitForSelector('button.play-btn:enabled')
    await p.keyboard.press('Enter')
    await p.keyboard.press('Enter')
    assert.equal(await p.evaluate(() => sent.filter((c) => c.cmd === 1104).length), 1)

    // 报副随出牌广播，换轮和重连保留座位标记，新局清除。快照不补播。
    const reports = await p.evaluate(async () => {
      const { store } = await import('/src/stores/game.ts')
      const { ws } = await import('/src/api/ws.ts')
      const { sfx } = await import('/src/game/audio.ts')
      const heard = []
      sfx.speakSequence = keys => heard.push(...keys)
      ws.onMessage = fn => { window.receive = (cmd, data) => fn(cmd, data, store.room.roomId) }
      store.init()
      const { game: g, room } = store
      const snapshot = { ...room, phase: 'PLAYING', gameId: g.gameId, dealerSeat: 1, hand: g.hand,
        handCounts: g.handCounts, trump: 'HEART', currentTrick: [g.currentTrick[0]], turnSeat: 2 }
      receive(2040, snapshot)
      receive(2021, { seat: 2, cardIds: [40, 41], kind: 0, pattern: { group: 0, pairs: 1 }, baofu: true })
      if (!g.baofuSeats.includes(2) || g.tablePlays.at(-1).label !== '对子·报副') throw Error('未显示报副')
      receive(2022, { trickNo: 7, winnerSeat: 1, trickPoints: 0, plays: g.currentTrick })
      if (!g.baofuSeats.includes(2)) throw Error('换轮后丢失报副标记')
      receive(2040, { ...snapshot, currentTrick: [], baofuSeats: [2] })
      return heard
    })
    assert.deepEqual(reports, ['p_2', 'pat_baofu'])
    assert.match(await p.locator('.sr-board').textContent(), /已报副/)
    await p.evaluate(() => receive(2010, { gameId: 'next', roundNo: 4, firstBidSeat: 0, trustee: [0,0,0,0] }))
    assert.doesNotMatch(await p.locator('.sr-board').textContent(), /已报副/)

    // 庄家出过牌时，在等另一位闲家出牌也可以喊大。
    await load('waiting')
    assert.equal(await p.locator('.call-big').count(), 0)
    await p.evaluate(async () => {
      const { store } = await import('/src/stores/game.ts')
      store.game.dealerSeat = 1
    })
    await p.getByRole('button', { name: '喊大' }).click()
    assert.deepEqual(await p.evaluate(() => sent), [{ cmd: 1107, data: { gameId: 'g-mock', trickNo: 7 } }])
    await p.evaluate(async () => {
      const { store } = await import('/src/stores/game.ts')
      store.game.bigCalls = [store.room.yourSeat]
      store.game.deadline = Date.now() - 1000
      store.game.turnSeat = store.room.yourSeat
    })
    await p.getByText('请操作').waitFor()
    assert.ok(await p.getByRole('button', { name: '已喊大' }).isDisabled())
    assert.equal(await p.evaluate(() => sent.length), 1)

    await load('slough')
    await p.getByText('可溜可毙').waitFor()
    assert.equal(await p.locator('.hand-keys button:enabled').count(), 15)
    const selected = () => p.locator('.hand-keys [aria-pressed="true"]').evaluateAll(list =>
      list.map(button => button.getAttribute('aria-label')))
    await p.getByRole('button', { name: '选主牌' }).click()
    assert.deepEqual(await selected(), ['♥8', '♥8'])
    await p.getByRole('button', { name: '选副牌' }).click()
    assert.deepEqual(await selected(), ['♣8', '♣6'])
    await p.getByRole('button', { name: '清空' }).click()
    for (const face of ['♣5', '♦9']) {
      const i = await cards.evaluateAll((list, text) => list.findIndex(c => c.getAttribute('aria-label') === text), face)
      const pos = await point(i, true)
      if (mobile) await p.touchscreen.tap(pos.x, pos.y)
      else await p.mouse.click(pos.x, pos.y)
    }
    assert.deepEqual(await selected(), ['♣5', '♦9'])
    assert.deepEqual(await p.evaluate(() => sent), [])
    await p.getByRole('button', { name: '出牌 2/2' }).click()
    assert.deepEqual(await p.evaluate(() => sent), [{ cmd: 1104, data: { cardIds: [44, 72] } }])

    await load('paohuzi')
    const before = await p.evaluate(() => sessionStorage.sd_phz_hand)
    await drag([await point(0), await point(6)])
    await p.waitForFunction((old) => sessionStorage.sd_phz_hand !== old, before)
    const layout = await p.evaluate(() => sessionStorage.sd_phz_hand)
    await load('paohuzi')
    assert.equal(await p.evaluate(() => sessionStorage.sd_phz_hand), layout)
    await p.locator('.tb-menu-btn').click()
    await p.getByText('外观风格').click()
    await p.getByText('墨玉暗金').click()
    await p.locator('.modal-head button').click()
    await p.locator('.tb-menu-btn').click()
    await p.getByText('暂离').click()
    await p.locator('.lobby-start').waitFor()
    assert.equal(await p.locator('canvas').count(), 0)
    await load('paohuzi-mid')
    assert.equal(await p.evaluate(() => document.documentElement.dataset.paohuzi), 'ebony')
    await p.getByText('吃', { exact: true }).click()
    assert.equal(await p.evaluate(() => sent.at(-1).data.choice), 0)
    if (!mobile) {
      // 在完整快照和增量之间切换，确认跳步会请求恢复，每个动作只报一次。
      const clips = await p.evaluate(async () => {
        const { store } = await import('/src/stores/game.ts')
        const { ws } = await import('/src/api/ws.ts')
        const { sfx } = await import('/src/game/audio.ts')
        const heard = []
        sfx.speak = key => heard.push(key)
        let receive
        ws.onMessage = fn => { receive = (cmd, data) => fn(cmd, data, store.room.roomId) }
        store.init()
        const { game: g, room } = store
        const snapshot = { ...room, phase: g.phase, gameId: g.gameId, turnSeat: 0, hand: g.hand, handCounts: g.handCounts }
        const step = (step, lastAction, extra) => receive(2040, {
          ...snapshot, paohuzi: { ...g.paohuzi, step, lastAction }, ...extra
        })
        step(12, '碰')
        receive(2041, { gameId: g.gameId, turnSeat: 1, deadline: 123, paohuzi: { step: 13, lastAction: '吃' } })
        if (g.paohuzi.step !== 13 || g.turnSeat !== 1 || store.playPending) throw Error('增量未生效')
        receive(2041, { gameId: g.gameId, turnSeat: 3, paohuzi: { step: 15, lastAction: '碰' } })
        if (sent.at(-1).cmd !== 1009 || g.paohuzi.step !== 13) throw Error('跳步未请求快照')
        step(13, '吃')
        step(14, '过')
        ws.onStatusCb('disconnected')
        ws.onStatusCb('open')
        step(15, '偎')
        step(16, '碰')
        step(17, '偎')
        step(18, '提')
        step(19, '跑')
        const settlement = { grade: 'PAOHUZI_WIN', perSeatDelta: [3, -1, -1, -1] }
        receive(2030, { settlement })
        step(20, '胡', { phase: 'FINISHED', status: 'SETTLING', settlement })
        return heard
      })
      assert.deepEqual(clips, ['phz_chi', 'phz_peng', 'phz_wei', 'phz_ti', 'phz_pao', 'phz_hu'])
    }
    console.log(width, height, await p.locator('canvas').getAttribute('data-renderer'), 'OK')
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
