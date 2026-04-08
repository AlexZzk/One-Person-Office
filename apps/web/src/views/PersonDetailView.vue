<template>
  <div class="person-detail" v-if="person">
    <!-- Header bar -->
    <div class="detail-header">
      <div class="header-left">
        <el-button :icon="ArrowLeft" text @click="router.back()">返回</el-button>
        <div class="breadcrumb">
          <span class="breadcrumb-link" @click="router.push('/persons')">Persons</span>
          <span class="breadcrumb-sep">/</span>
          <span>{{ person.identity.name }}</span>
        </div>
      </div>
      <div class="header-actions">
        <el-button :icon="ChatDotRound" type="primary" @click="startChat">开始会话</el-button>
        <el-button :icon="Delete" text type="danger" @click="handleDelete">删除</el-button>
      </div>
    </div>

    <div class="detail-layout">
      <!-- Left: Profile panel -->
      <aside class="profile-panel">
        <!-- Identity -->
        <div class="profile-hero">
          <PersonAvatar :name="person.identity.name" :type="person.cognitiveType" size="xl" />
          <div class="hero-info">
            <h2 class="hero-name">{{ person.identity.name }}</h2>
            <div class="hero-role">{{ person.identity.role }}</div>
            <div class="hero-tags">
              <el-tag :color="typeColor" size="small" class="type-tag">
                {{ cogTypeLabel(person.cognitiveType) }}
              </el-tag>
              <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
            </div>
          </div>
        </div>

        <!-- Tabs: 资料 / 技能 / 反思 / 编辑 -->
        <div class="profile-tabs">
          <button
            v-for="tab in profileTabs"
            :key="tab.key"
            class="profile-tab"
            :class="{ active: activeProfileTab === tab.key }"
            @click="activeProfileTab = tab.key"
          >{{ tab.label }}</button>
        </div>

        <!-- Tab: 资料 -->
        <div v-if="activeProfileTab === 'info'" class="profile-section">
          <div class="info-block">
            <div class="info-block-title">SOUL</div>
            <div v-if="person.soul.backstory" class="info-item">
              <div class="info-label">背景</div>
              <div class="info-value backstory">{{ person.soul.backstory }}</div>
            </div>
            <div v-if="person.soul.personality.length" class="info-item">
              <div class="info-label">性格</div>
              <div class="tags-row">
                <el-tag v-for="t in person.soul.personality" :key="t" size="small" class="soul-tag">{{ t }}</el-tag>
              </div>
            </div>
            <div v-if="person.soul.values.length" class="info-item">
              <div class="info-label">价值观</div>
              <div class="tags-row">
                <el-tag v-for="v in person.soul.values" :key="v" size="small" class="soul-tag">{{ v }}</el-tag>
              </div>
            </div>
            <div v-if="person.soul.communicationStyle" class="info-item">
              <div class="info-label">沟通风格</div>
              <div class="info-value">{{ person.soul.communicationStyle }}</div>
            </div>
          </div>

          <div class="info-block">
            <div class="info-block-title flex-between">
              大脑配置
              <el-button text size="small" :icon="Edit" @click="showCognitionEdit = true">配置</el-button>
            </div>
            <div v-if="person.cognition">
              <div class="info-item" v-if="person.cognition.mode === 'LLM' && person.cognition.llm">
                <div class="info-label">模型</div>
                <div class="info-value">
                  {{ person.cognition.llm.provider }} / {{ person.cognition.llm.model }}
                </div>
              </div>
              <div class="info-item">
                <div class="info-label">Token</div>
                <el-tag :type="person.cognition.llm?.hasCredential ? 'success' : 'warning'" size="small">
                  {{ person.cognition.llm?.hasCredential ? '已配置' : '未配置' }}
                </el-tag>
              </div>
            </div>
            <div v-else class="info-empty">
              <span>未配置大脑</span>
              <el-button text size="small" @click="showCognitionEdit = true">立即配置</el-button>
            </div>
          </div>

          <!-- Phase E2 + E3: Growth system -->
          <div v-if="person.cognitiveType !== 'HUMAN'" class="info-block">
            <div class="info-block-title">成长系统</div>

            <!-- E3: Reflection -->
            <div class="info-item">
              <div class="info-label flex-row-gap">
                自动反思
                <el-tooltip content="会话结束后，自动生成反思摘要，提取经验洞察并更新技能熟练度。需要配置大脑 LLM。" placement="top">
                  <el-icon class="hint-icon"><QuestionFilled /></el-icon>
                </el-tooltip>
              </div>
              <el-switch
                :model-value="person.reflectionEnabled"
                @change="(v: boolean) => toggleReflection(v)"
                :loading="togglingReflection"
                active-text="开启"
                inactive-text="关闭"
              />
            </div>
            <div v-if="person.reflectionEnabled && !person.cognition?.llm?.hasCredential" class="info-hint warn">
              需先配置大脑 LLM Token 才能进行反思。
            </div>

            <!-- E2: Memory retrieval -->
            <div class="info-item" style="margin-top: var(--space-3);">
              <div class="info-label flex-row-gap">
                情节记忆
                <el-tooltip content="对话时自动检索相关历史经历注入上下文。需要配置 Embedding（在「大脑配置」中）。" placement="top">
                  <el-icon class="hint-icon"><QuestionFilled /></el-icon>
                </el-tooltip>
              </div>
              <el-switch
                :model-value="person.memoryEnabled"
                @change="(v: boolean) => toggleMemory(v)"
                :loading="togglingMemory"
                active-text="开启"
                inactive-text="关闭"
              />
            </div>
            <div v-if="person.memoryEnabled && !person.cognition?.embedding" class="info-hint warn">
              需先配置 Embedding 才能检索记忆（在「大脑配置」中）。
            </div>
          </div>

          <div class="info-block">
            <div class="info-block-title">状态</div>
            <div class="info-item">
              <div class="info-label">活动状态</div>
              <el-tag :type="activityTagType" size="small">{{ person.state.activityStatus }}</el-tag>
            </div>
          </div>
        </div>

        <!-- Tab: 技能 -->
        <div v-if="activeProfileTab === 'skills'" class="profile-section">
          <div class="skills-header">
            <span class="info-block-title">技能</span>
            <el-button text size="small" :icon="Plus" @click="showAddSkill = true">添加</el-button>
          </div>
          <div v-if="!person.skills.length" class="info-empty">暂无技能</div>
          <div v-else class="skill-list">
            <div v-for="skill in person.skills" :key="skill.id" class="skill-item">
              <div class="skill-info">
                <span class="skill-name">{{ skill.name }}</span>
                <el-tag size="small" class="skill-type">{{ skill.type }}</el-tag>
              </div>
              <el-progress
                :percentage="skill.proficiency"
                :stroke-width="6"
                :color="proficiencyColor(skill.proficiency)"
                style="flex: 1"
              />
              <span class="skill-pct">{{ skill.proficiency }}</span>
            </div>
          </div>
        </div>

        <!-- Tab: 反思 -->
        <div v-if="activeProfileTab === 'reflection'" class="profile-section">
          <div v-if="loadingReflections" class="info-empty">加载中...</div>
          <div v-else-if="!reflections.length" class="info-empty">暂无反思记录</div>
          <div v-else class="reflection-list">
            <div v-for="r in reflections" :key="r.id" class="reflection-card">
              <div class="reflection-date">{{ formatDate(r.createdAt) }}</div>
              <div class="reflection-summary">{{ r.summary }}</div>
              <div v-if="r.insights?.length" class="reflection-insights">
                <div class="reflection-section-label">洞察</div>
                <ul>
                  <li v-for="(insight, i) in r.insights" :key="i">{{ insight }}</li>
                </ul>
              </div>
              <div v-if="r.skillDeltas?.length" class="reflection-skills">
                <div class="reflection-section-label">技能成长</div>
                <div v-for="d in r.skillDeltas" :key="d.skillId" class="skill-delta">
                  <span class="skill-delta-name">{{ d.skillName }}</span>
                  <span class="skill-delta-val">+{{ d.delta.toFixed(1) }}</span>
                  <span class="skill-delta-range">{{ d.oldProficiency }} → {{ d.newProficiency }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab: 工具 -->
        <div v-if="activeProfileTab === 'tools'" class="profile-section">
          <div class="tools-header-row">
            <span class="info-block-title">已授权工具</span>
            <el-button text size="small" :icon="Tools" @click="showToolGrant = true">授权工具</el-button>
          </div>
          <div v-if="loadingTools" class="info-empty">加载中...</div>
          <div v-else-if="!personTools.length" class="info-empty">暂无工具，点击「授权工具」为 Person 开放工具能力</div>
          <div v-else class="person-tool-list">
            <div v-for="tool in personTools" :key="tool.id" class="person-tool-item">
              <div class="person-tool-info">
                <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
                <span class="person-tool-name">{{ tool.name }}</span>
                <el-tag
                  v-if="hasConfigSchema(tool)"
                  size="small"
                  :type="hasAuthConfig(tool) ? 'success' : 'warning'"
                  class="config-status-tag"
                >{{ hasAuthConfig(tool) ? '已配置' : '需配置' }}</el-tag>
              </div>
              <div class="person-tool-actions">
                <el-button
                  v-if="hasConfigSchema(tool)"
                  text
                  size="small"
                  @click="editToolConfig(tool)"
                >配置</el-button>
                <el-button text type="danger" size="small" @click="handleRevokeTool(tool.id)">撤销</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- Tool grant dialog -->
        <el-dialog v-model="showToolGrant" title="授权工具" width="440px" append-to-body>
          <div v-if="loadingAllTools" class="info-empty">加载中...</div>
          <div v-else-if="!availableTools.length" class="info-empty">没有可授权的工具</div>
          <div v-else class="grant-tool-list">
            <div v-for="tool in availableTools" :key="tool.id" class="grant-tool-item">
              <div class="grant-tool-info">
                <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
                <div class="grant-tool-meta">
                  <span class="grant-tool-name">{{ tool.name }}</span>
                  <span class="grant-tool-desc">{{ tool.description }}</span>
                </div>
              </div>
              <el-button
                size="small"
                :type="isGranted(tool.id) ? 'danger' : 'primary'"
                @click="toggleToolGrant(tool)"
              >{{ isGranted(tool.id) ? '撤销' : '授权' }}</el-button>
            </div>
          </div>
          <template #footer>
            <el-button @click="showToolGrant = false">关闭</el-button>
          </template>
        </el-dialog>

        <!-- Tool config dialog -->
        <el-dialog
          v-model="showConfigForm"
          :title="`配置工具：${configuringTool?.name}`"
          width="480px"
          append-to-body
          :close-on-click-modal="false"
        >
          <div v-if="configuringTool" class="tool-config-form">
            <div class="config-intro">{{ configuringTool.description }}</div>
            <el-form label-position="top" class="config-fields">
              <el-form-item
                v-for="field in configFields"
                :key="field.name"
                :label="field.label || field.name"
                :required="field.required"
              >
                <div class="config-field-desc">{{ field.description }}</div>
                <el-input
                  v-model="configFormValues[field.name]"
                  :type="field.secret ? 'password' : 'text'"
                  :show-password="field.secret"
                  :placeholder="field.default !== undefined ? `默认: ${field.default}` : ''"
                />
              </el-form-item>
            </el-form>
          </div>
          <template #footer>
            <el-button @click="showConfigForm = false">取消</el-button>
            <el-button type="primary" :loading="savingConfig" @click="submitConfig">
              {{ configGrantMode ? '授权并保存' : '保存配置' }}
            </el-button>
          </template>
        </el-dialog>

        <!-- Tab: 编辑 -->
        <div v-if="activeProfileTab === 'settings'" class="profile-section">
          <EditPersonForm :person="person" @updated="refreshPerson" />
        </div>
      </aside>

      <!-- Right: Todos -->
      <main class="detail-main">
        <div class="main-header">
          <span class="main-title">✅ 任务</span>
        </div>
        <div class="main-content">
          <TodoList :person-id="person.id" />
        </div>
      </main>
    </div>

    <CognitionEditDialog v-model="showCognitionEdit" :person="person" @updated="refreshPerson" />
    <AddSkillDialog v-model="showAddSkill" :person-id="person.id" @added="refreshPerson" />
  </div>

  <div v-else-if="loading" class="loading-full">
    <el-skeleton :rows="5" animated style="padding: 32px" />
  </div>

  <div v-else class="error-state">
    <el-result status="404" title="Person 不存在" sub-title="可能已被删除">
      <template #extra>
        <el-button type="primary" @click="router.push('/persons')">返回列表</el-button>
      </template>
    </el-result>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Delete, Edit, Plus, ChatDotRound, QuestionFilled, Tools } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import CognitionEditDialog from '@/components/person/CognitionEditDialog.vue'
