<template>
  <el-dialog append-to-body
    :model-value="modelValue"
    title="新建群聊"
    width="520px"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="reset"
  >
    <el-form :model="form" label-width="80px" @submit.prevent>
      <!-- 群名称 -->
      <el-form-item label="项目名称" required>
        <el-input
          v-model="form.name"
          placeholder="如：官网重构项目、AI 测试协同组…"
          autofocus
        />
      </el-form-item>

      <!-- 成员选择 -->
      <el-form-item label="群成员" required>
        <div class="member-section">
          <el-select
            v-model="form.extraParticipantIds"
            multiple
            placeholder="选择要加入的 AI Person"
            style="width: 100%"
            filterable
          >
            <el-option
              v-for="p in aiPersons"
              :key="p.id"
              :label="`${p.identity.name} · ${p.identity.role}`"
              :value="p.id"
            />
          </el-select>
          <div v-if="supervisor" class="supervisor-hint">
            <el-icon><Check /></el-icon>
            <span>主管 <strong>{{ supervisor.identity.name }}</strong> 将自动加入群聊</span>
          </div>
          <div v-else class="supervisor-warn">
            <el-icon><Warning /></el-icon>
            <span>
              未设置当前身份，请先在
              <router-link to="/settings" @click="$emit('update:modelValue', false)">设置 → 我的身份</router-link>
              中选择主管账号
            </span>
          </div>
        </div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button
        type="primary"
        :loading="creating"
        :disabled="!canCreate"
        @click="handleCreate"
      >
        创建群聊
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed, reactive } from 'vue'
import { Check, Warning } from '@element-plus/icons-vue'
import { usePersonsStore } from '@/stores/persons'
import { useChatsStore } from '@/stores/chats'
import { useIdentityStore } from '@/stores/identity'
import { ElMessage } from 'element-plus'

defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [v: boolean]
  created: [chatId: string]
}>()

const personsStore  = usePersonsStore()
const chatsStore    = useChatsStore()
const identityStore = useIdentityStore()
const creating      = ref(false)

const form = reactive({
  name: '',
  extraParticipantIds: [] as string[],
})

// ── Computed ───────────────────────────────────────────────────────────────
const supervisor = computed(() =>
  identityStore.personId
    ? (personsStore.list.find(p => p.id === identityStore.personId) ?? null)
    : null
)
const aiPersons = computed(() =>
  personsStore.list.filter(p => p.id !== identityStore.personId)
)
const canCreate = computed(() =>
  form.name.trim().length > 0 &&
  form.extraParticipantIds.length > 0 &&
  !!supervisor.value
)

// ── Actions ────────────────────────────────────────────────────────────────
async function handleCreate() {
  if (!canCreate.value || !supervisor.value) return
  creating.value = true
  try {
    // 主管自动加入，作为 admin（放在第一个）
    const participantIds = [supervisor.value.id, ...form.extraParticipantIds]
    const chat = await chatsStore.createChat({
      type: 'group',
      name: form.name.trim(),
      participantIds,
      createdByPersonId: supervisor.value.id,
    })
    ElMessage.success(`群聊「${form.name}」创建成功`)
    emit('update:modelValue', false)
    emit('created', chat.id)
  } catch (e: any) {
    ElMessage.error('创建失败：' + (e?.message ?? '未知错误'))
  } finally {
    creating.value = false
  }
}

function reset() {
  form.name = ''
  form.extraParticipantIds = []
}
</script>

<style scoped>
.member-section {
  display: flex; flex-direction: column; gap: var(--space-2); width: 100%;
}
.supervisor-hint {
  display: flex; align-items: center; gap: var(--space-1);
  font-size: 12px; color: var(--color-success);
}
.supervisor-warn {
  display: flex; align-items: center; gap: var(--space-1);
  font-size: 12px; color: var(--color-warning);
}
</style>
