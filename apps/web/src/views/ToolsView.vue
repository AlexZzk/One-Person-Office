<template>
  <div class="tools-view">
    <!-- Header: 与其它页面统一的 page-header 模式 -->
    <div class="page-header">
      <div>
        <h1 class="page-title">工具</h1>
        <p class="page-subtitle">{{ tools.length }} 个能力 · 按作用域分为 工作空间 / 系统能力 / 外部连接 三类</p>
      </div>
    </div>

    <div class="tools-layout">
      <!-- Left: grouped tool list -->
      <div class="tool-list">
        <div v-if="loading" class="tool-list-loading">
          <el-skeleton :rows="4" animated />
        </div>
        <div v-else-if="!tools.length" class="tool-list-empty">
          <el-empty description="暂无工具" :image-size="64">
            <div class="empty-hint">工具通过 tools/ 目录中的 manifest.json 自动注册，重启服务后生效。</div>
          </el-empty>
        </div>
        <template v-else>
          <template v-for="group in groupedTools" :key="group.id">
            <div v-if="group.tools.length" class="group-header">
              <span class="group-dot" :class="`dot-${group.id}`" />
              <span class="group-name">{{ group.label }}</span>
              <span class="group-desc">{{ group.desc }}</span>
            </div>
            <div
              v-for="tool in group.tools"
              :key="tool.id"
              class="tool-card"
              :class="{ selected: selectedId === tool.id, disabled: !tool.enabled }"
              @click="selectTool(tool)"
            >
              <div class="tool-card-header">
                <span class="tool-card-name">{{ tool.name }}</span>
                <el-switch
                  :model-value="tool.enabled"
                  size="small"
                  style="margin-left: auto"
                  @change="(v: boolean) => toggleEnabled(tool, v)"
                  @click.stop
                />
              </div>
              <div class="tool-card-handler">{{ tool.handler }}</div>
              <div class="tool-card-badges">
                <el-tag size="small" :type="accessBadge(tool).type" effect="plain">{{ accessBadge(tool).label }}</el-tag>
                <el-tag v-if="needsConfig(tool)" size="small" type="warning" effect="plain">需凭证</el-tag>
              </div>
            </div>
          </template>
        </template>
      </div>

      <!-- Right: detail -->
      <div class="tool-detail" v-if="selected">
        <div class="detail-section">
          <div class="detail-title">{{ selected.name }}</div>
          <div class="detail-meta">
            <el-tag :type="categoryOf(selected) === 'system' ? 'danger' : categoryOf(selected) === 'connector' ? 'warning' : 'success'" size="small">
              {{ categoryLabel(categoryOf(selected)) }}
            </el-tag>
            <el-tag size="small" :type="accessBadge(selected).type" effect="plain">{{ accessBadge(selected).label }}</el-tag>
            <span class="detail-version">v{{ selected.version }}</span>
          </div>
          <div class="detail-desc">{{ selected.description }}</div>
        </div>

        <!-- 谁能用: 按分类的授权模型说明 -->
        <div class="detail-block access-model">
          <div class="detail-block-label">谁能用</div>
          <div class="access-model-body">
            <template v-if="categoryOf(selected) === 'workspace'">
              <b>工作空间工具</b>——只作用于当前任务绑定的代码仓沙箱内，天然安全。
              内置即用、全员默认可用；管理岗（PM/CEO/秘书）由角色（JobProfile）自动收掉写入类工具，无需逐人配置。
            </template>
            <template v-else-if="categoryOf(selected) === 'system'">
              <b>系统能力工具</b>——会触碰本机资源（终端 / 屏幕 / 浏览器），风险较高。
              全员默认可用但受角色边界约束；shell 命令另有危险命令黑名单拦截。
            </template>
            <template v-else-if="categoryOf(selected) === 'connector'">
              <b>外部连接工具</b>——用于访问外部世界（第三方 API / 网页 / Webhook）。
              需要凭证时在下方为公司配置一次即全员生效；<b>平台自身服务的地址被防火墙拦截</b>——内部能力一律走执行动作，不经此工具。
            </template>
            <template v-else>
              旧分类工具——建议在 manifest.json 中迁移到 workspace / system / connector 三类之一。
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

        <!-- Quick Execute (开发者调试, 默认折叠) -->
        <div class="detail-block">
          <el-collapse class="debug-collapse">
            <el-collapse-item name="debug">
              <template #title>
                <span class="detail-block-label" style="margin-bottom:0">开发者调试 · 快速执行</span>
              </template>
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
            </el-collapse-item>
          </el-collapse>
        </div>

        <!-- Actions (non-builtin only) -->
        <div class="detail-actions" v-if="!selected.builtIn">
          <el-button type="danger" text :icon="Delete" @click="handleDelete(selected)">删除工具</el-button>
        </div>
      </div>
      <div class="tool-detail tool-detail-empty" v-else>
        <el-empty description="选择一个工具查看详情" :image-size="80">
          <div class="empty-guide">
            <div class="guide-title">工具三分类模型</div>
            <ul class="guide-steps">
              <li><b>工作空间</b>——文件读写 / 分支同步，只作用于任务绑定的代码仓沙箱内，内置即用。</li>
              <li><b>系统能力</b>——终端 / 截屏 / 浏览器，触碰本机资源，受角色边界与危险命令黑名单约束。</li>
              <li><b>外部连接</b>——访问外部 API 与网页；凭证在公司配一次全员生效，平台内部服务被防火墙拦截。</li>
              <li>新增工具：在 <code>packages/tools-runtime</code> 实现 handler + <code>tools/&lt;name&gt;/manifest.json</code>（type 填三类之一），重启即自动注册。</li>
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

