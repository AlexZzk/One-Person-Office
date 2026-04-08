<template>
  <div class="chat-panel">
    <!-- Header -->
    <div class="panel-header">
      <div class="header-left">
        <div class="chat-avatar" :class="chat.type">
          <el-icon v-if="chat.type === 'group'"><UserFilled /></el-icon>
          <el-icon v-else><ChatDotRound /></el-icon>
        </div>
        <div class="header-info">
          <div class="header-name">{{ chatTitle }}</div>
          <div class="header-meta">
            <span v-if="chat.type === 'group'">
              {{ chat.participants.length }} 位成员
              <span v-if="activeSession" class="divider-dot">·</span>
            </span>
            <span v-if="chat.type === 'direct' && activeSession" class="session-tag">
              话题：{{ activeSession.topic }}
            </span>
          </div>
        </div>
      </div>

      <div class="header-actions">
        <!-- Session selector for direct chats -->
        <el-dropdown v-if="chat.type === 'direct'" trigger="click" @command="onSwitchSession">
          <el-button size="small" text>
            {{ activeSession ? activeSession.topic : '选择话题' }}
            <el-tag v-if="activeSession?.status === 'closed'" size="small" type="info" style="margin-left:4px">已关闭</el-tag>
            <el-icon class="el-icon--right"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="s in sessions"
                :key="s.id"
                :command="s.id"
                :class="{ 'is-active-item': s.id === activeSession?.id }"
              >
                <span>{{ s.topic }}</span>
                <el-tag v-if="s.status === 'closed'" size="small" type="info" style="margin-left:8px">已关闭</el-tag>
              </el-dropdown-item>
              <el-dropdown-item divided command="__new__">
                <el-icon><Plus /></el-icon> 新建话题
              </el-dropdown-item>
              <el-dropdown-item
                v-if="activeSession && activeSession.status !== 'closed'"
                command="__close__"
                divided
              >
                <el-icon><CircleClose /></el-icon> 关闭当前话题（项目完成）
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <!-- Group chat: add member -->
        <el-button v-if="chat.type === 'group'" size="small" text title="添加成员" @click="showAddMember = true">
          <el-icon><UserFilled /></el-icon>
        </el-button>
      </div>
    </div>

    <!-- Members bar (group only) -->
    <div v-if="chat.type === 'group'" class="members-bar">
      <PersonAvatar
        v-for="p in chat.participants"
        :key="p.personId"
        :name="p.personName"
        :type="p.cognitiveType"
        size="sm"
        :title="p.personName + ' · ' + p.personRole"
      />
    </div>

    <!-- Messages area -->
    <div ref="scrollEl" class="messages-area">
      <div v-if="loading" class="messages-loading">
        <el-icon class="is-loading"><Loading /></el-icon> 加载中…
      </div>

      <div v-else-if="!messages.length" class="messages-empty">
        <div class="empty-icon">💬</div>
        <div class="empty-text">{{ chat.type === 'group' ? '群聊消息将在这里显示' : '暂无消息' }}</div>
      </div>

      <template v-else>
        <div
          v-for="msg in messages"
          :key="msg.id"
          class="message-row"
          :class="{ 'is-mine': chat.type === 'group' && msg.fromPersonId === supervisorPersonId }"
        >
          <PersonAvatar
            v-if="!(chat.type === 'group' && msg.fromPersonId === supervisorPersonId)"
            :name="senderName(msg.fromPersonId)"
            :type="senderType(msg.fromPersonId)"
            size="sm"
            class="msg-avatar"
          />
          <div class="msg-body">
            <!-- sender row -->
            <div class="msg-sender-row" v-if="!(chat.type === 'group' && msg.fromPersonId === supervisorPersonId)">
              <span class="msg-sender">{{ senderName(msg.fromPersonId) }}</span>
              <!-- group: show @recipient or @所有人 -->
              <template v-if="chat.type === 'group'">
                <span v-if="msg.toPersonId" class="msg-at">@{{ senderName(msg.toPersonId) }}</span>
                <span v-else class="msg-at-all">@所有人</span>
              </template>
            </div>
            <div class="bubble" :class="{ mine: chat.type === 'group' && msg.fromPersonId === supervisorPersonId }">
              {{ msg.content }}
            </div>
            <div class="msg-meta">
              <el-tag v-if="msg.intent && msg.intent !== 'CHAT'" size="small" type="info" class="intent-tag">
                {{ msg.intent }}
              </el-tag>
              <span class="msg-time">{{ formatTime(new Date(msg.createdAt)) }}</span>
              <span v-if="msg.relayDepth > 0" class="relay-depth" title="AI 自动转发层级">
                D{{ msg.relayDepth }}
              </span>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- Input area (only when supervisor can send) -->
    <div v-if="canSend" class="input-area">
      <!-- @mention selector for group chats -->
      <div v-if="chat.type === 'group'" class="mention-row">
        <span class="mention-label">@</span>
        <el-select
          v-model="targetPersonId"
          placeholder="所有人"
          clearable
          size="small"
          style="width: 180px"
        >
          <el-option
            v-for="p in chat.participants.filter(p => p.personId !== supervisorPersonId)"
            :key="p.personId"
            :label="p.personName"
            :value="p.personId"
          />
        </el-select>
      </div>

      <div class="input-row">
        <el-input
          v-model="inputText"
          type="textarea"
          :rows="2"
          placeholder="输入消息… (Enter 发送 · Shift+Enter 换行)"
          resize="none"
          @keydown.enter.exact.prevent="handleSend"
          @keydown.enter.shift.exact="() => {}"
        />
        <button
          class="send-btn"
          :disabled="!inputText.trim() || sending"
          @click="handleSend"
          type="button"
        >
          <el-icon v-if="!sending"><Promotion /></el-icon>
          <el-icon v-else class="is-loading"><Loading /></el-icon>
        </button>
      </div>
    </div>

    <!-- No supervisor warning -->
    <div v-else-if="chat.type === 'group'" class="no-supervisor-warn">
      <el-icon><Warning /></el-icon>
      需要先在 <router-link to="/persons">Persons</router-link> 中创建一个 HUMAN 类型的主管账号才能发送消息
    </div>

    <!-- New session dialog -->
    <el-dialog v-model="showNewSession" title="新建话题" width="400px">
      <el-form @submit.prevent>
        <el-form-item label="话题名称">
          <el-input v-model="newSessionTopic" placeholder="如：项目A需求讨论" autofocus />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showNewSession = false">取消</el-button>
        <el-button type="primary" @click="handleCreateSession" :loading="creatingSession">创建</el-button>
      </template>
    </el-dialog>

    <!-- Add member dialog (group only) -->
    <el-dialog v-model="showAddMember" title="添加成员" width="400px">
      <el-select v-model="addMemberPersonId" placeholder="选择要添加的 Person" style="width:100%">
        <el-option
          v-for="p in availableToAdd"
          :key="p.id"
          :label="`${p.identity.name} (${p.identity.role})`"
          :value="p.id"
        />
      </el-select>
      <template #footer>
        <el-button @click="showAddMember = false">取消</el-button>
        <el-button type="primary" @click="handleAddMember" :disabled="!addMemberPersonId">添加</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import {
  ChatDotRound, UserFilled, ArrowDown, Plus, Promotion, Loading, Warning, CircleClose,
} from '@element-plus/icons-vue'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import { useChatsStore } from '@/stores/chats'
import { usePersonsStore } from '@/stores/persons'
import { formatTime } from '@/utils/misc'
import type { ChatDTO, ChatMessageDTO, ChatSessionDTO } from '@claw/shared'
import * as chatsApi from '@/api/chats'

