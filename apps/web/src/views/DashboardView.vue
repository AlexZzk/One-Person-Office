<template>
  <div class="dashboard">
    <!-- Header -->
    <div class="page-header">
      <div>
        <h1 class="page-title">总览</h1>
        <p class="page-subtitle">ClawOffice · 虚拟公司平台</p>
      </div>
      <div class="header-actions">
        <el-button @click="showCreateCompany = true" :icon="OfficeBuilding">创建公司</el-button>
        <el-button type="primary" :icon="Plus" @click="showCreateDialog = true">创建 Person</el-button>
      </div>
    </div>

    <!-- Stats grid -->
    <div class="stats-section">
      <div class="stats-group">
        <div class="stats-group-label">Person</div>
        <div class="stats-row">
          <div class="stat-card" v-for="stat in personStats" :key="stat.label">
            <div class="stat-icon" :style="{ background: stat.color + '18', color: stat.color }">
              <el-icon><component :is="stat.icon" /></el-icon>
            </div>
            <div class="stat-body">
              <div class="stat-value">{{ stat.value }}</div>
              <div class="stat-label">{{ stat.label }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="stats-group">
        <div class="stats-group-label">公司</div>
        <div class="stats-row">
          <div class="stat-card" v-for="stat in companyStats" :key="stat.label">
            <div class="stat-icon" :style="{ background: stat.color + '18', color: stat.color }">
              <el-icon><component :is="stat.icon" /></el-icon>
            </div>
            <div class="stat-body">
              <div class="stat-value">{{ stat.value }}</div>
              <div class="stat-label">{{ stat.label }}</div>
            </div>
          </div>

          <!-- Person type mini-chart -->
          <div class="stat-card type-chart-card">
            <div class="type-chart">
              <div class="type-chart-label">人员构成</div>
              <div class="type-bars">
                <div
                  v-for="t in personTypeBreakdown"
                  :key="t.label"
                  class="type-bar-row"
                >
                  <div class="type-bar-name" :style="{ color: t.color }">{{ t.label }}</div>
                  <div class="type-bar-track">
                    <div
                      class="type-bar-fill"
                      :style="{ width: t.pct + '%', background: t.color }"
                    />
                  </div>
                  <div class="type-bar-count">{{ t.count }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Recent companies -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">最近公司</h2>
        <el-button text :icon="ArrowRight" @click="router.push('/companies')">
          查看全部
        </el-button>
      </div>

      <div v-if="companiesStore.loading" class="loading-state">
        <el-skeleton :rows="2" animated />
      </div>

      <div v-else-if="!recentCompanies.length" class="empty-card">
        <el-empty description="还没有公司，点击「创建公司」开始吧" :image-size="60">
          <el-button type="primary" size="small" @click="showCreateCompany = true">创建公司</el-button>
        </el-empty>
      </div>

      <div v-else class="companies-grid">
        <CompanyCard
          v-for="c in recentCompanies"
          :key="c.id"
          :company="c"
          @click="router.push(`/companies/${c.id}`)"
        />
      </div>
    </div>

    <!-- Recent persons -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">最近创建 Person</h2>
        <el-button text :icon="ArrowRight" @click="router.push('/persons')">
          查看全部
        </el-button>
      </div>

      <div v-if="personsStore.loading" class="loading-state">
        <el-skeleton :rows="3" animated />
      </div>

      <div v-else-if="!recentPersons.length" class="empty-card">
        <el-empty description="还没有 Person，点击「创建 Person」开始吧" :image-size="80" />
      </div>

      <div v-else class="persons-grid">
        <PersonCard
          v-for="p in recentPersons"
          :key="p.id"
          :person="p"
          @click="router.push(`/persons/${p.id}`)"
          @chat="router.push(`/persons/${p.id}?tab=chat`)"
        />
      </div>
    </div>

    <!-- Quick guide -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">快速开始</h2>
      </div>
      <div class="guide-cards">
        <div class="guide-card" v-for="step in guide" :key="step.title" :class="{ done: step.done }">
          <div class="guide-number">{{ step.step }}</div>
          <div class="guide-body">
            <div class="guide-title">
              {{ step.title }}
              <span v-if="step.done" class="guide-done-badge">✓</span>
            </div>
            <div class="guide-desc">{{ step.desc }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialogs -->
    <CreatePersonDialog v-model="showCreateDialog" @created="onPersonCreated" />
    <CreateCompanyDialog v-model="showCreateCompany" @created="onCompanyCreated" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, ArrowRight, User, Cpu, Monitor, ChatDotRound, OfficeBuilding, Briefcase } from '@element-plus/icons-vue'
import PersonCard from '@/components/person/PersonCard.vue'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import CompanyCard from '@/components/company/CompanyCard.vue'
import CreateCompanyDialog from '@/components/company/CreateCompanyDialog.vue'
import { usePersonsStore } from '@/stores/persons'
import { useCompaniesStore } from '@/stores/companies'
import type { PersonDTO, CompanyDTO } from '@claw/shared'

const router          = useRouter()
const personsStore    = usePersonsStore()
const companiesStore  = useCompaniesStore()
const showCreateDialog  = ref(false)
const showCreateCompany = ref(false)

const recentPersons  = computed(() => personsStore.list.slice(0, 6))
const recentCompanies = computed(() => companiesStore.list.slice(0, 4))

const totalMembers = computed(() =>
  companiesStore.list.reduce((sum, c) => sum + c.memberCount, 0)
)

const personTypeBreakdown = computed(() => {
  const total = personsStore.list.length || 1
  const ai    = personsStore.list.filter(p => p.cognitiveType === 'AI').length
  const human = personsStore.list.filter(p => p.cognitiveType === 'HUMAN').length
  const robot = personsStore.list.filter(p => p.cognitiveType === 'ROBOT').length
  return [
    { label: 'AI',    count: ai,    pct: Math.round(ai    / total * 100), color: '#5E6AD2' },
    { label: 'Human', count: human, pct: Math.round(human / total * 100), color: '#0EA5E9' },
    { label: 'Robot', count: robot, pct: Math.round(robot / total * 100), color: '#8B5CF6' },
  ]
})

const personStats = computed(() => [
  { label: '全部 Persons', value: personsStore.list.length,        icon: User,         color: '#5E6AD2' },
  { label: 'AI Person',    value: personsStore.aiPersons.length,    icon: Cpu,          color: '#0EA5E9' },
  { label: '人类 Person',  value: personsStore.humanPersons.length, icon: Monitor,      color: '#22C55E' },
  { label: '活跃数量',     value: personsStore.activeCount,          icon: ChatDotRound, color: '#F59E0B' },
])

const companyStats = computed(() => [
  { label: '公司数量',   value: companiesStore.list.length, icon: OfficeBuilding, color: '#EC4899' },
  { label: '成员总数',   value: totalMembers.value,         icon: Briefcase,      color: '#14B8A6' },
])

const guide = [
  { step: '01', title: '创建 Person',  done: true,  desc: '定义 Identity（身份）和 SOUL（性格），赋予 Person 独特的人格' },
  { step: '02', title: '配置大脑',     done: true,  desc: '为 AI Person 设置 Cognition：选择 LLM 提供商和模型，填入 Token' },
  { step: '03', title: '发起对话',     done: true,  desc: '通过 CHAT 发起对话，通过 COMMAND 下达指令并自动创建任务' },
  { step: '04', title: '建立公司',     done: true,  desc: '创建公司，将 Person 加入后获得员工身份，开启团队协作' },
]

onMounted(() => {
  personsStore.fetchAll()
  companiesStore.fetchAll()
})

function onPersonCreated(person: PersonDTO) {
  showCreateDialog.value = false
  router.push(`/persons/${person.id}`)
}

function onCompanyCreated(company: CompanyDTO) {
  showCreateCompany.value = false
  router.push(`/companies/${company.id}`)
}
</script>

<style scoped>
.dashboard {
  padding: var(--space-8);
  max-width: 1200px;
  margin: 0 auto;
}

.header-actions {
  display: flex;
  gap: var(--space-3);
}

/* Stats */
.stats-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-bottom: var(--space-8);
}

.stats-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.stats-group-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-tertiary);
}

