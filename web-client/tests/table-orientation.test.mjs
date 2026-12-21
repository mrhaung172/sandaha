import test from 'node:test'
import assert from 'node:assert/strict'

// 方向控制模块在加载时订阅浏览器事件。
globalThis.document = new EventTarget()
globalThis.window = new EventTarget()
globalThis.screen = {}
let coarse = true
window.matchMedia = () => ({ matches: coarse })
function viewport(w, h, touch = true) {
  coarse = touch
  window.innerWidth = w
  window.innerHeight = h
  window.dispatchEvent(new Event('resize'))
}
viewport(390, 844)
const { screenState, lockLandscape, exitLandscapeFullscreen } =
  await import('../src/game/fullscreen.ts')

test('竖放、真横屏和再转回竖放时，手机牌桌宽高始终一致', () => {
  for (const [w, h] of [[390,844], [844,390], [390,844]]) {
    viewport(w, h)
    assert.equal(screenState.rotated, w < h)
    assert.equal(screenState.tableWidth, 844)
    assert.equal(screenState.tableHeight, 390)
  }
})

test('窄桌面窗口和大屏平板不强制旋转', () => {
  viewport(480, 820, false)
  assert.equal(screenState.rotated, false)
  assert.equal(screenState.tableWidth, 480)
  viewport(768, 1024)
  assert.equal(screenState.rotated, false)
})

test('浏览器没有方向锁或拒绝锁定时仍横向显示，离桌可单独解锁', async () => {
  viewport(375, 667)
  await lockLandscape()
  assert.equal(screenState.rotated, true)
  const actions = []
  screen.orientation = {
    lock: async direction => { actions.push(direction); throw new Error('unsupported') },
    unlock: () => actions.push('unlock')
  }
  document.fullscreenElement = {}
  document.exitFullscreen = () => actions.push('exit')
  await lockLandscape()
  assert.equal(screenState.rotated, true)
  await exitLandscapeFullscreen(false)
  assert.deepEqual(actions, ['landscape', 'unlock'])
})
