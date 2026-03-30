<template>
  <div class="persons-view">
    <!-- Header -->
    <div class="page-header">
      <div>
        <h1 class="page-title">Persons</h1>
        <p class="page-subtitle">{{ store.list.length }} 个成员</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="showCreate = true">
        创建 Person
      </el-button>
    </div>

    <!-- Filters -->
    <div class="filter-bar">
      <el-input
        v-model="search"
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
          :class="{ active: activeFilter === tab.value }"
          @click="activeFilter = tab.value"
        >
          {{ tab.label }}
          <span class="tab-count">{{ tab.count }}</span>
        </button>
      </div>
    </div>

    <!-- Content -->
    <div v-if="store.loading" class="grid-skeleton">
      <el-skeleton v-for="i in 6" :key="i" animated class="skeleton-card">
        <template #template>
          <el-skeleton-item variant="image" style="height: 160px; border-radius: 10px" />
        </template>
      </el-skeleton>
    </div>

    <div v-else-if="!filtered.length" class="empty-state">
      <el-empty
        :description="search ? `没有匹配「${search}」的结果` : '还没有 Person'"
        :image-size="80"
      />
    </div>

    <div v-else class="persons-grid">
      <PersonCard
        v-for="p in filtered"
        :key="p.id"
        :person="p"
        @click="router.push(`/persons/${p.id}`)"
        @chat="goChat(p.id)"
      />
    </div>

    <CreatePersonDialog v-model="showCreate" @created="onCreated" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, Search } from '@element-plus/icons-vue'
import PersonCard from '@/components/person/PersonCard.vue'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import { usePersonsStore } from '@/stores/persons'
import type { PersonDTO } from '@claw/shared'

const router = useRouter()
const store  = usePersonsStore()

const search       = ref('')
const activeFilter = ref('all')
const showCreate   = ref(false)

const filterTabs = computed(() => [
  { value: 'all',   label: '全部',   count: store.list.length },
  { value: 'AI',    label: 'AI',     count: store.aiPersons.length },
  { value: 'HUMAN', label: '人类',   count: store.humanPersons.length },
])

const filtered = computed(() => {
  let list = store.list
  if (activeFilter.value !== 'all') {
    list = list.filter(p => p.cognitiveType === activeFilter.value)
  }
  if (search.value.trim()) {
    const q = search.value.trim().toLowerCase()
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) ||
      p.identity.role.toLowerCase().includes(q)
    )
  }
  return list
})

function goChat(id: string) {
  router.push({ path: `/persons/${id}`, query: { tab: 'chat' } })
}

function onCreated(person: PersonDTO) {
  showCreate.value = false
  router.push(`/persons/${person.id}`)
}

onMounted(() => store.fetchAll())
</script>

<style scoped>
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
.filter-tab.active .tab-count {
  background: var(--color-primary-bg);
  color: var(--color-primary);
}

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
</style>
