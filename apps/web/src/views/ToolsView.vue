<template>
  <div class="tools-view">
    <!-- Header -->
    <div class="tools-header">
      <div class="header-left">
        <h2 class="header-title">工具</h2>
        <span class="header-count">{{ tools.length }} 个 · 内置工具全员默认可用，角色负责边界</span>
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
            <el-tag v-if="needsConfig(tool)" size="small" type="warning" class="builtin-tag">需凭证</el-tag>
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
        <div class="detail-section">
          <div class="detail-title">{{ selected.name }}</div>
          <div class="detail-meta">
            <el-tag :type="typeColor(selected.type)" size="small">{{ typeLabel(selected.type) }}</el-tag>
            <el-tag v-if="selected.builtIn" size="small" type="success">内置 · 全员默认可用</el-tag>
            <el-tag v-else size="small" type="warning">外部 · 需公司启用</el-tag>
            <span class="detail-version">v{{ selected.version }}</span>
          </div>
          <div class="detail-desc">{{ selected.description }}</div>
        </div>

        <!-- 访问模型说明 (简化后) -->
        <div class="detail-block access-model">
          <div class="detail-block-label">谁能用</div>
          <div class="access-model-body">
            <template v-if="selected.builtIn">
              内置工具无需授权，公司全员可直接使用；<b>按角色收边界</b>——管理岗（PM/CEO/秘书）
              由 JobProfile 自动禁用实施类工具，无需逐人配置。
            </template>
            <template v-else>
              外部工具需在下方为公司启用一次；启用后全员可用（同样受角色边界约束）。
            </template>
          </div>
        </div>

        <!-- 凭证配置: 公司一次配置, 个人可覆盖 -->
        <div class="detail-block" v-if="configProps.length">
          <div class="detail-block-label">凭证配置</div>
          <div class="schema-desc">
            在公司维度配置一次即可全员生效（执行时自动读取）；个别成员需要独立凭证时，
            可在「员工 → 工具」里做个人覆盖。
          </div>
          <div class="company-config">
            <el-select v-model="configCompanyId" placeholder="选择公司" size="default" style="width: 220px" @change="loadCompanyConfig">
              <el-option v-for="c in companies" :key="c.id" :label="c.name" :value="c.id" />
            </el-select>
            <template v-if="configCompanyId">
              <el-form label-position="top" class="config-form">
                <el-form-item v-for="prop in configProps" :key="prop.name">
                  <template #label>
                    <span class="prop-name">{{ prop.label || prop.name }}</span>
                    <span v-if="prop.required" class="prop-required">必填</span>
                    <el-tag v-if="prop.secret" size="small" type="warning" style="margin-left:6px">密钥</el-tag>
                  </template>
                  <el-input
                    v-model="companyConfigDraft[prop.name]"
                    :type="prop.secret ? 'password' : 'text'"
                    :show-password="prop.secret"
                    :placeholder="prop.description || prop.name"
                  />
                </el-form-item>
              </el-form>
              <div class="config-actions">
                <el-button type="primary" :loading="savingConfig" @click="saveCompanyConfig">保存公司配置</el-button>
                <el-button v-if="companyConfigured" text type="danger" @click="removeCompanyConfig">移除</el-button>
                <span v-if="companyConfigured" class="config-status">✓ 该公司已配置</span>
              </div>
            </template>
          </div>
        </div>
        <div class="detail-block" v-else-if="!selected.builtIn">
          <div class="detail-block-label">公司启用</div>
          <div class="company-config">
            <el-select v-model="configCompanyId" placeholder="选择公司" style="width: 220px" @change="loadCompanyConfig">
              <el-option v-for="c in companies" :key="c.id" :label="c.name" :value="c.id" />
            </el-select>
            <div class="config-actions" v-if="configCompanyId">
              <el-button v-if="!companyConfigured" type="primary" :loading="savingConfig" @click="saveCompanyConfig">为该公司启用</el-button>
              <template v-else>
                <span class="config-status">✓ 已启用</span>
                <el-button text type="danger" @click="removeCompanyConfig">停用</el-button>
              </template>
            </div>
          </div>
        </div>

        <!-- Input Schema -->
        <div class="detail-block">
          <div class="detail-block-label">输入参数</div>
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
          <div class="detail-block-label">快速执行（调试用）</div>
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
            <div class="guide-title">工具模型（已简化）</div>
            <ul class="guide-steps">
              <li><b>内置工具全员默认可用</b>——不需要逐人授权；管理岗由角色（JobProfile）自动收掉实施类工具。</li>
              <li><b>凭证在公司配一次</b>即可全员生效；个人覆盖仅在需要独立凭证时使用。</li>
              <li>新增工具：在 <code>packages/tools-runtime</code> 实现 handler + <code>tools/&lt;name&gt;/manifest.json</code>，重启即自动注册。</li>
            </ul>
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
import type { ToolDTO, CompanyDTO } from '@claw/shared'
import { listTools, updateTool, deleteTool, executeTool } from '@/api/tools'
import { listCompanies, listCompanyToolAuths, grantCompanyTool, revokeCompanyTool } from '@/api/companies'

