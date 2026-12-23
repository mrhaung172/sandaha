import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPaohuziUpdate } from '../src/games/paohuzi/sync.ts'

test('跑胡子只替换下发的字段，清空已失效操作并保留未变化的明牌', () => {
  const melds = [[{ kind: 'WEI', cards: [9, -1, -1] }], [], [], []]
  const game = { gameId: 'a', hand: [1, 2], handCounts: [2, 3, 4, 5], paohuzi: { step: 7, choices: [1], melds } }
  const update = { gameId: 'a', turnSeat: 3, deadline: 100, paohuzi: { step: 8, choices: [], face: -2 } }
  assert.ok(applyPaohuziUpdate(game, update))
  assert.equal(game.paohuzi.melds, melds)
  assert.deepEqual(game.hand, [1, 2])
  assert.deepEqual(game.paohuzi.choices, [])
  assert.equal(game.turnSeat, 3)
  assert.equal(game.paohuzi.face, -2)
  assert.ok(applyPaohuziUpdate(game, { ...update, hand: [], paohuzi: { step: 9, melds: [] } }))
  assert.deepEqual(game.hand, [])
  assert.deepEqual(game.paohuzi.melds, [])
})

test('步号不连续或切换牌局时等待完整快照', () => {
  const game = { gameId: 'a', paohuzi: { step: 4 } }
  for (const [gameId, step] of [['a', 4], ['a', 6], ['b', 5]]) {
    assert.equal(applyPaohuziUpdate(game, { gameId, paohuzi: { step } }), false)
    assert.deepEqual(game, { gameId: 'a', paohuzi: { step: 4 } })
  }
})
