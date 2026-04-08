<template>
  <div class="tools-view">
    <!-- Header -->
    <div class="tools-header">
      <div class="header-left">
        <h2 class="header-title">工具库</h2>
        <span class="header-count">{{ tools.length }} 个工具</span>
      </div>
    </div>

    <!-- Content -->
    <div class="tools-content">
      <!-- Left: tool list -->
      <div class="tool-list">
        <div v-if="loading" class="tool-list-loading">
          <el-skeleton :rows="4" animated />
        </div>
        <div v-else-if="!tools.length" class="tool-list-empty">
          <el-empty description="暂无工具" :image-size="64">
            <div class="empty-hint">工具通过 tools/ 目录中的 manifest.json 自动注册，重启服务后生效。</div>
          </el-empty>
        </div>
        <div
          v-for="tool in tools"
          :key="tool.id"
          class="tool-card"
          :class="{ selected: selectedId === tool.id, disabled: !tool.enabled }"
          @click="selectTool(tool)"
        >
          <div class="tool-card-header">
            <el-tag :type="typeColor(tool.type)" size="small" class="tool-type-tag">{{ typeLabel(tool.type) }}</el-tag>
            <el-tag v-if="tool.builtIn" size="small" type="info" class="builtin-tag">内置</el-tag>
            <el-switch
              :model-value="tool.enabled"
              @change="(v: boolean) => toggleEnabled(tool, v)"
              size="small"
              style="margin-left: auto"
              @click.stop
            />
          </div>
          <div class="tool-card-name">{{ tool.name }}</div>
          <div class="tool-card-handler">{{ tool.handler }}</div>
          <div class="tool-card-desc">{{ tool.description }}</div>
        </div>
      </div>

      <!-- Right: detail -->
      <div class="tool-detail" v-if="selected">
        <!-- Title / Meta -->
        <div class="detail-section">
          <div class="detail-title">{{ selected.name }}</div>
          <div class="detail-meta">
            <el-tag :type="typeColor(selected.type)" size="small">{{ typeLabel(selected.type) }}</el-tag>
            <el-tag :type="selected.handlerType === 'webhook' ? 'warning' : 'info'" size="small">
              {{ selected.handlerType === 'webhook' ? 'Webhook' : '内置' }}
            </el-tag>
            <span class="detail-version">v{{ selected.version }}</span>
          </div>
          <div class="detail-desc">{{ selected.description }}</div>
        </div>

        <!-- Handler info -->
        <div class="detail-block">
          <div class="detail-block-label">Handler</div>
          <code class="handler-code">{{ selected.handler }}</code>
          <div v-if="selected.handlerUrl" class="handler-url">URL: {{ selected.handlerUrl }}</div>
        </div>

        <!-- Config Schema (per-person credentials) -->
        <div class="detail-block" v-if="configProps.length">
          <div class="detail-block-label">授权配置（Per-Person）</div>
          <div class="schema-desc">授权给 Person 时需填写以下配置项：</div>
          <div class="schema-props">
            <div v-for="prop in configProps" :key="prop.name" class="schema-prop config-prop">
              <div class="prop-row">
                <span class="prop-name">{{ prop.name }}</span>
                <span class="prop-type">{{ prop.type }}</span>
                <span v-if="prop.required" class="prop-required">必填</span>
                <el-tag v-if="prop.secret" size="small" type="warning" class="prop-secret">密钥</el-tag>
              </div>
              <div class="prop-label" v-if="prop.label">{{ prop.label }}</div>
              <div class="prop-desc">{{ prop.description }}</div>
              <div class="prop-default" v-if="prop.default !== undefined">默认值：{{ prop.default }}</div>
            </div>
          </div>
        </div>

        <!-- Input Schema -->
        <div class="detail-block">
          <div class="detail-block-label">输入参数（inputSchema）</div>
          <div class="schema-props" v-if="inputProps.length">
            <div v-for="prop in inputProps" :key="prop.name" class="schema-prop">
              <div class="prop-row">
                <span class="prop-name">{{ prop.name }}</span>
                <span class="prop-type">{{ prop.type }}</span>
                <span v-if="prop.required" class="prop-required">必填</span>
              </div>
              <div class="prop-desc">{{ prop.description }}</div>
              <div class="prop-default" v-if="prop.default !== undefined">默认值：{{ prop.default }}</div>
            </div>
          </div>
          <div v-else class="detail-empty">无输入参数</div>
        </div>

        <!-- Quick Execute -->
        <div class="detail-block">
          <div class="detail-block-label">快速执行</div>
          <el-input
            v-model="executeInput"
            type="textarea"
            :rows="5"
            placeholder='{"command": "ls -la"}'
            class="execute-input"
            :disabled="executing"
          />
          <el-button
            type="primary"
            :loading="executing"
            :disabled="!selected.enabled"
            @click="runTool"
            style="margin-top: 8px; width: 100%"
          >
            {{ executing ? '执行中...' : '执行' }}
          </el-button>
          <div v-if="executeResult" class="execute-result" :class="{ error: !executeResult.success }">
            <div class="result-meta">
              <el-tag :type="executeResult.success ? 'success' : 'danger'" size="small">
                {{ executeResult.success ? '成功' : '失败' }}
              </el-tag>
              <span class="result-duration" v-if="executeResult.duration">{{ executeResult.duration }}ms</span>
            </div>
            <pre class="result-body">{{ executeResult.body }}</pre>
          </div>
        </div>

        <!-- Actions (non-builtin only) -->
        <div class="detail-actions" v-if="!selected.builtIn">
          <el-button type="danger" text :icon="Delete" @click="handleDelete(selected)">删除工具</el-button>
        </div>
      </div>
      <div class="tool-detail tool-detail-empty" v-else>
        <el-empty description="选择一个工具查看详情" :image-size="80">
          <div class="empty-guide">
            <div class="guide-title">如何添加新工具</div>
            <ol class="guide-steps">
              <li>在 <code>tools/&lt;name&gt;/manifest.json</code> 中声明工具元信息</li>
              <li>在 <code>services/person/src/tool/handlers/</code> 实现 <code>IToolHandler</code></li>
              <li>在 <code>ToolRegistryService</code> 中注册 handler</li>
              <li>重启服务，工具自动同步到数据库</li>
            </ol>
          </div>
        </el-empty>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Delete } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { ToolDTO } from '@claw/shared'