.stats-row {
  display: flex;
  gap: var(--space-4);
}

.stat-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4) var(--space-5);
  display: flex;
  align-items: center;
  gap: var(--space-4);
  box-shadow: var(--shadow-sm);
  flex: 1;
}

.stat-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.stat-value {
  font-size: 22px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1;
}

.stat-label {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 4px;
}

/* Type composition chart card */
.type-chart-card {
  flex: 1.5;
  align-items: stretch;
}

.type-chart {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.type-chart-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-tertiary);
  margin-bottom: 2px;
}

.type-bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.type-bar-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.type-bar-name {
  font-size: 11px;
  font-weight: 600;
  width: 36px;
  flex-shrink: 0;
}

.type-bar-track {
  flex: 1;
  height: 6px;
  background: var(--color-border-light);
  border-radius: 3px;
  overflow: hidden;
}

.type-bar-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.4s ease;
  min-width: 2px;
}

.type-bar-count {
  font-size: 11px;
  color: var(--color-text-tertiary);
  width: 20px;
  text-align: right;
  flex-shrink: 0;
}

/* Sections */
.section {
  margin-bottom: var(--space-8);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-4);
}

.section-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
}

.loading-state,
.empty-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-8);
}

.companies-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: var(--space-4);
}

.persons-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}

/* Guide */
.guide-cards {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-4);
}

.guide-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-5);
  display: flex;
  gap: var(--space-3);
  transition: border-color var(--transition-fast);
}

.guide-card.done {
  border-color: rgba(34, 197, 94, 0.3);
  background: rgba(34, 197, 94, 0.02);
}

.guide-number {
  font-size: 24px;
  font-weight: 800;
  color: var(--color-border);
  line-height: 1;
  flex-shrink: 0;
}

.guide-card.done .guide-number {
  color: rgba(34, 197, 94, 0.4);
}

.guide-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin-bottom: 4px;
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.guide-done-badge {
  font-size: 11px;
  font-weight: 700;
  color: var(--color-success);
  background: rgba(34, 197, 94, 0.1);
  padding: 1px 6px;
  border-radius: var(--radius-full);
}

.guide-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

@media (max-width: 1024px) {
  .stats-row    { flex-wrap: wrap; }
  .guide-cards  { grid-template-columns: repeat(2, 1fr); }
}
</style>
