import { lazy, Suspense, useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { screenState } from './game/fullscreen'
import { PLATFORM } from './games/registry'
import { store } from './stores/game'
import { Auth } from './views/Auth'
import { Lobby } from './views/Lobby'
import { Room } from './views/Room'
import { applyMock, mockScene } from './dev/mock'

const loadTable = () => import('./table/Table')
const Table = lazy(loadTable)

export const App = observer(function App() {
  const [guide, setGuide] = useState(() => /MicroMessenger|WeChatWin|MacWeChat/i.test(navigator.userAgent))
  useEffect(() => {
    if (guide) return
    if (import.meta.env.DEV) {
      const scene = mockScene()
      if (scene) return applyMock(scene)
    }
    store.init()
  }, [guide])
  useEffect(() => {
    // 等待其他人准备时预载牌桌模块，避免占用首局操作时间。
    if (store.view === 'room') void loadTable().catch(() => {})
  }, [store.view])
  if (guide)
    return (
      <main className="page wechat-guide">
        <svg
          className="wechat-arrow"
          viewBox="0 0 80 80"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 72Q65 69 69 7M51 23L69 7L78 29" />
        </svg>
        <div className="auth-brand">
          <h1 className="brand-mark">{PLATFORM.name}</h1>
        </div>
        <h2>请用默认浏览器打开</h2>
        <p>
          点右上角{' '}
          <span role="img" aria-label="更多">
            •••
          </span>
          ，选择「在浏览器打开」
        </p>
        <button className="btn-ghost" onClick={() => setGuide(false)}>
          继续在微信中访问
        </button>
      </main>
    )
  const atTable = store.loggedIn && store.view === 'table'
  const ui = store.ui
  return (
    <div className={atTable ? 'table-viewport' + (screenState.rotated ? ' table-rotated' : '') : ''}>
      {!store.gateChecked || (store.gatePassed && !store.authChecked) ? (
        <div role="status" className="auth-checking">
          {store.gatePassed ? '正在检查登录状态…' : '正在检查访问权限…'}
        </div>
      ) : !store.gatePassed || !store.loggedIn ? (
        <Auth key={String(store.gatePassed)} />
      ) : store.view === 'lobby' ? (
        <Lobby />
      ) : store.view === 'room' ? (
        <Room />
      ) : (
        <Suspense
          fallback={
            <div className="auth-checking" role="status">
              正在加载牌桌…
            </div>
          }
        >
          <Table />
        </Suspense>
      )}
      {ui.toast && (
        <div key={ui.toastId} role="status" className={'toast toast-' + ui.toastKind}>
          {ui.toast}
        </div>
      )}
    </div>
  )
})
