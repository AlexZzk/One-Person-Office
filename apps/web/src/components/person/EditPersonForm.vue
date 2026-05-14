<template>
  <div class="edit-form">
    <el-form ref="formRef" :model="form" label-position="top">
      <!-- Identity -->
      <div class="form-section-title">身份</div>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="姓名" :rules="[{ required: true, message: '必填' }]" prop="name">
            <el-input v-model="form.name" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="职能 / 角色" prop="role">
            <el-input v-model="form.role" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="部门">
        <el-input v-model="form.department" placeholder="如：产品部" />
      </el-form-item>

      <!-- SOUL -->
      <div class="form-section-title" style="margin-top: var(--space-4)">SOUL 性格</div>
      <el-form-item label="背景故事">
        <el-input
          v-model="form.backstory"
          type="textarea"
          :rows="3"
          placeholder="描述这个人的背景…"
        />
      </el-form-item>

      <el-form-item label="性格标签">
        <div class="tags-edit-area">
          <el-tag
            v-for="(tag, i) in form.personality"
            :key="tag"
            closable
            size="small"
            @close="form.personality.splice(i, 1)"
            class="editable-tag"
          >{{ tag }}</el-tag>
          <el-input
            v-if="personalityInputVisible"
            ref="personalityInputEl"
            v-model="personalityInput"
            size="small"
            style="width: 90px"
            @keyup.enter="addPersonality"
            @blur="addPersonality"
          />
          <button v-else class="add-tag-btn" @click="showPersonalityInput">+ 添加</button>
        </div>
      </el-form-item>

      <el-form-item label="价值观标签">
        <div class="tags-edit-area">
          <el-tag
            v-for="(val, i) in form.values"
            :key="val"
            closable
            size="small"
            type="warning"
            @close="form.values.splice(i, 1)"
            class="editable-tag"
          >{{ val }}</el-tag>
          <el-input
            v-if="valuesInputVisible"
            ref="valuesInputEl"
            v-model="valuesInput"
            size="small"
            style="width: 90px"
            @keyup.enter="addValue"
            @blur="addValue"
          />
          <button v-else class="add-tag-btn" @click="showValuesInput">+ 添加</button>
        </div>
      </el-form-item>

      <el-form-item label="沟通风格">
        <el-input v-model="form.communicationStyle" placeholder="如：简洁直接，喜欢用数据说话" />
      </el-form-item>

      <!-- M5.2: AI 自主创建项目权限 (仅 AI Person 显示) -->
      <template v-if="props.person.cognitiveType === 'AI'">
        <div class="form-section-title" style="margin-top: var(--space-4)">权限</div>
        <el-form-item label="允许自主创建公司项目">
          <el-switch v-model="form.canCreateProject" />
          <div class="form-help-text">
            开启后,该 AI 可在收到"开新项目"类任务时自行调用 API 创建项目,
            自动初始化 git bare 仓和共享空间。默认关闭,避免误建。
          </div>
        </el-form-item>
      </template>

      <div class="form-actions">
        <el-button type="primary" :loading="saving" @click="handleSave">保存修改</el-button>
      </div>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ref, nextTick, watchEffect } from 'vue'
import { ElMessage } from 'element-plus'
import { usePersonsStore } from '@/stores/persons'
import type { PersonDTO } from '@claw/shared'

const props = defineProps<{ person: PersonDTO }>()
const emit  = defineEmits<{ updated: [] }>()

const store  = usePersonsStore()
const saving = ref(false)

const personalityInputVisible = ref(false)
const personalityInput = ref('')
const personalityInputEl = ref<{ focus: () => void }>()

const valuesInputVisible = ref(false)
const valuesInput = ref('')
const valuesInputEl = ref<{ focus: () => void }>()

const form = ref({
  name: '',
  role: '',
  department: '',
  backstory: '',
  personality: [] as string[],
  values: [] as string[],
  communicationStyle: '',
  canCreateProject: false,
})

watchEffect(() => {
  form.value.name               = props.person.identity.name
  form.value.role               = props.person.identity.role
  form.value.department         = (props.person.identity as any).department ?? ''
  form.value.backstory          = props.person.soul.backstory ?? ''
  form.value.personality        = [...props.person.soul.personality]
  form.value.values             = [...props.person.soul.values]
  form.value.communicationStyle = props.person.soul.communicationStyle ?? ''
  form.value.canCreateProject   = (props.person as any).canCreateProject ?? false
})

async function handleSave() {
  saving.value = true
  try {
    await store.update(props.person.id, {
      identity: {
        name: form.value.name,
        role: form.value.role,
        department: form.value.department || undefined,
      } as any,
      soul: {
        backstory: form.value.backstory || undefined,
        personality: form.value.personality,
        values: form.value.values,
        communicationStyle: form.value.communicationStyle || undefined,
      },
      // M5.2: 仅对 AI Person 保存此字段;HUMAN 即使前端没传也无副作用
      ...(props.person.cognitiveType === 'AI' && { canCreateProject: form.value.canCreateProject }),
    })
    ElMessage.success('已保存')
    emit('updated')
  } finally {
    saving.value = false
  }
}

function showPersonalityInput() {
  personalityInputVisible.value = true
  nextTick(() => personalityInputEl.value?.focus())
}
function addPersonality() {
  const val = personalityInput.value.trim()
  if (val && !form.value.personality.includes(val)) form.value.personality.push(val)
  personalityInput.value = ''
  personalityInputVisible.value = false
}

function showValuesInput() {
  valuesInputVisible.value = true
  nextTick(() => valuesInputEl.value?.focus())
}
function addValue() {
  const val = valuesInput.value.trim()
  if (val && !form.value.values.includes(val)) form.value.values.push(val)
  valuesInput.value = ''
  valuesInputVisible.value = false
}
</script>

<style scoped>
.edit-form { padding-bottom: var(--space-4); }

.form-section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-3);
}

.tags-edit-area {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-height: 32px;
}

.editable-tag { cursor: default; }

.add-tag-btn {
  background: none;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-secondary);
  font-size: 12px;
  padding: 2px 10px;
  cursor: pointer;
  transition: all var(--transition-fast);
}
.add-tag-btn:hover { border-color: var(--color-primary); color: var(--color-primary); }

.form-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--space-4);
}

.form-help-text {
  margin-top: 4px;
  font-size: 11px;
  color: var(--color-text-tertiary);
  line-height: 1.4;
}
</style>
