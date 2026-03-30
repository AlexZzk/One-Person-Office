<template>
  <el-dialog
    v-model="visible"
    title="添加成员"
    width="460px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <!-- Person 选择 -->
      <el-form-item label="选择 Person" prop="personId">
        <el-select
          v-model="form.personId"
          filterable
          placeholder="搜索姓名或职能…"
          style="width: 100%"
        >
          <el-option
            v-for="p in availablePersons"
            :key="p.id"
            :value="p.id"
            :label="`${p.identity.name} · ${p.identity.role}`"
          >
            <div class="person-option">
              <span class="person-option-name">{{ p.identity.name }}</span>
              <span class="person-option-role">{{ p.identity.role }}</span>
              <el-tag :color="typeColor(p.cognitiveType)" size="small" class="person-option-type">
                {{ p.cognitiveType }}
              </el-tag>
            </div>
          </el-option>
        </el-select>
        <div v-if="!availablePersons.length" class="hint-text">所有 Person 已在公司中，或暂无 Person</div>
      </el-form-item>

      <!-- 职位 -->
      <el-form-item label="职位名称">
        <el-input v-model="form.title" placeholder="如：工程师、产品经理（可选）" />
      </el-form-item>

      <!-- 角色权限 -->
      <el-form-item label="成员角色">
        <el-radio-group v-model="form.role">
          <el-radio value="member">普通成员</el-radio>
          <el-radio value="admin">管理员</el-radio>
          <el-radio value="owner">所有者</el-radio>
        </el-radio-group>
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">添加</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { FormInstance } from 'element-plus'
import { useCompaniesStore } from '@/stores/companies'
import { usePersonsStore } from '@/stores/persons'
import type { CompanyMemberDTO } from '@claw/shared'

const props = defineProps<{ modelValue: boolean; companyId: string }>()
const emit  = defineEmits<{
  'update:modelValue': [v: boolean]
  added: [member: CompanyMemberDTO]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const companiesStore = useCompaniesStore()
const personsStore   = usePersonsStore()
const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = ref({ personId: '', title: '', role: 'member' as 'member' | 'admin' | 'owner' })
const rules = {
  personId: [{ required: true, message: '请选择 Person', trigger: 'change' }],
}

// 过滤掉已在公司中的 Person
const availablePersons = computed(() => {
  const memberIds = new Set(companiesStore.current?.members.map(m => m.personId) ?? [])
  return personsStore.list.filter(p => !memberIds.has(p.id))
})

function typeColor(type: string) {
  return { AI: '#5E6AD2', HUMAN: '#0EA5E9', ROBOT: '#8B5CF6' }[type] ?? '#6B7280'
}

async function handleSubmit() {
  await formRef.value?.validate()
  submitting.value = true
  try {
    const member = await companiesStore.addMember(props.companyId, {
      personId: form.value.personId,
      role: form.value.role,
      title: form.value.title || undefined,
    })
    emit('added', member)
  } finally {
    submitting.value = false
  }
}

function resetForm() {
  form.value = { personId: '', title: '', role: 'member' }
}

onMounted(() => {
  if (!personsStore.list.length) personsStore.fetchAll()
})
</script>

<style scoped>
.person-option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.person-option-name { font-weight: 500; }
.person-option-role { font-size: 12px; color: var(--color-text-secondary); flex: 1; }
.person-option-type { color: white !important; border: none !important; font-size: 10px; }

.hint-text {
  font-size: 12px;
  color: var(--color-text-tertiary);
  margin-top: 4px;
}
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