const props = defineProps<{
  chat: ChatDTO
  supervisorPersonId: string | null
}>()

const emit = defineEmits<{ refreshChats: [] }>()

const chatsStore  = useChatsStore()
const personsStore = usePersonsStore()

const scrollEl        = ref<HTMLElement>()
const messages        = ref<ChatMessageDTO[]>([])
const sessions        = ref<ChatSessionDTO[]>([])
const activeSession   = ref<ChatSessionDTO | null>(null)
const loading         = ref(false)
const sending         = ref(false)
const inputText       = ref('')
const targetPersonId  = ref<string | null>(null)

const showNewSession   = ref(false)
const newSessionTopic  = ref('')
const creatingSession  = ref(false)
const showAddMember    = ref(false)
const addMemberPersonId = ref<string | null>(null)

// ── Computed ───────────────────────────────────────────────────────────────
const chatTitle = computed(() => {
  if (props.chat.type === 'group') return props.chat.name ?? '群聊'
  // direct: show the other person's name
  const other = props.chat.participants.find(p => p.personId !== props.supervisorPersonId)
    ?? props.chat.participants[0]
  const names = props.chat.participants.map(p => p.personName).join(' & ')
  return names
})

const canSend = computed(() => {
  if (!props.supervisorPersonId) return false
  if (props.chat.type === 'group') return true
  // Direct chat: allow if the current user (supervisorPersonId) is a participant
  // This covers HUMAN → AI and HUMAN → HUMAN direct chats.
  // Pure AI-to-AI chats have no HUMAN supervisorPersonId, so they remain view-only.
  return props.chat.participants.some(p => p.personId === props.supervisorPersonId)
})

