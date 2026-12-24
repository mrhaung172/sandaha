import { CARD_BY_ID, cardGroup, cardLevel, sumPoints } from '../../data/cards.ts'

// 两副牌中同花色同点数的两张 id 连续，偶数 id 代表这一对。
function pairsOf(ids: number[]) {
  return ids.filter(id => id % 2 === 0 && ids.includes(id + 1))
}

function tractorLengths(pairs: number[], trump: string | null) {
  const levels = [...new Set(pairs.map(id => cardLevel(id, trump)))].sort((a, b) => a - b)
  const lengths: number[] = []
  for (let i = 0; i < levels.length;) {
    const start = i++
    while (i < levels.length && levels[i] === levels[i - 1] + 1) i++
    if (i - start >= 2) lengths.push(i - start)
  }
  return lengths.sort((a, b) => b - a)
}

// 副牌只能首出单张、对子或一段拖拉机。断门时找一组能毙的主牌供玩家选用。
function trumpCover(trumps: number[], need: number, trump: string | null) {
  if (need === 1) return trumps.slice(0, 1)
  const byLevel = new Map(pairsOf(trumps).map(id => [cardLevel(id, trump), id]))
  for (const start of [...byLevel.keys()].sort((a, b) => a - b)) {
    const cards: number[] = []
    for (let level = start; cards.length < need && byLevel.has(level); level++) {
      const id = byLevel.get(level)!
      cards.push(id, id + 1)
    }
    if (cards.length === need) return cards
  }
  return []
}

export function playOptions(
  hand: number[], selected: number[], trump: string | null,
  leadGroup: number, need: number, leadTractors: number[], selectable: number[] | null,
  canThrowTrump = false
) {
  const group = (id: number) => cardGroup(id, trump)
  const cost = (id: number) => (group(id) === 0 ? 1000 : 0) + CARD_BY_ID[id].points * 50 + cardLevel(id, trump)
  const same = hand.filter(id => group(id) === leadGroup)
  // 首门不足时只锁定现有首门牌，其余位置可从整手牌补，不能被提示缩窄成必须毙牌。
  const mandatory = same.length < need ? same : []
  const eligible = !need || same.length < need ? hand : selectable ?? hand
  const pool = [...eligible].sort((a, b) => cost(a) - cost(b) || a - b)
  if (!need) {
    const door = selected.length ? group(selected[0]) : -1
    const allowed = door < 0 ? pool : pool.filter(id => group(id) === door)
    const pairs = pairsOf(selected)
    const n = selected.length
    const simple = n === 1 || (pairs.length * 2 === n &&
      (pairs.length === 1 || tractorLengths(pairs, trump)[0] === pairs.length))
    const status = !n || simple ? '首出'
      : door !== 0 ? '副牌不可甩' : canThrowTrump ? '甩主' : '三家报副后庄家才能甩主'
    return {
      allowed, status, suggested: pool.slice(0, 1), mandatory,
      canSubmit: n > 0 && (simple || (door === 0 && canThrowTrump)) && selected.every(id => allowed.includes(id))
    }
  }

  if (same.length < need) {
    const picked = selected.filter(id => group(id) !== leadGroup)
    const fillers = pool.filter(id => group(id) !== leadGroup && !picked.includes(id))
    let choices: { side: number[]; trump: number[] } | undefined
    if (leadGroup > 0 && !same.length) {
      const side = pool.filter(id => group(id) !== 0).slice(0, need)
      const cover = trumpCover(pool.filter(id => group(id) === 0), need, trump)
      if (side.length === need && cover.length === need) choices = { side, trump: cover }
    }
    return {
      allowed: selected.length >= need ? selected : pool, suggested: [...same, ...picked, ...fillers].slice(0, need),
      choices, mandatory,
      status: same.length ? '补牌' : choices ? '可溜可毙' : '垫牌',
      canSubmit: selected.length === need && same.every(id => selected.includes(id))
    }
  }

  // 同门足够时，补单张不会提高结构评分。只枚举对子组合，其余位置按需补单。
  const cards = pool.filter(id => group(id) === leadGroup)
  const pairs = pairsOf(cards)
  const pairCount = Math.min(pairs.length, Math.floor(need / 2))
  const free = need - 2 * pairCount
  const chosen: number[] = []
  let bestMatch = -1
  let bestCost = Infinity
  let suggested: number[] = []
  const allowed = new Set<number>()

  function visit(start: number) {
    if (chosen.length < pairCount) {
      for (let i = start; i <= pairs.length - (pairCount - chosen.length); i++) {
        chosen.push(pairs[i])
        visit(i + 1)
        chosen.pop()
      }
      return
    }
    const runs = tractorLengths(chosen, trump)
    let matched = 0
    for (const length of leadTractors) {
      const i = runs.findIndex(run => run >= length)
      if (i >= 0) {
        runs[i] -= length
        matched += length
      }
    }
    if (matched < bestMatch) return
    if (matched > bestMatch) {
      bestMatch = matched
      bestCost = Infinity
      suggested = []
      allowed.clear()
    }
    // 先按整手牌求最优结构，再筛选包含当前选牌的组合，避免选散牌后降低跟牌要求。
    const required = chosen.flatMap(id => [id, id + 1])
    const extra = selected.filter(id => !required.includes(id))
    if (extra.length > free) return
    for (const id of extra.length < free || !pairCount ? cards : required) allowed.add(id)
    const move = [...required, ...extra]
    for (const id of cards) {
      if (move.length === need) break
      if (!move.includes(id)) move.push(id)
    }
    const total = move.reduce((sum, id) => sum + cost(id), 0)
    if (total < bestCost) {
      bestCost = total
      suggested = move
    }
  }
  if (selected.every(id => cards.includes(id))) visit(0)
  for (const id of selected) allowed.add(id)
  const status = bestMatch > 0 ? '跟拖拉机' : pairCount ? (pairCount === 1 ? '跟一对' : `跟${pairCount}对`) : '跟牌'
  return { allowed: selected.length >= need ? selected : [...allowed], status, suggested, mandatory,
    canSubmit: selected.length === need && suggested.length === need }
}

/** 实时概括当前已选合法牌型，供操作条微徽章预览 */
export function selectionPreview(selected: number[], trump: string | null, leadGroup: number): string {
  const n = selected.length
  if (!n) return ''
  const pts = sumPoints(selected)
  const ptsTag = pts > 0 ? ` · ${pts}分` : ''
  const groups = new Set(selected.map((id) => cardGroup(id, trump)))
  const singleDoor = groups.size === 1
  const door = singleDoor ? [...groups][0] : -1
  const isKill = leadGroup > 0 && door === 0
  const pairs = pairsOf(selected)
  let kind = ''
  if (n === 1) {
    kind = isKill ? '毙牌' : '单张'
  } else if (singleDoor && pairs.length * 2 === n) {
    if (pairs.length === 1) kind = isKill ? '毙对' : '对子'
    else if (tractorLengths(pairs, trump)[0] === pairs.length) {
      kind = `${isKill ? '毙·' : ''}拖拉机(${pairs.length}连)`
    } else {
      kind = isKill ? '毙牌' : `${pairs.length}对`
    }
  } else if (singleDoor && door === 0 && leadGroup < 0) {
    kind = `甩主(${n}张)`
  } else if (isKill) {
    kind = `毙牌(${n}张)`
  } else if (pts > 0) {
    return `含 ${pts} 分`
  } else {
    return ''
  }
  return kind + ptsTag
}
