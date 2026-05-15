<template>
  <!-- ══════════════════════════════════════════════════════════════
       GRID MODE  — /persons (no person selected)
  ══════════════════════════════════════════════════════════════ -->
  <div v-if="!selectedId" class="persons-view">
    <div class="page-header">
      <div>
        <h1 class="page-title">Persons</h1>
        <p class="page-subtitle">{{ store.list.length }} 个成员</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="showCreate = true">
        创建 Person
      </el-button>
    </div>

    <div class="filter-bar">
      <el-input
        v-model="gridSearch"
        placeholder="搜索姓名或职能…"
        :prefix-icon="Search"
        clearable
        style="width: 240px"
      />
      <div class="filter-tabs">
        <button
          v-for="tab in filterTabs"
          :key="tab.value"
          class="filter-tab"
          :class="{ active: gridFilter === tab.value }"
          @click="gridFilter = tab.value"
        >
          {{ tab.label }}
          <span class="tab-count">{{ tab.count }}</span>
        </button>
      </div>
    </div>

    <div v-if="store.loading" class="grid-skeleton">
      <el-skeleton v-for="i in 6" :key="i" animated class="skeleton-card">
        <template #template>
          <el-skeleton-item variant="image" style="height: 160px; border-radius: 10px" />
        </template>
      </el-skeleton>
    </div>
    <div v-else-if="!gridFiltered.length" class="empty-state">
      <el-empty
        :description="gridSearch ? `没有匹配「${gridSearch}」的结果` : '还没有 Person'"
        :image-size="80"
      />
    </div>
    <div v-else class="persons-grid">
      <PersonCard
        v-for="p in gridFiltered"
        :key="p.id"
        :person="p"
        @click="selectPerson(p.id)"
        @chat="goChatWith(p.id)"
      />
    </div>

    <CreatePersonDialog v-model="showCreate" @created="onCreated" />
  </div>

  <!-- ══════════════════════════════════════════════════════════════
       SPLIT MODE  — /persons/:id (person selected)
  ══════════════════════════════════════════════════════════════ -->
  <div v-else class="persons-split">

    <!-- ── Left sidebar: person list ──────────────────────────────── -->
    <aside class="split-sidebar">
      <!-- Search + filter -->
      <div class="split-sidebar-top">
        <el-input
          v-model="sidebarSearch"
          placeholder="搜索…"
          :prefix-icon="Search"
          clearable
          size="small"
        />
        <div class="sidebar-filter-row">
          <button
            v-for="tab in sidebarFilterTabs"
            :key="tab.value"
            class="sf-tab"
            :class="{ active: sidebarFilter === tab.value }"
            @click="sidebarFilter = tab.value"
          >{{ tab.label }}</button>
        </div>
      </div>

      <!-- Person list -->
      <div class="sidebar-person-list">
        <div
          v-for="p in sidebarFiltered"
          :key="p.id"
          class="sidebar-person-item"
          :class="{ active: p.id === selectedId }"
          @click="selectPerson(p.id)"
        >
          <PersonAvatar :name="p.identity.name" :type="p.cognitiveType" size="sm" class="sp-avatar" />
          <div class="sp-info">
            <div class="sp-name">{{ p.identity.name }}</div>
            <div class="sp-role">{{ p.identity.role }}</div>
          </div>
          <div class="sp-dot" :class="p.state.activityStatus" />
        </div>
      </div>

      <!-- Bottom: back + create -->
      <div class="split-sidebar-bottom">
        <el-button text :icon="ArrowLeft" size="small" @click="router.push('/persons')">全部</el-button>
        <el-button text :icon="Plus" size="small" @click="showCreate = true">新建</el-button>
      </div>
    </aside>

    <!-- ── Right: detail panel ─────────────────────────────────────── -->
    <main class="split-detail" v-if="person">

      <!-- Person header -->
      <div class="detail-hero">
        <PersonAvatar :name="person.identity.name" :type="person.cognitiveType" size="lg" />
        <div class="hero-body">
          <div class="hero-name">{{ person.identity.name }}</div>
          <div class="hero-role">{{ person.identity.role }}</div>
          <div class="hero-tags">
            <el-tag :color="typeColor" size="small" class="type-tag-chip">
              {{ cogTypeLabel(person.cognitiveType) }}
            </el-tag>
            <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
            <el-tag :type="activityTagType" size="small">{{ activityStatusLabel }}</el-tag>
          </div>
        </div>
        <div class="hero-actions">
          <el-button type="primary" :icon="ChatDotRound" size="small" @click="goChatWith(person.id)">
            开始会话
          </el-button>
          <el-button :icon="Delete" text type="danger" size="small" @click="handleDelete" />
        </div>
      </div>

      <!-- Detail tabs -->
      <div class="detail-tabs-bar">
        <button
          v-for="tab in detailTabs"
          :key="tab.key"
          class="detail-tab"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          <span class="tab-icon">{{ tab.icon }}</span>
          {{ tab.label }}
        </button>
      </div>

      <!-- Tab content (scrollable) -->
      <div class="detail-tab-content">

        <!-- ── 资料 tab ─────────────────────────────────────────────── -->
        <div v-if="activeTab === 'info'" class="tab-info">
          <section class="info-section">
            <div class="section-label">
              SOUL
              <el-button text size="small" type="primary" @click="activeTab = 'soul'">进入 SOUL 工作台</el-button>
            </div>
            <div class="info-row">
              <span class="info-key">文件状态</span>
              <div class="soul-file-status">
                <el-tag :type="soulProfile.exists ? 'success' : 'info'" size="small">
                  {{ soulProfile.exists
                      ? `已配置 (${soulProfile.format === 'json' ? 'JSON' : 'Markdown'})`
                      : '未配置 — 使用 Person 设置中的内置字段' }}
                </el-tag>
              </div>
            </div>
            <div v-if="soulProfile.exists && soulFileSummary" class="info-row">
              <span class="info-key">摘要</span>
              <p class="info-val soul-summary">
                {{ soulFileSummary.identityHint }}
                <span v-if="soulFileSummary.sectionCount" class="soul-summary-meta">
                  · {{ soulFileSummary.sectionCount }} 个段落
                </span>
              </p>
            </div>
            <div v-else-if="!soulProfile.exists" class="info-empty">
              该 Person 未配置 SOUL 文件。可在 SOUL 工作台中根据 Person 资料一键生成、或导入已有 markdown。
            </div>
          </section>

          <section class="info-section">
            <div class="section-label">
              大脑配置
              <el-button text size="small" :icon="Setting" @click="showCognitionEdit = true">配置</el-button>
            </div>
            <template v-if="person.cognition?.mode === 'LLM' && person.cognition.llm">
              <div class="info-row">
                <span class="info-key">模型来源</span>
                <el-tag size="small" :type="person.cognition.modelSource === 'company' ? 'success' : 'info'">
                  {{ person.cognition.modelSource === 'company' ? '公司统一' : '独立配置' }}
                </el-tag>
              </div>
              <div class="info-row">
                <span class="info-key">提供商 / 模型</span>
                <span class="info-val mono">{{ person.cognition.llm.provider }} / {{ person.cognition.llm.model }}</span>
              </div>
              <div class="info-row">
                <span class="info-key">API Token</span>
                <el-tag :type="person.cognition.llm.hasCredential ? 'success' : 'danger'" size="small">
                  {{ person.cognition.llm.hasCredential ? '已配置' : '未配置' }}
                </el-tag>
              </div>
            </template>
            <div v-else class="info-empty">
              未配置大脑
              <el-button text size="small" @click="showCognitionEdit = true">立即配置</el-button>
            </div>
          </section>
        </div>

        <!-- ── SOUL tab ────────────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'soul'" class="tab-soul">
          <section class="soul-workbench-card">
            <div class="soul-head">
              <div>
                <h3>SOUL 工作台</h3>
                <p>
                  按 SOUL Markdown 的实际结构 (frontmatter / 身份卡 / 核心心智模型 / 决策启发式 / 表达DNA …)
                  可视化查看与编辑。Person 的 backstory / personality / values / 沟通风格
                  仅在 SOUL 文件缺失时兜底使用，建议都迁到 SOUL 文件。
                </p>
              </div>
              <div class="soul-actions">
                <el-button text size="small" @click="openSoulDialog">导入文件</el-button>
                <el-button
                  text
                  size="small"
                  :loading="generatingSoul"
                  @click="handleGenerateSoulProfile"
                >从 Person 资料生成</el-button>
                <el-button
                  v-if="soulProfile.exists"
                  text
                  type="danger"
                  size="small"
                  @click="handleDeleteSoulProfile"
                >删除文件</el-button>
              </div>
            </div>
          </section>

          <!-- 文件不存在：CTA 引导 -->
          <section v-if="!soulProfile.exists" class="soul-workbench-card soul-empty-card">
            <el-empty :image-size="80" description="尚未配置 SOUL 文件">
              <div class="soul-empty-actions">
                <el-button type="primary" :loading="generatingSoul" @click="handleGenerateSoulProfile">
                  从 Person 资料一键生成
                </el-button>
                <el-button @click="openSoulDialog">导入已有 markdown</el-button>
              </div>
              <p class="soul-empty-hint">
                在 SOUL 文件存在前，运行时会回退到「设置 tab」里 Person 的 backstory / personality / values / 沟通风格 4 个内置字段。
              </p>
            </el-empty>
          </section>

          <!-- 文件存在：结构化编辑器 -->
          <template v-else>
            <section class="soul-workbench-card soul-editor-card">
              <SoulMarkdownView
                :content="soulProfileDraft"
                editable
                @update:content="onSoulDraftChange"
              />
              <div class="soul-editor-actions">
                <el-button :disabled="!soulDraftDirty" @click="resetSoulDraft">放弃修改</el-button>
                <el-button
                  type="primary"
                  :disabled="!soulDraftDirty"
                  :loading="savingSoulProfile"
                  @click="saveSoulDraft"
                >保存到 SOUL 文件</el-button>
                <span v-if="soulDraftDirty" class="soul-dirty-hint">· 有未保存修改</span>
              </div>
            </section>
          </template>
        </div>

        <!-- ── 工具 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'tools'" class="tab-tools">
          <div class="tools-tab-header">
            <span class="section-label" style="margin-bottom:0">已授权工具</span>
            <el-button size="small" type="primary" @click="showToolGrant = true">授权工具</el-button>
          </div>
          <div v-if="loadingTools" class="tab-loading">加载中…</div>
          <div v-else-if="!personTools.length" class="tools-empty">
            <el-empty description="暂无工具授权" :image-size="56">
              <el-button size="small" type="primary" @click="showToolGrant = true">立即授权</el-button>
            </el-empty>
          </div>
          <div v-else class="person-tool-list">
            <div v-for="tool in personTools" :key="tool.id" class="person-tool-card">
              <div class="ptc-left">
                <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
                <div class="ptc-info">
                  <span class="ptc-name">{{ tool.name }}</span>
                  <span class="ptc-handler">{{ tool.handler }}</span>
                </div>
                <el-tag
                  v-if="hasToolConfigSchema(tool)"
                  size="small"
                  :type="hasToolAuthConfig(tool) ? 'success' : 'warning'"
                  class="ptc-config-tag"
                >{{ hasToolAuthConfig(tool) ? '已配置' : '需配置' }}</el-tag>
              </div>
              <div class="ptc-actions">
                <el-button
                  v-if="hasToolConfigSchema(tool)"
                  text size="small"
                  @click="editToolAuthConfig(tool)"
                >配置</el-button>
                <el-button text type="danger" size="small" @click="handleRevokePersonTool(tool.id)">撤销</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- ── 配置 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'settings'" class="tab-settings">
          <EditPersonForm :person="person" @updated="refreshPerson" />
        </div>

        <!-- ── 待办 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'todos'" class="tab-todos">
          <TodoList :person-id="person.id" />
        </div>

        <!-- ── 工作区 tab ────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'workspace'" class="tab-workspace">
          <div v-if="loadingWorkspace" style="padding:16px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <template v-else>
            <!-- 工作空间目录信息 -->
            <div v-if="personCompanies.length" class="workspace-dirs">
              <div class="ws-dir-title">工作空间目录</div>
              <div v-for="info in personCompanies" :key="info.companyId" class="ws-dir-row">
                <span class="ws-dir-company">{{ info.companyName }}</span>
                <div class="ws-dir-paths">
                  <div class="ws-dir-item">
                    <span class="ws-dir-label">我的目录</span>
                    <code class="ws-dir-path">{{ info.workspacePath || '（未配置）' }}</code>
                  </div>
                  <div v-if="info.sharedWorkspacePath" class="ws-dir-item">
                    <span class="ws-dir-label">共享目录</span>
                    <!-- sharedWorkspacePath 存的是根目录，共享目录 = 根目录/share -->
                    <code class="ws-dir-path">{{ info.sharedWorkspacePath }}/share</code>
                  </div>
                </div>
              </div>
            </div>

            <!-- M0.5: 项目副本列表已删除(PersonalProjectCopy 表废止);项目页可直接编辑文件 -->
          </template>
        </div>

      </div><!-- /detail-tab-content -->
    </main>

    <!-- Loading state for right panel -->
    <main v-else-if="detailLoading" class="split-detail">
      <el-skeleton :rows="6" animated style="padding: var(--space-8)" />
    </main>

    <!-- Dialogs -->
    <CognitionEditDialog
      v-if="person"
      v-model="showCognitionEdit"
      :person="person"
      @updated="refreshPerson"
    />
    <CreatePersonDialog v-model="showCreate" @created="onCreated" />

    <el-dialog
      v-model="showSoulDialog"
      title="导入 SOUL Markdown"
      width="960px"
      append-to-body
      :close-on-click-modal="false"
      top="5vh"
    >
      <el-alert
        type="info"
        :closable="false"
        title="粘贴或上传 SOUL Markdown 文件 (建议包含 frontmatter + 身份卡 / 核心心智模型 / 决策启发式 / 表达DNA 等段落)。导入后可在结构编辑器中继续修改。"
        style="margin-bottom: 12px"
      />
      <div class="soul-import-grid">
        <div class="soul-import-left">
          <el-form label-position="top">
            <el-form-item label="本地文件">
              <input type="file" accept=".md,.markdown,.txt" @change="handleSoulFilePick" />
              <div class="form-help-text" style="margin-top:4px">支持 .md / .markdown / .txt</div>
            </el-form-item>
            <el-form-item label="内容">
              <el-input
                v-model="soulContent"
                type="textarea"
                :rows="20"
                placeholder="粘贴 SOUL Markdown 内容..."
              />
            </el-form-item>
          </el-form>
        </div>
        <div class="soul-import-right">
          <div class="soul-import-preview-label">预览（结构化）</div>
          <SoulMarkdownView
            :content="soulContent"
            empty-text="选择文件或粘贴 Markdown 后, 这里会按段落结构显示预览"
          />
        </div>
      </div>
      <template #footer>
        <el-button @click="showSoulDialog = false">取消</el-button>
        <el-button
          type="primary"
          :loading="savingSoulProfile"
          :disabled="!soulContent.trim()"
          @click="handleSaveSoulProfile"
        >导入保存</el-button>
      </template>
    </el-dialog>

    <!-- ── Tool grant dialog ────────────────────────────────────── -->
    <el-dialog v-model="showToolGrant" title="授权工具" width="480px" append-to-body>
      <div v-if="loadingAllTools" class="tab-loading">加载中…</div>
      <div v-else-if="!availableToolsForGrant.length" class="tab-loading">暂无可授权的工具</div>
      <div v-else class="grant-tool-list">
        <div v-for="tool in availableToolsForGrant" :key="tool.id" class="grant-tool-item">
          <div class="gti-left">
            <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
            <div class="gti-meta">
              <span class="gti-name">{{ tool.name }}</span>
              <span class="gti-desc">{{ tool.description }}</span>
            </div>
          </div>
          <el-button
            size="small"
            :type="isToolGranted(tool.id) ? 'danger' : 'primary'"
            @click="toggleToolGrantAction(tool)"
          >{{ isToolGranted(tool.id) ? '撤销' : '授权' }}</el-button>
        </div>
      </div>
      <template #footer>
        <el-button @click="showToolGrant = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- ── Tool config dialog ───────────────────────────────────── -->
    <el-dialog
      v-model="showToolConfig"
      :title="`配置工具：${configuringTool?.name ?? ''}`"
      width="480px"
      append-to-body
      :close-on-click-modal="false"
    >
      <div v-if="configuringTool" class="tool-config-form">
        <p class="tool-config-desc">{{ configuringTool.description }}</p>
        <el-form label-position="top">
          <el-form-item
            v-for="field in toolConfigFields"
            :key="field.name"
            :label="field.label"
            :required="field.required"
          >
            <div class="field-hint">{{ field.description }}</div>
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
        <el-button @click="showToolConfig = false">取消</el-button>
        <el-button type="primary" :loading="savingConfig" @click="submitToolConfig">
          {{ configGrantMode ? '授权并保存' : '保存配置' }}
        </el-button>
      </template>
    </el-dialog>

  </div><!-- /persons-split -->
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus, Search, ArrowLeft, Delete, Setting, ChatDotRound } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PersonCard from '@/components/person/PersonCard.vue'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import CognitionEditDialog from '@/components/person/CognitionEditDialog.vue'
import EditPersonForm from '@/components/person/EditPersonForm.vue'
import TodoList from '@/components/person/TodoList.vue'
import SoulMarkdownView from '@/components/person/SoulMarkdownView.vue'
import { usePersonsStore } from '@/stores/persons'
import { cogTypeLabel } from '@/utils/misc'
import { listPersonTools, listTools, grantToolToPerson, revokeToolFromPerson } from '@/api/tools'
import { getSoulProfile, saveSoulProfile, generateSoulProfile, deleteSoulProfile } from '@/api/persons'
import type { PersonDTO, ToolDTO, PersonToolDTO } from '@claw/shared'

