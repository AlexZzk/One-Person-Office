<template>
  <div class="pull-requests-view">
    <div class="page-header">
      <div>
        <h1 class="page-title">PR 审核中心</h1>
        <p class="page-subtitle">按公司与项目统一查看所有 Workspace PR</p>
      </div>
      <el-button :icon="Refresh" @click="refresh" :loading="loading">刷新</el-button>
    </div>

    <!-- 筛选栏 -->
    <div class="filter-bar card">
      <el-select v-model="filters.companyId" clearable placeholder="公司" style="width: 200px">
        <el-option v-for="c in companies" :key="c.id" :label="c.name" :value="c.id" />
      </el-select>
      <el-select v-model="filters.status" clearable placeholder="状态" style="width: 160px">
        <el-option label="Open" value="open" />
        <el-option label="Approved" value="approved" />
        <el-option label="Merged" value="merged" />
        <el-option label="Rejected" value="rejected" />
      </el-select>
      <el-button type="primary" :icon="Search" @click="refresh">查询</el-button>
    </div>

    <!-- PR 列表 -->
    <div class="card table-card">
      <el-table
        :data="rows"
        v-loading="loading"
        empty-text="暂无 PR"
        style="width: 100%"
        highlight-current-row
        @row-click="openDetail"
      >
        <el-table-column prop="companyName" label="公司" min-width="140" />
        <el-table-column label="项目 / 分支" min-width="260">
          <template #default="{ row }">
            <div class="cell-project">{{ row.projectPath }}</div>
            <div class="cell-branch">{{ row.sourceBranch }} → {{ row.targetRef }}</div>
          </template>
        </el-table-column>
        <el-table-column label="任务" min-width="180">
          <template #default="{ row }">{{ row.taskName || row.taskId || '—' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button text size="small" type="primary" @click.stop="openDetail(row)">{{ row.status === 'merged' ? '查看' : '审核' }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- PR 详情抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      :title="activePR ? `PR #${activePR.id.slice(-8)} · ${activePR.companyName}` : 'PR 详情'"
      size="90%"
      direction="rtl"
      destroy-on-close
    >
      <div v-if="activePR" class="drawer-body">
        <!-- 基础信息 -->
        <el-descriptions :column="2" border size="small" class="pr-desc">
          <el-descriptions-item label="状态">
            <el-tag size="small" :type="statusTagType(activePR.status)">{{ statusLabel(activePR.status) }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="任务">{{ activePR.taskName || activePR.taskId || '—' }}</el-descriptions-item>
          <el-descriptions-item label="源分支" :span="2">
            <code>{{ activePR.sourceBranch }}</code> → <code>{{ activePR.targetRef }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="提交人">{{ activePR.personName || activePR.personId }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ formatDateTime(activePR.createdAt) }}</el-descriptions-item>
          <el-descriptions-item v-if="activePR.summary" label="摘要" :span="2">
            {{ activePR.summary }}
          </el-descriptions-item>
          <el-descriptions-item v-if="activePR.reviewComment" label="审核意见" :span="2">
            <span :style="{ color: activePR.status === 'rejected' ? 'var(--color-danger)' : 'var(--color-success)' }">
              {{ activePR.reviewComment }}
            </span>
          </el-descriptions-item>
        </el-descriptions>

        <!-- Diff 区 -->
        <div class="diff-section">
          <div class="diff-header">
            <span class="diff-title">变更内容</span>
            <el-button size="small" text :loading="loadingDiff" @click="loadDiff">
              {{ diff ? '刷新 Diff' : '加载 Diff' }}
            </el-button>
          </div>
          <div v-if="loadingDiff" style="padding:16px 0"><el-skeleton :rows="3" animated /></div>
          <div v-else-if="!diff" class="diff-empty">点击「加载 Diff」查看文档变更</div>

          <!-- M0.5: 仅保留 git unified diff(legacy document diff 已删除) -->
          <template v-else>
            <div v-if="diff.commitLog" class="git-log-section">
              <div class="diff-panel-label">提交记录</div>
              <pre class="git-log">{{ diff.commitLog }}</pre>
            </div>
            <div v-if="parsedFiles.length" class="file-list">
              <div class="diff-panel-label">涉及文件（{{ parsedFiles.length }}）</div>
              <el-tag v-for="f in parsedFiles" :key="f.path" size="small" style="margin-right:8px;margin-bottom:8px">{{ f.path }}</el-tag>
            </div>
            <div v-if="diff.error" class="diff-empty">{{ diff.error }}</div>
            <div v-else-if="!diff.gitDiff" class="diff-empty">暂无 git diff（分支可能尚未推送）</div>
            <div v-else class="file-diff-list">
              <details v-for="f in parsedFiles" :key="f.path" class="diff-details" open>
                <summary>{{ f.path }}</summary>
                <pre class="git-diff-unified">{{ f.patch }}</pre>
              </details>
            </div>
          </template>
        </div>

        <!-- 审核操作区 -->
        <div v-if="activePR.status === 'open' || activePR.status === 'approved'" class="review-section">
          <div class="review-title">审核操作</div>
          <el-input
            v-model="reviewComment"
            type="textarea"
            :rows="3"
            placeholder="审核意见（可选）"
            style="margin-bottom: 12px"
          />
          <div class="review-actions">
            <el-button
              type="success"
              :loading="reviewing"
              @click="handleReview('approved')"
            >批准</el-button>
            <el-button
              :loading="reviewing"
              @click="handleReview('changes_requested')"
            >要求修改</el-button>
            <el-button
              type="danger"
              :loading="reviewing"
              @click="handleReview('rejected')"
            >拒绝</el-button>
            <el-button
              v-if="activePR.status === 'approved'"
              type="primary"
              :loading="merging"
              @click="handleMerge"
            >合并到共享空间</el-button>
          </div>
        </div>

        <!-- 已合并/拒绝状态提示 -->
        <el-alert
          v-else-if="activePR.status === 'merged'"
          type="success"
          :closable="false"
          title="PR 已合并"
          :description="`合并人：${activePR.mergedByPersonId ?? '—'}  时间：${formatDateTime(activePR.mergedAt ?? '')}`"
          style="margin-top: 16px"
        />
        <el-alert
          v-else-if="activePR.status === 'rejected'"
          type="error"
          :closable="false"
          title="PR 已拒绝"
          style="margin-top: 16px"
        />

        <!-- 审核历史 -->
        <div v-if="reviews.length" class="review-history">
          <div class="review-title">审核历史</div>
          <el-timeline>
            <el-timeline-item
              v-for="r in reviews"
              :key="r.id"
              :timestamp="formatDateTime(r.createdAt)"
              :type="reviewTimelineType(r.decision)"
            >
              <div class="review-record">
                <el-tag size="small" :type="reviewTagType(r.decision)">{{ reviewDecisionLabel(r.decision) }}</el-tag>
                <span class="review-reviewer">by {{ r.reviewerPersonName || r.reviewerPersonId }}</span>
                <div v-if="r.comment" class="review-comment">{{ r.comment }}</div>
              </div>
            </el-timeline-item>
          </el-timeline>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  listCompanies,
  listGlobalWorkspacePushRequests,
  reviewWorkspacePushRequest,
  listWorkspacePushRequestReviews,
  mergeWorkspacePushRequest,
  getWorkspacePRDiff,
} from '@/api/companies'
import { useIdentityStore } from '@/stores/identity'
import type {
  CompanyDTO,
  WorkspaceGlobalPushRequestDTO,
  WorkspacePushRequestDTO,
  WorkspaceReviewDTO,
  WorkspacePRDiffDTO,
} from '@claw/shared'

