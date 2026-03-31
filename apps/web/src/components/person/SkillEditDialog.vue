<template>
  <el-dialog
    v-model="visible"
    :title="skill ? '编辑技能' : '添加技能'"
    width="440px"
    :close-on-click-modal="false"
    @open="syncForm"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <el-row :gutter="12">
        <el-col :span="16">
          <el-form-item label="技能名称" prop="name">
            <el-input v-model="form.name" placeholder="如：Python / 数据分析 / 产品设计" />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="类型" prop="type">
            <el-select v-model="form.type" style="width: 100%">
              <el-option label="技术" value="TECHNICAL" />
              <el-option label="软技能" value="SOFT" />
              <el-option label="领域知识" value="DOMAIN" />
              <el-option label="工具" value="TOOL" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="熟练度">
        <el-slider
          v-model="form.proficiency"
          :min="0" :max="100"
          show-input
          input-size="small"
          :color="proficiencyColor"
        />
        <div class="proficiency-label" :style="{ color: proficiencyColor }">
          {{ proficiencyText }} · {{ form.proficiency }}%
        </div>
      </el-form-item>

      <el-form-item label="描述">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          placeholder="简要描述这个技能的应用场景（选填）"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button
          v-if="skill"
          type="danger"
          text
          :loading="deleting"
          @click="handleDelete"
        >删除技能</el-button>
        <div style="flex: 1" />
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">
          {{ skill ? '保存修改' : '添加技能' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance } from 'element-plus'
import * as personsApi from '@/api/persons'
import type { Skill } from '@claw/shared'

const props = defineProps<{
  modelValue: boolean
  personId: string
  skill?: Skill | null   // null / undefined = add mode
}>()
const emit = defineEmits<{
  'update:modelValue': [v: boolean]
  saved: []
  deleted: []
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const formRef  = ref<FormInstance>()
const saving   = ref(false)
const deleting = ref(false)

const form = ref({ name: '', type: 'TECHNICAL', proficiency: 60, description: '' })

const rules = {
  name: [{ required: true, message: '请输入技能名称', trigger: 'blur' }],
  type: [{ required: true, message: '请选择类型', trigger: 'change' }],
}

const proficiencyColor = computed(() => {
  const p = form.value.proficiency
  if (p >= 80) return '#22C55E'
  if (p >= 60) return '#5E6AD2'
  if (p >= 40) return '#F59E0B'
  return '#EF4444'
})

const proficiencyText = computed(() => {
  const p = form.value.proficiency
  if (p >= 80) return '专家级'
  if (p >= 60) return '熟练'
  if (p >= 40) return '入门'
  return '初学'
})

function syncForm() {
  if (props.skill) {
    form.value = {
      name:        props.skill.name,
      type:        props.skill.type,
      proficiency: props.skill.proficiency,
      description: props.skill.description ?? '',
    }
  }
}

function resetForm() {
  form.value = { name: '', type: 'TECHNICAL', proficiency: 60, description: '' }
}

async function handleSave() {
  await formRef.value?.validate()
  saving.value = true
  try {
    if (props.skill) {
      await personsApi.updateSkill(props.personId, props.skill.id, {
        proficiency: form.value.proficiency,
        description: form.value.description || undefined,
      })
      ElMessage.success('技能已更新')
      emit('saved')
    } else {
      await personsApi.addSkill(props.personId, {
        name: form.value.name,
        type: form.value.type,
        proficiency: form.value.proficiency,
        description: form.value.description || undefined,
      })
      ElMessage.success('技能已添加')
      emit('saved')
    }
    visible.value = false
  } finally {
    saving.value = false
  }
}

async function handleDelete() {
  if (!props.skill) return
  await ElMessageBox.confirm(`确定删除技能「${props.skill.name}」？`, '删除技能', {
    type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
  })
  deleting.value = true
  try {
    await personsApi.deleteSkill(props.personId, props.skill.id)
    ElMessage.success('技能已删除')
    emit('deleted')
    visible.value = false
  } finally {
    deleting.value = false
  }
}
</script>

<style scoped>
.proficiency-label {
  font-size: 12px;
  font-weight: 600;
  margin-top: 2px;
  text-align: right;
}
.dialog-footer {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
