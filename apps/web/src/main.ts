import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import 'element-plus/dist/index.css'
// Element Plus 暗色变量 (html.dark 生效)
import 'element-plus/theme-chalk/dark/css-vars.css'
import './styles/theme.css'
import App from './App.vue'
import router from './router'

// 主题初始化: localStorage 记忆, 默认跟随系统
const savedTheme = localStorage.getItem('claw-theme')
const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
if (savedTheme === 'dark' || (!savedTheme && prefersDark)) {
  document.documentElement.classList.add('dark')
}

// 主题色初始化: 设置页选择的主色持久化在 localStorage, 启动时恢复
const savedPrimary = localStorage.getItem('claw-primary-color')
if (savedPrimary && /^#[0-9a-fA-F]{6}$/.test(savedPrimary)) {
  document.documentElement.style.setProperty('--color-primary', savedPrimary)
}

const app = createApp(App)

// 注册所有 Element Plus 图标
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

app.use(createPinia())
app.use(router)
app.use(ElementPlus)

app.mount('#app')