const route  = useRoute()
const router = useRouter()
const store  = usePersonsStore()

// ── Mode detection ───────────────────────────────────────────────────────────
const selectedId = computed(() => route.params.id as string | undefined)

// ── Grid mode state ──────────────────────────────────────────────────────────
const showCreate  = ref(false)
const gridSearch  = ref('')
const gridFilter  = ref('all')

const filterTabs = computed(() => [
  { value: 'all',   label: '全部', count: store.list.length },
  { value: 'AI',    label: 'AI',   count: store.aiPersons.length },
  { value: 'HUMAN', label: '人类', count: store.humanPersons.length },
])

const gridFiltered = computed(() => {
  let list = store.list
  if (gridFilter.value !== 'all') list = list.filter(p => p.cognitiveType === gridFilter.value)
  if (gridSearch.value.trim()) {
    const q = gridSearch.value.trim().toLowerCase()
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) ||
      p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

// ── Split mode state ─────────────────────────────────────────────────────────
const sidebarSearch  = ref('')
const sidebarFilter  = ref('all')
const detailLoading  = ref(false)
const activeTab      = ref('info')
const showCognitionEdit = ref(false)

const sidebarFilterTabs = [
  { value: 'all',   label: '全部' },
  { value: 'AI',    label: 'AI' },
  { value: 'HUMAN', label: '人类' },
]

const sidebarFiltered = computed(() => {
  let list = store.list
  if (sidebarFilter.value !== 'all') list = list.filter(p => p.cognitiveType === sidebarFilter.value)
  if (sidebarSearch.value.trim()) {
    const q = sidebarSearch.value.trim().toLowerCase()
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) ||
      p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

// 优先从 store.list 取（随 refreshAll 15s 轮询更新 activityStatus），
// 回退到 store.current（首次加载 / list 还没有时）
const person = computed(() =>
  selectedId.value
    ? (store.list.find(p => p.id === selectedId.value) ?? store.current)
    : store.current
)

const detailTabs = [
  { key: 'info',      label: '资料',    icon: '📋' },
  { key: 'soul',      label: 'SOUL',   icon: '🧠' },
  { key: 'tools',     label: '工具',    icon: '🔧' },
  { key: 'settings',  label: '配置',    icon: '⚙️' },
  { key: 'todos',     label: '待办',    icon: '✅' },
  { key: 'workspace', label: '工作区',  icon: '📁' },
]

// ── Workspace tab state ──────────────────────────────────────────────────────
const personCompanies    = ref<import('@/api/persons').PersonCompanyInfo[]>([])
const loadingWorkspace   = ref(false)

async function loadWorkspaceCopies() {
  if (!person.value) return
  loadingWorkspace.value = true
  try {
    // M0.5: 不再展示 PersonalProjectCopy 列表(表已废止);只显示工作目录
    const { getPersonCompanies } = await import('@/api/persons')
    personCompanies.value = await getPersonCompanies(person.value.id)
  } finally {
    loadingWorkspace.value = false
  }
}
function formatDateTime(d: Date | string) {
  return new Date(d).toLocaleString('zh-CN')
}

// ── Tool tab state ────────────────────────────────────────────────────────────
const personTools       = ref<PersonToolDTO[]>([])
const allToolsForGrant  = ref<ToolDTO[]>([])
const loadingTools      = ref(false)
const loadingAllTools   = ref(false)
const showToolGrant     = ref(false)
const showToolConfig    = ref(false)
const configuringTool   = ref<ToolDTO | null>(null)
const configFormValues  = ref<Record<string, string>>({})
const savingConfig      = ref(false)
const configGrantMode   = ref(false)
const showSoulDialog    = ref(false)
const soulContent       = ref('')
const savingSoulProfile = ref(false)
const generatingSoul    = ref(false)

const soulProfile       = ref<{ exists: boolean; format: 'json' | 'markdown' | null }>({ exists: false, format: null })
const soulProfileContent = ref('')
// 结构化编辑器的草稿副本; 与 soulProfileContent 不同则视为 dirty
const soulProfileDraft   = ref('')

const soulDraftDirty = computed(() => soulProfileDraft.value !== soulProfileContent.value)

// info tab 摘要: 取 frontmatter name/description 第一行 + 段落数
const soulFileSummary = computed<{ identityHint: string; sectionCount: number } | null>(() => {
  const c = soulProfileContent.value
  if (!c.trim()) return null
  const fm = c.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  let name = ''
  let desc = ''
  if (fm) {
    const nameM = fm[1].match(/^name:\s*(.+)$/m)
    const descM = fm[1].match(/^description:\s*\|?\s*([^\n]*)/m)
    if (nameM) name = nameM[1].trim().replace(/^['"]|['"]$/g, '')
    if (descM) desc = descM[1].trim().replace(/^['"]|['"]$/g, '')
  }
  const body = fm ? c.slice(fm[0].length) : c
  const sectionCount = (body.match(/^#{2,3}\s+\S/gm) ?? []).length
  const identityHint = [name, desc].filter(Boolean).join(' · ') || '(无 frontmatter)'
  return { identityHint, sectionCount }
})

const availableToolsForGrant = computed(() => allToolsForGrant.value.filter(t => t.enabled))

const toolConfigFields = computed(() => {
  if (!configuringTool.value) return []
  const schema = configuringTool.value.configSchema as any
  const props = schema?.properties ?? {}
  const required: string[] = schema?.required ?? []
  return Object.entries(props).map(([name, def]: [string, any]) => ({
    name,
    label: def.label ?? name,
    description: def.description ?? '',
    required: required.includes(name),
    secret: def.secret ?? false,
    default: def.default,
  }))
})

function isToolGranted(toolId: string) {
  return personTools.value.some(t => t.id === toolId)
}
function hasToolConfigSchema(tool: ToolDTO) {
  return Object.keys((tool.configSchema as any)?.properties ?? {}).length > 0
}
function hasToolAuthConfig(tool: PersonToolDTO) {
  return Object.keys(tool.authConfig ?? {}).length > 0
}
function toolTypeLabel(t: string) {
  const map: Record<string, string> = {
    execute: '执行', search: '搜索', api: 'API',
    storage: '存储', database: '数据库', communication: '通信', custom: '自定义',
  }
  return map[t] ?? t
}
function toolTypeColor(t: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  const m: Record<string, '' | 'success' | 'warning' | 'info' | 'danger'> = {
    execute: 'danger', search: 'success', api: '',
    storage: 'warning', database: 'info', communication: 'success', custom: 'info',
  }
  return m[t] ?? 'info'
}

function openToolConfigDialog(tool: ToolDTO, grantMode: boolean, existing: Record<string, unknown> = {}) {
  configuringTool.value = tool
  configGrantMode.value = grantMode
  const fields = (tool.configSchema as any)?.properties ?? {}
  configFormValues.value = Object.fromEntries(
    Object.keys(fields).map(k => [k, String(existing[k] ?? '')]),
  )
  showToolConfig.value = true
}

function editToolAuthConfig(tool: PersonToolDTO) {
  openToolConfigDialog(tool, false, tool.authConfig ?? {})
}

async function loadPersonToolsTab() {
  if (!selectedId.value) return
  loadingTools.value = true
  try {
    personTools.value = await listPersonTools(selectedId.value)
  } catch {
    personTools.value = []
  } finally {
    loadingTools.value = false
  }
}

async function loadAllToolsForGrantDialog() {
  loadingAllTools.value = true
  try {
    allToolsForGrant.value = await listTools()
  } catch {
    allToolsForGrant.value = []
  } finally {
    loadingAllTools.value = false
  }
}

async function toggleToolGrantAction(tool: ToolDTO) {
  if (!selectedId.value) return
  try {
    if (isToolGranted(tool.id)) {
      await revokeToolFromPerson(selectedId.value, tool.id)
      personTools.value = personTools.value.filter(t => t.id !== tool.id)
    } else if (hasToolConfigSchema(tool)) {
      openToolConfigDialog(tool, true)
    } else {
      await grantToolToPerson(selectedId.value, tool.id)
      personTools.value = [...personTools.value, { ...tool, authConfig: {} } as PersonToolDTO]
    }
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function submitToolConfig() {
  if (!configuringTool.value || !selectedId.value) return
  savingConfig.value = true
  try {
    const config: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(configFormValues.value)) {
      if (v !== '') config[k] = v
    }
    await grantToolToPerson(selectedId.value, configuringTool.value.id, config)
    await loadPersonToolsTab()
    showToolConfig.value = false
    ElMessage.success(configGrantMode.value ? '授权成功' : '配置已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingConfig.value = false
  }
}

async function handleRevokePersonTool(toolId: string) {
  if (!selectedId.value) return
  try {
    await revokeToolFromPerson(selectedId.value, toolId)
    personTools.value = personTools.value.filter(t => t.id !== toolId)
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

// ── Computed person metadata ─────────────────────────────────────────────────
const statusTagType = computed(() => {
  const map: Record<string, 'success' | 'info' | 'warning'> = {
    ACTIVE: 'success',
    INACTIVE: 'info',
    PENDING_ACTIVATION: 'warning',
  }
  return map[person.value?.status ?? ''] ?? 'info'
})
const statusLabel = computed(() => {
  const map: Record<string, string> = {
    ACTIVE: '活跃',
    INACTIVE: '停用',
    PENDING_ACTIVATION: '待激活',
  }
  return map[person.value?.status ?? ''] ?? ''
})
const typeColor = computed(() => {
  const map: Record<string, string> = {
    AI: '#5E6AD2',
    HUMAN: '#0EA5E9',
    ROBOT: '#8B5CF6',
  }
  return map[person.value?.cognitiveType ?? ''] ?? '#6B7280'
})
const activityTagType = computed(() => {
  const map: Record<string, '' | 'info' | 'warning' | 'success'> = {
    idle: 'info',
    busy: 'warning',
    reflecting: 'success',
    wandering: 'warning',
    offline: '',
  }
  return map[person.value?.state.activityStatus ?? ''] ?? ''
})

const activityStatusLabel = computed(() => {
  const map: Record<string, string> = {
    idle:       '空闲',
    busy:       '执行中',
    reflecting: '反思中',
    wandering:  '游荡中',
    offline:    '离线',
  }
  return map[person.value?.state.activityStatus ?? ''] ?? person.value?.state.activityStatus ?? '离线'
})

// ── Navigation ───────────────────────────────────────────────────────────────
function selectPerson(id: string) {
  router.push(`/persons/${id}`)
}

function goChatWith(id: string) {
  router.push({ path: '/chat', query: { personId: id } })
}

async function refreshPerson() {
  if (selectedId.value) await store.fetchOne(selectedId.value)
}

async function loadSoulProfileMeta() {
  if (!selectedId.value) return
  try {
    const result = await getSoulProfile(selectedId.value)
    soulProfile.value = { exists: !!result.exists, format: result.format ?? null }
    soulProfileContent.value = result.content ?? ''
    soulProfileDraft.value = soulProfileContent.value
  } catch {
    soulProfile.value = { exists: false, format: null }
    soulProfileContent.value = ''
    soulProfileDraft.value = ''
  }
}

function openSoulDialog() {
  soulContent.value = ''
  showSoulDialog.value = true
}

async function handleSoulFilePick(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  soulContent.value = await file.text()
}

async function handleSaveSoulProfile() {
  if (!selectedId.value || !soulContent.value.trim()) return
  savingSoulProfile.value = true
  try {
    await saveSoulProfile(selectedId.value, {
      content: soulContent.value,
      format: 'markdown',
      sourceName: 'web-upload',
    })
    showSoulDialog.value = false
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已导入')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingSoulProfile.value = false
  }
}

async function handleGenerateSoulProfile() {
  if (!selectedId.value) return
  generatingSoul.value = true
  try {
    await generateSoulProfile(selectedId.value)
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('已根据当前 Person 资料生成 SOUL 文件')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    generatingSoul.value = false
  }
}

async function handleDeleteSoulProfile() {
  if (!selectedId.value) return
  try {
    await ElMessageBox.confirm(
      '删除后将回退到「设置 tab」里 Person 的 backstory / personality 等内置字段，继续？',
      '删除 SOUL 文件',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch { return }
  try {
    await deleteSoulProfile(selectedId.value)
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已删除，已回退到内置 SOUL')
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

// ─── 结构化编辑器 draft 流 ───────────────────────────────────────────────
function onSoulDraftChange(next: string) {
  soulProfileDraft.value = next
}

function resetSoulDraft() {
  soulProfileDraft.value = soulProfileContent.value
}

async function saveSoulDraft() {
  if (!selectedId.value || !soulDraftDirty.value) return
  savingSoulProfile.value = true
  try {
    await saveSoulProfile(selectedId.value, {
      content: soulProfileDraft.value,
      format: 'markdown',
      sourceName: 'structured-editor',
    })
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingSoulProfile.value = false
  }
}

async function handleDelete() {
  await ElMessageBox.confirm(
    `确定删除 ${person.value?.identity.name}？此操作不可撤销。`,
    '删除 Person',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
  )
  await store.remove(selectedId.value!)
  router.push('/persons')
}

function onCreated(p: PersonDTO) {
  showCreate.value = false
  router.push(`/persons/${p.id}`)
}

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' })
}

// ── Watch route param to load person ─────────────────────────────────────────
watch(selectedId, async (id) => {
  if (!id) return
  detailLoading.value = true
  personTools.value = []
  try {
    await store.fetchOne(id)
    await loadSoulProfileMeta()
    activeTab.value = 'info'
  } finally {
    detailLoading.value = false
  }
}, { immediate: true })

watch(activeTab, (tab) => {
  if (tab === 'tools') loadPersonToolsTab()
  if (tab === 'workspace') loadWorkspaceCopies()
})

watch(showToolGrant, (v) => {
  if (v) loadAllToolsForGrantDialog()
})

// ── Activity status polling (refreshes every 15s to reflect Worker Engine changes) ─
let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  store.fetchAll()
  // Silently poll every 15s to reflect Worker Engine activity status changes
  pollTimer = setInterval(() => store.refreshAll(), 15_000)
})

onUnmounted(() => {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})
</script>

<style scoped>
/* ══ GRID MODE ══════════════════════════════════════════════════════════════ */
.persons-view {
  padding: var(--space-8);
  max-width: 1200px;
  margin: 0 auto;
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  margin-bottom: var(--space-6);
  flex-wrap: wrap;
}

.filter-tabs {
  display: flex;
  gap: var(--space-1);
  background: var(--color-border-light);
  padding: 3px;
  border-radius: var(--radius-md);
}
.filter-tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 5px 12px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: all var(--transition-fast);
}
.filter-tab:hover  { color: var(--color-text-primary); }
.filter-tab.active { background: var(--color-bg-surface); color: var(--color-text-primary); font-weight: 500; box-shadow: var(--shadow-sm); }
.tab-count {
  font-size: 11px;
  background: var(--color-border);
  border-radius: var(--radius-full);
  padding: 1px 6px;
  color: var(--color-text-secondary);
}
.filter-tab.active .tab-count { background: var(--color-primary-bg); color: var(--color-primary); }

.persons-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}
.grid-skeleton {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}
.skeleton-card { border-radius: var(--radius-md); }
.empty-state {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-12);
  text-align: center;
}

/* ══ SPLIT MODE ════════════════════════════════════════════════════════════ */
.persons-split {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

/* ── Left sidebar ────────────────────────────────────────────────────────── */
.split-sidebar {
  width: 240px;
  flex-shrink: 0;
  background: var(--color-bg-surface);
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.split-sidebar-top {
  padding: var(--space-3);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.sidebar-filter-row {
  display: flex;
  gap: 2px;
}
.sf-tab {
  flex: 1;
  padding: 3px 0;
  border: none;
  background: transparent;
  font-size: 11px;
  color: var(--color-text-tertiary);
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: all var(--transition-fast);
  text-align: center;
}
.sf-tab:hover  { color: var(--color-text-primary); background: var(--color-bg-hover); }
.sf-tab.active { color: var(--color-primary); background: var(--color-primary-bg); font-weight: 600; }

.sidebar-person-list {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-1) 0;
}

.sidebar-person-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px var(--space-3);
  cursor: pointer;
  transition: background var(--transition-fast);
  position: relative;
}
.sidebar-person-item:hover { background: var(--color-bg-hover); }
.sidebar-person-item.active {
  background: var(--color-primary-bg);
}
.sidebar-person-item.active .sp-name { color: var(--color-primary); }

.sp-avatar { flex-shrink: 0; }
.sp-info { flex: 1; min-width: 0; }
.sp-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-role {
  font-size: 11px;
  color: var(--color-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--color-border);
}
.sp-dot.idle       { background: #22C55E; }
.sp-dot.busy       { background: #F59E0B; animation: sp-pulse 1.4s ease-in-out infinite; }
.sp-dot.reflecting { background: #8B5CF6; animation: sp-pulse 1.4s ease-in-out infinite; }
.sp-dot.offline    { background: #D1D5DB; }

@keyframes sp-pulse {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.4; }
}

.split-sidebar-bottom {
  border-top: 1px solid var(--color-border);
  padding: var(--space-2) var(--space-3);
  display: flex;
  gap: var(--space-1);
  flex-shrink: 0;
}

/* ── Right detail ────────────────────────────────────────────────────────── */
.split-detail {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

/* Person header */
.detail-hero {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-5) var(--space-8);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.hero-body { flex: 1; min-width: 0; }
.hero-name {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1.2;
}
.hero-role {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}
.hero-tags {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-2);
  flex-wrap: wrap;
}
.type-tag-chip { color: white !important; border: none !important; font-weight: 600; }
.hero-actions { display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0; }

/* Tabs bar */
.detail-tabs-bar {
  display: flex;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  padding: 0 var(--space-8);
  flex-shrink: 0;
}
.detail-tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: none;
  background: transparent;
  font-size: 13px;
  color: var(--color-text-secondary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all var(--transition-fast);
  white-space: nowrap;
}
.detail-tab:hover { color: var(--color-text-primary); }
.detail-tab.active {
  color: var(--color-primary);
  border-bottom-color: var(--color-primary);
  font-weight: 500;
}
.tab-icon { font-size: 14px; }

/* Tab content */
.detail-tab-content {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-6) var(--space-8);
}

/* ── Tab: 资料 ───────────────────────────────────────────────────────────── */
.tab-info { max-width: 680px; }
.tab-soul { max-width: 920px; display: flex; flex-direction: column; gap: var(--space-4); }

.info-section {
  margin-bottom: var(--space-8);
}

.section-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-4);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.soul-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.soul-file-status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.info-row {
  display: grid;
  grid-template-columns: 100px 1fr;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  align-items: start;
}
.info-key {
  font-size: 12px;
  color: var(--color-text-tertiary);
  padding-top: 2px;
  white-space: nowrap;
}
.info-val {
  font-size: 13px;
  color: var(--color-text-primary);
  line-height: 1.6;
  margin: 0;
}
.info-val.mono { font-family: var(--font-mono, monospace); font-size: 12px; }
.backstory { color: var(--color-text-secondary); font-style: italic; }

.tag-cloud { display: flex; flex-wrap: wrap; gap: 5px; }
.soul-chip {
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

.soul-workbench-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  padding: var(--space-4);
}
.soul-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.soul-head h3 { margin: 0; font-size: 16px; color: var(--color-text-primary); }
.soul-head p { margin: 4px 0 0; font-size: 12px; color: var(--color-text-secondary); }
.soul-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--space-3);
}
.metric-item {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.metric-label { font-size: 12px; color: var(--color-text-tertiary); }
.metric-value { font-size: 20px; font-weight: 700; color: var(--color-text-primary); line-height: 1; }
.soul-visual-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.soul-block {
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  min-height: 120px;
}
.soul-block-title { font-size: 12px; font-weight: 600; color: var(--color-text-secondary); margin-bottom: var(--space-2); }
.soul-block-text { margin: 0; font-size: 13px; color: var(--color-text-primary); line-height: 1.6; white-space: pre-wrap; }
.soul-tag-editor { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.editable-tag { cursor: default; }
.soul-editor-actions {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-end;
  align-items: center;
  margin-top: var(--space-3);
}
.soul-dirty-hint {
  font-size: 12px;
  color: var(--el-color-warning);
  margin-left: 8px;
}
.soul-empty-card { padding: var(--space-6); }
.soul-empty-actions {
  display: flex;
  gap: var(--space-2);
  justify-content: center;
  margin-top: var(--space-3);
}
.soul-empty-hint {
  text-align: center;
  font-size: 12px;
  color: var(--color-text-tertiary);
  margin: var(--space-3) 0 0;
  max-width: 480px;
  line-height: 1.6;
}
.soul-summary {
  margin: 0;
  font-size: 13px;
  color: var(--color-text-primary);
  line-height: 1.6;
}
.soul-summary-meta {
  color: var(--color-text-tertiary);
  font-size: 12px;
  margin-left: 4px;
}
.form-help-text {
  font-size: 11px;
  color: var(--color-text-tertiary);
  line-height: 1.5;
}
.skill-visual {
  margin-bottom: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  background: var(--color-bg-subtle, #fafafa);
}
.skill-head {
  margin-bottom: var(--space-3);
}
.skill-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-text-primary);
}
.skill-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
  white-space: pre-wrap;
}
.skill-section-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: var(--space-3);
}
.skill-section-body {
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-primary);
  white-space: pre-wrap;
}

@media (max-width: 900px) {
  .soul-visual-grid { grid-template-columns: 1fr; }
}

/* ── Tab: 配置 ───────────────────────────────────────────────────────────── */
.tab-settings { max-width: 560px; }

/* ── Tab: 待办 ───────────────────────────────────────────────────────────── */
.tab-todos { height: 100%; }

/* ── Tab: 工具 ───────────────────────────────────────────────────────────── */
.tab-tools { max-width: 680px; }
.tools-tab-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-5);
}
.tab-loading {
  font-size: 13px;
  color: var(--color-text-tertiary);
  padding: var(--space-4) 0;
}
.tools-empty { padding: var(--space-6) 0; text-align: center; }
.person-tool-list { display: flex; flex-direction: column; gap: var(--space-3); }
.person-tool-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  gap: var(--space-3);
}
.ptc-left { display: flex; align-items: center; gap: var(--space-2); flex: 1; flex-wrap: wrap; }
.ptc-info { display: flex; flex-direction: column; gap: 1px; }
.ptc-name { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.ptc-handler { font-size: 11px; color: var(--color-text-tertiary); font-family: monospace; }
.ptc-config-tag { font-size: 10px !important; }
.ptc-actions { display: flex; gap: 2px; flex-shrink: 0; }

/* Grant dialog */
.grant-tool-list { display: flex; flex-direction: column; gap: var(--space-2); max-height: 420px; overflow-y: auto; }
.grant-tool-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  gap: var(--space-3);
}
.gti-left { display: flex; align-items: flex-start; gap: var(--space-2); flex: 1; }
.gti-meta { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.gti-name { font-size: 13px; font-weight: 500; }
.gti-desc { font-size: 11px; color: var(--color-text-tertiary); line-height: 1.4; }

/* Config dialog */
.tool-config-form { display: flex; flex-direction: column; gap: var(--space-3); }
.tool-config-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-bg-subtle, #f5f5f5);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  margin: 0;
  line-height: 1.6;
}
.field-hint { font-size: 11px; color: var(--color-text-tertiary); margin-bottom: 4px; line-height: 1.4; }

/* ── Workspace tab ─────────────────────────────────────────────────────────── */
.tab-workspace { padding: var(--space-2) 0; }

.workspace-dirs {
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 12px 16px;
  margin-bottom: 8px;
}
.ws-dir-title, .ws-copies-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: var(--color-text-tertiary);
  text-transform: uppercase;
  margin-bottom: 10px;
}
.ws-dir-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--color-border-light);
}
.ws-dir-row:last-child { border-bottom: none; }
.ws-dir-company { font-size: 13px; font-weight: 500; color: var(--color-text-primary); min-width: 100px; flex-shrink: 0; padding-top: 2px; }
.ws-dir-paths { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.ws-dir-item { display: flex; align-items: center; gap: 8px; }
.ws-dir-label { font-size: 11px; color: var(--color-text-tertiary); min-width: 56px; }
.ws-dir-path { font-size: 12px; font-family: monospace; color: var(--color-text-secondary); background: var(--color-border-light); padding: 2px 6px; border-radius: 3px; }

.workspace-copy-list { display: flex; flex-direction: column; gap: 4px; }
.workspace-copy-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}
.workspace-copy-row:hover { background: var(--color-border-light); }
.wc-main { flex: 1; min-width: 0; }
.wc-project { font-size: 14px; font-weight: 500; color: var(--color-text-primary); }
.wc-company { font-size: 12px; color: var(--color-text-tertiary); }
.wc-branch { font-size: 11px; font-family: monospace; color: var(--color-text-secondary); background: var(--color-border-light); padding: 1px 5px; border-radius: 3px; margin-top: 2px; display: inline-block; }
.wc-meta { display: flex; gap: var(--space-2); flex-shrink: 0; }
.wc-status { flex-shrink: 0; }
.wc-time { font-size: 12px; color: var(--color-text-tertiary); flex-shrink: 0; }

/* M5.x: SOUL 导入 dialog 左右分栏 */
.soul-import-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
  align-items: flex-start;
}
.soul-import-left {
  min-width: 0;
}
.soul-import-right {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.soul-import-preview-label {
  font-size: 12px;
  color: var(--color-text-secondary);
  font-weight: 500;
}
.soul-import-json-preview {
  margin: 0;
  padding: 12px;
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 60vh;
  overflow: auto;
  color: var(--color-text-primary);
}
</style>
