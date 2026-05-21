# Vue3 组件实现规范

> 给前端工程师在本仓库写 .vue 文件时的约束清单。本仓库前端栈: Vue 3 + TS + Pinia + Element Plus + Vite。

## 1. 单文件组件 (SFC) 骨架

```vue
<template>
  <!-- 顶层只一个根元素 (或 Fragment); 用语义化标签 / 而非全 div -->
  <section class="todo-list">
    <header class="todo-list__header">
      <h2>{{ title }}</h2>
    </header>
    <el-table :data="items" v-loading="loading">
      <el-table-column prop="title" label="任务" />
      <el-table-column prop="done" label="完成">
        <template #default="{ row }">
          <el-checkbox :model-value="row.done" @change="onToggle(row)" />
        </template>
      </el-table-column>
    </el-table>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useTodoStore } from '@/stores/todo'

// ── Props / Emits 必须有类型 ────────────────────────────────────────────
interface Props {
  title?: string
}
const props = withDefaults(defineProps<Props>(), { title: '我的任务' })
const emit = defineEmits<{
  (e: 'select', id: string): void
}>()

// ── Store 直接 useXxxStore, 不要在子组件里 import const store = ... 全局共享 ──
const todoStore = useTodoStore()
const loading = ref(false)
const items = computed(() => todoStore.items)

// ── 事件 handler 用 onXxx 命名 ─────────────────────────────────────────
function onToggle(row: { id: string; done: boolean }) {
  todoStore.toggle(row.id)
  emit('select', row.id)
}

onMounted(async () => {
  loading.value = true
  try {
    await todoStore.load()
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
/* BEM 命名: .block__element--modifier; 不要全局污染 */
.todo-list { padding: 16px; }
.todo-list__header { margin-bottom: 12px; }
</style>
```

## 2. 命名规则

| 元素 | 规则 | 例 |
|---|---|---|
| 组件文件名 | PascalCase | `TodoList.vue` |
| 组件标签 | kebab-case (HTML) 或 PascalCase (JSX) | `<todo-list />` 或 `<TodoList />` |
| Props | camelCase 声明, kebab-case 传值 | `:user-id="x"` ↔ `userId` |
| Emits | onXxx 名 (`onSelect`), 含 (e:'event', payload) | `emit('select', id)` |
| Store | use<Domain>Store | `useTodoStore()` |
| BEM class | block__element--modifier | `.todo-list__header--active` |

## 3. 类型 / TS 用法

- 所有 props / emits / store 状态都要标类型, 不允许 any
- API 返回类型从 `@claw/shared` 引 (本仓库共享包)
- 组件内本地状态用 `ref<Type>(initial)`, 不用 `reactive` (除非确实需要 deep proxy)

## 4. Pinia store 模式

```ts
// stores/todo.ts
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { TodoDTO } from '@claw/shared'
import * as api from '@/api/todos'

export const useTodoStore = defineStore('todo', () => {
  const items = ref<TodoDTO[]>([])

  async function load() {
    items.value = await api.list()
  }

  async function toggle(id: string) {
    const item = items.value.find(t => t.id === id)
    if (!item) return
    item.done = !item.done           // 乐观更新
    try {
      await api.update(id, { done: item.done })
    } catch (e) {
      item.done = !item.done         // 回滚
      throw e
    }
  }

  return { items, load, toggle }
})
```

## 5. Element Plus 用法

- 优先用 `el-table`, `el-form`, `el-dialog`, `el-button`, `el-input`, `el-select` 这套基础组件
- 表单校验走 `el-form` + `rules`, 不要自己写 validation
- 弹窗的 v-model 控制 visible: `<el-dialog v-model="showDialog">`
- 加载态用 `v-loading="loading"` 而不是自己写 spinner

## 6. 可访问性 (a11y)

- 图标按钮必须有 aria-label 或 title
- 表单 label 用 `<el-form-item label="xxx">` 自动关联
- 颜色不是唯一信息载体 (色弱用户) — 状态加图标 + 文字

## 7. 不要做的事

- ❌ Options API (export default { data, methods... }) — 全用 Composition API + script setup
- ❌ jQuery / 直接 DOM 操作 — 用 ref 拿组件实例
- ❌ Vuex — 我们用 Pinia
- ❌ 全局 mixin / Vue.prototype.\$x — 注入用 provide/inject 或 store
- ❌ 在 template 里写复杂表达式 (3 个以上运算符) — 抽 computed