const personMap = computed(() => {
  const m = new Map<string, { name: string; type: string }>()
  for (const p of props.chat.participants) {
    m.set(p.personId, { name: p.personName, type: p.cognitiveType })
  }
  return m
})

const availableToAdd = computed(() =>
  personsStore.list.filter(p => !props.chat.participants.some(cp => cp.personId === p.id))
)

// ── Helpers ────────────────────────────────────────────────────────────────
function senderName(id: string): string {
  return personMap.value.get(id)?.name ?? id.slice(-6)
}
function senderType(id: string): string {
  return personMap.value.get(id)?.type ?? 'AI'
}
function parsedMentions(msg: ChatMessageDTO): string[] {
  if (Array.isArray(msg.mentionedIds)) return msg.mentionedIds
  try { return JSON.parse(msg.mentionedIds as unknown as string) } catch { return [] }
}

// ── Data loading ───────────────────────────────────────────────────────────
async function loadSessions() {
  if (props.chat.type !== 'direct') return
  sessions.value = await chatsApi.listSessions(props.chat.id)
  if (sessions.value.length) {
    const active = sessions.value.filter(s => s.status === 'active').at(-1) ?? sessions.value.at(-1)!
    activeSession.value = active
  }
}

async function loadMessages() {
  loading.value = true
  try {
    messages.value = await chatsApi.getChatMessages(props.chat.id, {
      sessionId: activeSession.value?.id,
      limit: 100,
    })
  } finally {
    loading.value = false
    await nextTick()
    scrollEl.value?.scrollTo({ top: scrollEl.value.scrollHeight, behavior: 'smooth' })
  }
}

// ── Actions ────────────────────────────────────────────────────────────────
async function onSwitchSession(command: string) {
  if (command === '__new__') {
    newSessionTopic.value = ''
    showNewSession.value = true
    return
  }
  if (command === '__close__') {
    await handleCloseSession()
    return
  }
  const s = sessions.value.find(x => x.id === command)
  if (s) { activeSession.value = s; loadMessages() }
}

async function handleCloseSession() {
  if (!activeSession.value || activeSession.value.status === 'closed') return
  try {
    await chatsApi.closeSession(props.chat.id, activeSession.value.id)
    // Update local state
    const idx = sessions.value.findIndex(s => s.id === activeSession.value!.id)
    if (idx >= 0) {
      sessions.value[idx] = { ...sessions.value[idx], status: 'closed', closedAt: new Date() }
      activeSession.value = sessions.value[idx]
    }
  } catch (err: any) {
    console.error('[ChatPanel] closeSession failed:', err?.message)
  }
}

async function handleCreateSession() {
  if (!newSessionTopic.value.trim()) return
  creatingSession.value = true
  try {
    const s = await chatsApi.createSession(props.chat.id, {
      topic: newSessionTopic.value.trim(),
      createdByPersonId: props.supervisorPersonId ?? props.chat.participants[0]?.personId ?? '',
    })
    sessions.value.push(s)
    activeSession.value = s
    showNewSession.value = false
    await loadMessages()
  } finally {
    creatingSession.value = false
  }
}

async function handleSend() {
  const text = inputText.value.trim()
  if (!text || sending.value || !props.supervisorPersonId) return
  inputText.value = ''
  sending.value = true
  try {
    await chatsApi.sendChatMessage(props.chat.id, {
      fromPersonId: props.supervisorPersonId,
      content: text,
      intent: 'CHAT',
      toPersonId: targetPersonId.value ?? null,
      mentionedIds: [],
      sessionId: activeSession.value?.id ?? null,
    })
    await loadMessages()
  } finally {
    sending.value = false
  }
}

async function handleAddMember() {
  if (!addMemberPersonId.value) return
  await chatsApi.addParticipant(props.chat.id, addMemberPersonId.value)
  showAddMember.value = false
  addMemberPersonId.value = null
  emit('refreshChats')
}

// ── Init & watchers ────────────────────────────────────────────────────────
onMounted(async () => {
  await personsStore.fetchAll()
  await loadSessions()
  await loadMessages()
})

