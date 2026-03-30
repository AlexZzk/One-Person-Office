<template>
  <div class="dashboard">
    <!-- Header -->
    <div class="page-header">
      <div>
        <h1 class="page-title">总览</h1>
        <p class="page-subtitle">ClawOffice · 虚拟公司平台</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="showCreateDialog = true">
        创建 Person
      </el-button>
    </div>

    <!-- Stats cards -->
    <div class="stats-grid">
      <div class="stat-card" v-for="stat in stats" :key="stat.label">
        <div class="stat-icon" :style="{ background: stat.color + '18', color: stat.color }">
          <el-icon><component :is="stat.icon" /></el-icon>
        </div>
        <div class="stat-body">
          <div class="stat-value">{{ stat.value }}</div>
          <div class="stat-label">{{ stat.label }}</div>
        </div>
      </div>
    </div>

    <!-- Recent persons -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">最近创建</h2>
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
        <div class="guide-card" v-for="step in guide" :key="step.title">
          <div class="guide-number">{{ step.step }}</div>
          <div class="guide-body">
            <div class="guide-title">{{ step.title }}</div>
            <div class="guide-desc">{{ step.desc }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Create Person Dialog -->
    <CreatePersonDialog v-model="showCreateDialog" @created="onPersonCreated" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, ArrowRight, User, Cpu, Monitor, ChatDotRound } from '@element-plus/icons-vue'
import PersonCard from '@/components/person/PersonCard.vue'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import { usePersonsStore } from '@/stores/persons'
import type { PersonDTO } from '@claw/shared'

const router       = useRouter()
const personsStore = usePersonsStore()
const showCreateDialog = ref(false)

const recentPersons = computed(() => personsStore.list.slice(0, 6))

const stats = computed(() => [
  { label: '全部 Persons', value: personsStore.list.length,       icon: User,         color: '#5E6AD2' },
  { label: 'AI Person',   value: personsStore.aiPersons.length,   icon: Cpu,          color: '#0EA5E9' },
  { label: '人类 Person', value: personsStore.humanPersons.length, icon: Monitor,     color: '#22C55E' },
  { label: '活跃数量',    value: personsStore.activeCount,         icon: ChatDotRound, color: '#F59E0B' },
])

const guide = [
  { step: '01', title: '创建 Person', desc: '定义 Identity（身份）和 SOUL（性格），赋予 Person 独特的人格' },
  { step: '02', title: '配置大脑', desc: '为 AI Person 设置 Cognition：选择 LLM 提供商和模型，填入 Token' },
  { step: '03', title: '发起对话', desc: '通过 CHAT 发起对话，通过 COMMAND 下达指令并自动创建任务' },
  { step: '04', title: '(即将) 建立公司', desc: '创建公司，Person 加入后获得员工身份，开启团队协作' },
]

onMounted(() => personsStore.fetchAll())

function onPersonCreated(person: PersonDTO) {
  showCreateDialog.value = false
  router.push(`/persons/${person.id}`)
}
</script>

<style scoped>
.dashboard {
  padding: var(--space-8);
  max-width: 1200px;
  margin: 0 auto;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-8);
}

.stat-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-5);
  display: flex;
  align-items: center;
  gap: var(--space-4);
  box-shadow: var(--shadow-sm);
}

.stat-icon {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.stat-value {
  font-size: 24px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1;
}

.stat-label {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 4px;
}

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

.persons-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}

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
}

.guide-number {
  font-size: 24px;
  font-weight: 800;
  color: var(--color-border);
  line-height: 1;
  flex-shrink: 0;
}

.guide-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin-bottom: 4px;
}

.guide-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

@media (max-width: 1024px) {
  .stats-grid  { grid-template-columns: repeat(2, 1fr); }
  .guide-cards { grid-template-columns: repeat(2, 1fr); }
}
</style>
