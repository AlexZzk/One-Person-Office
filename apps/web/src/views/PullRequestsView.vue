<template>
  <div class="pull-requests-view">
    <div class="page-header">
      <div>
        <h1 class="page-title">交付审核</h1>
        <p class="page-subtitle">按公司与项目统一查看所有 Workspace PR</p>
      </div>
      <el-button :icon="Refresh" @click="refresh" :loading="loading">刷新</el-button>
    </div>

    <!-- 筛选栏 -->
    <div class="filter-bar card">
      <el-select v-model="filters.companyId" clearable placeholder="公司" style="width: 200px" @change="refresh">
        <el-option v-for="c in companies" :key="c.id" :label="c.name" :value="c.id" />
      </el-select>
      <!-- UX: 状态用一键 pill 切换 (审核收件箱高频操作), 筛选即时生效 -->
      <div class="status-pills">
        <button
          v-for="opt in STATUS_PILLS" :key="opt.value ?? 'all'"
          class="status-pill" :class="{ active: filters.status === opt.value }"
          @click="filters.status = opt.value; refresh()"
        >{{ opt.label }}</button>
      </div>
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
    <el-drawer append-to-body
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
            <div v-if="diff.error" class="diff-empty">{{ diff.error }}</div>
            <div v-else-if="!diff.gitDiff" class="diff-empty">暂无 git diff（分支可能尚未推送）</div>
            <div v-else-if="!diffFiles.length" class="diff-empty">暂无可展示的文本 diff（二进制文件会被忽略）</div>
            <div v-else class="files-changed-layout">
              <aside class="changed-files-panel">
                <div class="diff-panel-label">涉及文件（{{ diffFiles.length }}）</div>
                <button
                  v-for="file in diffFiles"
                  :key="file.path"
                  class="changed-file-item"
                  :class="{ active: selectedFilePath === file.path }"
                  @click="selectedFilePath = file.path"
                >
                  {{ file.path }}
                </button>
              </aside>
              <section class="split-diff-panel">
                <div class="split-diff-header">
                  <strong>{{ activeDiffFile?.path }}</strong>
                </div>
                <div class="split-grid labels-row">
                  <div class="pane-label">{{ activePR?.targetRef || '目标分支' }}</div>
                  <div class="pane-label">{{ activePR?.sourceBranch || '当前提交' }}</div>
                </div>
                <div class="split-grid diff-lines">
                  <div class="diff-pane">
                    <div
                      v-for="(row, idx) in activeDiffFile?.rows || []"
                      :key="`left-${idx}`"
                      class="diff-line"
                      :class="lineClass(row.type)"
                    >
                      <span class="ln">{{ row.leftNo ?? '' }}</span>
                      <span class="sign">{{ leftSign(row.type) }}</span>
                      <code>{{ row.leftText }}</code>
                    </div>
                  </div>
                  <div class="diff-pane">
                    <div
                      v-for="(row, idx) in activeDiffFile?.rows || []"
                      :key="`right-${idx}`"
                      class="diff-line"
                      :class="lineClass(row.type)"
                    >
                      <span class="ln">{{ row.rightNo ?? '' }}</span>
                      <span class="sign">{{ rightSign(row.type) }}</span>
                      <code>{{ row.rightText }}</code>
                    </div>
                  </div>
                </div>
              </section>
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
import { Refresh } from '@element-plus/icons-vue'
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

const STATUS_PILLS: Array<{ label: string; value: import('@claw/shared').WorkspacePushRequestStatus | undefined }> = [
  { label: '全部', value: undefined },
  { label: '待审核', value: 'open' },
  { label: '已批准', value: 'approved' },
  { label: '已合并', value: 'merged' },
  { label: '已拒绝', value: 'rejected' },
]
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

type DiffRow = {
  type: 'context' | 'add' | 'delete' | 'modify'
  leftNo: number | null
  rightNo: number | null
  leftText: string
  rightText: string
}

const diffFiles = computed(() => parsedFiles.value.map((f) => parseDiffFile(f.path, f.patch)).filter((f) => !f.isBinary))
const selectedFilePath = ref('')
const activeDiffFile = computed(() => diffFiles.value.find((f) => f.path === selectedFilePath.value) ?? diffFiles.value[0] ?? null)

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
  selectedFilePath.value = ''
  // 关联公司可能已被删除 → silent: 不弹全局 toast, 由这里给原位提示.
  try {
    reviews.value = await listWorkspacePushRequestReviews(row.companyId, row.id)
  } catch (err: any) {
    reviews.value = []
    const code = err?.response?.status
    if (code === 404) {
      ElMessage.warning(`无法加载评审记录: 关联公司 "${row.companyName || row.companyId}" 可能已被删除`)
    } else {
      ElMessage.warning(`加载评审失败: ${err?.response?.data?.message ?? err?.message ?? '未知错误'}`)
    }
  }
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
  if (diffFiles.value.length && !selectedFilePath.value) {
    selectedFilePath.value = diffFiles.value[0].path
  }
}

