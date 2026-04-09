<template>
  <div class="pull-requests-view">
    <div class="page-header">
      <div>
        <h1 class="page-title">PR 审核中心</h1>
        <p class="page-subtitle">按公司与项目统一查看所有 Workspace PR</p>
      </div>
      <el-button :icon="Refresh" @click="refresh" :loading="loading">刷新</el-button>
    </div>

    <div class="filter-bar card">
      <el-select v-model="filters.companyId" clearable placeholder="公司" style="width: 220px">
        <el-option v-for="c in companies" :key="c.id" :label="c.name" :value="c.id" />
      </el-select>

      <el-input
        v-model="filters.projectPath"
        clearable
        placeholder="项目文件夹（如 /workspace/acme/shared/a）"
        style="width: 320px"
      />

      <el-select v-model="filters.status" clearable placeholder="状态" style="width: 180px">
        <el-option label="Open" value="open" />
        <el-option label="Approved" value="approved" />
        <el-option label="Merged" value="merged" />
        <el-option label="Rejected" value="rejected" />
      </el-select>

      <el-button type="primary" :icon="Search" @click="refresh">查询</el-button>
    </div>

    <div class="card table-card">
      <el-table :data="rows" v-loading="loading" empty-text="暂无 PR" style="width: 100%">
        <el-table-column prop="companyName" label="公司" min-width="160" />
        <el-table-column prop="projectPath" label="项目" min-width="260" />
        <el-table-column prop="taskId" label="任务" min-width="120" />
        <el-table-column prop="sourceBranch" label="分支" min-width="200" />
        <el-table-column prop="targetRef" label="目标" width="140" />
        <el-table-column label="状态" width="130">
          <template #default="{ row }">
            <el-tag :type="statusTagType(row.status)">{{ row.status }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" min-width="180">
          <template #default="{ row }">
            {{ formatDateTime(row.createdAt) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button text type="primary" @click="goToCompanyWorkspace(row.companyId)">进入公司</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Refresh, Search } from '@element-plus/icons-vue'
import { listCompanies, listGlobalWorkspacePushRequests } from '@/api/companies'
import type { CompanyDTO, WorkspaceGlobalPushRequestDTO, WorkspacePushRequestDTO } from '@claw/shared'

const router = useRouter()
const loading = ref(false)
const companies = ref<CompanyDTO[]>([])
const rows = ref<WorkspaceGlobalPushRequestDTO[]>([])

const filters = reactive<{
  companyId?: string
  projectPath?: string
  status?: WorkspacePushRequestDTO['status']
}>({})

function statusTagType(status: WorkspacePushRequestDTO['status']) {
  if (status === 'approved') return 'success'
  if (status === 'merged') return 'primary'
  if (status === 'rejected') return 'danger'
  return 'info'
}

function formatDateTime(d: Date | string) {
  return new Date(d).toLocaleString('zh-CN')
}

function goToCompanyWorkspace(companyId: string) {
  router.push(`/companies/${companyId}?tab=workspace`)
}

async function refresh() {
  loading.value = true
  try {
    rows.value = await listGlobalWorkspacePushRequests({
      companyId: filters.companyId,
      status: filters.status,
      projectPath: filters.projectPath,
    })
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  companies.value = await listCompanies()
  await refresh()
})
</script>

<style scoped>
.pull-requests-view {
  padding: var(--space-8);
  max-width: 1320px;
  margin: 0 auto;
}

.card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
}

.filter-bar {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  margin-bottom: var(--space-4);
  flex-wrap: wrap;
}

.table-card {
  padding: 0;
  overflow: hidden;
}
</style>
