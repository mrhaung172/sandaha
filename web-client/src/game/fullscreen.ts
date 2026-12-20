import { ref } from 'vue'

/** 当前是否处于整页全屏 */
export const isFullscreen = ref(false)
/** 当前是否已横屏（全屏后方向锁定成功或手动横屏） */
export const isLandscape = ref(false)

function sync() {
  isFullscreen.value = !!document.fullscreenElement || !!(document as any).webkitFullscreenElement
  isLandscape.value = window.innerWidth > window.innerHeight
}

if (typeof window !== 'undefined') {
  document.addEventListener('fullscreenchange', sync)
  document.addEventListener('webkitfullscreenchange', sync)
  window.addEventListener('resize', sync)
  window.addEventListener('orientationchange', () => setTimeout(sync, 250))
  sync()
}

function orientationTypeLandscape(): boolean {
  try {
    const t = (screen as any)?.orientation?.type as string | undefined
    return !!t && t.startsWith('landscape')
  } catch {
    return false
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
  try {
    const so: any = (screen as any).orientation
    if (so?.lock) await so.lock('landscape')
  } catch {
    /* 方向锁定可能被系统竖屏锁定或浏览器限制 */
  }
  await new Promise((r) => setTimeout(r, 250))
  sync()
  return (isFullscreen.value || orientationTypeLandscape()) && (isLandscape.value || orientationTypeLandscape())
}

/** 退出横屏与全屏，恢复竖屏/普通页面 */
export async function exitLandscapeFullscreen(): Promise<void> {
  try {
    const so: any = (screen as any).orientation
    if (so?.unlock) so.unlock()
  } catch {
    /* ignore */
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if ((document as any).webkitFullscreenElement) (document as any).webkitExitFullscreen?.()
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 200))
  sync()
}
