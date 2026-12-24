import assert from 'node:assert/strict'
import test from 'node:test'
import { playOptions, selectionPreview } from '../src/games/sandaha/play.ts'

// 黑桃 55 66 88 99 与红桃 55 66。红桃为主时，黑桃 6、8 相邻。
const spades = [0, 1, 2, 3, 4, 5, 6, 7]
const hearts = [22, 23, 24, 25]

test('首出须同门，未获甩主资格时仍可正常出单张、对子和拖拉机', () => {
  const lead = (selected, canThrow = false) => playOptions([...spades, ...hearts], selected, 'HEART', -1, 0, [], null, canThrow)
  assert.equal(lead([]).canSubmit, false)
  assert.equal(lead([0]).canSubmit, true)
  assert.equal(lead([0, 1]).canSubmit, true)
  assert.equal(lead([2, 3, 4, 5]).canSubmit, true)
  assert.equal(lead([0, 1, 4, 5]).canSubmit, false)
  assert.equal(lead([0, 22]).canSubmit, false)
  assert.equal(lead([22, 24]).canSubmit, false)
  assert.equal(lead([22, 23, 24]).canSubmit, false)
  assert.ok(lead([22, 23, 24]).allowed.includes(25))
  assert.equal(lead(hearts).canSubmit, true)
  assert.equal(lead([22, 24], true).canSubmit, true)
  assert.equal(lead([22, 23, 24], true).status, '甩主')
  assert.equal(lead([0, 1, 4, 5], true).canSubmit, false)
  assert.equal(lead([0, 22], true).canSubmit, false)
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

test('黑桃断门，手里有主牌对子也能溜两张任意副牌', () => {
  // 红桃 88、梅花 56、方片 9、黑桃 7（常主，并不属于黑桃副牌）。
  const hand = [26, 27, 44, 46, 72, 20]
  for (const hint of [null, hand, [26, 27]]) {
    const follow = selected => playOptions(hand, selected, 'HEART', 1, 2, [], hint)
    assert.deepEqual(new Set(follow([]).allowed), new Set(hand))
    assert.deepEqual(follow([]).mandatory, [])
    assert.deepEqual(follow([]).choices, { side: [46, 72], trump: [26, 27] })
    assert.ok(follow([44]).allowed.includes(72))
    assert.equal(follow([44, 72]).canSubmit, true)
    assert.equal(follow([44, 46]).canSubmit, true)
    assert.equal(follow([26, 27]).canSubmit, true)
    assert.equal(follow([44]).canSubmit, false)
    assert.deepEqual(follow([]).suggested, [46, 72])
  }
})

test('断门时单张和拖拉机都能溜，只有能按结构毙牌时才给选主牌按钮', () => {
  const hand = [22, 23, 24, 25, 44, 46, 48, 72]
  const single = playOptions(hand, [], 'HEART', 1, 1, [], null)
  assert.deepEqual(single.choices, { side: [46], trump: [24] })
  const tractor = playOptions(hand, [], 'HEART', 1, 4, [2], null)
  assert.deepEqual(tractor.choices, { side: [46, 48, 72, 44], trump: [22, 23, 24, 25] })
  const split = playOptions([22, 23, 26, 27, 44, 46, 48, 72], [], 'HEART', 1, 4, [2], null)
  assert.equal(split.choices, undefined)
  assert.deepEqual(split.suggested, [46, 48, 72, 44])
  assert.equal(playOptions([20, 42, 46, 72], [], 'NONE', 1, 2, [], null).choices, undefined)
})

test('有首门牌必须跟完，不能跳过首门或在钓主时溜副牌', () => {
  const hand = [2, 22, 23, 46, 72]
  const follow = selected => playOptions(hand, selected, 'HEART', 1, 2, [], null)
  assert.deepEqual(follow([]).mandatory, [2])
  assert.equal(follow([]).choices, undefined)
  assert.equal(follow([2, 72]).canSubmit, true)
  assert.equal(follow([46, 72]).canSubmit, false)
  assert.equal(playOptions(hand, [46, 72], 'HEART', 0, 2, [], null).canSubmit, false)
  assert.equal(playOptions(hand, [22, 23], 'HEART', 0, 2, [], null).canSubmit, true)
})

test('无主时不同花色的 7 不能成对，同级两对也不能拼成连对', () => {
  const trumps = [20, 21, 42, 43, 18, 19] // ♠77 ♥77 ♠22
  const follow = selected => playOptions(trumps, selected, 'NONE', 0, 4, [2], trumps)
  assert.equal(follow([20, 21, 42, 43]).canSubmit, false)
  assert.equal(follow([20, 42, 18, 19]).canSubmit, false)
  assert.equal(follow([42, 43, 18, 19]).canSubmit, true)
})

test('已选牌型实时预览正确识别单张、对子、拖拉机、毙牌与含分', () => {
  // ♥5(22,23) ♥6(24,25) -> 红桃主牌拖拉机，含10分
  assert.equal(selectionPreview([22, 23, 24, 25], 'HEART', -1), '拖拉机(2连) · 10分')
  assert.equal(selectionPreview([22, 23, 24, 25], 'HEART', 1), '毙·拖拉机(2连) · 10分')
  assert.equal(selectionPreview([22, 23], 'HEART', 1), '毙对 · 10分')
  assert.equal(selectionPreview([24], 'HEART', -1), '单张')
  assert.equal(selectionPreview([22], 'HEART', 1), '毙牌 · 5分')
})