function parseDiffFile(path: string, patch: string) {
  const lines = patch.split('\n')
  const isBinary = lines.some((l) => l.startsWith('Binary files ') || l.includes('GIT binary patch'))
  if (isBinary) return { path, isBinary: true, rows: [] as DiffRow[] }
  let leftNo = 0
  let rightNo = 0
  const rows: DiffRow[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const hunk = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/)
    if (hunk) {
      leftNo = Number(hunk[1])
      rightNo = Number(hunk[2])
      continue
    }
    if (!line || line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) continue
    if (line.startsWith('-') && i + 1 < lines.length && lines[i + 1].startsWith('+')) {
      rows.push({ type: 'modify', leftNo, rightNo, leftText: line.slice(1), rightText: lines[i + 1].slice(1) })
      leftNo += 1
      rightNo += 1
      i += 1
      continue
    }
    if (line.startsWith('-')) {
      rows.push({ type: 'delete', leftNo, rightNo: null, leftText: line.slice(1), rightText: '' })
      leftNo += 1
      continue
    }
    if (line.startsWith('+')) {
      rows.push({ type: 'add', leftNo: null, rightNo, leftText: '', rightText: line.slice(1) })
      rightNo += 1
      continue
    }
    if (line.startsWith(' ')) {
      rows.push({ type: 'context', leftNo, rightNo, leftText: line.slice(1), rightText: line.slice(1) })
      leftNo += 1
      rightNo += 1
    }
  }
  return { path, isBinary: false, rows }
}

function lineClass(type: DiffRow['type']) {
  return `line-${type}`
}
function leftSign(type: DiffRow['type']) {
  return type === 'delete' || type === 'modify' ? '-' : type === 'add' ? '' : ' '
}
function rightSign(type: DiffRow['type']) {
  return type === 'add' || type === 'modify' ? '+' : type === 'delete' ? '' : ' '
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

.status-pills { display: flex; gap: var(--space-1); }
.status-pill {
  padding: 6px 14px;
  border-radius: var(--radius-full);
  border: 1px solid var(--glass-border);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: 12px; font-weight: 500;
  cursor: pointer;
  transition: all var(--transition-fast);
}
.status-pill:hover { border-color: var(--color-primary); color: var(--color-primary); }
.status-pill.active {
  background: linear-gradient(120deg, var(--color-primary-light), var(--color-primary));
  border-color: transparent;
  color: #fff;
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
.files-changed-layout { display: grid; grid-template-columns: 280px 1fr; gap: var(--space-3); min-height: 420px; }
.changed-files-panel { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: var(--space-2); overflow-y: auto; max-height: calc(100vh - 340px); }
.changed-file-item { width: 100%; text-align: left; border: none; background: transparent; padding: 8px; border-radius: 6px; cursor: pointer; font-size: 12px; color: var(--color-text-secondary); font-family: monospace; }
.changed-file-item:hover, .changed-file-item.active { background: var(--color-border-light); color: var(--color-text-primary); }
.split-diff-panel { border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; }
.split-diff-header { padding: 10px 12px; border-bottom: 1px solid var(--color-border); background: var(--color-bg-surface); }
.split-grid { display: grid; grid-template-columns: 1fr 1fr; }
.labels-row { border-bottom: 1px solid var(--color-border); }
.pane-label { font-size: 11px; padding: 8px 10px; color: var(--color-text-tertiary); text-transform: uppercase; }
.pane-label:first-child { border-right: 1px solid var(--color-border); }
.diff-lines { max-height: calc(100vh - 410px); overflow: auto; }
.diff-pane:first-child { border-right: 1px solid var(--color-border); }
.diff-line { display: grid; grid-template-columns: 52px 24px 1fr; font-family: monospace; font-size: 12px; line-height: 1.6; }
.diff-line .ln { color: var(--color-text-tertiary); text-align: right; padding-right: 8px; user-select: none; border-right: 1px solid var(--color-border-light); }
.diff-line .sign { text-align: center; color: var(--color-text-tertiary); }
.diff-line code { display: block; white-space: pre; margin: 0; padding-right: 8px; color: var(--color-text-secondary); }
.line-add { background: rgba(22, 163, 74, 0.12); }
.line-delete { background: rgba(220, 38, 38, 0.12); }
.line-modify { background: rgba(245, 158, 11, 0.14); }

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