const identityStore = useIdentityStore()
const loading = ref(false)
const companies = ref<CompanyDTO[]>([])
const rows = ref<WorkspaceGlobalPushRequestDTO[]>([])

const filters = reactive<{
  companyId?: string
  status?: WorkspacePushRequestDTO['status']
}>({})

// ── Drawer state ──────────────────────────────────────────────────────────────
const drawerVisible = ref(false)
const activePR      = ref<WorkspaceGlobalPushRequestDTO | null>(null)
const reviews       = ref<WorkspaceReviewDTO[]>([])
const diff          = ref<WorkspacePRDiffDTO | null>(null)
const loadingDiff   = ref(false)
const reviewComment = ref('')
const reviewing     = ref(false)
const merging       = ref(false)
const parsedFiles = computed(() => {
  const raw = diff.value?.gitDiff
  if (!raw) return [] as Array<{ path: string; patch: string }>
  const lines = raw.split('\n')
  const files: Array<{ path: string; patch: string[] }> = []
  let current: { path: string; patch: string[] } | null = null
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      if (current) files.push(current)
      const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/)
      current = { path: m?.[2] || m?.[1] || 'unknown', patch: [line] }
      continue
    }
    if (current) current.patch.push(line)
  }
  if (current) files.push(current)
  return files.map((f) => ({ path: f.path, patch: f.patch.join('\n') }))
})

