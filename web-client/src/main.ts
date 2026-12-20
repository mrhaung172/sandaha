import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './styles/tokens.css'
import './styles/base.css'
import './styles/cards.css'
import './styles/pages.css'
import './styles/table.css'
import './games/sandaha/sandaha.css'

createApp(App).use(createPinia()).mount('#app')