const loading  = ref(false)
const tools    = ref<ToolDTO[]>([])
const selectedId = ref<string | null>(null)
const executing  = ref(false)
const executeInput  = ref('{}')
const executeResult = ref<{ success: boolean; body: string; duration?: number } | null>(null)

// 公司级凭证配置
const companies = ref<CompanyDTO[]>([])
const configCompanyId = ref<string | null>(null)
const companyConfigDraft = ref<Record<string, string>>({})
const companyConfigured = ref(false)
const savingConfig = ref(false)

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

function needsConfig(tool: ToolDTO) {
  const props = (tool.configSchema as any)?.properties
  return props && Object.keys(props).length > 0
}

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
  companyConfigDraft.value = {}
  companyConfigured.value = false
  if (configCompanyId.value) void loadCompanyConfig()
}

async function load() {
  loading.value = true
  try {
    tools.value = await listTools()
    companies.value = await listCompanies().catch(() => [])
    if (companies.value.length === 1) configCompanyId.value = companies.value[0].id
  } finally {
    loading.value = false
  }
}

async function loadCompanyConfig() {
  if (!configCompanyId.value || !selected.value) return
  companyConfigDraft.value = {}
  companyConfigured.value = false
  try {
    const auths = await listCompanyToolAuths(configCompanyId.value)
    const hit = auths.find(a => a.toolId === selected.value!.id || a.tool?.handler === selected.value!.handler)
    if (hit) {
      companyConfigured.value = true
      const cfg = typeof (hit as any).config === 'string' ? JSON.parse((hit as any).config || '{}') : ((hit as any).config ?? {})
      for (const [k, v] of Object.entries(cfg)) companyConfigDraft.value[k] = String(v)
    }
  } catch { /* 未配置 */ }
}

async function saveCompanyConfig() {
  if (!configCompanyId.value || !selected.value) return
  savingConfig.value = true
  try {
    const config: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(companyConfigDraft.value)) {
      if (v !== '' && v != null) config[k] = v
    }
    await grantCompanyTool(configCompanyId.value, selected.value.id, config)
    companyConfigured.value = true
    ElMessage.success('公司配置已保存，全员生效（个人覆盖优先）')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingConfig.value = false
  }
}