// ── Helpers ──────────────────────────────────────────────────────────────────

function statusTagType(status: WorkspacePushRequestDTO['status']): 'success' | 'primary' | 'danger' | 'info' | 'warning' {
  if (status === 'approved') return 'success'
  if (status === 'merged')   return 'primary'
  if (status === 'rejected') return 'danger'
  return 'info'
}

function statusLabel(status: string) {
  return ({ open: 'Open', approved: 'Approved', merged: 'Merged', rejected: 'Rejected' } as any)[status] ?? status
}

function formatDateTime(d: Date | string | null | undefined) {
  if (!d) return '—'
  return new Date(d).toLocaleString('zh-CN')
}

function reviewDecisionLabel(d: string) {
  return ({ approved: '批准', changes_requested: '要求修改', rejected: '拒绝' } as any)[d] ?? d
}

function reviewTagType(d: string): 'success' | 'warning' | 'danger' {
  return ({ approved: 'success', changes_requested: 'warning', rejected: 'danger' } as any)[d] ?? 'info'
}

function reviewTimelineType(d: string): 'success' | 'warning' | 'danger' | 'primary' {
  return ({ approved: 'success', changes_requested: 'warning', rejected: 'danger' } as any)[d] ?? 'primary'
}

// ── Actions ──────────────────────────────────────────────────────────────────

async function refresh() {
  loading.value = true
  try {
    rows.value = await listGlobalWorkspacePushRequests({
      companyId: filters.companyId,
      status: filters.status,
    })
  } finally {
    loading.value = false
  }
}

async function openDetail(row: WorkspaceGlobalPushRequestDTO) {
  activePR.value = row
  drawerVisible.value = true
  reviewComment.value = ''
  diff.value = null
  reviews.value = await listWorkspacePushRequestReviews(row.companyId, row.id)
}

async function loadDiff() {
  if (!activePR.value) return
  loadingDiff.value = true
  try {
    diff.value = await getWorkspacePRDiff(activePR.value.companyId, activePR.value.id)
  } catch {
    ElMessage.warning('无法加载 Diff（PR 可能尚未推送）')
    diff.value = { pushRequestId: activePR.value.id, projectId: null, projectName: null, mode: 'git', gitDiff: '', commitLog: '', sourceBranch: activePR.value.sourceBranch, targetRef: activePR.value.targetRef }
  } finally {
    loadingDiff.value = false
  }
}

async function handleReview(decision: 'approved' | 'changes_requested' | 'rejected') {
  const reviewerPersonId = identityStore.personId
  if (!reviewerPersonId) {
    ElMessage.warning('请先在「身份」中设置你的 Person')
    return
  }
  if (decision === 'rejected') {
    await ElMessageBox.confirm('确认拒绝这个 PR？', '拒绝 PR', { confirmButtonText: '拒绝', cancelButtonText: '取消', type: 'warning' })
  }
  reviewing.value = true
  try {
    const result = await reviewWorkspacePushRequest(activePR.value!.companyId, activePR.value!.id, {
      reviewerPersonId,
      decision,
      comment: reviewComment.value || undefined,
    })
    activePR.value = { ...activePR.value!, ...result }
    reviews.value = result.reviews ?? reviews.value
    const row = rows.value.find((r) => r.id === activePR.value!.id)
    if (row) Object.assign(row, result)
    ElMessage.success(decision === 'approved' ? 'PR 已批准' : decision === 'rejected' ? 'PR 已拒绝' : '已要求修改')
    reviewComment.value = ''
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '操作失败')
  } finally {
    reviewing.value = false
  }
}