watch(() => props.chat.id, async () => {
  sessions.value = []
  activeSession.value = null
  messages.value = []
  await loadSessions()
  await loadMessages()
})
</script>

<style scoped>
.chat-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-bg-base);
  overflow: hidden;
}

/* Header */
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-5);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.header-left { display: flex; align-items: center; gap: var(--space-3); }
.chat-avatar {
  width: 32px; height: 32px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  font-size: 16px; flex-shrink: 0;
  color: white;
}
.chat-avatar.group { background: var(--color-primary); }
.chat-avatar.direct { background: #7c3aed; }
.header-info { min-width: 0; }
.header-name {
  font-size: 15px; font-weight: 600; color: var(--color-text-primary); line-height: 1.2;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.header-meta { font-size: 12px; color: var(--color-text-tertiary); }
.divider-dot { margin: 0 4px; }
.session-tag { color: var(--color-primary); }
.header-actions { display: flex; align-items: center; gap: var(--space-2); }

/* Members bar */
.members-bar {
  display: flex; gap: var(--space-1); padding: var(--space-2) var(--space-5);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-wrap: wrap;
  flex-shrink: 0;
}

/* Messages */
.messages-area {
  flex: 1; overflow-y: auto;
  padding: var(--space-4) var(--space-6);
  display: flex; flex-direction: column; gap: var(--space-4);
}
.messages-loading, .messages-empty {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: var(--space-3); color: var(--color-text-tertiary);
  padding: var(--space-12) 0;
}
.empty-icon { font-size: 32px; opacity: 0.35; }
.empty-text { font-size: 13px; }

/* Message row */
.message-row {
  display: flex; align-items: flex-start; gap: var(--space-3);
}
.message-row.is-mine { flex-direction: row-reverse; }
.msg-avatar { flex-shrink: 0; margin-top: 2px; }
.msg-body { max-width: 72%; display: flex; flex-direction: column; gap: 4px; }
.is-mine .msg-body { align-items: flex-end; }

.msg-sender-row {
  display: flex; align-items: center; gap: var(--space-1);
  font-size: 11px; color: var(--color-text-tertiary);
  padding: 0 var(--space-1);
}
.msg-sender { font-weight: 600; color: var(--color-text-secondary); }
.msg-at { color: var(--color-primary); font-weight: 500; }
.msg-at-all { color: var(--color-text-tertiary); }

.bubble {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  font-size: 14px; line-height: 1.6;
  word-break: break-word; white-space: pre-wrap;
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-sm);
}
.bubble.mine {
  background: var(--color-primary); color: white; border: none;
  border-bottom-left-radius: var(--radius-lg);
  border-bottom-right-radius: var(--radius-sm);
}

.msg-meta {
  display: flex; align-items: center; gap: var(--space-2);
  font-size: 11px; color: var(--color-text-tertiary);
  padding: 0 var(--space-1);
}
.intent-tag { font-size: 10px; }
.relay-depth {
  font-size: 10px; color: var(--color-text-tertiary);
  background: var(--color-bg-hover); border-radius: 4px;
  padding: 0 4px;
}

/* Input */
.input-area {
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  padding: var(--space-3) var(--space-5);
  display: flex; flex-direction: column; gap: var(--space-2);
  flex-shrink: 0;
}
.mention-row {
  display: flex; align-items: center; gap: var(--space-1); flex-wrap: wrap;
}
.mention-label { font-size: 12px; color: var(--color-text-tertiary); }
.input-row { display: flex; gap: var(--space-3); align-items: flex-end; }
:deep(.el-textarea__inner) {
  border-radius: var(--radius-md); resize: none;
  font-family: var(--font-sans); font-size: 14px;
}

.send-btn {
  width: 44px; height: 44px; border-radius: var(--radius-md);
  background: var(--color-primary); color: white; border: none;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  font-size: 18px; flex-shrink: 0; align-self: flex-end;
  transition: background var(--transition-fast), opacity var(--transition-fast);
}
.send-btn:hover:not(:disabled) { background: var(--color-primary-dark); }
.send-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.no-supervisor-warn {
  padding: var(--space-3) var(--space-5);
  font-size: 12px; color: var(--color-text-tertiary);
  border-top: 1px solid var(--color-border);
  display: flex; align-items: center; gap: var(--space-2);
}

:deep(.is-active-item) { color: var(--color-primary); background: var(--color-primary-bg); }
</style>