import { listTools, updateTool, deleteTool, executeTool } from '@/api/tools'

const loading  = ref(false)
const tools    = ref<ToolDTO[]>([])
const selectedId = ref<string | null>(null)
const executing  = ref(false)
const executeInput  = ref('{}')
const executeResult = ref<{ success: boolean; body: string; duration?: number } | null>(null)

const selected = computed(() => tools.value.find(t => t.id === selectedId.value) ?? null)

function schemaToProps(schema: any) {
  const props = schema?.properties ?? {}
  const required = schema?.required ?? []
  return Object.entries(props).map(([name, def]: [string, any]) => ({
    name,
    type: def.type ?? (def.enum ? 'enum' : 'any'),
    label: def.label,
    description: def.description ?? '',
    required: required.includes(name),
    secret: def.secret ?? false,
    default: def.default,
    enum: def.enum,
  }))
}

const inputProps = computed(() => selected.value ? schemaToProps(selected.value.inputSchema) : [])
const configProps = computed(() => selected.value ? schemaToProps(selected.value.configSchema) : [])

function typeLabel(t: string) {
  const map: Record<string, string> = {
    execute: '执行', search: '搜索', api: 'API',
    storage: '存储', database: '数据库', communication: '通信', custom: '自定义',
  }
  return map[t] ?? t
}

function typeColor(t: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  const map: Record<string, '' | 'success' | 'warning' | 'info' | 'danger'> = {
    execute: 'danger', search: 'success', api: '',
    storage: 'warning', database: 'info', communication: 'success', custom: 'info',
  }
  return map[t] ?? 'info'
}

function selectTool(tool: ToolDTO) {
  selectedId.value = tool.id
  const example = (tool.inputSchema as any)?.example
  executeInput.value = example ? JSON.stringify(example, null, 2) : '{}'
  executeResult.value = null
}

async function load() {
  loading.value = true
  try {
    tools.value = await listTools()
  } finally {
    loading.value = false
  }
}

