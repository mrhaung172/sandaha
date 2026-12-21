import { observable } from 'mobx'

export const screenState = observable({
  fullscreen: false,
  width: 0,
  height: 0,
  pixelRatio: 1,
  coarse: false,
  get phone() {
    return Math.min(this.width, this.height) <= 640 && this.coarse
  },
  get rotated() {
    return this.phone && this.height > this.width
  },
  get tableWidth() {
    return this.rotated ? this.height : this.width
  },
  get tableHeight() {
    return this.rotated ? this.width : this.height
  },
  sync() {
    this.fullscreen = !!document.fullscreenElement || !!(document as any).webkitFullscreenElement
    this.width = window.innerWidth
    this.height = window.innerHeight
    this.pixelRatio = window.devicePixelRatio || 1
    this.coarse = window.matchMedia('(pointer: coarse)').matches
  }
})

const sync = () => screenState.sync()
if (typeof window !== 'undefined') {
  document.addEventListener('fullscreenchange', sync)
  document.addEventListener('webkitfullscreenchange', sync)
  window.addEventListener('resize', sync)
  window.addEventListener('orientationchange', () => setTimeout(sync, 250))
  sync()
}

export async function lockLandscape() {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (mode: 'landscape') => Promise<void>
    }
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
  return screenState.width > screenState.height || !!screen.orientation?.type?.startsWith('landscape')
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
