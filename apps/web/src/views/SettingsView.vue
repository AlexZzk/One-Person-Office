<template>
  <div class="settings-page">
    <div class="page-header">
      <div>
        <h1 class="page-title">系统设置</h1>
        <p class="page-subtitle">管理 ClawOffice 配置与偏好</p>
      </div>
    </div>

    <div class="settings-layout">
      <!-- Left nav -->
      <aside class="settings-nav">
        <button
          v-for="sec in sections"
          :key="sec.id"
          class="settings-nav-item"
          :class="{ active: activeSection === sec.id }"
          @click="activeSection = sec.id"
        >
          <span class="nav-icon">{{ sec.icon }}</span>
          <span>{{ sec.label }}</span>
        </button>
      </aside>

      <!-- Right content -->
      <div class="settings-panel">

        <!-- ── 关于 ─────────────────────────────────────────────── -->
        <template v-if="activeSection === 'about'">
          <div class="panel-header">
            <div class="panel-title">关于 ClawOffice</div>
          </div>

          <div class="brand-block">
            <div class="brand-icon">🦀</div>
            <div>
              <div class="brand-name">ClawOffice</div>
              <div class="brand-tagline">虚拟员工管理平台 · 基于 AI 的智能组织协作系统</div>
              <div class="brand-version">
                <span class="version-pill">v0.1.0</span>
                <span class="version-phase">C1 · Company Module</span>
              </div>
            </div>
          </div>

          <div class="stat-row">
            <div class="stat-card">
              <div class="stat-label">后端框架</div>
              <div class="stat-value">NestJS</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">数据库</div>
              <div class="stat-value">SQLite · Prisma</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">前端</div>
              <div class="stat-value">Vue 3 · Vite</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">AI 引擎</div>
              <div class="stat-value">Claude · GPT</div>
            </div>
          </div>

          <div class="divider" />

          <div class="health-section">
            <div class="health-header">
              <span class="block-title">服务状态</span>
              <el-button size="small" text @click="checkHealth" :loading="checking">
                刷新
              </el-button>
            </div>
            <div class="health-row">
              <div class="health-dot" :class="serviceHealth.person ? 'online' : 'offline'" />
              <span class="health-name">Person 服务</span>
              <span class="health-url">:8081</span>
              <span class="health-status" :class="serviceHealth.person ? 'text-success' : 'text-danger'">
                {{ serviceHealth.person ? '运行中' : '未连接' }}
              </span>
            </div>
            <div class="health-row disabled">
              <div class="health-dot pending" />
              <span class="health-name">Gateway</span>
              <span class="health-url">:8080</span>
              <span class="health-status text-tertiary">E2 启用</span>
            </div>
            <div class="health-row disabled">
              <div class="health-dot pending" />
              <span class="health-name">Worker Engine</span>
              <span class="health-url">:8082</span>
              <span class="health-status text-tertiary">E3 启用</span>
            </div>
          </div>
        </template>

        <!-- ── API 连接 ──────────────────────────────────────────── -->
        <template v-if="activeSection === 'api'">
          <div class="panel-header">
            <div class="panel-title">API 连接</div>
          </div>

          <div class="setting-group">
            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name">Person 服务地址</div>
                <div class="setting-desc">Vite dev server 的代理目标；修改需重启前端服务</div>
              </div>
              <div class="setting-control">
                <code class="url-code">http://localhost:8081</code>
              </div>
            </div>

            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name">请求超时</div>
                <div class="setting-desc">Axios 超时时间（含 LLM 等长响应），单位：秒</div>
              </div>
              <div class="setting-control">
                <el-input-number
                  v-model="apiTimeout"
                  :min="5" :max="300"
                  size="small"
                  style="width: 110px"
                />
              </div>
            </div>
          </div>

          <div class="info-banner">
            <span>💡</span>
            <span>当前所有 API 请求通过 Vite 代理转发。E2 Gateway 完成后将统一由 <code>:8080</code> 路由。</span>
          </div>
        </template>

        <!-- ── 外观 ──────────────────────────────────────────────── -->
        <template v-if="activeSection === 'appearance'">
          <div class="panel-header">
            <div class="panel-title">外观</div>
          </div>

          <div class="setting-group">
            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name">主题色</div>
                <div class="setting-desc">实时生效，刷新后还原（持久化将在 E3 实现）</div>
              </div>
              <div class="color-swatches">
                <button
                  v-for="c in themeColors"
                  :key="c.value"
                  class="swatch"
                  :class="{ active: selectedColor === c.value }"
                  :style="{ background: c.value }"
                  :title="c.label"
                  @click="applyColor(c.value)"
                />
              </div>
            </div>

            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name">侧边栏默认展开</div>
                <div class="setting-desc">启动时侧边栏初始状态</div>
              </div>
              <div class="setting-control">
                <el-switch v-model="sidebarExpanded" />
              </div>
            </div>
          </div>

          <div class="theme-preview">
            <div class="preview-label">主题色预览</div>
            <div class="preview-chips">
              <span class="chip primary">主色</span>
              <span class="chip success">成功</span>
              <span class="chip warning">警告</span>
              <span class="chip danger">错误</span>
              <el-button size="small" type="primary">按钮示例</el-button>
            </div>
          </div>
        </template>

        <!-- ── 我的身份 ─────────────────────────────────────────── -->
        <template v-if="activeSection === 'identity'">
          <div class="panel-header">
            <div class="panel-title">我的身份</div>
          </div>

          <div class="setting-group">
            <div class="setting-item" style="align-items: flex-start; flex-direction: column; gap: var(--space-3)">
              <div class="setting-info">
                <div class="setting-name">当前主管账号</div>
                <div class="setting-desc">
                  选择代表"你"的 Person 身份。群聊发送消息、@提及等操作均以此身份进行。
                  <br />后续账号体系上线后，此处将改为登录状态自动绑定。
                </div>
              </div>

              <div v-if="personsStore.loading" class="identity-loading">加载中…</div>
              <div v-else-if="!personsStore.list.length" class="identity-empty">
                暂无 Person，请先
                <router-link to="/persons">创建一个 Person</router-link>
              </div>
              <template v-else>
                <div class="identity-list">
                  <div
                    v-for="p in personsStore.list"
                    :key="p.id"
                    class="identity-item"
                    :class="{ selected: identityStore.personId === p.id }"
                    @click="identityStore.setPersonId(p.id)"
                  >
                    <PersonAvatar :name="p.identity.name" :type="p.cognitiveType" size="sm" />
                    <div class="identity-info">
                      <div class="identity-name">{{ p.identity.name }}</div>
                      <div class="identity-role">{{ p.identity.role }} · {{ p.cognitiveType }}</div>
                    </div>
                    <el-icon v-if="identityStore.personId === p.id" class="identity-check"><Check /></el-icon>
                  </div>
                </div>
                <div v-if="identityStore.personId" class="identity-status">
                  <span class="status-dot online" />
                  已选择：<strong>{{ currentIdentityName }}</strong>
                  <el-button link size="small" @click="identityStore.setPersonId(null)" style="margin-left: 8px">
                    清除
                  </el-button>
                </div>
                <div v-else class="identity-status warn">
                  未设置身份，群聊功能将无法使用
                </div>
              </template>
            </div>
          </div>

          <div class="info-banner">
            <span>🔒</span>
            <span>身份 ID 保存在浏览器 localStorage 中（key: <code>clawoffice.identity.personId</code>）。清除浏览器数据后需重新设置。</span>
          </div>
        </template>

        <!-- ── 路线图 ─────────────────────────────────────────────── -->
        <template v-if="activeSection === 'roadmap'">
          <div class="panel-header">
            <div class="panel-title">开发路线图</div>
          </div>

          <div class="timeline">
            <div v-for="(item, i) in roadmap" :key="item.id" class="timeline-item">
              <div class="timeline-left">
                <div class="timeline-dot" :class="item.status" />
                <div v-if="i < roadmap.length - 1" class="timeline-line" />
              </div>
              <div class="timeline-body">
                <div class="timeline-head">
                  <span class="timeline-name">{{ item.name }}</span>
                  <span class="timeline-badge" :class="item.status">{{ item.statusLabel }}</span>
                </div>
                <div class="timeline-desc">{{ item.desc }}</div>
                <div v-if="item.features" class="timeline-features">
                  <span v-for="f in item.features" :key="f" class="feature-tag">{{ f }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>

      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Check } from '@element-plus/icons-vue'
