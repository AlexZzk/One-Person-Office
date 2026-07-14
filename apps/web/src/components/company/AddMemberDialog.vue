<template>
  <el-dialog append-to-body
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
          :loading="loadingCandidates"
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
        <div class="hint-text">
          <template v-if="!availablePersons.length">
            当前没有可添加的 Person（可能已加入其他公司，或尚未创建）。
          </template>
          <template v-else>
            仅展示“未加入任何公司”且“不在当前公司”的 Person。
          </template>
        </div>
        <el-button text type="primary" class="create-person-btn" @click="showCreatePerson = true">
          + 直接创建并添加员工
        </el-button>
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

  <CreatePersonDialog
    v-model="showCreatePerson"
    @created="handlePersonCreated"
  />
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { FormInstance } from 'element-plus'
import { useCompaniesStore } from '@/stores/companies'
import { usePersonsStore } from '@/stores/persons'
import { getMembers } from '@/api/companies'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import type { PersonDTO } from '@claw/shared'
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
const loadingCandidates = ref(false)
const showCreatePerson = ref(false)
const occupiedByOtherCompanies = ref<Set<string>>(new Set())

const form = ref({ personId: '', title: '', role: 'member' as 'member' | 'admin' | 'owner' })
const rules = {
  personId: [{ required: true, message: '请选择 Person', trigger: 'change' }],
}

// 过滤候选名单:
//   - 当前公司已有的 → 排除 (同公司内同 person 唯一)
//   - 已在别的公司任职的 AI Person → 排除 (AI 只能从属一家)
//   - HUMAN Person 即使在别的公司也保留可选 (人可在多家公司任职)
const availablePersons = computed(() => {
  const currentCompanyMemberIds = new Set(companiesStore.current?.members.map(m => m.personId) ?? [])
  return personsStore.list.filter(p => {
    if (currentCompanyMemberIds.has(p.id)) return false
    const isHuman = p.cognitiveType === 'HUMAN'
    if (!isHuman && occupiedByOtherCompanies.value.has(p.id)) return false
    return true
  })
})

function typeColor(type: string) {
  return { AI: '#5E6AD2', HUMAN: '#0EA5E9' }[type] ?? '#6B7280'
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

async function loadCandidates() {
  loadingCandidates.value = true
  try {
    if (!personsStore.list.length) {
      await personsStore.fetchAll()
    }
    if (!companiesStore.list.length) {
      await companiesStore.fetchAll()
    }

    const otherCompanies = companiesStore.list.filter(c => c.id !== props.companyId)
    const memberGroups = await Promise.all(
      otherCompanies.map(c => getMembers(c.id).catch(() => [] as CompanyMemberDTO[])),
    )

    const occupied = new Set<string>()
    for (const members of memberGroups) {
      for (const member of members) {
        occupied.add(member.personId)
      }
    }
    occupiedByOtherCompanies.value = occupied
  } finally {
    loadingCandidates.value = false
  }
}

async function handlePersonCreated(person: PersonDTO) {
  await loadCandidates()
  // HUMAN 即使在别公司也允许加入本公司; AI 不允许
  const isHuman = person.cognitiveType === 'HUMAN'
  if (isHuman || !occupiedByOtherCompanies.value.has(person.id)) {
    form.value.personId = person.id
  }
  showCreatePerson.value = false
}

function resetForm() {
  form.value = { personId: '', title: '', role: 'member' }
}

watch(visible, async (v) => {
  if (v) {
    await loadCandidates()
  }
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
.create-person-btn {
  margin-top: 6px;
  padding-left: 0;
}
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
