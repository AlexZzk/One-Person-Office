<template>
  <div class="settings-page">
    <div class="page-header">
      <div>
        <h1 class="page-title">系统设置</h1>
        <p class="page-subtitle">配置 ClawOffice 全局参数</p>
      </div>
    </div>

    <div class="settings-body">
      <div class="settings-nav">
        <button
          v-for="sec in sections"
          :key="sec.id"
          class="nav-item"
          :class="{ active: activeSection === sec.id }"
          @click="activeSection = sec.id"
        >
          <el-icon><component :is="sec.icon" /></el-icon>
          <span>{{ sec.label }}</span>
        </button>
      </div>

      <div class="settings-content">
        <!-- 关于 -->
        <template v-if="activeSection === 'about'">
          <div class="section-title">关于 ClawOffice</div>
          <div class="about-card">
            <div class="about-logo">
              <div class="logo-fallback">🦀</div>
            </div>
            <div class="about-info">
              <div class="about-name">ClawOffice</div>
              <div class="about-version">v0.1.0 — E1 Person Module</div>
              <div class="about-desc">
                虚拟员工管理平台 · 基于 AI 的智能组织协作系统
              </div>
            </div>
          </div>

          <div class="info-grid">
            <div class="info-item">
              <span class="info-label">后端架构</span>
              <span class="info-value">NestJS · Monorepo</span>
            </div>
            <div class="info-item">
              <span class="info-label">数据库</span>
              <span class="info-value">SQLite · Prisma ORM</span>
            </div>
            <div class="info-item">
              <span class="info-label">前端</span>
              <span class="info-value">Vue 3 · Vite · Element Plus</span>
            </div>
            <div class="info-item">
              <span class="info-label">AI 支持</span>
              <span class="info-value">Anthropic Claude · OpenAI GPT</span>
            </div>
            <div class="info-item">
              <span class="info-label">Person 服务</span>
              <el-tag :type="serviceHealth.person ? 'success' : 'danger'" size="small">
                {{ serviceHealth.person ? '在线' : '离线' }}
              </el-tag>
            </div>
          </div>

          <el-button size="small" style="margin-top: var(--space-4)" @click="checkHealth" :loading="checking">
            检测服务连接
          </el-button>
        </template>

        <!-- API 设置 -->
        <template v-if="activeSection === 'api'">
          <div class="section-title">API 连接</div>
          <div class="setting-row">
            <div class="setting-meta">
              <div class="setting-name">Person 服务地址</div>
              <div class="setting-desc">前端 API 代理目标地址（当前固定，修改需重启 dev server）</div>
            </div>
            <el-input value="http://localhost:8081" disabled style="width: 260px" />
          </div>
          <div class="setting-row">
            <div class="setting-meta">
              <div class="setting-name">API 超时（秒）</div>
              <div class="setting-desc">Axios 请求超时，默认 30s</div>
            </div>
            <el-input-number v-model="apiTimeout" :min="5" :max="120" style="width: 120px" />
          </div>
        </template>

        <!-- 外观 -->
        <template v-if="activeSection === 'appearance'">
          <div class="section-title">外观</div>
          <div class="setting-row">
            <div class="setting-meta">
              <div class="setting-name">主题色</div>
              <div class="setting-desc">界面主色调</div>
            </div>
            <div class="color-swatches">
              <button
                v-for="color in themeColors"
                :key="color.value"
                class="swatch"
                :class="{ active: selectedColor === color.value }"
                :style="{ background: color.value }"
                @click="applyColor(color.value)"
                :title="color.label"
              />
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-meta">
              <div class="setting-name">侧边栏默认状态</div>
            </div>
            <el-switch v-model="sidebarExpanded" active-text="展开" inactive-text="收起" />
          </div>
        </template>

        <!-- 模块路线图 -->
        <template v-if="activeSection === 'roadmap'">
          <div class="section-title">模块路线图</div>
          <div class="roadmap-list">
            <div v-for="mod in roadmap" :key="mod.id" class="roadmap-item">
              <div class="roadmap-badge" :class="mod.status">
                {{ mod.statusLabel }}
              </div>
              <div class="roadmap-info">
                <div class="roadmap-name">{{ mod.name }}</div>
                <div class="roadmap-desc">{{ mod.desc }}</div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { Setting, Connection, Monitor, List } from '@element-plus/icons-vue'
import client from '@/api/client'

