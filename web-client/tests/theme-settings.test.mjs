import assert from 'node:assert/strict'
import test from 'node:test'
import 'vue'

globalThis.document = { documentElement: { dataset: {} } }
const { normalizeSettings, applyThemeAttributes, TABLE_THEMES, POKER_THEMES, PAOHUZI_THEMES } =
  await import('../src/game/themes.ts')

test('主题设置默认回退且过滤非法枚举', () => {
  assert.deepEqual(normalizeSettings(null), {
    sound: true,
    tableTheme: 'emerald',
    pokerTheme: 'classic',
    paohuziTheme: 'ivory'
  })
  assert.deepEqual(
    normalizeSettings({ sound: false, tableTheme: 'wood', pokerTheme: 'fourcolor', paohuziTheme: 'ebony' }),
    { sound: false, tableTheme: 'wood', pokerTheme: 'fourcolor', paohuziTheme: 'ebony' }
  )
  assert.deepEqual(
    normalizeSettings({ tableTheme: 'invalid', pokerTheme: 'unknown', paohuziTheme: 123 }),
    { sound: true, tableTheme: 'emerald', pokerTheme: 'classic', paohuziTheme: 'ivory' }
  )
})

test('切换主题同步写入根元素 data-* 属性', () => {
  applyThemeAttributes({ sound: true, tableTheme: 'indigo', pokerTheme: 'classic', paohuziTheme: 'jade' })
  assert.equal(document.documentElement.dataset.table, 'indigo')
  assert.equal(document.documentElement.dataset.poker, 'classic')
  assert.equal(document.documentElement.dataset.paohuzi, 'jade')
  assert.equal(TABLE_THEMES.length, 4)
  assert.equal(POKER_THEMES.length, 4)
  assert.equal(PAOHUZI_THEMES.length, 4)
})
