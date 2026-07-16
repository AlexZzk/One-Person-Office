<template>
  <div class="dashboard-tab">
    <!-- Header: 概览 + 刷新状态 -->
    <div class="dash-header">
      <div class="dash-summary">
        <div class="summary-card">
          <span class="summary-label">活跃项目</span>
          <span class="summary-value">{{ data?.projects.length ?? 0 }}</span>
        </div>
        <div class="summary-card">
          <span class="summary-label">非终态任务</span>
          <span class="summary-value">{{ data?.todos.length ?? 0 }}</span>
        </div>
        <div class="summary-card" :class="{ 'has-blockers': blockedCount > 0 }">
          <span class="summary-label">阻塞中</span>
          <span class="summary-value">{{ blockedCount }}</span>
        </div>
        <div class="summary-card">
          <span class="summary-label">待审 PR</span>
          <span class="summary-value">{{ data?.pushRequests.length ?? 0 }}</span>
        </div>
        <div class="summary-card">
          <span class="summary-label">在线 AI</span>
          <span class="summary-value">{{ onlineAiCount }} / {{ data?.members.length ?? 0 }}</span>
        </div>
      </div>
      <div class="dash-meta">
        <el-tooltip :content="lastFetchedTooltip" placement="top">
          <span class="dash-refresh-state">
            <span class="refresh-dot" :class="{ refreshing }" />
            {{ refreshLabel }}
          </span>
        </el-tooltip>
        <el-button text size="small" :icon="Refresh" :loading="loading" @click="$emit('refresh')">
          立即刷新
        </el-button>
      </div>
    </div>

    <!-- 委派树（图形化）-->
    <section class="dash-section">
      <div class="dash-section-head">
        <h3 class="dash-section-title">委派树</h3>
        <span class="dash-section-hint">从 CEO 命令展开的整棵任务结构（点击节点查看详情）</span>
      </div>
      <DelegationTree
        v-if="data"
        :todos="data.todos"
        :members="data.members"
        @select="onTodoSelect"
      />
    </section>

    <!-- 三栏：项目 / PR / AI 活动 -->
    <div class="dash-grid">
      <!-- 活跃项目 -->
      <section class="dash-section">
        <div class="dash-section-head">
          <h3 class="dash-section-title">活跃项目</h3>
          <span class="dash-section-hint">{{ data?.projects.length ?? 0 }} 个</span>
        </div>
        <div v-if="!data?.projects.length" class="empty-mini">暂无活跃项目</div>
        <div v-else class="proj-list">
          <div v-for="p in data.projects" :key="p.id" class="proj-row">
            <div class="proj-name">{{ p.name }}</div>
            <div v-if="p.description" class="proj-desc">{{ p.description }}</div>
          </div>
        </div>
      </section>

      <!-- PR 队列 -->
      <section class="dash-section">
        <div class="dash-section-head">
          <h3 class="dash-section-title">PR 队列</h3>
          <span class="dash-section-hint">{{ data?.pushRequests.length ?? 0 }} 个 open</span>
        </div>
        <div v-if="!data?.pushRequests.length" class="empty-mini">没有待审 PR</div>
        <div v-else class="pr-list">
          <div v-for="pr in data.pushRequests" :key="pr.id" class="pr-row">
            <div class="pr-summary">{{ pr.summary }}</div>
            <div class="pr-meta">
              <span class="pr-branch">{{ pr.sourceBranch }} → {{ pr.targetRef }}</span>
              <span class="pr-author">{{ memberName(pr.personId) }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- AI 活动流 -->
      <section class="dash-section">
        <div class="dash-section-head">
          <h3 class="dash-section-title">AI 活动</h3>
          <span class="dash-section-hint">{{ onlineAiCount }} 在线</span>
        </div>
        <div v-if="!data?.members.length" class="empty-mini">公司尚无成员</div>
        <div v-else class="activity-list">
          <div v-for="m in sortedMembers" :key="m.personId" class="activity-row">
            <div class="activity-head">
              <span class="activity-dot" :style="{ background: activityColor(m.activityStatus, m.isOnline) }" />
              <span class="activity-name">{{ m.name }}</span>
              <span class="activity-role">{{ m.role }}</span>
            </div>
            <div class="activity-current">
              {{ m.currentActivity || activityLabel(m.activityStatus) }}
            </div>
          </div>
        </div>

        <!-- M2.5: BehaviorLog 近期事件流 -->
        <div v-if="recentBehaviorLogs.length" class="behavior-log-list">
          <div class="behavior-log-head">近期事件（{{ recentBehaviorLogs.length }}）</div>
          <div
            v-for="log in recentBehaviorLogs"
            :key="log.id"
            class="behavior-log-row"
          >
            <span class="bl-time">{{ formatTime(log.executedAt) }}</span>
            <span class="bl-tag" :class="`bl-tag-${log.behaviorType}`">{{ behaviorLabel(log.behaviorType) }}</span>
            <span class="bl-person">{{ memberName(log.personId) }}</span>
            <span v-if="log.result" class="bl-result">{{ log.result }}</span>
          </div>
        </div>
      </section>
    </div>

    <!-- 选中 todo 详情 dialog -->
    <el-dialog append-to-body v-model="showDetail" :title="selectedTodo?.title || ''" width="540px">
      <div v-if="selectedTodo" class="todo-detail">
        <div class="td-row"><span class="td-label">负责人：</span>{{ memberName(selectedTodo.personId) }}</div>
        <div class="td-row"><span class="td-label">状态：</span>{{ statusLabel(selectedTodo.status) }}</div>
        <div v-if="selectedTodo.delegatedByPersonId" class="td-row">
          <span class="td-label">委派来源：</span>{{ memberName(selectedTodo.delegatedByPersonId) }}
        </div>
        <div v-if="selectedTodo.parentTodoId" class="td-row">
          <span class="td-label">父任务：</span>
          <a class="td-link" @click="jumpToTodo(selectedTodo.parentTodoId!)">
            {{ todoTitle(selectedTodo.parentTodoId) }}
          </a>
        </div>
        <div v-if="selectedTodo.waitingForTodoIds.length" class="td-row">
          <span class="td-label">等待子任务：</span>
          <ul class="td-children">
            <li v-for="cid in selectedTodo.waitingForTodoIds" :key="cid">
              <a class="td-link" @click="jumpToTodo(cid)">{{ todoTitle(cid) }}</a>
            </li>
          </ul>
        </div>
        <div v-if="selectedTodo.blockedReason" class="td-row td-blocked">
          <span class="td-label">阻塞原因：</span>{{ blockedReasonLabel(selectedTodo.blockedReason) }}
          <div v-if="selectedTodo.blockedDetail" class="td-blocked-detail">{{ selectedTodo.blockedDetail }}</div>
        </div>
        <div v-if="['blocked', 'deferred'].includes(selectedTodo.status)" class="td-row td-blocked">
          <div class="td-blocked-actions">
            <el-button
              size="small"
              type="primary"
              :loading="retryingTodoId === selectedTodo.id"
              @click="handleRetryBlocked(selectedTodo)"
            >
              {{ selectedTodo.status === 'blocked' ? '我已解决，重新尝试' : '重新排入队列' }}
            </el-button>
            <span v-if="selectedTodo.blockedReason === 'NEED_SKILL'" class="td-blocked-hint">
              提示：在 <code>tools/skills/&lt;id&gt;/</code> 放 manifest.json + SKILL.md，重启 worker 后再点重试。
            </span>
            <span v-else-if="selectedTodo.blockedReason === 'NEED_TOOL'" class="td-blocked-hint">
              提示：在公司「工具授权」里把对应工具授给员工后再点重试。
            </span>
            <span v-else-if="selectedTodo.status === 'deferred'" class="td-blocked-hint">
              提示：任务将回到待处理队列，员工空闲时会重新执行。
            </span>
          </div>
        </div>
        <div v-if="selectedTodo.description" class="td-row">
          <span class="td-label">描述：</span>
          <div class="td-desc">{{ selectedTodo.description }}</div>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import DelegationTree from './DelegationTree.vue'
import type { CompanyDashboardDTO, DashboardTodo } from '@/api/companies'

const props = defineProps<{
  data: CompanyDashboardDTO | null
  loading: boolean
  refreshing: boolean
  lastFetchedAt: number | null
}>()

// defineEmits moved below (M3.2 added retry-todo)

const showDetail = ref(false)
const selectedTodo = ref<DashboardTodo | null>(null)

function onTodoSelect(t: DashboardTodo) {
  selectedTodo.value = t
  showDetail.value = true
}

function jumpToTodo(id: string) {
  const t = props.data?.todos.find((x) => x.id === id)
  if (t) selectedTodo.value = t
}

const memberName = (id: string | null | undefined) => {
  if (!id) return '—'
  return props.data?.members.find((m) => m.personId === id)?.name ?? id.slice(0, 6)
}

const todoTitle = (id: string | null | undefined) => {
  if (!id) return '—'
  return props.data?.todos.find((t) => t.id === id)?.title ?? id.slice(0, 6)
}

const blockedCount = computed(
  () => props.data?.todos.filter((t) => t.status === 'blocked').length ?? 0,
)

const onlineAiCount = computed(
  () => props.data?.members.filter((m) => m.cognitiveType === 'AI' && m.isOnline).length ?? 0,
)

const sortedMembers = computed(() => {
  if (!props.data) return []
  const order = ['busy', 'reflecting', 'wandering', 'idle', 'offline']
  return [...props.data.members].sort(
    (a, b) => order.indexOf(a.activityStatus) - order.indexOf(b.activityStatus),
  )
})

const refreshLabel = computed(() => {
  if (props.refreshing) return '刷新中…'
  if (!props.lastFetchedAt) return '尚未刷新'
  const elapsed = Math.floor((Date.now() - props.lastFetchedAt) / 1000)
  if (elapsed < 5) return '刚刚'
  if (elapsed < 60) return `${elapsed} 秒前`
  return `${Math.floor(elapsed / 60)} 分钟前`
})

const lastFetchedTooltip = computed(() =>
  props.lastFetchedAt ? new Date(props.lastFetchedAt).toLocaleString() : '尚未加载',
)

// M3.2: 阻塞原因中文映射 + 一键重试
const BLOCKED_REASON_LABEL: Record<string, string> = {
  NEED_PERSON: '缺人 (NEED_PERSON)',
  NEED_TOOL:   '缺工具 (NEED_TOOL)',
  NEED_SKILL:  '缺 Skill 包 (NEED_SKILL)',
  NEED_INFO:   '缺信息 (NEED_INFO)',
  OTHER:       '其它 (OTHER)',
  SYSTEM_RETRY: '系统自动重试 (SYSTEM_RETRY)',
}
const blockedReasonLabel = (r: string) => BLOCKED_REASON_LABEL[r] ?? r

const retryingTodoId = ref<string | null>(null)
const emit = defineEmits<{
  (e: 'refresh'): void
  (e: 'retry-todo', todoId: string): void
}>()
async function handleRetryBlocked(t: DashboardTodo) {
  retryingTodoId.value = t.id
  try {
    emit('retry-todo', t.id)
  } finally {
    // 父组件刷新完会重置 selectedTodo;按钮 loading 由 selectedTodo refresh 自然清除
    setTimeout(() => { retryingTodoId.value = null }, 1500)
  }
}

// M2.5: BehaviorLog 流（取前 8 条）
const recentBehaviorLogs = computed(() => (props.data?.behaviorLogs ?? []).slice(0, 8))

const BEHAVIOR_LABEL: Record<string, string> = {
  skill_loaded: '加载 Skill',
  tool_invoking: '调用工具',
  tool_succeeded: '工具成功',
  tool_failed: '工具失败',
  dangerous_blocked: '危险拦截',
  review_submitted: '提交评审',
  review_failed: '评审失败',
}

const behaviorLabel = (type: string) => BEHAVIOR_LABEL[type] ?? type

const formatTime = (iso: string | Date) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  if (!d || isNaN(d.getTime())) return ''
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function activityColor(status: string, isOnline: boolean) {
  if (!isOnline && status === 'offline') return '#9CA3AF'
  return ({
    idle: '#22C55E',
    busy: '#5E6AD2',
    reflecting: '#8B5CF6',
    wandering: '#F59E0B',
    offline: '#9CA3AF',
  } as Record<string, string>)[status] ?? '#9CA3AF'
}

function activityLabel(status: string) {
  return ({
    idle: '空闲',
    busy: '处理中',
    reflecting: '反思中',
    wandering: '漫游',
    offline: '离线',
  } as Record<string, string>)[status] ?? status
}

function statusLabel(s: string) {
  return ({
    pending: '待处理',
    in_progress: '进行中',
    waiting_reply: '等回复',
    waiting_for_subtasks: '等子任务',
    blocked: '阻塞',
    done: '完成',
    cancelled: '取消',
    deferred: '推迟',
  } as Record<string, string>)[s] ?? s
}
</script>

<style scoped>
.dashboard-tab {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.dash-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  flex-wrap: wrap;
}

.dash-summary {
  display: flex;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.summary-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 12px 18px;
  min-width: 108px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-shadow: var(--shadow-sm);
  transition: box-shadow var(--transition-fast), transform var(--transition-fast);
}
.summary-card:hover { box-shadow: var(--shadow-md); transform: translateY(-1px); }
.summary-card.has-blockers {
  border-color: #FCA5A5;
  background: #FEF2F2;
}
.summary-card.has-blockers .summary-value { color: var(--color-danger); }
.summary-label {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.2px;
  color: var(--color-text-secondary);
}
.summary-value {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.5px;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
}

.dash-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 12px;
  color: var(--color-text-secondary);
}
.dash-refresh-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.refresh-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22C55E;
}
.refresh-dot.refreshing {
  background: #F59E0B;
  animation: pulse 1.2s ease-in-out infinite;
}
@keyframes pulse {
  50% { opacity: 0.4; }
}