async function toggleEnabled(tool: ToolDTO, enabled: boolean) {
  try {
    const updated = await updateTool(tool.id, { enabled })
    const idx = tools.value.findIndex(t => t.id === tool.id)
    if (idx >= 0) tools.value[idx] = updated
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function runTool() {
  if (!selected.value) return
  let input: Record<string, unknown>
  try {
    input = JSON.parse(executeInput.value || '{}')
  } catch {
    ElMessage.warning('输入参数不是合法的 JSON')
    return
  }
  executing.value = true
  executeResult.value = null
  try {
    const result: any = await executeTool(selected.value.id, { input })
    executeResult.value = {
      success: result.output?.data?.success !== false,
      body: JSON.stringify(result.output?.data ?? result.output ?? result, null, 2),
      duration: result.duration,
    }
  } catch (e: any) {
    executeResult.value = { success: false, body: e.message }
  } finally {
    executing.value = false
  }
}

async function handleDelete(tool: ToolDTO) {
  await ElMessageBox.confirm(`确定删除工具「${tool.name}」？`, '删除工具', {
    type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
  })
  await deleteTool(tool.id)
  tools.value = tools.value.filter(t => t.id !== tool.id)
  if (selectedId.value === tool.id) selectedId.value = null
  ElMessage.success('已删除')
}

onMounted(load)
</script>

<style scoped>
.tools-view {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tools-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-4) var(--space-6);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.header-left { display: flex; align-items: center; gap: var(--space-3); }
.header-title { font-size: 16px; font-weight: 600; margin: 0; }
.header-count { font-size: 12px; color: var(--color-text-tertiary); }

.tools-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* Left: list */
.tool-list {
  width: 280px;
  flex-shrink: 0;
  border-right: 1px solid var(--color-border);
  overflow-y: auto;
  padding: var(--space-3);
  background: var(--color-bg-surface);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.tool-list-loading, .tool-list-empty { padding: var(--space-4); }
.empty-hint { font-size: 11px; color: var(--color-text-tertiary); text-align: center; line-height: 1.5; }
.tool-card {
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  cursor: pointer;
  transition: all var(--transition-fast);
  background: var(--color-bg-base);
}
.tool-card:hover { border-color: var(--color-primary); background: var(--color-bg-subtle, #f9f9f9); }
.tool-card.selected { border-color: var(--color-primary); background: rgba(94,106,210,0.05); }
.tool-card.disabled { opacity: 0.5; }
.tool-card-header { display: flex; align-items: center; gap: var(--space-1); margin-bottom: 6px; }
.tool-type-tag, .builtin-tag { font-size: 10px !important; }
.tool-card-name { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.tool-card-handler { font-size: 11px; color: var(--color-text-tertiary); font-family: monospace; margin: 2px 0; }
.tool-card-desc { font-size: 11px; color: var(--color-text-secondary); line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

/* Right: detail */
.tool-detail {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-6);
}
.tool-detail-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.empty-guide { text-align: left; margin-top: var(--space-4); max-width: 360px; }
.guide-title { font-size: 13px; font-weight: 600; margin-bottom: var(--space-2); color: var(--color-text-primary); }
.guide-steps { margin: 0; padding-left: 20px; }
.guide-steps li { font-size: 12px; color: var(--color-text-secondary); margin-bottom: var(--space-2); line-height: 1.5; }
.guide-steps code { background: var(--color-bg-subtle, #f5f5f5); padding: 1px 4px; border-radius: 3px; font-size: 11px; }

.detail-section { margin-bottom: var(--space-5); }
.detail-title { font-size: 18px; font-weight: 700; margin-bottom: var(--space-2); }
.detail-meta { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
.detail-version { font-size: 11px; color: var(--color-text-tertiary); }
.detail-desc { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; }

.detail-block { margin-bottom: var(--space-5); }
.detail-block-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-2);
}
.schema-desc { font-size: 11px; color: var(--color-text-secondary); margin-bottom: var(--space-2); }
.handler-code {
  display: inline-block;
  background: var(--color-bg-subtle, #f5f5f5);
  border: 1px solid var(--color-border);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 12px;
  font-family: monospace;
}
.handler-url { font-size: 11px; color: var(--color-text-tertiary); margin-top: 4px; word-break: break-all; }

.schema-props { display: flex; flex-direction: column; gap: var(--space-2); }
.schema-prop {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-bg-subtle, #fafafa);
}
.config-prop { border-color: #f59e0b33; background: #fefce8; }
.prop-row { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 2px; flex-wrap: wrap; }
.prop-name { font-size: 12px; font-weight: 600; font-family: monospace; color: var(--color-primary); }
.prop-type { font-size: 11px; color: var(--color-text-tertiary); }
.prop-required { font-size: 10px; color: #ef4444; }
.prop-secret { font-size: 10px !important; }
.prop-label { font-size: 12px; font-weight: 500; color: var(--color-text-primary); margin-bottom: 2px; }
.prop-desc { font-size: 11px; color: var(--color-text-secondary); }
.prop-default { font-size: 11px; color: var(--color-text-tertiary); margin-top: 2px; }
.detail-empty { font-size: 12px; color: var(--color-text-tertiary); }

.execute-input :deep(textarea) { font-family: monospace; font-size: 12px; }
.execute-result {
  margin-top: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow: hidden;
}
.execute-result.error { border-color: #fca5a5; }
.result-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: var(--color-bg-subtle, #f5f5f5);
  border-bottom: 1px solid var(--color-border);
}
.result-duration { font-size: 11px; color: var(--color-text-tertiary); margin-left: auto; }
.result-body {
  margin: 0;
  padding: var(--space-3);
  font-size: 11px;
  font-family: monospace;
  overflow: auto;
  max-height: 300px;
  white-space: pre-wrap;
  word-break: break-all;
}
.detail-actions { border-top: 1px solid var(--color-border); padding-top: var(--space-4); }
</style>
