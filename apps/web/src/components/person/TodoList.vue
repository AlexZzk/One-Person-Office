<template>
  <div class="todo-list">
    <div class="todo-header">
      <el-radio-group v-model="filter" size="small" @change="load">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button value="pending">待处理</el-radio-button>
        <el-radio-button value="in_progress">进行中</el-radio-button>
        <el-radio-button value="waiting_reply">等待回复</el-radio-button>
        <el-radio-button value="done">已完成</el-radio-button>
        <el-radio-button value="deferred">已延期</el-radio-button>
      </el-radio-group>
      <span class="todo-count">{{ todos.length }} 项</span>
    </div>

    <div v-if="loading" class="todo-loading">
      <el-skeleton :rows="3" animated />
    </div>

    <el-empty v-else-if="!todos.length" description="暂无任务" :image-size="64" class="todo-empty" />

    <transition-group v-else name="todo-item" tag="div" class="todo-items">
      <div v-for="todo in todos" :key="todo.id" class="todo-item" :class="`status-${todo.status}`">
        <div class="todo-item-left">
          <button class="status-btn" @click="cycleStatus(todo)" :title="nextStatusLabel(todo.status)">
            <span class="status-icon">{{ statusIcon(todo.status) }}</span>
          </button>
          <div class="todo-info">
            <div class="todo-title" :class="{ done: todo.status === 'done' }">
              {{ todo.title }}
            </div>
            <div v-if="todo.description" class="todo-desc">{{ todo.description }}</div>
            <div class="todo-meta">
              <el-tag size="small" :type="statusTagType(todo.status)" class="status-tag">
                {{ statusLabel(todo.status) }}
              </el-tag>
              <span class="priority-badge" :class="`priority-${priorityLevel(todo.priority)}`">
                {{ priorityLabel(todo.priority) }}
              </span>
              <span v-if="todo.dueAt" class="due-date" :class="{ overdue: isOverdue(todo.dueAt) }">
                <el-icon><Clock /></el-icon>
                {{ formatDue(todo.dueAt) }}
              </span>
              <span class="created-at">{{ formatTime(todo.createdAt) }}</span>
            </div>
          </div>
        </div>
        <div class="todo-item-actions">
          <el-dropdown trigger="click" @command="(cmd: string) => handleCommand(cmd, todo)">
            <el-button text size="small" class="more-btn">
              <el-icon><MoreFilled /></el-icon>
            </el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="pending">标记为待处理</el-dropdown-item>
                <el-dropdown-item command="in_progress">标记为进行中</el-dropdown-item>
                <el-dropdown-item command="done">标记为已完成</el-dropdown-item>
                <el-dropdown-item command="deferred">标记为已延期</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>
    </transition-group>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { Clock, MoreFilled } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import * as personsApi from '@/api/persons'
import { formatTime } from '@/utils/misc'
import client from '@/api/client'

const props = defineProps<{ personId: string }>()

const todos   = ref<any[]>([])
const loading = ref(false)
const filter  = ref('')

// Auto-refresh every 15s to pick up Worker Engine status changes
let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  load()
  pollTimer = setInterval(() => silentLoad(), 15_000)
})

onUnmounted(() => {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})

async function load() {
  loading.value = true
  try {
    todos.value = await personsApi.getTodos(props.personId, filter.value || undefined)
  } finally {
    loading.value = false
  }
}

async function silentLoad() {
  try {
    todos.value = await personsApi.getTodos(props.personId, filter.value || undefined)
  } catch { /* ignore */ }
}

// ── Status helpers (lowercase to match backend) ─────────────────────────────

function statusIcon(status: string) {
  if (status === 'done')          return '✓'
  if (status === 'in_progress')   return '◐'
  if (status === 'waiting_reply') return '↩'
  if (status === 'deferred')      return '⏸'
  return '○'
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    pending:       '待处理',
    in_progress:   '进行中',
    waiting_reply: '等待回复',
    done:          '已完成',
    deferred:      '已延期',
    cancelled:     '已取消',
  }
  return map[status] ?? status
}

function statusTagType(status: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  const map: Record<string, '' | 'success' | 'warning' | 'info' | 'danger'> = {
    pending:       'info',
    in_progress:   '',
    waiting_reply: 'warning',
    done:          'success',
    deferred:      'warning',
    cancelled:     'danger',
  }
  return map[status] ?? 'info'
}