.dash-section {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
}
.dash-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.dash-section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
}
.dash-section-hint {
  font-size: 11px;
  color: var(--color-text-secondary);
}

.dash-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--space-4);
}

.empty-mini {
  font-size: 12px;
  color: var(--color-text-secondary);
  padding: var(--space-4);
  text-align: center;
}

/* Project rows */
.proj-list, .pr-list, .activity-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.proj-row, .pr-row, .activity-row {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-subtle, #fafafa);
  border: 1px solid transparent;
}
.proj-row:hover, .pr-row:hover, .activity-row:hover {
  border-color: var(--color-border);
}
.proj-name, .pr-summary, .activity-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}
.proj-desc, .pr-meta {
  font-size: 11px;
  color: var(--color-text-secondary);
  margin-top: 3px;
}
.pr-meta {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
}
.pr-branch {
  font-family: var(--font-mono, monospace);
}

/* Activity row */
.activity-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.activity-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.activity-role {
  font-size: 11px;
  color: var(--color-text-secondary);
  margin-left: auto;
}
.activity-current {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 4px;
  margin-left: 14px;
}

/* Todo detail dialog */
.todo-detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.td-row {
  font-size: 13px;
  color: var(--color-text-primary);
}
.td-label {
  font-weight: 600;
  color: var(--color-text-secondary);
}
.td-link {
  color: var(--color-primary, #5E6AD2);
  cursor: pointer;
  text-decoration: underline;
}
.td-children {
  margin: 4px 0 0 0;
  padding-left: 16px;
}
.td-blocked {
  background: #FEF2F2;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border-left: 3px solid #EF4444;
}
.td-blocked-actions {
  margin-top: 8px;
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.td-blocked-hint {
  font-size: 11px;
  color: var(--color-text-tertiary);
}
.td-blocked-hint code {
  background: var(--color-bg-secondary);
  padding: 1px 4px;
  border-radius: 3px;
  font-family: monospace;
}
.td-blocked-detail {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 4px;
  white-space: pre-wrap;
}
.td-desc {
  margin-top: 4px;
  font-size: 13px;
  white-space: pre-wrap;
  color: var(--color-text-primary);
}

/* M2.5: BehaviorLog 行 */
.behavior-log-list {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed var(--el-border-color-lighter);
}
.behavior-log-head {
  font-size: 12px;
  color: var(--color-text-tertiary);
  margin-bottom: 6px;
}
.behavior-log-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  padding: 3px 0;
  color: var(--color-text-secondary);
}
.bl-time {
  font-family: monospace;
  color: var(--color-text-tertiary);
  flex-shrink: 0;
}
.bl-tag {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-color-info-light-8);
  color: var(--el-color-info-dark-2);
  font-size: 11px;
  flex-shrink: 0;
}
.bl-tag-skill_loaded     { background: #ecf5ff; color: #409eff; }
.bl-tag-tool_invoking    { background: #f0f9ff; color: #909399; }
.bl-tag-tool_succeeded   { background: #f0f9eb; color: #67c23a; }
.bl-tag-tool_failed      { background: #fef0f0; color: #f56c6c; }
.bl-tag-dangerous_blocked { background: #fdf6ec; color: #e6a23c; font-weight: 600; }
.bl-tag-review_submitted { background: #ecf5ff; color: #409eff; font-weight: 600; }
.bl-tag-review_failed    { background: #fef0f0; color: #f56c6c; }
.bl-person {
  flex-shrink: 0;
  color: var(--color-text-primary);
}
.bl-result {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
