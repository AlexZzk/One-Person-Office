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
          :class="{ active: activeSection === sec.id, 'danger-nav': sec.id === 'danger' }"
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
              <div class="brand-tagline">一人公司 · AI 协作交付平台</div>
              <div class="brand-version">
                <span class="version-pill">v0.9</span>
                <span class="version-phase">多 Agent 协作 · 需求-项目-代码仓一体化</span>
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
              <div class="stat-value">PostgreSQL · Prisma</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">前端</div>
              <div class="stat-value">Vue 3 · Vite</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">AI 引擎</div>
              <div class="stat-value">多模型接入</div>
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
            <div v-for="svc in services" :key="svc.id" class="health-row">
              <div class="health-dot" :class="dotClass(svc.status)" />
              <span class="health-name">{{ svc.name }}</span>
              <span class="health-url">{{ svc.port }}</span>
              <span class="health-status" :class="statusClass(svc.status)">
                {{ statusLabel(svc.status) }}
              </span>
            </div>
            <div class="health-hint">经由 Gateway (:8080) 代理探测；「未连接」通常表示对应服务未启动。</div>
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
                <div class="setting-name">请求入口</div>
                <div class="setting-desc">前端所有请求经 <code>/api</code> 代理到 Gateway，由 Gateway 路由到各服务</div>
              </div>
              <div class="setting-control">
                <code class="url-code">/api → :8080 (Gateway)</code>
              </div>
            </div>
            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name">路由表</div>
                <div class="setting-desc">Gateway 按路径前缀分发请求</div>
              </div>
              <div class="setting-control route-table">
                <div class="route-row"><code>/persons /chats /tools</code><span>→ Person :8081</span></div>
                <div class="route-row"><code>/companies</code><span>→ Company :8083</span></div>
                <div class="route-row"><code>/workers</code><span>→ Worker Engine :8082</span></div>
                <div class="route-row"><code>/office</code><span>→ Virtual Office :8084</span></div>
              </div>
            </div>
          </div>

          <div class="info-banner">
            <span>💡</span>
            <span>服务地址通过各服务的环境变量配置（<code>PERSON_SERVICE_URL</code> 等），修改后需重启对应服务。</span>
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
                <div class="setting-desc">实时生效，已持久化到本浏览器（localStorage）</div>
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

        <!-- ── 危险区域 ─────────────────────────────────────────── -->
        <template v-if="activeSection === 'danger'">
          <div class="panel-header">
            <div class="panel-title">危险区域</div>
          </div>

          <div class="danger-intro">
            <span class="danger-icon">⚠️</span>
            <div>
              <div class="danger-intro-title">以下操作不可撤销</div>
              <div class="danger-intro-desc">清除后数据将永久删除，请谨慎操作。建议操作前先备份数据文件。</div>
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name danger-label">员工数据</div>
                <div class="setting-desc">删除所有 Person 及其关联数据（认知配置、Todo 等）</div>
              </div>
              <div class="setting-control">
                <el-checkbox v-model="clearTargets.persons" />
              </div>
            </div>

            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name danger-label">公司数据</div>
                <div class="setting-desc">删除所有公司及其成员关系、项目、工作空间记录</div>
              </div>
              <div class="setting-control">
                <el-checkbox v-model="clearTargets.companies" />
              </div>
            </div>

            <div class="setting-item">
              <div class="setting-info">
                <div class="setting-name danger-label">聊天记录</div>
                <div class="setting-desc">删除所有对话消息、会话、群聊记录</div>
              </div>
              <div class="setting-control">
                <el-checkbox v-model="clearTargets.chats" />
              </div>
            </div>
          </div>

          <div class="danger-footer">
            <div class="danger-selected-hint" v-if="selectedTargetCount > 0">
              已选择 {{ selectedTargetCount }} 项数据将被清除
            </div>
            <div class="danger-selected-hint muted" v-else>
              请至少选择一项数据
            </div>
            <el-button
              type="danger"
              :disabled="selectedTargetCount === 0"
              :loading="clearing"
              @click="confirmClear"
            >
              一键清除
            </el-button>
          </div>
        </template>

      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Check } from '@element-plus/icons-vue'
import client from '@/api/client'
import * as personsApi from '@/api/persons'
import * as companiesApi from '@/api/companies'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import { usePersonsStore } from '@/stores/persons'
import { useIdentityStore } from '@/stores/identity'

const personsStore  = usePersonsStore()
const identityStore = useIdentityStore()

const activeSection   = ref('about')
const checking        = ref(false)
const selectedColor   = ref(localStorage.getItem('claw-primary-color') ?? '#5E6AD2')
const clearing        = ref(false)
const clearTargets    = ref({ persons: false, companies: false, chats: false })

const selectedTargetCount = computed(() =>
  Object.values(clearTargets.value).filter(Boolean).length,
)

const currentIdentityName = computed(() => {
  if (!identityStore.personId) return ''
  return personsStore.list.find(p => p.id === identityStore.personId)?.identity.name ?? identityStore.personId
})

const sections = [
  { id: 'about',      label: '关于',    icon: 'ℹ️' },
  { id: 'identity',   label: '我的身份', icon: '👤' },
  { id: 'api',        label: 'API',     icon: '🔌' },
  { id: 'appearance', label: '外观',    icon: '🎨' },
  { id: 'danger',     label: '危险区域', icon: '⚠️' },
]

