<template>
  <el-dialog append-to-body
    v-model="visible"
    title="创建公司"
    width="480px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <el-form-item label="公司名称" prop="name">
        <el-input v-model="form.name" placeholder="如：Alpha Labs" />
      </el-form-item>

      <el-form-item label="行业">
        <el-input v-model="form.industry" placeholder="如：人工智能、软件开发" />
      </el-form-item>

      <el-form-item label="公司简介">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          placeholder="一句话描述公司的业务方向…"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">创建</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import type { FormInstance } from 'element-plus'
import { useCompaniesStore } from '@/stores/companies'
import type { CompanyDTO } from '@claw/shared'

const props = defineProps<{ modelValue: boolean }>()
const emit  = defineEmits<{
  'update:modelValue': [v: boolean]
  created: [company: CompanyDTO]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const store = useCompaniesStore()
const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = ref({ name: '', industry: '', description: '' })
const rules = {
  name: [{ required: true, message: '请输入公司名称', trigger: 'blur' }],
}

async function handleSubmit() {
  await formRef.value?.validate()
  submitting.value = true
  try {
    const company = await store.create({
      name: form.value.name,
      industry: form.value.industry || undefined,
      description: form.value.description || undefined,
    })
    emit('created', company)
  } finally {
    submitting.value = false
  }
}

function resetForm() {
  form.value = { name: '', industry: '', description: '' }
}
</script>

<style scoped>
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
