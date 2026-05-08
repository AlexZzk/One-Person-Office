<template>
  <div class="delegation-tree">
    <div v-if="!todos.length" class="tree-empty">
      <el-empty description="暂无活跃任务" :image-size="64" />
    </div>
    <VueFlow
      v-else
      :nodes="nodes"
      :edges="edges"
      :default-viewport="{ x: 0, y: 0, zoom: 0.85 }"
      :nodes-draggable="false"
      :nodes-connectable="false"
      :edges-updatable="false"
      :prevent-scrolling="false"
      :min-zoom="0.3"
      :max-zoom="1.5"
      fit-view-on-init
      @node-click="onNodeClick"
    >
      <template #node-todo="{ data }">
        <div class="tree-node" :class="['status-' + data.status]">
          <div class="tree-node-head">
            <span class="tree-node-status-dot" :style="{ background: statusColor(data.status) }" />
            <span class="tree-node-title">{{ data.title }}</span>
          </div>
          <div class="tree-node-meta">
            <span class="tree-node-person">{{ data.personName }}</span>
            <span class="tree-node-status">{{ statusLabel(data.status) }}</span>
          </div>
          <div v-if="data.blockedReason" class="tree-node-blocked">
            ⚠ {{ data.blockedReason }}
          </div>
        </div>
      </template>
    </VueFlow>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { VueFlow, type Node, type Edge } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import type { DashboardTodo, DashboardMember } from '@/api/companies'

const props = defineProps<{
  todos: DashboardTodo[]
  members: DashboardMember[]
}>()

const emit = defineEmits<{
  (e: 'select', todo: DashboardTodo): void
}>()

const personName = (id: string) =>
  props.members.find((m) => m.personId === id)?.name ?? id.slice(0, 6)

// 树状布局：BFS 按层分配 y，每层内按 x 平铺。无父节点的为根。
const layout = computed(() => {
  const todoById = new Map(props.todos.map((t) => [t.id, t]))
  const childrenOf = new Map<string | null, DashboardTodo[]>()

  for (const t of props.todos) {
    const key = t.parentTodoId && todoById.has(t.parentTodoId) ? t.parentTodoId : null
    if (!childrenOf.has(key)) childrenOf.set(key, [])
    childrenOf.get(key)!.push(t)
  }

  const placed = new Map<string, { x: number; y: number }>()
  const colWidth = 240
  const rowHeight = 130

  function placeSubtree(parentId: string | null, depth: number, xCursor: number): number {
    const children = childrenOf.get(parentId) ?? []
    if (!children.length) return xCursor

    let cursor = xCursor
    for (const child of children) {
      const subStart = cursor
      const subEnd = placeSubtree(child.id, depth + 1, cursor)
      const myWidth = Math.max(colWidth, subEnd - subStart)
      const myCenter = subStart + myWidth / 2
      placed.set(child.id, { x: myCenter - colWidth / 2, y: depth * rowHeight })
      cursor = subStart + myWidth
    }
    return cursor
  }

  placeSubtree(null, 0, 0)
  return placed
})

const nodes = computed<Node[]>(() => {
  const positions = layout.value
  return props.todos
    .filter((t) => positions.has(t.id))
    .map<Node>((t) => ({
      id: t.id,
      type: 'todo',
      position: positions.get(t.id)!,
      data: {
        ...t,
        personName: personName(t.personId),
      },
      // disable default node styles
      class: '',
    }))
})

const edges = computed<Edge[]>(() => {
  const todoIds = new Set(props.todos.map((t) => t.id))
  return props.todos
    .filter((t) => t.parentTodoId && todoIds.has(t.parentTodoId))
    .map<Edge>((t) => ({
      id: `e-${t.parentTodoId}-${t.id}`,
      source: t.parentTodoId!,
      target: t.id,
      type: 'smoothstep',
      animated: t.status === 'in_progress',
    }))
})

function onNodeClick(evt: { node: Node }) {
  const todo = props.todos.find((t) => t.id === evt.node.id)
  if (todo) emit('select', todo)
}

function statusColor(s: string) {
  return ({
    pending: '#9CA3AF',
    in_progress: '#5E6AD2',
    waiting_reply: '#F59E0B',
    waiting_for_subtasks: '#8B5CF6',
    blocked: '#EF4444',
    done: '#22C55E',
    cancelled: '#9CA3AF',
    deferred: '#9CA3AF',
  } as Record<string, string>)[s] ?? '#9CA3AF'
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
.delegation-tree {
  width: 100%;
  height: 520px;
  background: var(--color-bg-subtle, #fafafa);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  position: relative;
  overflow: hidden;
}

.tree-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tree-node {
  background: var(--color-bg-surface, #fff);
  border: 1.5px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  width: 220px;
  font-size: 12px;
  box-shadow: var(--shadow-xs, 0 1px 2px rgba(0, 0, 0, 0.04));
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  cursor: pointer;
}
.tree-node:hover {
  border-color: var(--color-primary, #5E6AD2);
  box-shadow: var(--shadow-sm, 0 2px 6px rgba(0, 0, 0, 0.08));
}
.tree-node.status-blocked {
  border-color: #EF4444;
  background: #FEF2F2;
}
.tree-node.status-done {
  opacity: 0.65;
}

.tree-node-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
.tree-node-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.tree-node-title {
  font-weight: 600;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-node-meta {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--color-text-secondary);
}
.tree-node-person {
  font-weight: 500;
}

.tree-node-blocked {
  margin-top: 6px;
  padding: 4px 6px;
  background: #FEE2E2;
  color: #B91C1C;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 500;
}
</style>