const activeSection = ref('about')
const checking      = ref(false)
const apiTimeout    = ref(30)
const sidebarExpanded = ref(true)
const selectedColor = ref('#5E6AD2')

const serviceHealth = ref({ person: false })

const sections = [
  { id: 'about',      label: '关于',     icon: Setting },
  { id: 'api',        label: 'API 连接', icon: Connection },
  { id: 'appearance', label: '外观',     icon: Monitor },
  { id: 'roadmap',    label: '路线图',   icon: List },
]

const themeColors = [
  { label: 'Indigo',  value: '#5E6AD2' },
  { label: 'Blue',    value: '#2563EB' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Rose',    value: '#E11D48' },
  { label: 'Amber',   value: '#D97706' },
]

const roadmap = [
  { id: 'e1', name: 'E1 · Person 模块', desc: '虚拟员工基础管理、SOUL、Cognition、消息系统', status: 'done', statusLabel: '已完成' },
  { id: 'ui', name: 'UI 可视化层',      desc: '整体前端界面、对话、任务看板', status: 'current', statusLabel: '当前' },
  { id: 'e2', name: 'E2 · Company 模块',desc: '公司结构、部门、Person 入职/离职', status: 'next', statusLabel: '下一步' },
  { id: 'e3', name: 'E3 · Worker Engine',desc: '异步任务队列、跨 Person 通信', status: 'planned', statusLabel: '规划中' },
  { id: 'e4', name: 'E4 · Virtual Office',desc: '虚拟办公室空间、实时可视化', status: 'planned', statusLabel: '规划中' },
]

async function checkHealth() {
  checking.value = true
  try {
    await client.get('/persons?limit=1')
    serviceHealth.value.person = true
  } catch {
    serviceHealth.value.person = false
  } finally {
    checking.value = false
  }
}

function applyColor(color: string) {
  selectedColor.value = color
  document.documentElement.style.setProperty('--color-primary', color)
}
</script>

<style scoped>
.settings-page { max-width: 900px; }

.settings-body {
  display: flex;
  gap: var(--space-6);
  margin-top: var(--space-6);
}

.settings-nav {
  width: 160px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  border: none;
  background: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-secondary);
  transition: all var(--transition-fast);
  text-align: left;
  width: 100%;
}
.nav-item:hover { background: var(--color-bg-hover); color: var(--color-text-primary); }
.nav-item.active { background: rgba(94,106,210,.08); color: var(--color-primary); }

.settings-content {
  flex: 1;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-5);
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin-bottom: var(--space-4);
  padding-bottom: var(--space-3);
  border-bottom: 1px solid var(--color-border);
}

/* About */
.about-card {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4);
  background: var(--color-bg-base);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-4);
}
.logo-fallback { font-size: 36px; }
.about-name    { font-size: 18px; font-weight: 700; color: var(--color-text-primary); }
.about-version { font-size: 12px; color: var(--color-primary); margin: 2px 0 6px; }
.about-desc    { font-size: 13px; color: var(--color-text-secondary); }

.info-grid { display: flex; flex-direction: column; gap: 10px; }
.info-item { display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
.info-label { color: var(--color-text-secondary); }
.info-value { color: var(--color-text-primary); font-weight: 500; }

/* API settings */
.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-border);
  gap: var(--space-4);
}
.setting-meta { flex: 1; }
.setting-name { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.setting-desc { font-size: 12px; color: var(--color-text-tertiary); margin-top: 2px; }

/* Appearance */
.color-swatches { display: flex; gap: 8px; }
.swatch {
  width: 26px; height: 26px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform var(--transition-fast);
}
.swatch:hover  { transform: scale(1.15); }
.swatch.active { border-color: var(--color-text-primary); box-shadow: 0 0 0 2px white, 0 0 0 4px currentColor; }

/* Roadmap */
.roadmap-list { display: flex; flex-direction: column; gap: 12px; }
.roadmap-item { display: flex; gap: var(--space-3); align-items: flex-start; }
.roadmap-badge {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 99px;
  white-space: nowrap;
}
.roadmap-badge.done    { background: rgba(34,197,94,.12); color: #22C55E; }
.roadmap-badge.current { background: rgba(94,106,210,.12); color: var(--color-primary); }
.roadmap-badge.next    { background: rgba(245,158,11,.12); color: #F59E0B; }
.roadmap-badge.planned { background: var(--color-bg-base); color: var(--color-text-tertiary); }
.roadmap-name { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.roadmap-desc { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }
</style>
