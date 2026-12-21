import { autorun, observable } from 'mobx'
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
export const settings = observable(load())
autorun(() => {
  sfx.muted = !settings.sound
  applyThemeAttributes(settings)
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    /* 浏览器禁用存储时，本次会话仍可修改外观。 */
  }
})