// ── 服务健康: 经 gateway 代理真实探测四个服务 ─────────────────────────────
type HealthStatus = 'unknown' | 'checking' | 'online' | 'offline'
const services = ref<Array<{ id: string; name: string; port: string; probe: string; status: HealthStatus }>>([
  { id: 'gateway', name: 'Gateway',       port: ':8080', probe: '/health',         status: 'unknown' },
  { id: 'person',  name: 'Person 服务',    port: ':8081', probe: '/persons',        status: 'unknown' },
  { id: 'worker',  name: 'Worker Engine', port: ':8082', probe: '/workers/health', status: 'unknown' },
  { id: 'company', name: 'Company 服务',   port: ':8083', probe: '/companies',      status: 'unknown' },
])

async function checkHealth() {
  checking.value = true
  await Promise.allSettled(services.value.map(async (svc) => {
    svc.status = 'checking'
    try {
      await client.get(svc.probe, { timeout: 5000 })
      svc.status = 'online'
    } catch {
      svc.status = 'offline'
    }
  }))
  checking.value = false
}

function dotClass(s: HealthStatus) {
  return { online: 'online', offline: 'offline', checking: 'pending', unknown: 'pending' }[s]
}
function statusClass(s: HealthStatus) {
  return { online: 'text-success', offline: 'text-danger', checking: 'text-tertiary', unknown: 'text-tertiary' }[s]
}
function statusLabel(s: HealthStatus) {
  return { online: '运行中', offline: '未连接', checking: '探测中…', unknown: '—' }[s]
}

onMounted(() => {
  personsStore.fetchAll()
  checkHealth()
})

const themeColors = [
  { label: 'Indigo（默认）', value: '#5E6AD2' },
  { label: 'Blue',           value: '#2563EB' },
  { label: 'Emerald',        value: '#059669' },
  { label: 'Rose',           value: '#E11D48' },
  { label: 'Amber',          value: '#D97706' },
]

async function confirmClear() {
  const targets = clearTargets.value
  const labels: string[] = []
  if (targets.persons) labels.push('员工数据')
  if (targets.companies) labels.push('公司数据')
  if (targets.chats) labels.push('聊天记录')

  try {
    await ElMessageBox.confirm(
      `即将永久删除：${labels.join('、')}。此操作不可撤销，确定继续吗？`,
      '危险操作确认',
      {
        confirmButtonText: '确认清除',
        cancelButtonText: '取消',
        type: 'warning',
        confirmButtonClass: 'el-button--danger',
      },
    )
  } catch {
    return // user cancelled
  }

  clearing.value = true
  try {
    const personTypes: ('persons' | 'chats')[] = []
    if (targets.persons) personTypes.push('persons')
    if (targets.chats) personTypes.push('chats')

    const companyTypes: ('companies')[] = []
    if (targets.companies) companyTypes.push('companies')

    const tasks: Promise<unknown>[] = []
    if (personTypes.length) tasks.push(personsApi.clearPersonData(personTypes))
    if (companyTypes.length) tasks.push(companiesApi.clearCompanyData(companyTypes))

    await Promise.all(tasks)

    ElMessage.success(`已清除：${labels.join('、')}`)
    clearTargets.value = { persons: false, companies: false, chats: false }

    // refresh person list if persons were cleared
    if (targets.persons) {
      await personsStore.fetchAll()
      if (identityStore.personId) {
        const stillExists = personsStore.list.some(p => p.id === identityStore.personId)
        if (!stillExists) identityStore.setPersonId(null)
      }
    }
  } finally {
    clearing.value = false
  }
}

function applyColor(color: string) {
  selectedColor.value = color
  document.documentElement.style.setProperty('--color-primary', color)
  localStorage.setItem('claw-primary-color', color)
}
</script>

<style scoped>
/* ── 页面容器 ─────────────────────────────────────────────────────── */
.settings-page {
  padding: var(--space-8);
  max-width: 900px;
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
.settings-nav-item.danger-nav { color: var(--color-danger); }
.settings-nav-item.danger-nav:hover { background: rgba(239,68,68,.06); color: var(--color-danger); }
.settings-nav-item.danger-nav.active { background: rgba(239,68,68,.08); color: var(--color-danger); }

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
.health-row:last-of-type { border-bottom: none; }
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
.health-hint  { font-size: 11px; color: var(--color-text-tertiary); margin-top: var(--space-2); }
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
.setting-desc code { font-family: var(--font-mono); font-size: 11px; background: var(--color-border-light); padding: 1px 4px; border-radius: 3px; }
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

.route-table { display: flex; flex-direction: column; gap: 4px; }
.route-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 12px;
  color: var(--color-text-secondary);
}
.route-row code {
  font-family: var(--font-mono);
  font-size: 11px;
  background: var(--color-bg-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 2px 8px;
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

/* ── 危险区域 ─────────────────────────────────────────────────────── */
.danger-intro {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-5);
  background: rgba(239,68,68,.04);
  border-bottom: 1px solid rgba(239,68,68,.12);
}
.danger-icon { font-size: 20px; line-height: 1.2; flex-shrink: 0; }
.danger-intro-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-danger);
  margin-bottom: 3px;
}
.danger-intro-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}
.danger-label { color: var(--color-danger) !important; }
.danger-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-5);
  border-top: 1px solid var(--color-border);
  background: rgba(239,68,68,.02);
}
.danger-selected-hint {
  font-size: 12px;
  color: var(--color-danger);
  font-weight: 500;
}
.danger-selected-hint.muted { color: var(--color-text-tertiary); font-weight: 400; }
</style>