async function removeCompanyConfig() {
  if (!configCompanyId.value || !selected.value) return
  await ElMessageBox.confirm('移除后该公司成员将无法通过公司配置使用此工具（个人覆盖不受影响）', '移除公司配置', {
    type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消',
  })
  await revokeCompanyTool(configCompanyId.value, selected.value.id)
  companyConfigured.value = false
  companyConfigDraft.value = {}
  ElMessage.success('已移除')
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
  height: 100%;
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
.header-left { display: flex; align-items: baseline; gap: var(--space-3); }
.header-title { font-size: 16px; font-weight: 600; margin: 0; }
.header-count { font-size: 12px; color: var(--color-text-tertiary); }

.tools-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* Left: list */
.tool-list {
  width: 300px;
  flex-shrink: 0;
  border-right: 1px solid var(--glass-border);
  overflow-y: auto;
  padding: var(--space-3);
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.tool-list-loading, .tool-list-empty { padding: var(--space-4); }
.empty-hint { font-size: 11px; color: var(--color-text-tertiary); text-align: center; line-height: 1.5; }
.tool-card {
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast), transform var(--transition-fast);
  background: var(--color-bg-base);
}
.tool-card:hover { border-color: var(--color-primary); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.tool-card.selected { border-color: var(--color-primary); background: var(--color-primary-bg); box-shadow: 0 0 0 1px var(--color-primary) inset; }
.tool-card.disabled { opacity: 0.5; }
.tool-card-header { display: flex; align-items: center; gap: var(--space-1); margin-bottom: 6px; }
.tool-type-tag, .builtin-tag { font-size: 10px !important; }
.tool-card-name { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.tool-card-handler { font-size: 11px; color: var(--color-text-tertiary); font-family: var(--font-mono); margin: 2px 0; }
.tool-card-desc { font-size: 11px; color: var(--color-text-secondary); line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

/* Right: detail */
.tool-detail {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-8) var(--space-6);
}
/* 内容居中 + 舒适阅读宽度 */
.tool-detail > * { max-width: 720px; margin-left: auto; margin-right: auto; }
.tool-detail-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: none;
}
.empty-guide { text-align: left; margin-top: var(--space-4); max-width: 420px; }
.guide-title { font-size: 13px; font-weight: 600; margin-bottom: var(--space-2); color: var(--color-text-primary); }
.guide-steps { margin: 0; padding-left: 20px; }
.guide-steps li { font-size: 12px; color: var(--color-text-secondary); margin-bottom: var(--space-2); line-height: 1.6; }
.guide-steps code { background: var(--color-border-light); padding: 1px 4px; border-radius: 3px; font-size: 11px; }

.detail-section { margin-bottom: var(--space-5); }
.detail-title { font-size: 18px; font-weight: 700; margin-bottom: var(--space-2); }
.detail-meta { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
.detail-version { font-size: 11px; color: var(--color-text-tertiary); }
.detail-desc { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; }

.detail-block { margin-bottom: var(--space-6); }
.detail-block-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-2);
}
.access-model-body {
  font-size: 12px; line-height: 1.7; color: var(--color-text-secondary);
  background: var(--color-primary-bg); border: 1px solid rgba(94,106,210,.18);
  border-radius: var(--radius-md); padding: var(--space-3) var(--space-4);
}
.schema-desc { font-size: 11px; color: var(--color-text-secondary); margin-bottom: var(--space-3); line-height: 1.6; }

.company-config {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  background: var(--color-bg-surface);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.config-form { margin-top: var(--space-2); }
.config-form :deep(.el-form-item) { margin-bottom: var(--space-3); }
.config-actions { display: flex; align-items: center; gap: var(--space-3); }
.config-status { font-size: 12px; color: var(--color-success); }

.schema-props { display: flex; flex-direction: column; gap: var(--space-2); }
.schema-prop {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}
.prop-row { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 2px; flex-wrap: wrap; }
.prop-name { font-size: 12px; font-weight: 600; font-family: var(--font-mono); color: var(--color-primary); }
.prop-type { font-size: 11px; color: var(--color-text-tertiary); }
.prop-required { font-size: 10px; color: var(--color-danger); }
.prop-desc { font-size: 11px; color: var(--color-text-secondary); }
.prop-default { font-size: 11px; color: var(--color-text-tertiary); margin-top: 2px; }
.detail-empty { font-size: 12px; color: var(--color-text-tertiary); }

.execute-input :deep(textarea) { font-family: var(--font-mono); font-size: 12px; }
.execute-result {
  margin-top: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.execute-result.error { border-color: #fca5a5; }
.result-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: var(--color-border-light);
  border-bottom: 1px solid var(--color-border);
}
.result-duration { font-size: 11px; color: var(--color-text-tertiary); margin-left: auto; }
.result-body {
  margin: 0;
  padding: var(--space-3);
  font-size: 11px;
  font-family: var(--font-mono);
  overflow: auto;
  max-height: 300px;
  white-space: pre-wrap;
  word-break: break-all;
}
.detail-actions { border-top: 1px solid var(--color-border); padding-top: var(--space-4); }
</style>