async function handleMerge() {
  const mergedByPersonId = identityStore.personId
  if (!mergedByPersonId) {
    ElMessage.warning('请先在「身份」中设置你的 Person')
    return
  }
  await ElMessageBox.confirm('确认将 PR 合并到共享空间？此操作会将文档变更同步到公司项目。', '合并 PR', {
    confirmButtonText: '合并',
    cancelButtonText: '取消',
    type: 'warning',
  })
  merging.value = true
  try {
    const result = await mergeWorkspacePushRequest(activePR.value!.companyId, activePR.value!.id, { mergedByPersonId })
    activePR.value = { ...activePR.value!, ...result }
    const row = rows.value.find((r) => r.id === activePR.value!.id)
    if (row) Object.assign(row, result)
    const extra = (result as any).sharedSnapshotId ? `共享快照 ID：${(result as any).sharedSnapshotId}` : `合并至 ${(result as any).mergedRef ?? result.targetRef}`
    ElMessage.success(`PR 已合并！${extra}`)
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '合并失败')
  } finally {
    merging.value = false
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
  max-width: 1600px;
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

.table-card { padding: 0; overflow: hidden; }

.cell-project { font-size: 13px; color: var(--color-text-primary); }
.cell-branch  { font-size: 11px; color: var(--color-text-tertiary); font-family: monospace; margin-top: 2px; }

/* ── Drawer ─────────────────────────────────────────────────────────────────── */
.drawer-body { padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-5); }

.pr-desc { margin-bottom: 0; }
.pr-desc code { font-size: 12px; background: var(--color-border-light); padding: 1px 4px; border-radius: 3px; }

/* ── Diff ────────────────────────────────────────────────────────────────── */
.diff-section { background: var(--color-bg-base); border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: var(--space-4); }
.diff-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-3); }
.diff-title { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.diff-empty { font-size: 13px; color: var(--color-text-tertiary); padding: var(--space-4) 0; text-align: center; }
.diff-list { display: flex; flex-direction: column; gap: var(--space-4); }
.diff-item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; }
.diff-item-header { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); background: var(--color-border-light); }
.diff-item-title { flex: 1; font-size: 13px; font-weight: 500; }
.diff-panels { display: grid; grid-template-columns: 1fr 1fr; }
.diff-panel { padding: var(--space-3); }
.diff-before { border-right: 1px solid var(--color-border); background: rgba(239, 68, 68, 0.04); }
.diff-after  { background: rgba(16, 185, 129, 0.04); }
.diff-panel-label { font-size: 11px; font-weight: 600; color: var(--color-text-tertiary); text-transform: uppercase; margin-bottom: var(--space-2); }
.diff-content { font-size: 12px; font-family: monospace; white-space: pre-wrap; word-break: break-all; margin: 0; max-height: 200px; overflow-y: auto; color: var(--color-text-secondary); }

/* ── Git unified diff ───────────────────────────────────────────────────── */
.git-log-section { margin-bottom: var(--space-3); }
.git-log {
  font-family: monospace;
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-border-light);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  margin: 0;
  white-space: pre-wrap;
}
.git-diff-unified {
  font-family: monospace;
  font-size: 12px;
  line-height: 1.6;
  padding: var(--space-3);
  background: var(--color-bg-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow-x: auto;
  overflow-y: auto;
  max-height: calc(100vh - 320px);
  white-space: pre;
  margin: 0;
  color: var(--color-text-secondary);
}
.diff-details > summary { cursor: pointer; margin-bottom: var(--space-2); color: var(--color-text-secondary); font-size: 12px; }

/* ── Review section ─────────────────────────────────────────────────────── */
.review-section { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: var(--space-4); }
.review-title { font-size: 13px; font-weight: 600; color: var(--color-text-primary); margin-bottom: var(--space-3); }
.review-actions { display: flex; gap: var(--space-2); flex-wrap: wrap; }

/* ── Review history ─────────────────────────────────────────────────────── */
.review-history { padding-top: var(--space-2); }
.review-record { display: flex; align-items: flex-start; gap: var(--space-2); flex-wrap: wrap; }
.review-reviewer { font-size: 12px; color: var(--color-text-secondary); }
.review-comment { width: 100%; font-size: 12px; color: var(--color-text-secondary); margin-top: 4px; font-style: italic; }
</style>
