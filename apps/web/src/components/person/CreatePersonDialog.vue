<template>
  <el-dialog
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
              @click="form.cognitiveType = t.value"
            >
              <div class="type-icon" :style="{ color: t.color, background: t.color + '18' }">
                <el-icon><component :is="t.icon" /></el-icon>
              </div>
              <div class="type-label">{{ t.label }}</div>
              <div class="type-desc">{{ t.desc }}</div>
            </div>
          </div>
        </el-form-item>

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

      <!-- Step 2: SOUL -->
      <template v-if="currentStep === 1">
        <el-form-item label="背景故事">
          <el-input
            v-model="form.backstory"
            type="textarea"
            :rows="3"
            placeholder="描述这个人的背景，会成为 AI Persona 的一部分…"
          />
        </el-form-item>

        <el-form-item label="性格标签">
          <el-tag
            v-for="(tag, i) in form.personality"
            :key="tag"
            closable
            @close="form.personality.splice(i, 1)"
            class="personality-tag"
          >{{ tag }}</el-tag>
          <el-input
            v-if="personalityInputVisible"
            ref="personalityInputEl"
            v-model="personalityInput"
            size="small"
            style="width: 100px"
            @keyup.enter="addPersonality"
            @blur="addPersonality"
          />
          <el-button v-else size="small" @click="showPersonalityInput">+ 添加</el-button>
        </el-form-item>

        <el-form-item label="沟通风格">
          <el-input v-model="form.communicationStyle" placeholder="如：简洁直接，喜欢用数据说话" />
        </el-form-item>
      </template>

      <!-- Step 3: Cognition (AI only) -->
      <template v-if="currentStep === 2">
        <div v-if="form.cognitiveType !== 'AI'" class="skip-notice">
          <el-icon><InfoFilled /></el-icon>
          {{ form.cognitiveType === 'HUMAN' ? '人类 Person 不需要配置大脑，可跳过此步骤' : 'ROBOT 使用规则引擎，暂不支持配置' }}
        </div>

        <template v-else>
          <el-form-item label="LLM 提供商">
            <el-select v-model="form.provider" placeholder="选择提供商" style="width: 100%">
              <el-option label="Anthropic (Claude)" value="anthropic" />
              <el-option label="OpenAI (GPT)" value="openai" />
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
              placeholder="sk-… （加密存储，不会明文显示）"
            />
          </el-form-item>

          <div class="cognition-hint">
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
import { ref, computed, nextTick } from 'vue'
import { InfoFilled } from '@element-plus/icons-vue'
import type { FormInstance } from 'element-plus'
import { usePersonsStore } from '@/stores/persons'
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
const steps = ['身份', 'SOUL 性格', '大脑配置']

const personalityInputVisible = ref(false)
const personalityInput = ref('')
const personalityInputEl = ref<{ focus: () => void }>()

const form = ref({
  cognitiveType: 'AI' as 'AI' | 'HUMAN' | 'ROBOT',
  name: '',
  role: '',
  backstory: '',
  personality: [] as string[],
  communicationStyle: '',
  provider: 'anthropic',
  model: '',
  token: '',
})

const rules = {
  name: [{ required: true, message: '请输入姓名', trigger: 'blur' }],
  role: [{ required: true, message: '请输入职能', trigger: 'blur' }],
}

const cogTypes = [
  { value: 'AI',    label: 'AI',   icon: 'Cpu',     color: '#5E6AD2', desc: 'LLM 驱动，有独立思维' },
  { value: 'HUMAN', label: '人类', icon: 'User',    color: '#0EA5E9', desc: '真实人类，系统管理身份' },
  { value: 'ROBOT', label: '机器人', icon: 'Monitor', color: '#8B5CF6', desc: '规则引擎驱动（E4+）' },
]

const modelPlaceholder = computed(() =>
  form.value.provider === 'anthropic'
    ? 'claude-sonnet-4-6'
    : 'gpt-4o'
)

async function nextStep() {
  if (currentStep.value === 0) {
    await formRef.value?.validate()
  }
  currentStep.value++
}

async function handleSubmit() {
  submitting.value = true
  try {
    const hasCognition = form.value.cognitiveType === 'AI' && form.value.model
    const person = await personsStore.create({
      cognitiveType: form.value.cognitiveType,
      identity: { name: form.value.name, role: form.value.role },
      soul: {
        backstory: form.value.backstory || undefined,
        personality: form.value.personality,
        values: [],
        communicationStyle: form.value.communicationStyle || undefined,
      },
      ...(hasCognition && {
        cognition: {
          mode: 'LLM',
          provider: form.value.provider,
          model: form.value.model,
          token: form.value.token || undefined,
        },
      }),
    })
    emit('created', person)
  } finally {
    submitting.value = false
  }
}

function showPersonalityInput() {
  personalityInputVisible.value = true
  nextTick(() => personalityInputEl.value?.focus())
}

function addPersonality() {
  const val = personalityInput.value.trim()
  if (val && !form.value.personality.includes(val)) {
    form.value.personality.push(val)
  }
  personalityInput.value = ''
  personalityInputVisible.value = false
}

function resetForm() {
  currentStep.value = 0
  form.value = {
    cognitiveType: 'AI', name: '', role: '', backstory: '',
    personality: [], communicationStyle: '', provider: 'anthropic', model: '', token: '',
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