// ── 工具三分类 ───────────────────────────────────────────────────────────────

type Category = 'workspace' | 'system' | 'connector' | 'other'

/** 兼容存量数据: 旧 type 值按 handler/语义映射到新分类 */
function categoryOf(tool: ToolDTO): Category {
  const t = tool.type as string
  if (t === 'workspace' || t === 'system' || t === 'connector') return t
  // 旧值兜底映射
  if (t === 'storage' || t === 'vcs') return 'workspace'
  if (t === 'api') return 'connector'
  if (t === 'execute') return 'system'
  return 'other'
}

function categoryLabel(c: Category) {
  return ({ workspace: '工作空间', system: '系统能力', connector: '外部连接', other: '其它' } as Record<Category, string>)[c]
}

const GROUPS: Array<{ id: Category; label: string; desc: string }> = [
  { id: 'workspace', label: '工作空间', desc: '任务代码仓沙箱内 · 内置即用' },
  { id: 'system',    label: '系统能力', desc: '触碰本机资源 · 角色受限' },
  { id: 'connector', label: '外部连接', desc: '访问外部世界 · 公司配凭证' },
  { id: 'other',     label: '其它',    desc: '未分类（旧格式）' },
]

const groupedTools = computed(() =>
  GROUPS.map(g => ({ ...g, tools: tools.value.filter(t => categoryOf(t) === g.id) })),
)

/** 列表卡片上的授权状态徽章 */
function accessBadge(tool: ToolDTO): { label: string; type: '' | 'success' | 'warning' | 'info' | 'danger' } {
  if (!tool.enabled) return { label: '已禁用', type: 'danger' }
  const c = categoryOf(tool)
  if (c === 'workspace') return { label: '内置即用', type: 'success' }
  if (c === 'system') return { label: '角色受限', type: 'warning' }
  if (c === 'connector') return { label: needsConfig(tool) ? '公司配凭证' : '公司启用', type: 'info' }
  return { label: tool.builtIn ? '内置' : '外部', type: 'info' }
}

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
  padding: var(--space-8);
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tools-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  overflow: hidden;
}

/* Left: grouped list */
.tool-list {
  width: 320px;
  flex-shrink: 0;
  border-right: 1px solid var(--color-border);
  overflow-y: auto;
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.tool-list-loading, .tool-list-empty { padding: var(--space-4); }
.empty-hint { font-size: 11px; color: var(--color-text-tertiary); text-align: center; line-height: 1.5; }

.group-header {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-2) var(--space-1);
}
.group-header:first-child { padding-top: var(--space-1); }
.group-dot { width: 8px; height: 8px; border-radius: 50%; align-self: center; flex-shrink: 0; }
.dot-workspace { background: var(--color-success); }
.dot-system    { background: var(--color-danger); }
.dot-connector { background: var(--color-warning); }
.dot-other     { background: var(--color-border); }
.group-name { font-size: 12px; font-weight: 700; color: var(--color-text-primary); }
.group-desc { font-size: 11px; color: var(--color-text-tertiary); }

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
.tool-card-header { display: flex; align-items: center; gap: var(--space-1); }
.tool-card-name { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.tool-card-handler { font-size: 11px; color: var(--color-text-tertiary); font-family: var(--font-mono); margin: 2px 0 6px; }
.tool-card-badges { display: flex; gap: var(--space-1); flex-wrap: wrap; }

/* Right: detail */
.tool-detail {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-8) var(--space-6);
}
.tool-detail > * { max-width: 720px; margin-left: auto; margin-right: auto; }
.tool-detail-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: none;
}
.empty-guide { text-align: left; margin-top: var(--space-4); max-width: 460px; }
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

.debug-collapse { border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden; }
.debug-collapse :deep(.el-collapse-item__header) { padding: 0 var(--space-3); background: var(--color-bg-base); }
.debug-collapse :deep(.el-collapse-item__content) { padding: var(--space-3); }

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
