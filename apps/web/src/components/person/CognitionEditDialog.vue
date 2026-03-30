<template>
  <el-dialog
    v-model="visible"
    title="配置大脑"
    width="480px"
    :close-on-click-modal="false"
    @open="loadCurrent"
  >
    <el-form ref="formRef" :model="form" label-position="top" class="cognition-form">
      <el-form-item label="认知模式">
        <el-radio-group v-model="form.mode">
          <el-radio-button value="LLM">LLM 大模型</el-radio-button>
          <el-radio-button value="RULE" disabled>规则引擎（E4+）</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <template v-if="form.mode === 'LLM'">
        <el-form-item label="LLM 提供商">
          <el-select v-model="form.provider" style="width: 100%">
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
          <div v-if="hasExistingToken" class="token-hint">
            <el-icon><SuccessFilled /></el-icon>
            已配置 Token，留空则保持不变
          </div>
        </el-form-item>
      </template>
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
import { ref, computed } from 'vue'
import { SuccessFilled } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as personsApi from '@/api/persons'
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

const saving   = ref(false)
const removing = ref(false)

const hasCognition     = computed(() => !!props.person.cognition)
const hasExistingToken = computed(() => props.person.cognition?.llm?.hasCredential === true)

const form = ref({
  mode: 'LLM' as 'LLM' | 'RULE',
  provider: 'anthropic',
  model: '',
  token: '',
})

const modelPlaceholder = computed(() =>
  form.value.provider === 'anthropic' ? 'claude-sonnet-4-6' : 'gpt-4o'
)

function loadCurrent() {
  const cog = props.person.cognition
  if (cog) {
    form.value.mode     = cog.mode as 'LLM' | 'RULE'
    form.value.provider = cog.llm?.provider ?? 'anthropic'
    form.value.model    = cog.llm?.model ?? ''
    form.value.token    = ''
  } else {
    form.value = { mode: 'LLM', provider: 'anthropic', model: '', token: '' }
  }
}

async function handleSave() {
  saving.value = true
  try {
    const payload: Record<string, unknown> = { mode: form.value.mode }
    if (form.value.mode === 'LLM') {
      payload.provider = form.value.provider
      payload.model    = form.value.model
      if (form.value.token) payload.token = form.value.token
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

.token-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-success);
  margin-top: 6px;
}

.dialog-footer {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
