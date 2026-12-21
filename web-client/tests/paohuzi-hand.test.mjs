import test from 'node:test'
import assert from 'node:assert/strict'
import { dealColumns, moveCard, syncColumns } from '../src/games/paohuzi/hand.ts'

test('先留起提和坎，二七十、壹贰叁、对子和大小搭各自成列', () => {
  const hand = [4, 1, 4, 9, 6, 4, 10, 12, 11, 5, 5, 7, 17, 13, 19]
  const original = hand.slice()
  assert.deepEqual(dealColumns(hand), [[1, 6, 9], [4, 4, 4], [10, 11, 12], [5, 5], [7, 17], [13], [19]])
  assert.deepEqual(hand, original)
  assert.deepEqual(dealColumns([0, 1, 1, 1, 1, 2, 6, 6, 6, 9]), [[1, 1, 1, 1], [6, 6, 6], [0, 2], [9]])
})

test('顺子、大小绞和红字搭子只使用手上实际有的牌，十和壹不跨大小相连', () => {
  assert.deepEqual(dealColumns([4, 5, 6, 7, 17, 17, 11, 19]), [[4, 5, 6], [7, 17, 17], [11, 19]])
  assert.deepEqual(dealColumns([9, 10]), [[9], [10]])
  assert.deepEqual(dealColumns([1, 1, 6, 6, 9, 9]), [[1, 6, 9], [1, 6, 9]])
})

test('可并列、插空拆列、同列排序，空列自动收起，四张满列换牌', () => {
  const original = [[1, 6, 9], [0], [10, 10, 10, 10]]
  const joined = moveCard(original, { col: 1, row: 0 }, { col: 0, row: 1 })
  assert.deepEqual(joined, [[1, 0, 6, 9], [10, 10, 10, 10]])
  assert.deepEqual(moveCard(joined, { col: 0, row: 1 }, { gap: 1 }), original)
  assert.deepEqual(moveCard(original, { col: 0, row: 0 }, { col: 0, row: 3 })[0], [6, 9, 1])
  assert.deepEqual(moveCard(original, { col: 1, row: 0 }, { col: 2, row: 2 }),
    [[1, 6, 9], [10], [10, 10, 0, 10]])
  assert.deepEqual(original, [[1, 6, 9], [0], [10, 10, 10, 10]])
})

test('手牌快照只增减牌，保留人为分组，选中哪张同字就从哪列出', () => {
  const arranged = [[1, 6, 9], [0, 1, 2], [15]]
  assert.deepEqual(syncColumns(arranged, [0, 1, 1, 2, 6, 9, 15]), arranged)
  const hand = [0, 1, 2, 6, 9, 15]
  assert.deepEqual(syncColumns(arranged, hand, { col: 0, row: 0 }), [[6, 9], [0, 1, 2], [15]])
  assert.deepEqual(syncColumns(arranged, hand, { col: 1, row: 1 }), [[1, 6, 9], [0, 2], [15]])
  assert.deepEqual(syncColumns(arranged, [0, 2, 6, 9, 13]), [[6, 9], [0, 2], [13]])
  assert.deepEqual(syncColumns(arranged, []), [])
})

test('随机四人起手理牌、移动后不多牌、不少牌', () => {
  let seed = 17
  for (let i = 0; i < 300; i++) {
    const deck = Array.from({ length: 80 }, (_, j) => Math.floor(j / 4))
    const hand = []
    while (hand.length < 14 + i % 2) {
      seed = seed * 16807 % 2147483647
      hand.push(deck.splice(seed % deck.length, 1)[0])
    }
    const cols = dealColumns(hand)
    const after = moveCard(cols, { col: 0, row: 0 }, { col: cols.length - 1, row: 0 })
    assert.ok(after.every(c => c.length && c.length <= 4))
    assert.deepEqual(after.flat().sort(), hand.sort())
  }
})
