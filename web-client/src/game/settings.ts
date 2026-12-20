import { ref, watch } from 'vue'
import { sfx } from './audio'

const KEY = 'sd_settings'

interface Settings {
  sound: boolean
}

function load(): Settings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { sound: v.sound !== false }
  } catch {
    return { sound: true }
  }
}

/** 玩家偏好（本地持久化）：音效与人声播报开关 */
export const settings = ref<Settings>(load())
sfx.muted = !settings.value.sound

watch(
  settings,
  (v) => {
    sfx.muted = !v.sound
    localStorage.setItem(KEY, JSON.stringify(v))
  },
  { deep: true }
)

/** 全局共享时钟：所有倒计时共用一个 interval */
export const now = ref(Date.now())
setInterval(() => {
  now.value = Date.now()
}, 200)