import client from '@/api/client'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import { usePersonsStore } from '@/stores/persons'
import { useIdentityStore } from '@/stores/identity'

const personsStore  = usePersonsStore()
const identityStore = useIdentityStore()

const activeSection   = ref('about')
const checking        = ref(false)
const apiTimeout      = ref(30)
const sidebarExpanded = ref(true)
const selectedColor   = ref('#5E6AD2')
const serviceHealth   = ref({ person: false })

const currentIdentityName = computed(() => {
  if (!identityStore.personId) return ''
  return personsStore.list.find(p => p.id === identityStore.personId)?.identity.name ?? identityStore.personId
})

const sections = [
  { id: 'about',      label: '关于',   icon: 'ℹ️' },
  { id: 'identity',   label: '我的身份', icon: '👤' },
  { id: 'api',        label: 'API',    icon: '🔌' },
  { id: 'appearance', label: '外观',   icon: '🎨' },
  { id: 'roadmap',    label: '路线图', icon: '🗺️' },
]

onMounted(() => personsStore.fetchAll())

const themeColors = [
  { label: 'Indigo（默认）', value: '#5E6AD2' },
  { label: 'Blue',           value: '#2563EB' },
  { label: 'Emerald',        value: '#059669' },
  { label: 'Rose',           value: '#E11D48' },
  { label: 'Amber',          value: '#D97706' },
]

