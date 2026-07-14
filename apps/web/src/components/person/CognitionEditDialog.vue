<template>
  <el-dialog append-to-body
    v-model="visible"
    title="配置大脑"
    width="520px"
    :close-on-click-modal="false"
    @open="loadCurrent"
  >
    <el-form ref="formRef" :model="form" label-position="top" class="cognition-form">

      <!-- ① 模型来源 -->
      <div class="section-title">模型来源</div>
      <div class="source-cards">
        <div
          class="source-card"
          :class="{ active: form.modelSource === 'company' }"
          @click="form.modelSource = 'company'"
        >
          <div class="source-card-icon">🏢</div>
          <div class="source-card-body">
            <div class="source-card-name">公司统一模型</div>
            <div class="source-card-desc">使用公司配置的共享模型</div>
          </div>
          <el-icon v-if="form.modelSource === 'company'" class="check-icon"><SuccessFilled /></el-icon>
        </div>
        <div
          class="source-card"
          :class="{ active: form.modelSource === 'personal' }"
          @click="form.modelSource = 'personal'"
        >
          <div class="source-card-icon">👤</div>
          <div class="source-card-body">
            <div class="source-card-name">独立模型</div>
            <div class="source-card-desc">为此 Person 单独配置</div>
          </div>
          <el-icon v-if="form.modelSource === 'personal'" class="check-icon"><SuccessFilled /></el-icon>
        </div>
      </div>

      <!-- ②a 选公司模型 (modelSource = company) -->
      <template v-if="form.modelSource === 'company'">
        <div class="section-title" style="margin-top: var(--space-5)">选择公司配置</div>
        <el-form-item label="所属公司">
          <el-select v-model="form.companyIdForLLM" placeholder="选公司" filterable style="width:100%"
            :disabled="!availableCompanies.length">
            <el-option v-for="c in availableCompanies" :key="c.id" :value="c.id" :label="c.name" />
          </el-select>
          <div v-if="!availableCompanies.length" class="field-hint" style="color: var(--el-color-warning)">
            此 Person 暂未加入任何公司, 无法使用公司模型. 先在公司里添加为成员.
          </div>
        </el-form-item>
        <el-form-item label="公司模型配置">
          <el-select v-model="form.companyLlmConfigId" placeholder="选一条公司模型" filterable
            :disabled="!form.companyIdForLLM || !companyLLMConfigs.length"
            style="width:100%">
            <el-option v-for="cfg in companyLLMConfigs" :key="cfg.id" :value="cfg.id"
              :label="`${cfg.label} (${cfg.provider} · ${cfg.model})`" />
          </el-select>
          <div v-if="form.companyIdForLLM && !companyLLMConfigs.length" class="field-hint"
            style="color: var(--el-color-warning)">
            该公司还没配置 LLM. 前往「公司详情 → 模型配置」tab 添加.
          </div>
          <div v-else-if="form.companyLlmConfigId && selectedCompanyLLMConfig" class="field-hint">
            ✓ 将使用 {{ selectedCompanyLLMConfig.label }} · {{ selectedCompanyLLMConfig.model }};
            Token / Base URL 由公司侧统一管理.
          </div>
        </el-form-item>
      </template>

      <!-- ②b 主对话模型（仅独立模型时显示） -->
      <template v-if="form.modelSource === 'personal'">
      <div class="section-title" style="margin-top: var(--space-5)">主对话模型</div>

      <el-form-item label="提供商">
        <div class="provider-tabs">
          <button
            v-for="p in providers"
            :key="p.value"
            class="provider-tab"
            :class="{ active: form.provider === p.value }"
            @click="form.provider = p.value"
            type="button"
          >
            <span class="provider-icon">{{ p.icon }}</span>
            {{ p.label }}
          </button>
        </div>
      </el-form-item>

      <!-- Anthropic / OpenAI -->
      <template v-if="form.provider !== 'custom'">
        <el-form-item label="模型名称">
          <el-input v-model="form.model" :placeholder="standardModelPlaceholder" />
        </el-form-item>

        <el-form-item label="API Token">
          <el-input
            v-model="form.token"
            type="password"
            show-password
            :placeholder="hasExistingToken ? '••••••••••••（已保存，修改请重新输入）' : (form.provider === 'anthropic' ? 'sk-ant-api...' : 'sk-...')"
          />
        </el-form-item>
      </template>

      <!-- Custom OpenAI 兼容 -->
      <template v-else>
        <el-form-item label="模型别名（展示用）">
          <el-input v-model="form.customModelAlias" placeholder="如：本地 Qwen2.5-72B" />
        </el-form-item>

        <el-form-item label="实际模型名称">
          <el-input v-model="form.model" placeholder="如：qwen2.5:72b 或 Qwen/Qwen2.5-72B-Instruct" />
        </el-form-item>

        <el-form-item label="API 地址 (Base URL)">
          <el-input v-model="form.customBaseUrl" placeholder="http://localhost:11434/v1" />
          <div class="field-hint">Ollama 默认端口 11434；容器部署时可用 http://host.docker.internal:11434/v1</div>
        </el-form-item>

        <el-form-item label="API Key（如不需要认证可留空）">
          <el-input
            v-model="form.token"
            type="password"
            show-password
            placeholder="留空则传 dummy-key"
          />
          <div v-if="hasExistingToken && !form.token" class="field-hint success">
            <el-icon><SuccessFilled /></el-icon>已配置，留空则保持不变
          </div>
        </el-form-item>

        <el-form-item label="x-auth-token（可选）">
          <el-input
            v-model="form.customAuthToken"
            type="password"
            show-password
            :placeholder="hasExistingCustomAuthToken ? '••••••••••••（已保存，修改请重新输入）' : '自部署模型若要求 Header 鉴权可填写'"
          />
          <div v-if="hasExistingCustomAuthToken && !form.customAuthToken" class="field-hint success">
            <el-icon><SuccessFilled /></el-icon>已配置，留空则保持不变
          </div>
        </el-form-item>

        <div class="checkbox-row">
          <el-checkbox v-model="form.customSkipSsl">跳过 SSL 证书验证</el-checkbox>
          <span class="checkbox-hint">自签名证书 / 内网 HTTPS 时开启</span>
        </div>
        <div class="checkbox-row">
          <el-checkbox v-model="form.customBypassProxy">绕过系统代理直连（全部流量）</el-checkbox>
          <span class="checkbox-hint">访问本机部署的模型时建议开启</span>
        </div>
        <el-form-item v-if="!form.customBypassProxy" label="不走代理的地址列表" class="no-proxy-item">
          <el-input
            v-model="form.customNoProxy"
            placeholder="如：192.168.1.*,localhost,*.local（逗号分隔）"
          />
          <div class="field-hint">仅对填写的域名 / IP 绕过代理，其余流量仍走代理</div>
        </el-form-item>
      </template>

      <!-- ③ 审视模型（折叠） -->
      </template>
      <div class="watch-section">
        <button class="watch-toggle" type="button" @click="watchExpanded = !watchExpanded">
          <el-icon class="toggle-arrow" :class="{ rotated: watchExpanded }"><ArrowRight /></el-icon>
          <span>审视模型（心跳 / 自主性检测）</span>
          <el-tag v-if="hasWatchConfig" size="small" type="success" style="margin-left: 8px">已配置</el-tag>
          <el-tag v-else size="small" type="info" style="margin-left: 8px">继承主模型</el-tag>
        </button>

        <div v-if="watchExpanded" class="watch-body">
          <div class="watch-desc">
            <p>
              审视模型用于 AI 的<strong>自主心跳循环</strong>：定期检查自身状态、评估 TodoList、
              决定是否主动行动。这是赋予 AI 自主性的核心机制。
            </p>
            <p>
              由于心跳频率较高（可能每隔数分钟一次），<strong>建议配置低成本模型</strong>
              （如 claude-haiku-4-5、gpt-4o-mini 或本地小模型）以控制 Token 消耗。
            </p>
          </div>

          <el-radio-group v-model="watchMode" class="watch-mode-group">
            <el-radio value="inherit">继承主模型配置</el-radio>
            <el-radio value="custom">独立配置审视模型</el-radio>
          </el-radio-group>

          <template v-if="watchMode === 'custom'">
            <el-form-item label="审视模型提供商" style="margin-top: var(--space-3)">
              <div class="provider-tabs">
                <button
                  v-for="p in providers"
                  :key="p.value"
                  class="provider-tab"
                  :class="{ active: form.watchProvider === p.value }"
                  @click="form.watchProvider = p.value"
                  type="button"
                >
                  <span class="provider-icon">{{ p.icon }}</span>
                  {{ p.label }}
                </button>
              </div>
            </el-form-item>

            <el-form-item label="模型名称">
              <el-input v-model="form.watchModel" :placeholder="watchModelPlaceholder" />
            </el-form-item>

            <el-form-item label="API Token（留空则复用主模型 Token）">
              <el-input
                v-model="form.watchToken"
                type="password"
                show-password
                placeholder="留空则使用主模型的 Token"
              />
              <div v-if="hasExistingWatchToken && !form.watchToken" class="field-hint success">
                <el-icon><SuccessFilled /></el-icon>已配置，留空则保持不变
              </div>
            </el-form-item>

            <el-form-item v-if="form.watchProvider === 'custom'" label="API 地址">
              <el-input v-model="form.watchBaseUrl" placeholder="http://localhost:11434/v1" />
            </el-form-item>
          </template>
        </div>
      </div>

      <!-- ④ Embedding 配置（Phase E2 记忆功能） -->
      <div class="watch-section" style="margin-top: var(--space-4)">
        <button class="watch-toggle" type="button" @click="embeddingExpanded = !embeddingExpanded">
          <el-icon class="toggle-arrow" :class="{ rotated: embeddingExpanded }"><ArrowRight /></el-icon>
          <span>Embedding 配置（记忆功能）</span>
          <el-tag v-if="hasEmbeddingConfig" size="small" type="success" style="margin-left: 8px">已配置</el-tag>
          <el-tag v-else size="small" type="info" style="margin-left: 8px">使用系统默认</el-tag>
        </button>

        <div v-if="embeddingExpanded" class="watch-body">
          <div class="watch-desc">
            <p>
              Embedding 用于将对话摘要转化为向量，实现<strong>跨会话情节记忆</strong>。
              配置后，关闭话题时系统会自动生成记忆并在下次对话中检索相关经历。
            </p>
            <p>
              未配置时使用系统默认（.env 中的 EMBEDDING_* 设置）。
              个人配置优先级高于系统默认。
            </p>
          </div>

          <el-form-item label="Embedding 提供商">
            <div class="provider-tabs">
              <button
                v-for="p in embeddingProviders"
                :key="p.value"
                class="provider-tab"
                :class="{ active: form.embeddingProvider === p.value }"
                @click="form.embeddingProvider = p.value"
                type="button"
              >
                <span class="provider-icon">{{ p.icon }}</span>
                {{ p.label }}
              </button>
            </div>
          </el-form-item>

          <el-form-item label="Embedding 模型">
            <el-input
              v-model="form.embeddingModel"
              :placeholder="form.embeddingProvider === 'openai' ? 'text-embedding-3-small' : 'nomic-embed-text'"
            />
          </el-form-item>

          <el-form-item label="API Key">
            <el-input
              v-model="form.embeddingToken"
              type="password"
              show-password
              :placeholder="hasExistingEmbeddingToken ? '••••••••••••（已保存，修改请重新输入）' : 'API Key'"
            />
          </el-form-item>

          <el-form-item v-if="form.embeddingProvider === 'custom'" label="API 地址 (Base URL)">
            <el-input v-model="form.embeddingBaseUrl" placeholder="http://localhost:11434/v1" />
            <div class="field-hint">Ollama 示例：http://localhost:11434/v1</div>
          </el-form-item>
        </div>
      </div>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button v-if="hasCognition" type="danger" text @click="handleRemove" :loading="removing">
          移除大脑
        </el-button>
        <div style="flex: 1" />
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { SuccessFilled, ArrowRight } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as personsApi from '@/api/persons'
import { listCompanyLLMConfigs, type CompanyLLMConfigDTO } from '@/api/llm-configs'
import type { PersonDTO } from '@claw/shared'