function nextStatusLabel(status: string) {
  if (status === 'pending')     return '开始处理'
  if (status === 'in_progress') return '标记完成'
  return '重新打开'
}

const cycleStatusMap: Record<string, string> = {
  pending: 'in_progress', in_progress: 'done', done: 'pending', deferred: 'pending',
}

async function cycleStatus(todo: any) {
  const next = cycleStatusMap[todo.status] ?? 'pending'
  await setStatus(todo, next)
}

async function handleCommand(cmd: string, todo: any) {
  await setStatus(todo, cmd)
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function priorityLevel(p: number) {
  if (p >= 80) return 'high'
  if (p >= 40) return 'mid'
  return 'low'
}

function priorityLabel(p: number) {
  if (p >= 80) return '紧急'
  if (p >= 40) return '普通'
  return '低'
}

function isOverdue(dueAt: string) {
  return new Date(dueAt) < new Date()
}

function formatDue(dueAt: string) {
  const d = new Date(dueAt)
  const now = new Date()
  const diff = d.getTime() - now.getTime()
  const days = Math.round(diff / 86400000)
  if (days === 0) return '今天'
  if (days === 1) return '明天'
  if (days === -1) return '昨天'
  if (days > 0) return `${days}天后`
  return `${-days}天前`
}

async function setStatus(todo: any, status: string) {
  try {
    await client.patch(`/persons/${props.personId}/todos/${todo.id}`, { status })
    todo.status = status
    ElMessage.success('已更新')
  } catch {
    ElMessage.error('更新失败')
  }
}
</script>

<style scoped>
.todo-list { display: flex; flex-direction: column; gap: var(--space-3); }

.todo-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.todo-count {
  font-size: 12px;
  color: var(--color-text-tertiary);
}

.todo-loading { padding: var(--space-4) 0; }
.todo-empty   { padding: var(--space-6) 0; }

.todo-items { display: flex; flex-direction: column; gap: 8px; }

.todo-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 12px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  transition: border-color var(--transition-fast);
}
.todo-item:hover { border-color: var(--color-border-hover); }
.todo-item.status-done     { opacity: 0.6; }
.todo-item.status-deferred { opacity: 0.5; }

.todo-item-left { display: flex; gap: var(--space-3); align-items: flex-start; flex: 1; min-width: 0; }

.status-btn {
  flex-shrink: 0;
  width: 28px; height: 28px;
  border-radius: 50%;
  border: 2px solid var(--color-border);
  background: none;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: all var(--transition-fast);
  color: var(--color-text-secondary);
  font-size: 13px;
}
.status-btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
.status-done .status-btn          { border-color: var(--color-success); color: var(--color-success); background: rgba(34,197,94,.08); }
.status-in_progress .status-btn   { border-color: var(--color-primary); color: var(--color-primary); }
.status-waiting_reply .status-btn { border-color: #F59E0B; color: #F59E0B; }
.status-deferred .status-btn      { border-color: var(--color-warning); color: var(--color-warning); }

.todo-info { flex: 1; min-width: 0; }

.todo-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-primary);
  line-height: 1.4;
  margin-bottom: 4px;
}
.todo-title.done { text-decoration: line-through; color: var(--color-text-tertiary); }

.todo-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.todo-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.status-tag { font-size: 11px; }

.priority-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 99px;
}
.priority-high  { background: rgba(239,68,68,.1);  color: #EF4444; }
.priority-mid   { background: rgba(245,158,11,.1); color: #F59E0B; }
.priority-low   { background: rgba(148,163,184,.1);color: var(--color-text-tertiary); }

.due-date {
  font-size: 11px;
  color: var(--color-text-tertiary);
  display: flex; align-items: center; gap: 3px;
}
.due-date.overdue { color: #EF4444; }

.created-at {
  font-size: 11px;
  color: var(--color-text-tertiary);
  margin-left: auto;
}

.todo-item-actions { flex-shrink: 0; }
.more-btn { color: var(--color-text-tertiary); }

/* transitions */
.todo-item-enter-active, .todo-item-leave-active { transition: all 0.2s ease; }
.todo-item-enter-from, .todo-item-leave-to { opacity: 0; transform: translateY(-4px); }
</style>
