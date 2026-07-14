<template>
  <el-dialog append-to-body
    v-model="visible"
    title="创建 Person"
    width="560px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top" class="create-form">
      <!-- Step indicator -->
      <div class="steps">
        <div v-for="(step, i) in steps" :key="step" class="step" :class="{ active: currentStep === i, done: currentStep > i }">
          <div class="step-dot">{{ currentStep > i ? '✓' : i + 1 }}</div>
          <span>{{ step }}</span>
        </div>
      </div>

      <!-- Step 1: Identity + Type -->
      <template v-if="currentStep === 0">
        <el-form-item label="认知类型" prop="cognitiveType">
          <div class="type-selector">
            <div
              v-for="t in cogTypes"
              :key="t.value"
              class="type-option"
              :class="{ selected: form.cognitiveType === t.value }"
              @click="form.cognitiveType = t.value as 'AI' | 'HUMAN'; currentStep = 0"
            >
              <div class="type-icon" :style="{ color: t.color, background: t.color + '18' }">
                <el-icon><component :is="t.icon" /></el-icon>
              </div>
              <div class="type-label">{{ t.label }}</div>
              <div class="type-desc">{{ t.desc }}</div>
            </div>
          </div>
        </el-form-item>

        <el-alert
          v-if="form.cognitiveType === 'HUMAN'"
          type="info" :closable="false" show-icon
          title="人类成员是平台的真实用户"
          description="只需要一个名字。不需要 SOUL、模型配置 — 那些是 AI 员工的内在配置。"
          style="margin-bottom: 12px"
        />
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="姓名" prop="name">
              <el-input v-model="form.name" placeholder="如：Alice" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="职能 / 角色" prop="role">
              <el-input v-model="form.role" placeholder="如：产品经理" />
            </el-form-item>
          </el-col>
        </el-row>
      </template>

      <!-- Step 2: SOUL Markdown (导入文件 / 粘贴内容; 与 PersonsView 导入页统一) -->
      <template v-if="currentStep === 1">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="粘贴或上传 SOUL Markdown 文件"
          description="建议包含 frontmatter (name/description) + 身份卡 / 核心心智模型 / 决策启发式 / 表达DNA / 使用说明. 留空也可, 创建后到 SOUL 工作台再写. 参考格式: github.com/jnMetaCode/agency-agents-zh"
          style="margin-bottom: 12px"
        />
        <el-form-item label="上传本地文件">
          <input type="file" accept=".md,.markdown,.txt" @change="handleSoulFilePick" />
          <div class="field-hint" style="margin-top: 4px">支持 .md / .markdown / .txt</div>
        </el-form-item>
        <el-form-item label="内容 (可粘贴或编辑)">
          <el-input
            v-model="form.soulMarkdown"
            type="textarea"
            :rows="12"
            placeholder="# 我是谁&#10;&#10;## 核心心智模型&#10;&#10;## 决策启发式&#10;&#10;## 表达 DNA"
          />
        </el-form-item>
        <div v-if="form.soulMarkdown.trim()" class="field-hint" style="color: var(--el-color-success)">
          ✓ 已收到 {{ form.soulMarkdown.length }} 字符. 创建 Person 后会保存为 SOUL Profile.
        </div>
      </template>

      <!-- Step 3: 模型 (AI only; HUMAN 流程只有一步, 到不了这里) -->
      <template v-if="currentStep === 2">
        <template v-if="form.cognitiveType === 'AI'">
          <el-form-item label="LLM 提供商">
            <el-select v-model="form.provider" placeholder="选择提供商" style="width: 100%">
              <el-option label="Anthropic (Claude)" value="anthropic" />
              <el-option label="OpenAI (GPT)" value="openai" />
              <el-option label="自定义 (OpenAI 兼容协议 / 本地网关)" value="custom" />
            </el-select>
          </el-form-item>

          <el-form-item label="模型">
            <el-input v-model="form.model" :placeholder="modelPlaceholder" />
          </el-form-item>

          <el-form-item label="API Token">
            <el-input
              v-model="form.token"
              type="password"
              show-password
              :placeholder="form.provider === 'custom' ? 'API Key (可选, custom 走 X-Auth-Token 时可空)' : 'sk-… （加密存储，不会明文显示）'"
            />
          </el-form-item>

          <template v-if="form.provider === 'custom'">
            <el-form-item label="Base URL" required>
              <el-input v-model="form.customBaseUrl" placeholder="http://localhost:11434/v1" />
            </el-form-item>
            <el-form-item label="X-Auth-Token (可选, 网关额外鉴权)">
              <el-input v-model="form.customAuthToken" type="password" show-password placeholder="网关 token 头" />
            </el-form-item>
            <el-form-item>
              <el-checkbox v-model="form.customSkipSsl">跳过 SSL 证书验证 (自签 / 内网)</el-checkbox>
            </el-form-item>
            <el-form-item>
              <el-checkbox v-model="form.customBypassProxy">绕过系统代理</el-checkbox>
            </el-form-item>
            <div class="cognition-hint" style="margin-top: 8px">
              更细的参数 (no_proxy / timeout / max_tokens) 可在创建后到「大脑配置」里设置.
            </div>
          </template>

          <div v-else class="cognition-hint">
            <el-icon><InfoFilled /></el-icon>
            大脑可以在创建后随时更改，也可以先跳过。
          </div>
        </template>
      </template>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button @click="visible = false">取消</el-button>
        <el-button v-if="currentStep > 0" @click="currentStep--">上一步</el-button>
        <el-button
          v-if="currentStep < steps.length - 1"
          type="primary"
          @click="nextStep"
        >下一步</el-button>
        <el-button
          v-else
          type="primary"
          :loading="submitting"
          @click="handleSubmit"
        >创建</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { InfoFilled } from '@element-plus/icons-vue'
