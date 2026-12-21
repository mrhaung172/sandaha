import { createRoot } from 'react-dom/client'
import { configure } from 'mobx'
import { App } from './App'
import './styles/tokens.css'
import './styles/base.css'
import './styles/cards.css'
import './styles/pages.css'

// 网络回包按消息批量更新。其余本地交互和异步请求可直接写入共享状态。
configure({ enforceActions: 'never' })
createRoot(document.getElementById('app')!).render(<App />)