const props = defineProps<{ modelValue: boolean; person: PersonDTO }>()
const emit  = defineEmits<{
  'update:modelValue': [v: boolean]
  updated: []
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const saving            = ref(false)
const removing          = ref(false)
const watchExpanded     = ref(false)
const watchMode         = ref<'inherit' | 'custom'>('inherit')
const embeddingExpanded = ref(false)

const hasCognition            = computed(() => !!props.person.cognition)
const hasExistingToken        = computed(() => props.person.cognition?.llm?.hasCredential === true)
const hasExistingCustomAuthToken = computed(() => props.person.cognition?.llm?.hasCustomAuthToken === true)
const hasExistingWatchToken   = computed(() => props.person.cognition?.watchLLM?.hasCredential === true)
const hasExistingEmbeddingToken = computed(() => props.person.cognition?.embedding?.hasCredential === true)
const hasWatchConfig          = computed(() => !!props.person.cognition?.watchLLM)
const hasEmbeddingConfig      = computed(() => !!props.person.cognition?.embedding)

const providers = [
  { value: 'anthropic', label: 'Claude',   icon: '🔮' },
  { value: 'openai',    label: 'OpenAI',   icon: '⚡' },
  { value: 'custom',    label: '自定义',   icon: '🔧' },
]

const embeddingProviders = [
  { value: 'openai',  label: 'OpenAI',   icon: '⚡' },
  { value: 'custom',  label: '自定义',   icon: '🔧' },
]

const form = ref({
  modelSource: 'personal' as 'personal' | 'company',
  // M5.x: 选公司模型时记录的当前公司 + 选中的 LLMConfig id
  companyIdForLLM: '' as string,
  companyLlmConfigId: '' as string,
  provider: 'anthropic',
  model: '',
  token: '',
  customBaseUrl: '',
  customAuthToken: '',
  customModelAlias: '',
  customSkipSsl: false,
  customBypassProxy: false,
  customNoProxy: '',
  watchProvider: 'anthropic',
  watchModel: '',
  watchToken: '',
  watchBaseUrl: '',
  // Phase E2: Embedding
  embeddingProvider: 'openai',
  embeddingModel: '',
  embeddingToken: '',
  embeddingBaseUrl: '',
})

const standardModelPlaceholder = computed(() =>
  form.value.provider === 'anthropic' ? 'claude-sonnet-4-6' : 'gpt-4o'
)
const watchModelPlaceholder = computed(() => {
  const map: Record<string, string> = {
    anthropic: 'claude-haiku-4-5-20251001',
    openai: 'gpt-4o-mini',
    custom: '模型名称',
  }
  return map[form.value.watchProvider] ?? '模型名称'
})

// M5.x: 公司模型选择支持
const availableCompanies = ref<Array<{ id: string; name: string }>>([])
const companyLLMConfigs = ref<CompanyLLMConfigDTO[]>([])
const selectedCompanyLLMConfig = computed(() =>
  companyLLMConfigs.value.find(c => c.id === form.value.companyLlmConfigId) ?? null,
)

async function loadPersonCompanies() {
  try {
    const list = await personsApi.getPersonCompanies(props.person.id)
    availableCompanies.value = list.map(c => ({ id: c.companyId, name: c.companyName }))
    // 已选 companyLlmConfigId 时, 反查所属公司, 默认填上
    if (form.value.companyLlmConfigId && !form.value.companyIdForLLM && availableCompanies.value.length) {
      // 逐公司试找该 config 归属
      for (const c of availableCompanies.value) {
        const cfgs = await listCompanyLLMConfigs(c.id).catch(() => [])
        if (cfgs.some(cfg => cfg.id === form.value.companyLlmConfigId)) {
          form.value.companyIdForLLM = c.id
          companyLLMConfigs.value = cfgs
          return
        }
      }
    }
    // 若只有一家公司, 默认选中
    if (!form.value.companyIdForLLM && availableCompanies.value.length === 1) {
      form.value.companyIdForLLM = availableCompanies.value[0].id
    }
  } catch {
    availableCompanies.value = []
  }
}

watch(() => form.value.companyIdForLLM, async (cid) => {
  if (!cid) {
    companyLLMConfigs.value = []
    return
  }
  try {
    companyLLMConfigs.value = await listCompanyLLMConfigs(cid)
    // 切换公司后如果旧 config 不在新公司里 → 清空
    if (form.value.companyLlmConfigId && !companyLLMConfigs.value.find(c => c.id === form.value.companyLlmConfigId)) {
      form.value.companyLlmConfigId = ''
    }
  } catch {
    companyLLMConfigs.value = []
  }
})

function loadCurrent() {
  const cog = props.person.cognition
  if (cog?.llm) {
    form.value.modelSource       = cog.modelSource ?? 'personal'
    form.value.companyLlmConfigId = cog.companyLlmConfigId ?? ''
    form.value.companyIdForLLM   = ''  // 由下面的 watch 根据 personCompanies 自动填
    form.value.provider          = cog.llm.provider || 'anthropic'
    form.value.model             = cog.llm.model || ''
    form.value.token             = ''
    form.value.customModelAlias  = cog.llm.modelAlias || ''
    form.value.customBaseUrl     = cog.llm.customBaseUrl || ''
    form.value.customAuthToken   = ''
    form.value.customSkipSsl     = cog.llm.skipSsl ?? false
    form.value.customBypassProxy = cog.llm.bypassProxy ?? false
    form.value.customNoProxy     = cog.llm.noProxy ?? ''
  } else {
    form.value = {
      modelSource: 'personal', companyIdForLLM: '', companyLlmConfigId: '',
      provider: 'anthropic', model: '', token: '',
      customBaseUrl: '', customModelAlias: '',
      customAuthToken: '',
      customSkipSsl: false, customBypassProxy: false, customNoProxy: '',
      watchProvider: 'anthropic', watchModel: '', watchToken: '', watchBaseUrl: '',
      embeddingProvider: 'openai', embeddingModel: '', embeddingToken: '', embeddingBaseUrl: '',
    }
  }
  loadPersonCompanies()

  if (cog?.watchLLM) {
    watchMode.value          = 'custom'
    watchExpanded.value      = true
    form.value.watchProvider = cog.watchLLM.provider || 'anthropic'
    form.value.watchModel    = cog.watchLLM.model || ''
    form.value.watchToken    = ''
    form.value.watchBaseUrl  = cog.watchLLM.customBaseUrl || ''
  } else {
    watchMode.value = 'inherit'
  }

  if (cog?.embedding) {
    embeddingExpanded.value       = true
    form.value.embeddingProvider  = cog.embedding.provider || 'openai'
    form.value.embeddingModel     = cog.embedding.model || ''
    form.value.embeddingToken     = ''
    form.value.embeddingBaseUrl   = cog.embedding.baseUrl || ''
  }
}

async function handleSave() {
  // M5.x: 选公司模型时, 必须先选定 companyLlmConfigId
  if (form.value.modelSource === 'company') {
    if (!form.value.companyLlmConfigId) {
      ElMessage.warning('请选择一条公司模型配置')
      return
    }
  }
  saving.value = true
  try {
    const payload: Record<string, unknown> = {
      mode: 'LLM',
      modelSource: form.value.modelSource,
      // 切回 personal 时显式清空, 避免悬挂引用
      companyLlmConfigId: form.value.modelSource === 'company' ? form.value.companyLlmConfigId : '',
      provider: form.value.provider,
      model: form.value.model,
    }

    if (form.value.token) payload.token = form.value.token

    if (form.value.provider === 'custom') {
      payload.customBaseUrl     = form.value.customBaseUrl
      if (form.value.customAuthToken) payload.customAuthToken = form.value.customAuthToken
      payload.customModelAlias  = form.value.customModelAlias
      payload.customSkipSsl     = form.value.customSkipSsl
      payload.customBypassProxy = form.value.customBypassProxy
      payload.customNoProxy     = form.value.customBypassProxy ? '' : form.value.customNoProxy
    }

    // 审视模型
    if (watchMode.value === 'custom') {
      payload.watchProvider = form.value.watchProvider
      payload.watchModel    = form.value.watchModel
      if (form.value.watchToken) payload.watchToken = form.value.watchToken
      if (form.value.watchProvider === 'custom') {
        payload.watchBaseUrl = form.value.watchBaseUrl
      }
    } else {
      // 继承主模型 = 清空独立审视配置
      payload.watchProvider = ''
      payload.watchModel    = ''
      payload.watchBaseUrl  = ''
    }

    // Phase E2: Embedding 配置
    if (form.value.embeddingModel) {
      payload.embeddingProvider = form.value.embeddingProvider
      payload.embeddingModel    = form.value.embeddingModel
      if (form.value.embeddingToken) payload.embeddingToken = form.value.embeddingToken
      if (form.value.embeddingProvider === 'custom') {
        payload.embeddingBaseUrl = form.value.embeddingBaseUrl
      }
    }

    await personsApi.setCognition(props.person.id, payload)
    ElMessage.success('大脑配置已保存')
    emit('updated')
    visible.value = false
  } finally {
    saving.value = false
  }
}

async function handleRemove() {
  await ElMessageBox.confirm('确定移除大脑配置？此 Person 将无法进行 AI 对话。', '移除大脑', {
    type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消',
  })
  removing.value = true
  try {
    await personsApi.removeCognition(props.person.id)
    ElMessage.success('大脑配置已移除')
    emit('updated')
    visible.value = false
  } finally {
    removing.value = false
  }
}
</script>

<style scoped>
.cognition-form { padding: 4px 0; }

.section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-3);
}

