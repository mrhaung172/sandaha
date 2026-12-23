import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { cardAnnouncement, paohuziVoices, restoreTablePlays } from '../src/game/voice.ts'

test('服务端确认后才报副，同时保留原来的跟牌语音及重连文字', () => {
  const pair = { seat: 1, cardIds: [24, 25], kind: 0, pattern: { group: 0, pairs: 1 }, baofu: true }
  const mixed = { seat: 2, cardIds: [40, 44], kind: 3, baofu: true }
  assert.deepEqual(cardAnnouncement(pair, 'HEART', false), {
    label: '对子·报副', clips: ['p_6', 'pat_baofu']
  })
  assert.deepEqual(cardAnnouncement(mixed, 'HEART', false), {
    label: '垫牌·报副', clips: ['pat_discard', 'pat_baofu']
  })
  assert.ok(existsSync(new URL('../public/audio/voice/pat_baofu.mp3', import.meta.url)))
  assert.deepEqual(restoreTablePlays([{ seat: 0, cardIds: [90, 91] }, pair, mixed], 'HEART')
    .map(p => p.label), ['钓主·对子', '对子·报副', '垫牌·报副'])
})

test('跑胡子六种动作都有录音，起提报提，摸牌、出牌和过不报', () => {
  const actions = ['吃', '碰', '偎', '提', '跑', '胡']
  const clips = actions.map(action => paohuziVoices.get(action))
  assert.deepEqual(clips, ['phz_chi', 'phz_peng', 'phz_wei', 'phz_ti', 'phz_pao', 'phz_hu'])
  for (const key of clips)
    assert.ok(existsSync(new URL('../public/audio/voice/' + key + '.mp3', import.meta.url)), key)
  assert.equal(paohuziVoices.get('起提'), 'phz_ti')
  for (const action of ['摸牌', '出牌', '过', '']) assert.equal(paohuziVoices.has(action), false)
})

function cue(cardIds, pattern, lead = false, kind = 0, trump = 'HEART') {
  const result = cardAnnouncement({ seat: 1, cardIds, kind, pattern }, trump, lead)
  for (const key of result.clips)
    assert.ok(existsSync(new URL('../public/audio/voice/' + key + '.mp3', import.meta.url)), key)
  return result
}

test('首出主牌才报钓主，单张和对子保留点数语音', () => {
  assert.deepEqual(cue([22], { group: 0 }, true), { label: '钓主', clips: ['pat_diaozhu', 's_heart_5'] })
  assert.deepEqual(cue([22], { group: 0 }), { label: '', clips: ['s_heart_5'] })
  assert.deepEqual(cue([0], { group: 1 }, true), { label: '', clips: ['s_spade_5'] })
  assert.deepEqual(cue([23, 22], { group: 0, pairs: 1 }, true), {
    label: '钓主·对子', clips: ['pat_diaozhu', 'p_5']
  })
  assert.deepEqual(cue([23, 22], { group: 0, pairs: 1 }), { label: '对子', clips: ['p_5'] })
  assert.deepEqual(cue([90, 91], undefined, true, 0, 'NONE'), {
    label: '钓主·对子', clips: ['pat_diaozhu', 'p_joker_big']
  })
})

test('主牌、副牌和跟出的长拖拉机都有对应文字和录音', () => {
  const tractor = { group: 0, tractorPairs: 2, isThrow: false }
  assert.deepEqual(cue([22, 23, 24, 25], tractor, true), {
    label: '钓主·拖拉机', clips: ['pat_diaozhu', 'pat_tractor']
  })
  assert.deepEqual(cue([0, 1, 2, 3], { group: 1, tractorPairs: 2 }, true), {
    label: '拖拉机', clips: ['pat_tractor']
  })
  assert.deepEqual(cue([22, 23, 24, 25, 26, 27], { group: 0, tractorPairs: 3 }), {
    label: '拖拉机', clips: ['pat_tractor']
  })
})

test('甩牌整体提示，跟出的散牌、不同花色的同级牌都不会误报', () => {
  const mixed = { group: 0, tractorPairs: 2, isThrow: true }
  assert.deepEqual(cue([88, 89, 90, 91, 42], mixed, true), {
    label: '钓主·甩牌', clips: ['pat_diaozhu', 'pat_throw']
  })
  assert.deepEqual(cue([22, 23, 24, 25, 30], mixed), { label: '组合牌', clips: ['pat_combo'] })
  assert.deepEqual(cue([20, 42], { group: 0, isThrow: true }, false, 0, 'NONE'), {
    label: '组合牌', clips: ['pat_combo']
  })
})

test('毙牌、垫牌保留完整牌型，混垫只报垫牌', () => {
  assert.deepEqual(cue([22, 23], { group: 0, pairs: 1 }, false, 1), {
    label: '毙牌·对子', clips: ['pat_kill', 'p_5']
  })
  assert.deepEqual(cue([0, 1, 2, 3], { group: 1, tractorPairs: 2 }, false, 2), {
    label: '垫牌·拖拉机', clips: ['pat_discard', 'pat_tractor']
  })
  assert.deepEqual(cue([0, 22], null, false, 3), { label: '垫牌', clips: ['pat_discard'] })
})
