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

        <!-- Tabs: 资料 / 技能 / 编辑 -->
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

          <!-- Phase E2: Memory toggle -->
          <div v-if="person.cognitiveType !== 'HUMAN'" class="info-block">
            <div class="info-block-title flex-between">
              记忆系统
              <el-tag v-if="person.memoryEnabled" type="success" size="small">已启用</el-tag>
              <el-tag v-else type="info" size="small">已禁用</el-tag>
            </div>
            <div class="info-item">
              <div class="info-label">情节记忆</div>
              <el-switch
                :model-value="person.memoryEnabled"
                @change="(v: boolean) => toggleMemory(v)"
                :loading="togglingMemory"
                active-text="开启"
                inactive-text="关闭"
              />
            </div>
            <div class="info-value" style="font-size: 12px; color: var(--color-text-tertiary); margin-top: 4px;">
              开启后，关闭话题时自动生成记忆摘要，下次对话时自动检索相关经历。
              <span v-if="!person.cognition?.embedding">
                需要配置 Embedding���在「大脑配置」中）。
              </span>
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
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Delete, Edit, Plus, ChatDotRound } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import CognitionEditDialog from '@/components/person/CognitionEditDialog.vue'
import EditPersonForm from '@/components/person/EditPersonForm.vue'
import AddSkillDialog from '@/components/person/AddSkillDialog.vue'
import TodoList from '@/components/person/TodoList.vue'
import { usePersonsStore } from '@/stores/persons'
import { cogTypeLabel } from '@/utils/misc'

const route  = useRoute()
const router = useRouter()
const store  = usePersonsStore()

const loading           = ref(false)
const activeProfileTab  = ref('info')
const showCognitionEdit = ref(false)
const showAddSkill      = ref(false)
const togglingMemory    = ref(false)

const person = computed(() => store.current)

const profileTabs = [
  { key: 'info',     label: '资料' },
  { key: 'skills',   label: '技能' },
  { key: 'settings', label: '编辑' },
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

async function handleDelete() {
  await ElMessageBox.confirm(
    `确定删除 ${person.value?.identity.name}？此操作不可撤销。`,
    '删除 Person',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
  )
  await store.remove(route.params.id as string)
  router.push('/persons')
}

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
</style>