import { ElMessage, type FormInstance } from 'element-plus'
import { usePersonsStore } from '@/stores/persons'
import { saveSoulProfile } from '@/api/persons'
import type { PersonDTO } from '@claw/shared'

const props = defineProps<{ modelValue: boolean }>()
const emit  = defineEmits<{
  'update:modelValue': [v: boolean]
  created: [person: PersonDTO]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const personsStore = usePersonsStore()
const formRef = ref<FormInstance>()
const currentStep = ref(0)
const submitting  = ref(false)
// UX: 按类型分流 — 人类是真实用户, 不需要 SOUL/模型 (那是 AI 的东西)
const steps = computed(() =>
  form.value.cognitiveType === 'HUMAN' ? ['身份'] : ['身份', 'SOUL', '模型'],
)

const form = ref({
  cognitiveType: 'AI' as 'AI' | 'HUMAN',
  name: '',
  role: '',
  /** SOUL Markdown 内容 (创建成功后通过 saveSoulProfile 单独入库) */
  soulMarkdown: '',
  provider: 'anthropic',
  model: '',
  token: '',
  // custom provider 字段
  customBaseUrl: '',
  customAuthToken: '',
  customSkipSsl: false,
  customBypassProxy: false,
})

const rules = computed(() => ({
  name: [{ required: true, message: '请输入姓名', trigger: 'blur' }],
  ...(form.value.cognitiveType === 'AI'
    ? { role: [{ required: true, message: '请输入职能', trigger: 'blur' }] }
    : {}),
}))

const cogTypes = [
  { value: 'AI',    label: 'AI',   icon: 'Cpu',  color: '#5E6AD2', desc: 'LLM 驱动，有独立思维' },
  // 注: 真实人类未来接入系统账号; 当前 HUMAN Person 主要用于"标记被引用的合作者"
  { value: 'HUMAN', label: '人类', icon: 'User', color: '#0EA5E9', desc: '平台的真实用户 (你自己或同事)' },
]

const modelPlaceholder = computed(() => {
  if (form.value.provider === 'anthropic') return 'claude-sonnet-4-6'
  if (form.value.provider === 'openai')    return 'gpt-4o'
  return 'qwen2.5-72b 等自定义别名'
})

async function nextStep() {
  if (currentStep.value === 0) {
    await formRef.value?.validate()
  }
  currentStep.value++
}

async function handleSubmit() {
  submitting.value = true
  try {
    // BUGFIX: 此前 model 留空 (用户以为占位符即默认) 会把整个 cognition 静默丢弃,
    // token/provider 全部不保存。现在 model 缺省用推荐值, 只要是 AI 就保存模型配置。
    const effectiveModel = form.value.model.trim() || modelPlaceholder.value
    const hasCognition = form.value.cognitiveType === 'AI'
    // 旧版的 soul.backstory / personality / values / communicationStyle 不再在创建对话框收集,
    // 由 SOUL Markdown profile 统一表达 (创建成功后单独 POST 上传).
    // 老字段保留 schema 但置空, PersonsView 的 SoulMarkdownView 会优先用 markdown profile.
    const person = await personsStore.create({
      cognitiveType: form.value.cognitiveType,
      identity: {
        name: form.value.name,
        role: form.value.cognitiveType === 'HUMAN' ? (form.value.role || '成员') : form.value.role,
      },
      soul: {
        personality: [],
        values: [],
      },
      ...(hasCognition && {
        cognition: {
          mode: 'LLM',
          provider: form.value.provider,
          model: effectiveModel,
          token: form.value.token || undefined,
          // custom provider 透传 (新建时只采集核心几项, 更细的去大脑配置里改)
          ...(form.value.provider === 'custom' ? {
            customBaseUrl: form.value.customBaseUrl,
            ...(form.value.customAuthToken ? { customAuthToken: form.value.customAuthToken } : {}),
            customSkipSsl: form.value.customSkipSsl,
            customBypassProxy: form.value.customBypassProxy,
          } : {}),
        },
      }),
    })

    // 若用户在 SOUL step 提供了 Markdown 内容, 创建成功后单独保存为 SOUL Profile
    const md = form.value.soulMarkdown.trim()
    if (md) {
      try {
        await saveSoulProfile(person.id, { content: md, format: 'markdown' })
      } catch (err: any) {
        ElMessage.warning(`Person 已创建, 但 SOUL 保存失败: ${err?.response?.data?.message ?? err?.message ?? '请到 SOUL 工作台再试'}`)
      }
    }

    emit('created', person)
  } finally {
    submitting.value = false
  }
}

function handleSoulFilePick(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (file.size > 200 * 1024) {
    ElMessage.warning('文件超过 200KB, 请截短后再试')
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    form.value.soulMarkdown = String(reader.result ?? '')
  }
  reader.onerror = () => ElMessage.error('读文件失败')
  reader.readAsText(file, 'utf-8')
}

function resetForm() {
  currentStep.value = 0
  form.value = {
    cognitiveType: 'AI', name: '', role: '',
    soulMarkdown: '',
    provider: 'anthropic', model: '', token: '',
    customBaseUrl: '', customAuthToken: '', customSkipSsl: false, customBypassProxy: false,
  }
}
</script>

<style scoped>
.create-form { padding: 4px 0; }

.steps {
  display: flex;
  justify-content: center;
  gap: var(--space-6);
  margin-bottom: var(--space-6);
  padding-bottom: var(--space-5);
  border-bottom: 1px solid var(--color-border);
}
.step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-tertiary);
  transition: color var(--transition-fast);
}
.step.active { color: var(--color-primary); }
.step.done   { color: var(--color-success); }
.step-dot {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid currentColor;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
}
.step.active .step-dot { background: var(--color-primary); color: white; border-color: var(--color-primary); }
.step.done .step-dot { background: var(--color-success); color: white; border-color: var(--color-success); }

.type-selector {
  display: flex;
  gap: var(--space-3);
  width: 100%;
}
.type-option {
  flex: 1;
  border: 2px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  cursor: pointer;
  transition: border-color var(--transition-fast), background var(--transition-fast);
  text-align: center;
}
.type-option:hover  { border-color: var(--color-primary); }
.type-option.selected { border-color: var(--color-primary); background: var(--color-primary-bg); }
.type-icon {
  width: 36px; height: 36px;
  border-radius: var(--radius-md);
  display: flex; align-items: center; justify-content: center;
  font-size: 18px;
  margin: 0 auto var(--space-2);
}
.type-label { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.type-desc  { font-size: 11px; color: var(--color-text-secondary); margin-top: 2px; }

.personality-tag { margin-right: 6px; margin-bottom: 6px; }

.skip-notice, .cognition-hint {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  font-size: 13px;
  color: var(--color-text-secondary);
  background: var(--color-border-light);
  border-radius: var(--radius-md);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-4);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
