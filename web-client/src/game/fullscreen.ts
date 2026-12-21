import { computed, ref } from 'vue'

/** 当前是否处于整页全屏 */
export const isFullscreen = ref(false)
const width = ref(0)
const height = ref(0)
export const phone = computed(() => Math.min(width.value, height.value) <= 640
  && window.matchMedia('(pointer: coarse)').matches)
// 手机竖放时交换牌桌的宽高，切到真横屏后直接使用浏览器坐标。
export const rotateTable = computed(() => phone.value && height.value > width.value)
export const tableWidth = computed(() => rotateTable.value ? height.value : width.value)
export const tableHeight = computed(() => rotateTable.value ? width.value : height.value)

function sync() {
  isFullscreen.value = !!document.fullscreenElement || !!(document as any).webkitFullscreenElement
  width.value = window.innerWidth
  height.value = window.innerHeight
}

if (typeof window !== 'undefined') {
  document.addEventListener('fullscreenchange', sync)
  document.addEventListener('webkitfullscreenchange', sync)
  window.addEventListener('resize', sync)
  window.addEventListener('orientationchange', () => setTimeout(sync, 250))
  sync()
}

export async function lockLandscape() {
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> }
    await orientation?.lock?.('landscape')
  } catch {
    // 浏览器拒绝锁定或要求全屏时，由页面旋转牌桌。
  }
}

/** 进入全屏并尝试锁定横屏（Android Chrome / Edge 等支持；iOS 不支持时给出提示） */
export async function enterLandscapeFullscreen(): Promise<boolean> {
  const el: any = document.documentElement
  try {
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen()
    }
  } catch {
    /* 部分浏览器（如 iPhone Safari）不支持整页全屏 */
  }
  await lockLandscape()
  await new Promise((r) => setTimeout(r, 250))
  sync()
  return width.value > height.value || !!screen.orientation?.type?.startsWith('landscape')
}

/** 离桌时解除方向锁，保留玩家在进桌前主动开启的全屏。 */
export async function exitLandscapeFullscreen(exitFullscreen = true): Promise<void> {
  try {
    screen.orientation?.unlock?.()
  } catch {
    /* ignore */
  }
  if (!exitFullscreen) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if ((document as any).webkitFullscreenElement) (document as any).webkitExitFullscreen?.()
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 200))
  sync()
}
