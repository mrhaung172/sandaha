import assert from 'node:assert/strict'
import test from 'node:test'
import { playOptions } from '../src/games/sandaha/play.ts'

// 黑桃 55 66 88 99 与红桃 55 66。红桃为主时，黑桃 6、8 相邻。
const spades = [0, 1, 2, 3, 4, 5, 6, 7]
const hearts = [22, 23, 24, 25]

test('首出须同门，副牌能出单、对、连对，只有主牌能甩', () => {
  const lead = selected => playOptions([...spades, ...hearts], selected, 'HEART', -1, 0, [], null)
  assert.equal(lead([]).canSubmit, false)
  assert.equal(lead([0]).canSubmit, true)
  assert.equal(lead([0, 1]).canSubmit, true)
  assert.equal(lead([2, 3, 4, 5]).canSubmit, true)
  assert.equal(lead([0, 1, 4, 5]).canSubmit, false)
  assert.equal(lead([0, 22]).canSubmit, false)
  assert.equal(lead([22, 24]).canSubmit, true)
})

test('跟对子时，不能从两对中各选一张，提示补齐已选的一对', () => {
  const follow = selected => playOptions([...spades, ...hearts], selected, 'HEART', 1, 2, [], spades)
  assert.deepEqual(follow([1]).allowed.sort(), [0, 1])
  assert.equal(follow([1, 2]).canSubmit, false)
  assert.deepEqual(follow([1]).suggested, [0, 1])
  assert.equal(follow([1, 0]).canSubmit, true)
})

test('跟连对时排除不能与当前选牌相连的对子，允许从长连对中截取', () => {
  const follow = selected => playOptions(spades, selected, 'HEART', 1, 4, [2], spades)
  assert.deepEqual(follow([0]).allowed.sort(), [0, 1, 2, 3])
  assert.deepEqual(follow([2]).allowed.sort(), [0, 1, 2, 3, 4, 5])
  assert.equal(follow([0, 1, 4, 5]).canSubmit, false)
  assert.equal(follow([2, 3, 4, 5]).canSubmit, true)
})

test('跟不出连对，保留已有对子，剩余位置才能补散牌', () => {
  const follow = selected => playOptions([0, 1, 2, 4, 6], selected, 'HEART', 1, 4, [2], null)
  assert.deepEqual(follow([2, 6]).allowed.sort(), [0, 1, 2, 6])
  assert.equal(follow([0, 2, 4, 6]).canSubmit, false)
  assert.equal(follow([0, 1, 2, 6]).canSubmit, true)
})

test('首门不足时必须跟完，断门可以自由垫牌', () => {
  const follow = selected => playOptions([0, ...hearts], selected, 'HEART', 1, 2, [], null)
  assert.equal(follow([22, 23]).canSubmit, false)
  assert.equal(follow([0, 22]).canSubmit, true)
  assert.deepEqual(follow([0, 22]).allowed, [0, 22])
  assert.ok(follow([0]).suggested.includes(0))
  assert.equal(playOptions(hearts, [22, 24], 'HEART', 1, 2, [], null).canSubmit, true)
  assert.deepEqual(playOptions(hearts, [22, 24], 'HEART', 1, 2, [], null).allowed, [22, 24])
})

test('无主时不同花色的 7 不能成对，同级两对也不能拼成连对', () => {
  const trumps = [20, 21, 42, 43, 18, 19] // ♠77 ♥77 ♠22
  const follow = selected => playOptions(trumps, selected, 'NONE', 0, 4, [2], trumps)
  assert.equal(follow([20, 21, 42, 43]).canSubmit, false)
  assert.equal(follow([20, 42, 18, 19]).canSubmit, false)
  assert.equal(follow([42, 43, 18, 19]).canSubmit, true)
})
