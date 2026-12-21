import { ref, watch } from 'vue'
import { sfx } from './audio'
import {
  applyThemeAttributes,
  normalizeSettings,
  PAOHUZI_THEMES,
  POKER_THEMES,
  TABLE_THEMES,
  type PaohuziTheme,
  type PokerTheme,
  type Settings,
  type TableTheme
} from './themes'

export {
  applyThemeAttributes,
  normalizeSettings,
  PAOHUZI_THEMES,
  POKER_THEMES,
  TABLE_THEMES,
  type PaohuziTheme,
  type PokerTheme,
  type Settings,
  type TableTheme
}

const KEY = 'sd_settings'

function load(): Settings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    return normalizeSettings(raw ? JSON.parse(raw) : null)
  } catch {
    return normalizeSettings(null)
  }
}

/** 玩家偏好（本地持久化）：音效、桌面风格、扑克与字牌样式 */
export const settings = ref<Settings>(load())
sfx.muted = !settings.value.sound
applyThemeAttributes(settings.value)

watch(
  settings,
  (v) => {
    sfx.muted = !v.sound
    applyThemeAttributes(v)
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(v))
    } catch { /* ignore */ }
  },
  { deep: true }
)

/** 全局共享时钟：所有倒计时共用一个 interval */
export const now = ref(Date.now())
setInterval(() => {
  now.value = Date.now()
}, 200)