/* 模型来源卡片 */
.source-cards {
  display: flex;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}

.source-card {
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 10px 12px;
  border: 1.5px solid var(--color-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all var(--transition-fast);
  position: relative;
}
.source-card.active {
  border-color: var(--color-primary);
  background: rgba(94,106,210,.06);
}
.source-card.disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.source-card-icon { font-size: 18px; flex-shrink: 0; }
.source-card-name { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.source-card-desc { font-size: 11px; color: var(--color-text-tertiary); margin-top: 1px; }
.check-icon { color: var(--color-primary); font-size: 16px; margin-left: auto; }
.coming-tag { margin-left: auto; }

/* 提供商切换 tab */
.provider-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.provider-tab {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 14px;
  border: 1.5px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: none;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all var(--transition-fast);
}
.provider-tab:hover { border-color: var(--color-primary); color: var(--color-primary); }
.provider-tab.active {
  border-color: var(--color-primary);
  background: rgba(94,106,210,.08);
  color: var(--color-primary);
}
.provider-icon { font-size: 14px; }

/* 字段提示 */
.field-hint {
  font-size: 12px;
  color: var(--color-text-tertiary);
  margin-top: 5px;
}
.field-hint.success {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--color-success);
}

/* Checkbox 行 */
.checkbox-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}
.checkbox-hint {
  font-size: 12px;
  color: var(--color-text-tertiary);
}
.no-proxy-item {
  margin-top: var(--space-2);
  margin-bottom: var(--space-2);
}

/* 审视模型折叠区 */
.watch-section {
  margin-top: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.watch-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: var(--color-bg-base);
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
  text-align: left;
  transition: background var(--transition-fast);
}
.watch-toggle:hover { background: var(--color-bg-hover); }

.toggle-arrow {
  font-size: 12px;
  transition: transform var(--transition-fast);
  color: var(--color-text-tertiary);
}
.toggle-arrow.rotated { transform: rotate(90deg); }

.watch-body {
  padding: var(--space-4);
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.watch-desc {
  background: rgba(245, 158, 11, .06);
  border: 1px solid rgba(245, 158, 11, .2);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  margin-bottom: var(--space-3);
}
.watch-desc p {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin: 0 0 6px;
  line-height: 1.6;
}
.watch-desc p:last-child { margin-bottom: 0; }
.watch-desc strong { color: var(--color-text-primary); }

.watch-mode-group { margin-bottom: var(--space-3); }

/* Footer */
.dialog-footer {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