const roadmap = [
  {
    id: 'e1', status: 'done', statusLabel: '已完成',
    name: 'E1 · Person 模块',
    desc: 'Person 基础类、8 系统组合模型（Identity / SOUL / Capability 等）、消息系统（intent 路由）',
    features: ['CRUD', 'SOUL', 'Cognition', 'Skills', 'TodoItem', 'Chat', 'LLM 抽象层'],
  },
  {
    id: 'ui', status: 'done', statusLabel: '已完成',
    name: 'UI · 可视化层',
    desc: '完整前端界面，涵盖 Person 管理、对话、任务、大脑配置、公司管理',
    features: ['Dashboard', 'Person 列表', '对话窗口', '任务看板', '公司页面', '设置'],
  },
  {
    id: 'e2', status: 'done', statusLabel: '已完成',
    name: 'C1 · Company 模块',
    desc: '公司实体管理，Person 入职 · 离职，成员角色与职位，Dashboard 可视化',
    features: ['公司 CRUD', '成员管理', 'CompanyMember 关系', 'Dashboard 集成'],
  },
  {
    id: 'e3', status: 'planned', statusLabel: '规划中',
    name: 'E3 · Worker Engine',
    desc: '异步任务队列，跨 Person 消息通信，Reflection 系统，记忆向量检索',
    features: ['任务队列', 'Person 互发', 'Reflection', 'pgvector 记忆'],
  },
  {
    id: 'e4', status: 'planned', statusLabel: '规划中',
    name: 'E4 · Virtual Office',
    desc: '虚拟办公室空间可视化，AI 自主性（审视心跳），规则引擎，实时协作',
    features: ['2D 办公室', '自主心跳', 'RULE 模式', 'WebSocket'],
  },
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
/* ── 页面容器 ─────────────────────────────────────────────────────── */
.settings-page {
  padding: var(--space-6) var(--space-8);
  max-width: 860px;
}

.settings-layout {
  display: flex;
  gap: var(--space-5);
  align-items: flex-start;
}

/* ── 左侧导航 ─────────────────────────────────────────────────────── */
.settings-nav {
  width: 148px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: sticky;
  top: var(--space-6);
}

.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-secondary);
  transition: background var(--transition-fast), color var(--transition-fast);
  text-align: left;
  width: 100%;
}
.settings-nav-item:hover {
  background: var(--color-border-light);
  color: var(--color-text-primary);
}
.settings-nav-item.active {
  background: var(--color-primary-bg);
  color: var(--color-primary);
}

