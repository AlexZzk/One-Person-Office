<template>
  <div class="companies-view">
    <!-- Header -->
    <div class="page-header">
      <div>
        <h1 class="page-title">公司</h1>
        <p class="page-subtitle">{{ store.list.length }} 家公司</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="showCreate = true">
        创建公司
      </el-button>
    </div>

    <!-- Search -->
    <div class="filter-bar">
      <el-input
        v-model="search"
        placeholder="搜索公司名称或行业…"
        :prefix-icon="Search"
        clearable
        style="width: 240px"
      />
    </div>

    <!-- Content -->
    <div v-if="store.loading" class="grid-skeleton">
      <el-skeleton v-for="i in 6" :key="i" animated class="skeleton-card">
        <template #template>
          <el-skeleton-item variant="image" style="height: 140px; border-radius: 10px" />
        </template>
      </el-skeleton>
    </div>

    <div v-else-if="!filtered.length" class="empty-state">
      <el-empty
        :description="search ? `没有匹配「${search}」的结果` : '还没有公司'"
        :image-size="80"
      />
    </div>

    <div v-else class="companies-grid">
      <CompanyCard
        v-for="c in filtered"
        :key="c.id"
        :company="c"
        @click="router.push(`/companies/${c.id}`)"
      />
    </div>

    <CreateCompanyDialog v-model="showCreate" @created="onCreated" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, Search } from '@element-plus/icons-vue'
import CompanyCard from '@/components/company/CompanyCard.vue'
import CreateCompanyDialog from '@/components/company/CreateCompanyDialog.vue'
import { useCompaniesStore } from '@/stores/companies'
import type { CompanyDTO } from '@claw/shared'

const router = useRouter()
const store  = useCompaniesStore()

const search     = ref('')
const showCreate = ref(false)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return store.list
  return store.list.filter(c =>
    c.name.toLowerCase().includes(q) ||
    (c.industry ?? '').toLowerCase().includes(q)
  )
})

function onCreated(company: CompanyDTO) {
  showCreate.value = false
  router.push(`/companies/${company.id}`)
}

onMounted(() => store.fetchAll())
</script>

<style scoped>
.companies-view {
  padding: var(--space-8);
  max-width: 1200px;
  margin: 0 auto;
}

.filter-bar {
  margin-bottom: var(--space-6);
}

.companies-grid {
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