import EditPersonForm from '@/components/person/EditPersonForm.vue'
import AddSkillDialog from '@/components/person/AddSkillDialog.vue'
import TodoList from '@/components/person/TodoList.vue'
import { usePersonsStore } from '@/stores/persons'
import { cogTypeLabel } from '@/utils/misc'
import { getReflections } from '@/api/persons'
import { listPersonTools, listTools, grantToolToPerson, revokeToolFromPerson } from '@/api/tools'
import type { ToolDTO, PersonToolDTO } from '@claw/shared'

const route  = useRoute()
const router = useRouter()
const store  = usePersonsStore()

const loading             = ref(false)
const activeProfileTab    = ref('info')
const showCognitionEdit   = ref(false)
const showAddSkill        = ref(false)
const togglingMemory      = ref(false)
const togglingReflection  = ref(false)
const reflections         = ref<any[]>([])
const loadingReflections  = ref(false)
const personTools         = ref<PersonToolDTO[]>([])
const allTools            = ref<ToolDTO[]>([])
const loadingTools        = ref(false)
const loadingAllTools     = ref(false)
const showToolGrant       = ref(false)
const showConfigForm      = ref(false)
const configuringTool     = ref<ToolDTO | null>(null)
const configFormValues    = ref<Record<string, string>>({})
const savingConfig        = ref(false)
const configGrantMode     = ref(false)  // true = grant+config, false = edit config only