.nav-icon { font-size: 14px; line-height: 1; flex-shrink: 0; }

/* ── 右侧内容面板 ─────────────────────────────────────────────────── */
.settings-panel {
  flex: 1;
  min-width: 0;
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.panel-header {
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-base);
}
.panel-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
  letter-spacing: 0.1px;
}

/* ── 关于：品牌块 ─────────────────────────────────────────────────── */
.brand-block {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-5);
  border-bottom: 1px solid var(--color-border);
}
.brand-icon {
  font-size: 40px;
  width: 52px;
  height: 52px;
  background: var(--color-bg-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.brand-name {
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1.2;
}
.brand-tagline {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin: 3px 0 6px;
}
.brand-version {
  display: flex;
  align-items: center;
  gap: 6px;
}
.version-pill {
  font-size: 11px;
  font-weight: 600;
  background: var(--color-primary-bg);
  color: var(--color-primary);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-family: var(--font-mono);
}
.version-phase {
  font-size: 11px;
  color: var(--color-text-tertiary);
}

/* ── 关于：统计卡片 ───────────────────────────────────────────────── */
.stat-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0;
  border-bottom: 1px solid var(--color-border);
}
.stat-card {
  padding: var(--space-4) var(--space-5);
  border-right: 1px solid var(--color-border);
  text-align: center;
}
.stat-card:last-child { border-right: none; }
.stat-label {
  font-size: 11px;
  color: var(--color-text-tertiary);
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}
.stat-value {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.divider { height: 1px; background: var(--color-border); }

/* ── 关于：服务状态 ───────────────────────────────────────────────── */
.health-section { padding: var(--space-4) var(--space-5); }
.health-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.block-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-tertiary);
}
.health-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 8px 0;
  border-bottom: 1px solid var(--color-border-light);
  font-size: 13px;
}
.health-row:last-child { border-bottom: none; }
.health-row.disabled { opacity: 0.5; }
.health-dot {
  width: 8px; height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.health-dot.online  { background: var(--color-success); box-shadow: 0 0 0 2px rgba(34,197,94,.2); }
.health-dot.offline { background: var(--color-danger); }
.health-dot.pending { background: var(--color-border); }
.health-name  { flex: 1; color: var(--color-text-primary); font-weight: 500; }
.health-url   { font-family: var(--font-mono); font-size: 11px; color: var(--color-text-tertiary); }
.health-status { font-size: 12px; font-weight: 500; min-width: 52px; text-align: right; }
.text-success { color: var(--color-success); }
.text-danger  { color: var(--color-danger); }
.text-tertiary { color: var(--color-text-tertiary); }

/* ── API / 外观：设置组 ───────────────────────────────────────────── */
.setting-group {
  padding: var(--space-2) 0;
}
.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--color-border-light);
}
.setting-item:last-child { border-bottom: none; }
.setting-info { flex: 1; min-width: 0; }
.setting-name { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.setting-desc { font-size: 12px; color: var(--color-text-tertiary); margin-top: 2px; line-height: 1.4; }
.setting-control { flex-shrink: 0; }

.url-code {
  font-family: var(--font-mono);
  font-size: 12px;
  background: var(--color-bg-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 4px 10px;
  color: var(--color-text-secondary);
}

.info-banner {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0 var(--space-5) var(--space-4);
  padding: 10px 14px;
  background: rgba(94,106,210,.05);
  border: 1px solid rgba(94,106,210,.15);
  border-radius: var(--radius-md);
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}
.info-banner code {
  font-family: var(--font-mono);
  font-size: 11px;
  background: rgba(94,106,210,.1);
  padding: 1px 5px;
  border-radius: 3px;
}

/* ── 外观：色板 ───────────────────────────────────────────────────── */
.color-swatches { display: flex; gap: 8px; }
.swatch {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform var(--transition-fast), box-shadow var(--transition-fast);
  outline: none;
}
.swatch:hover  { transform: scale(1.2); }
.swatch.active { box-shadow: 0 0 0 2px var(--color-bg-surface), 0 0 0 4px var(--color-text-primary); }

.theme-preview {
  margin: 0 var(--space-5) var(--space-5);
  padding: var(--space-4);
  background: var(--color-bg-base);
  border-radius: var(--radius-md);
}
.preview-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-3);
}
.preview-chips {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.chip {
  font-size: 12px;
  font-weight: 500;
  padding: 3px 10px;
  border-radius: var(--radius-full);
}
.chip.primary { background: var(--color-primary-bg); color: var(--color-primary); }
.chip.success { background: rgba(34,197,94,.1);  color: var(--color-success); }
.chip.warning { background: rgba(245,158,11,.1); color: var(--color-warning); }
.chip.danger  { background: rgba(239,68,68,.1);  color: var(--color-danger); }

/* ── 身份选择 ─────────────────────────────────────────────────────── */
.identity-loading, .identity-empty {
  font-size: 13px;
  color: var(--color-text-tertiary);
  padding: var(--space-2) 0;
}
.identity-list {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.identity-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 10px var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}
.identity-item:hover { background: var(--color-bg-hover); }
.identity-item.selected {
  background: var(--color-primary-bg);
  border-color: var(--color-primary);
}
.identity-info { flex: 1; min-width: 0; }
.identity-name { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.identity-role { font-size: 11px; color: var(--color-text-tertiary); margin-top: 1px; }
.identity-check { color: var(--color-primary); font-size: 16px; flex-shrink: 0; }
.identity-status {
  font-size: 12px;
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-1);
}
.identity-status.warn { color: var(--color-warning); }
.status-dot {
  width: 7px; height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.status-dot.online { background: var(--color-success); }

/* ── 路线图：时间轴 ───────────────────────────────────────────────── */
.timeline {
  padding: var(--space-4) var(--space-5);
  display: flex;
  flex-direction: column;
  gap: 0;
}
.timeline-item {
  display: flex;
  gap: var(--space-4);
}
.timeline-left {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  width: 16px;
}
.timeline-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid transparent;
  flex-shrink: 0;
  margin-top: 3px;
}
.timeline-dot.done    { background: var(--color-success); border-color: var(--color-success); }
.timeline-dot.next    { background: var(--color-primary); border-color: var(--color-primary); box-shadow: 0 0 0 3px var(--color-primary-bg); }
.timeline-dot.planned { background: var(--color-bg-surface); border-color: var(--color-border); }
.timeline-line {
  width: 2px;
  flex: 1;
  min-height: 16px;
  background: var(--color-border);
  margin: 4px 0;
}
.timeline-body {
  flex: 1;
  padding-bottom: var(--space-5);
  min-width: 0;
}
.timeline-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
  flex-wrap: wrap;
}
.timeline-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
}
.timeline-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-full);
}
.timeline-badge.done    { background: rgba(34,197,94,.1);  color: var(--color-success); }
.timeline-badge.next    { background: var(--color-primary-bg); color: var(--color-primary); }
.timeline-badge.planned { background: var(--color-border-light); color: var(--color-text-tertiary); }
.timeline-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
  margin-bottom: 8px;
}
.timeline-features {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.feature-tag {
  font-size: 11px;
  padding: 2px 8px;
  background: var(--color-bg-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  color: var(--color-text-secondary);
  font-family: var(--font-mono);
}
</style>
