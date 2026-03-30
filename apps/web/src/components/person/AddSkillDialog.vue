<template>
  <el-dialog
    v-model="visible"
    title="添加技能"
    width="420px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <el-form-item label="技能名称" prop="name">
        <el-input v-model="form.name" placeholder="如：Python / 数据分析 / 产品设计" />
      </el-form-item>

      <el-form-item label="技能类型" prop="type">
        <el-select v-model="form.type" style="width: 100%">
          <el-option label="技术 (Technical)" value="TECHNICAL" />
          <el-option label="软技能 (Soft)" value="SOFT" />
          <el-option label="领域知识 (Domain)" value="DOMAIN" />
          <el-option label="工具 (Tool)" value="TOOL" />
        </el-select>
      </el-form-item>

      <el-form-item label="熟练度">
        <div class="proficiency-area">
          <el-slider
            v-model="form.proficiency"
            :min="0" :max="100"
            :color="proficiencyColor"
            show-input
            input-size="small"
          />
        </div>
        <div class="proficiency-label" :style="{ color: proficiencyColor }">
          {{ proficiencyText }}
        </div>
      </el-form-item>

      <el-form-item label="描述">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="2"
          placeholder="简要描述（选填）"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="handleAdd">添加</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance } from 'element-plus'
import * as personsApi from '@/api/persons'

const props = defineProps<{ modelValue: boolean; personId: string }>()
const emit  = defineEmits<{
  'update:modelValue': [v: boolean]
  added: []
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const formRef = ref<FormInstance>()
const saving  = ref(false)

const form = ref({
  name: '',
  type: 'TECHNICAL',
  proficiency: 60,
  description: '',
})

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

async function handleAdd() {
  await formRef.value?.validate()
  saving.value = true
  try {
    await personsApi.addSkill(props.personId, {
      name: form.value.name,
      type: form.value.type,
      proficiency: form.value.proficiency,
      description: form.value.description || undefined,
    })
    ElMessage.success('技能已添加')
    emit('added')
    visible.value = false
  } finally {
    saving.value = false
  }
}

function resetForm() {
  form.value = { name: '', type: 'TECHNICAL', proficiency: 60, description: '' }
}
</script>

<style scoped>
.proficiency-area { width: 100%; }
.proficiency-label {
  font-size: 12px;
  font-weight: 600;
  margin-top: 4px;
  text-align: right;
}
</style>