const person = computed(() => store.current)

const profileTabs = [
  { key: 'info',       label: '资料' },
  { key: 'skills',     label: '技能' },
  { key: 'tools',      label: '工具' },
  { key: 'reflection', label: '反思' },
  { key: 'settings',   label: '编辑' },
]

const statusTagType = computed(() =>
  ({ ACTIVE: 'success', INACTIVE: 'info', PENDING_ACTIVATION: 'warning' })[person.value?.status ?? ''] ?? 'info',
)
const statusLabel = computed(() =>
  ({ ACTIVE: '活跃', INACTIVE: '停用', PENDING_ACTIVATION: '待激活' })[person.value?.status ?? ''] ?? '',
)
const typeColor = computed(() =>
  ({ AI: '#5E6AD2', HUMAN: '#0EA5E9', ROBOT: '#8B5CF6' })[person.value?.cognitiveType ?? ''] ?? '#6B7280',
)
const activityTagType = computed(() =>
  ({ idle: 'info', busy: 'warning', reflecting: 'success', offline: '' })[person.value?.state.activityStatus ?? ''] ?? '',
)

function proficiencyColor(p: number) {
  if (p >= 80) return '#22C55E'
  if (p >= 60) return '#5E6AD2'
  if (p >= 40) return '#F59E0B'
  return '#EF4444'
}

