import test from 'node:test'
import assert from 'node:assert/strict'
import { pokerLayout, wordLayout, hit, dropAt, localPoint, seatSpace } from '../src/table/layout.ts'

const sizes = [
  [552, 276],
  [651, 331],
  [828, 346],
  [1004, 706],
  [1420, 798]
]
test('小屏打开记牌器后，21 张手牌和 29 张扣底牌分行显示，抬起下排牌不盖住上排', () => {
  for (const n of [21, 29]) {
    const ids = Array.from({ length: n }, (_, i) => i)
    const { tiles } = pokerLayout(368, 276, ids, ids.slice(Math.ceil(n / 2)))
    const first = tiles.filter(t => t.row === 0)
    const second = tiles.filter(t => t.row === 1)
    assert.ok(first.length && second.length)
    assert.ok(first[0].y + first[0].h <= second[0].y)
    for (const row of [first, second]) {
      assert.ok(row[1].x - row[0].x >= 14)
      for (const t of row) assert.equal(hit(tiles, t.x + 6, t.y + t.h / 2), t)
    }
  }
})
test('29 张扣底牌都能独立命中，左下角留给本人座位', () => {
  const ids = Array.from({ length: 29 }, (_, i) => i)
  for (const [w, h] of sizes) {
    const { tiles, height } = pokerLayout(w, h, ids, [0, 3, 26])
    assert.equal(tiles.length, 29)
    for (const t of tiles) {
      assert.ok(t.x >= seatSpace(w) && t.x + t.w <= w)
      assert.ok(t.y >= h - height && t.y + t.h <= h)
      assert.equal(hit(tiles, t.x + 3, t.y + t.h / 2)?.face, t.face)
    }
    assert.ok(tiles[0].y < tiles[1].y)
  }
})
test('重叠扑克取最上面的牌，跟牌选择范围与规则一致', () => {
  const { tiles } = pokerLayout(828, 346, [7, 6, 3, 2], [], [7, 6])
  assert.equal(hit(tiles, tiles[1].x + 1, tiles[0].y + 10), tiles[1])
  assert.deepEqual(
    tiles.map((t) => t.disabled),
    [false, false, true, true]
  )
  assert.equal(hit(tiles, 0, 0), undefined)
})
test('传入主花色时在主副与不同花色间留出微缝，且不越界也不破坏命中', () => {
  // 主牌(♥8=26, ♥6=24) 与 副牌(♠A=16, ♠K=14, ♣A=60)
  const ids = [26, 24, 16, 14, 60]
  const { tiles } = pokerLayout(1280, 800, ids, [], undefined, 'HEART')
  const sameGap = tiles[1].x - tiles[0].x
  const suitGap1 = tiles[2].x - tiles[1].x
  const suitGap2 = tiles[4].x - tiles[3].x
  assert.ok(suitGap1 > sameGap, '主牌与副牌之间应有分组微缝')
  assert.ok(suitGap2 > sameGap, '不同副牌花色之间应有分组微缝')
  for (const t of tiles) {
    assert.ok(t.x >= seatSpace(1280) && t.x + t.w <= 1280)
    assert.equal(hit(tiles, t.x + 6, t.y + t.h / 2)?.face, t.face)
  }
})
test('字牌按列命中相同字的不同副本，支持满列交换与拖出新列', () => {
  const { tiles } = wordLayout(828, 346, [[5], [4, 5, 6], [1, 1, 1, 1]], { col: 1, row: 1 }, [5])
  for (const tile of tiles) assert.equal(hit(tiles, tile.x + 3, tile.y + 10), tile)
  assert.equal(tiles[2].selected, true)
  assert.equal(tiles[0].selected, false)
  assert.deepEqual(dropAt(tiles, tiles[5].x + 8, tiles[5].y + 6, tiles[0]), { col: 2, row: 1 })
  assert.deepEqual(dropAt(tiles, tiles[0].x - 15, tiles[0].y, tiles[0]), { gap: 0 })
  assert.deepEqual(dropAt(tiles, tiles[1].x - 2, tiles[0].y, tiles[0]), { gap: 1 })
  assert.deepEqual(dropAt(tiles, 800, tiles[0].y, tiles[0]), { gap: 3 })
})
test('15 列手牌不出界，横屏与旋转视口点击同一张牌', () => {
  for (const [w, h] of sizes) {
    const { tiles } = wordLayout(
      w,
      h,
      Array.from({ length: 15 }, (_, i) => [i]),
      null
    )
    for (const t of tiles) {
      assert.ok(t.x >= seatSpace(w) && t.x + t.w <= w)
      const x = t.x + 5,
        y = t.y + 10
      const rect = { top: 8, left: 8, right: 8 + h }
      const direct = localPoint(rect, false, 8 + x, 8 + y)
      assert.equal(hit(tiles, direct.x, direct.y)?.face, t.face)
      const rotated = localPoint(rect, true, rect.right - y, 8 + x)
      assert.equal(hit(tiles, rotated.x, rotated.y)?.face, t.face)
    }
  }
})