function formatDate(d: string | Date) {
  return new Date(d).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function startChat() {
  router.push({ path: '/chat', query: { personId: route.params.id as string } })
}

async function refreshPerson() {
  await store.fetchOne(route.params.id as string)
}

async function toggleMemory(enabled: boolean) {
  if (!person.value) return
  togglingMemory.value = true
  try {
    await store.update(person.value.id, { memoryEnabled: enabled })
  } finally {
    togglingMemory.value = false
  }
}

async function toggleReflection(enabled: boolean) {
  if (!person.value) return
  togglingReflection.value = true
  try {
    await store.update(person.value.id, { reflectionEnabled: enabled })
  } finally {
    togglingReflection.value = false
  }
}

async function loadReflectionHistory() {
  if (!person.value) return
  loadingReflections.value = true
  try {
    const data = await getReflections(person.value.id, 20)
    reflections.value = data
  } catch {
    reflections.value = []
  } finally {
    loadingReflections.value = false
  }
}

async function handleDelete() {
  await ElMessageBox.confirm(
    `确定删除 ${person.value?.identity.name}？此操作不可撤销。`,
    '删除 Person',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
  )
  await store.remove(route.params.id as string)
  router.push('/persons')
}

function toolTypeLabel(t: string) {
  const map: Record<string, string> = {
    execute: '执行', search: '搜索', api: 'API',
    storage: '存储', database: '数据库', communication: '通信', custom: '自定义',
  }
  return map[t] ?? t
}

function toolTypeColor(t: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  const m: Record<string, any> = {
    execute: 'danger', search: 'success', api: '',
    storage: 'warning', database: 'info', communication: 'success', custom: 'info',
  }
  return m[t] ?? 'info'
}

const availableTools = computed(() =>
  allTools.value.filter(t => t.enabled),
)

const configFields = computed(() => {
  if (!configuringTool.value) return []
  const schema = configuringTool.value.configSchema as any
  const props = schema?.properties ?? {}
  const required = schema?.required ?? []
  return Object.entries(props).map(([name, def]: [string, any]) => ({
    name,
    label: def.label ?? name,
    description: def.description ?? '',
    type: def.type ?? 'string',
    required: required.includes(name),
    secret: def.secret ?? false,
    default: def.default,
  }))
})

function isGranted(toolId: string) {
  return personTools.value.some(t => t.id === toolId)
}

function hasConfigSchema(tool: ToolDTO) {
  const props = (tool.configSchema as any)?.properties ?? {}
  return Object.keys(props).length > 0
}

function hasAuthConfig(tool: PersonToolDTO) {
  return Object.keys(tool.authConfig ?? {}).length > 0
}

function openConfigDialog(tool: ToolDTO, grantMode: boolean, existingConfig: Record<string, unknown> = {}) {
  configuringTool.value = tool
  configGrantMode.value = grantMode
  // Pre-fill with existing config (redact passwords visually via input type=password)
  const fields = (tool.configSchema as any)?.properties ?? {}
  configFormValues.value = Object.fromEntries(
    Object.keys(fields).map(k => [k, String(existingConfig[k] ?? '')]),
  )
  showConfigForm.value = true
}

function editToolConfig(tool: PersonToolDTO) {
  openConfigDialog(tool, false, tool.authConfig ?? {})
}

async function loadPersonTools() {
  if (!person.value) return
  loadingTools.value = true
  try {
    personTools.value = await listPersonTools(person.value.id)
  } catch {
    personTools.value = []
  } finally {
    loadingTools.value = false
  }
}

async function loadAllToolsForGrant() {
  loadingAllTools.value = true
  try {
    allTools.value = await listTools()
  } catch {
    allTools.value = []
  } finally {
    loadingAllTools.value = false
  }
}

async function toggleToolGrant(tool: ToolDTO) {
  if (!person.value) return
  try {
    if (isGranted(tool.id)) {
      await revokeToolFromPerson(person.value.id, tool.id)
      personTools.value = personTools.value.filter(t => t.id !== tool.id)
    } else if (hasConfigSchema(tool)) {
      // Tool needs config — open form before granting
      openConfigDialog(tool, true)
    } else {
      await grantToolToPerson(person.value.id, tool.id)
      personTools.value = [...personTools.value, { ...tool, authConfig: {} } as PersonToolDTO]
    }
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function submitConfig() {
  if (!configuringTool.value || !person.value) return
  savingConfig.value = true
  try {
    // Only pass non-empty values
    const config: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(configFormValues.value)) {
      if (v !== '') config[k] = v
    }
    await grantToolToPerson(person.value.id, configuringTool.value.id, config)
    // Refresh person tools to get updated authConfig
    await loadPersonTools()
    showConfigForm.value = false
    ElMessage.success(configGrantMode.value ? '授权成功' : '配置已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingConfig.value = false
  }
}

async function handleRevokeTool(toolId: string) {
  if (!person.value) return
  await revokeToolFromPerson(person.value.id, toolId)
  personTools.value = personTools.value.filter(t => t.id !== toolId)
}

watch(activeProfileTab, (tab) => {
  if (tab === 'reflection') loadReflectionHistory()
  if (tab === 'tools') loadPersonTools()
})

watch(showToolGrant, (v) => {
  if (v) loadAllToolsForGrant()
})

onMounted(async () => {
  loading.value = true
  try {
    await store.fetchOne(route.params.id as string)
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.person-detail {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Header */
.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-4) var(--space-6);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.header-left {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.breadcrumb {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 13px;
  color: var(--color-text-secondary);
}
.breadcrumb-link { cursor: pointer; color: var(--color-primary); }
.breadcrumb-link:hover { text-decoration: underline; }
.breadcrumb-sep { color: var(--color-text-tertiary); }
.header-actions { display: flex; gap: var(--space-2); align-items: center; }

/* Layout */
.detail-layout {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* Left: Profile */
.profile-panel {
  width: 300px;
  flex-shrink: 0;
  background: var(--color-bg-surface);
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.profile-hero {
  padding: var(--space-6);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  border-bottom: 1px solid var(--color-border);
  text-align: center;
}
.hero-name { font-size: 18px; font-weight: 700; margin: 0; }
.hero-role { font-size: 13px; color: var(--color-text-secondary); }
.hero-tags { display: flex; gap: var(--space-2); justify-content: center; flex-wrap: wrap; }
.type-tag { color: white !important; border: none !important; font-weight: 600; }

/* Profile tabs */
.profile-tabs {
  display: flex;
  border-bottom: 1px solid var(--color-border);
  padding: 0 var(--space-4);
}
.profile-tab {
  flex: 1;
  padding: var(--space-3) var(--space-2);
  border: none;
  background: transparent;
  font-size: 13px;
  color: var(--color-text-secondary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all var(--transition-fast);
}
.profile-tab.active {
  color: var(--color-primary);
  border-bottom-color: var(--color-primary);
  font-weight: 500;
}

/* Profile content */
.profile-section {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-4);
}
.info-block { margin-bottom: var(--space-5); }
.info-block-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-3);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.flex-between { display: flex; justify-content: space-between; align-items: center; }
.flex-row-gap { display: flex; align-items: center; gap: 4px; }
.info-item { margin-bottom: var(--space-3); }
.info-label { font-size: 11px; color: var(--color-text-tertiary); margin-bottom: 2px; }
.info-value { font-size: 13px; color: var(--color-text-primary); line-height: 1.5; }
.backstory { color: var(--color-text-secondary); font-size: 12px; font-style: italic; }
.tags-row { display: flex; flex-wrap: wrap; gap: 4px; }
.soul-tag {
  background: var(--color-border-light) !important;
  border-color: transparent !important;
  color: var(--color-text-secondary) !important;
}
.info-empty {
  font-size: 13px;
  color: var(--color-text-tertiary);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.hint-icon {
  font-size: 12px;
  color: var(--color-text-tertiary);
  cursor: help;
}
.info-hint {
  font-size: 11px;
  color: var(--color-text-tertiary);
  margin-top: 2px;
  padding: 4px 6px;
  border-radius: 4px;
  background: var(--color-bg-subtle, #f5f5f5);
}
.info-hint.warn {
  color: #92400e;
  background: #fef3c7;
}

/* Skills */
.skills-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.skill-list { display: flex; flex-direction: column; gap: var(--space-3); }
.skill-item { display: flex; align-items: center; gap: var(--space-2); }
.skill-info { display: flex; align-items: center; gap: var(--space-2); min-width: 100px; }
.skill-name { font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill-type { font-size: 10px !important; }
.skill-pct  { font-size: 11px; color: var(--color-text-secondary); width: 28px; text-align: right; }

/* Reflections */
.reflection-list { display: flex; flex-direction: column; gap: var(--space-4); }
.reflection-card {
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-bg-subtle, #fafafa);
}
.reflection-date { font-size: 11px; color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
.reflection-summary { font-size: 12px; color: var(--color-text-secondary); line-height: 1.6; margin-bottom: var(--space-2); }
.reflection-section-label { font-size: 10px; font-weight: 600; text-transform: uppercase; color: var(--color-text-tertiary); margin-bottom: 4px; }
.reflection-insights ul { margin: 0; padding-left: 16px; }
.reflection-insights li { font-size: 12px; color: var(--color-text-primary); line-height: 1.6; margin-bottom: 2px; }
.reflection-skills { margin-top: var(--space-2); }
.skill-delta { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 2px; }
.skill-delta-name { font-size: 12px; flex: 1; }
.skill-delta-val { font-size: 12px; color: #22C55E; font-weight: 600; }
.skill-delta-range { font-size: 11px; color: var(--color-text-tertiary); }

/* Right: Todos */
.detail-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}
.main-header {
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  flex-shrink: 0;
}
.main-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-primary);
}
.main-content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.loading-full, .error-state {
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Tools tab */
.tools-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.person-tool-list { display: flex; flex-direction: column; gap: var(--space-2); }
.person-tool-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  gap: var(--space-2);
}
.person-tool-info { display: flex; align-items: center; gap: var(--space-2); flex: 1; flex-wrap: wrap; }
.person-tool-name { font-size: 12px; font-weight: 500; }
.person-tool-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
.config-status-tag { font-size: 10px !important; }

/* Grant dialog */
.grant-tool-list { display: flex; flex-direction: column; gap: var(--space-2); max-height: 400px; overflow-y: auto; }
.grant-tool-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  gap: var(--space-2);
}
.grant-tool-info { display: flex; align-items: flex-start; gap: var(--space-2); flex: 1; }
.grant-tool-meta { display: flex; flex-direction: column; gap: 2px; }
.grant-tool-name { font-size: 12px; font-weight: 500; }
.grant-tool-desc { font-size: 11px; color: var(--color-text-tertiary); line-height: 1.4; }

/* Config form dialog */
.tool-config-form { display: flex; flex-direction: column; gap: var(--space-4); }
.config-intro {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.6;
  padding: var(--space-3);
  background: var(--color-bg-subtle, #f5f5f5);
  border-radius: 6px;
}
.config-fields { margin-top: var(--space-2); }
.config-field-desc {
  font-size: 11px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-1);
  line-height: 1.4;
}
</style>
