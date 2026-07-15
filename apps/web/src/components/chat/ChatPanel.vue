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
        <el-button size="small" text title="刷新消息" :loading="loading" @click="handleRefresh">
          <el-icon><RefreshRight /></el-icon>
        </el-button>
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

        <!-- Direct chat: promote to group -->
        <el-button v-if="chat.type === 'direct'" size="small" text title="升级为群聊 / 拉人" @click="showPromote = true">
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
      <div v-if="loading && !messages.length" class="messages-loading">
        <el-icon class="is-loading"><Loading /></el-icon> 加载中…
      </div>

      <div v-else-if="!messages.length" class="messages-empty">
        <div class="empty-icon">💬</div>
        <div class="empty-text">{{ chat.type === 'group' ? '群聊消息将在这里显示' : '暂无消息' }}</div>
      </div>

      <template v-else>
        <div
          v-for="(msg, idx) in messages"
          :key="msg.id"
          class="message-row"
          :class="{ 'is-mine': msg.fromPersonId === supervisorPersonId, 'is-grouped': isGrouped(idx) }"
        >
          <!-- 连发分组: 同一人 3 分钟内的后续消息不重复头像, 用占位对齐 -->
          <template v-if="msg.fromPersonId !== supervisorPersonId">
            <PersonAvatar
              v-if="!isGrouped(idx)"
              :name="senderName(msg.fromPersonId)"
              :type="senderType(msg.fromPersonId)"
              size="sm"
              class="msg-avatar"
            />
            <div v-else class="msg-avatar-spacer" />
          </template>
          <div class="msg-body">
            <!-- sender row (only for others' messages, 分组消息不重复) -->
            <div class="msg-sender-row" v-if="msg.fromPersonId !== supervisorPersonId && !isGrouped(idx)">
              <span class="msg-sender">{{ senderName(msg.fromPersonId) }}</span>
              <span v-if="intentMeta(msg.intent)" class="intent-chip" :class="intentMeta(msg.intent)!.cls">
                {{ intentMeta(msg.intent)!.label }}
              </span>
            </div>
            <div
              class="bubble"
              :class="[{ mine: msg.fromPersonId === supervisorPersonId }, bubbleClass(msg)]"
              v-html="renderMarkdown(msg.content)"
            />
            <div class="msg-meta">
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
      <!-- Inline @mention popup (group only) -->
      <div
        v-if="chat.type === 'group' && mentionQuery !== null && mentionList.length > 0"
        class="mention-popup"
      >
        <div
          v-for="option in mentionList"
          :key="option.personId ?? '__all__'"
          class="mention-option"
          @mousedown.prevent="selectMentionOption(option)"
        >
          <span class="mention-at">@</span>{{ option.personName }}
        </div>
      </div>

      <!-- 等待回复提示: 对话不是实时问答, 未返回前不允许追加消息 -->
      <div v-if="sending" class="awaiting-reply">
        <span class="awaiting-dots"><i></i><i></i><i></i></span>
        对方思考中… 模型返回可能需要一段时间, 请耐心等待
      </div>
      <div class="input-row" :class="{ 'is-waiting': sending }">
        <el-input
          v-model="inputText"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 10 }"
          :disabled="sending"
          :placeholder="sending ? '等待回复中, 暂不能追加消息…' : (chat.type === 'group' ? '输入消息… 输入 @ 可提及成员 · Enter 发送 · Shift+Enter 换行' : '输入消息… (Enter 发送 · Shift+Enter 换行)')"
          resize="none"
          @input="handleTextInput"
          @keydown.enter.exact.prevent="handleEnterKey"
          @keydown.enter.shift.exact="() => {}"
          @keydown.esc="closeMention"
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
      需要先在 <router-link to="/persons">员工</router-link> 页创建一个 HUMAN 类型的主管账号才能发送消息
    </div>

    <!-- New session dialog -->
    <el-dialog append-to-body v-model="showNewSession" title="新建话题" width="400px">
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
    <el-dialog append-to-body v-model="showAddMember" title="添加成员" width="400px">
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

    <!-- Promote-to-group dialog (direct only) -->
    <el-dialog append-to-body v-model="showPromote" title="升级为群聊" width="480px">
      <p style="margin: 0 0 12px; color: var(--el-text-color-regular); font-size: 13px;">
        当前为 1v1 私聊。新成员可看到完整历史消息, 系统会用 LLM 自动生成一段前情提要并发到群里。
      </p>
      <el-select
        v-model="promoteAddIds"
        multiple
        placeholder="选择要拉入的成员 (可多选)"
        style="width:100%"
      >
        <el-option
          v-for="p in availableToAdd"
          :key="p.id"
          :label="`${p.identity.name} (${p.identity.role})`"
          :value="p.id"
        />
      </el-select>
      <el-input
        v-model="promoteGroupName"
        placeholder="群聊名称 (可空, 留空时后台用 LLM 自动起一个)"
        style="margin-top: 12px;"
      />
      <template #footer>
        <el-button @click="showPromote = false">取消</el-button>
        <el-button
          type="primary"
          :disabled="!promoteAddIds.length || !supervisorPersonId"
          :loading="promoting"
          @click="handlePromoteToGroup"
        >升级为群聊</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  ChatDotRound, UserFilled, ArrowDown, Plus, Promotion, Loading, Warning, CircleClose, RefreshRight,
} from '@element-plus/icons-vue'
import { marked } from 'marked'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import { useChatsStore } from '@/stores/chats'
import { usePersonsStore } from '@/stores/persons'
import { formatTime, displayChatName } from '@/utils/misc'
import type { ChatDTO, ChatMessageDTO, ChatSessionDTO } from '@claw/shared'
import * as chatsApi from '@/api/chats'

// ── Markdown 渲染 ──────────────────────────────────────────────────────────────
marked.setOptions({ breaks: true })

/** 清除系统 XML 标签并渲染 Markdown */
function renderMarkdown(content: string): string {
  // 去除残留的系统标签（以防 backend 未过滤干净）
  const cleaned = content
    .replace(/<action>[\s\S]*?<\/action>/gi, '')
    .replace(/<execution>[\s\S]*?<\/execution>/gi, '')
    .replace(/<spawn[\s\S]*?<\/spawn>/gi, '')
    .replace(/<tool>[\s\S]*?<\/tool>/gi, '')
    .replace(/<command>[\s\S]*?<\/command>/gi, '')
    .trim()
  const html = marked.parse(cleaned) as string
  // @提及高亮 (post-parse, 只处理文本节点中的 @名字, 避开 HTML 标签内部)
  return html.replace(/(^|[>\s(（])@([一-龥A-Za-z0-9_·-]{1,24})/g,
    '$1<span class="mention-hl">@$2</span>')
}

/** intent → 中文标签 + 样式。CHAT 无标签; 其余为"过程消息", 气泡弱化着色。 */
function intentMeta(intent?: string | null): { label: string; cls: string } | null {
  switch (intent) {
    case 'RESULT_REPORT': return { label: '结果汇报', cls: 'intent-report' }
    case 'NOTIFY':        return { label: '通知',     cls: 'intent-notify' }
    case 'COMMAND':       return { label: '指令',     cls: 'intent-command' }
    default:              return null
  }
}

/** 过程类消息 (汇报/通知) 用弱化气泡, 让"人对话"与"AI 过程流"一眼可分 */
function bubbleClass(msg: ChatMessageDTO): string {
  if (msg.intent === 'RESULT_REPORT') return 'bubble-report'
  if (msg.intent === 'NOTIFY') return 'bubble-notify'
  return ''
}

/** UX: 连发分组 — 与上一条同发送者且间隔 < 3 分钟, 收紧行距并省略头像/名字 */
function isGrouped(idx: number): boolean {
  if (idx === 0) return false
  const cur = messages.value[idx]
  const prev = messages.value[idx - 1]
  if (!prev || prev.fromPersonId !== cur.fromPersonId) return false
  return new Date(cur.createdAt).getTime() - new Date(prev.createdAt).getTime() < 3 * 60 * 1000
}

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
const showPromote      = ref(false)
const promoteAddIds    = ref<string[]>([])
const promoteGroupName = ref('')
const promoting        = ref(false)

// Inline @mention state (group chats only)
const mentionQuery       = ref<string | null>(null)
const mentionAnchorIndex = ref(-1)
let autoRefreshTimer: ReturnType<typeof setInterval> | null = null

// ── Computed ───────────────────────────────────────────────────────────────
const chatTitle = computed(() => {
  if (props.chat.type === 'group') return displayChatName(props.chat.name, '群聊')
  const names = props.chat.participants.map(p => p.personName).join(' & ')
  return names
})

const canSend = computed(() => {
  if (!props.supervisorPersonId) return false
  if (props.chat.type === 'group') return true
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

/** Filtered list for inline @mention popup */
const mentionList = computed(() => {
  if (props.chat.type !== 'group' || mentionQuery.value === null) return []
  const q = mentionQuery.value.toLowerCase()
  const options: Array<{ personId: string | null; personName: string }> = [
    { personId: null, personName: '所有人' },
    ...props.chat.participants
      .filter(p => p.personId !== props.supervisorPersonId)
      .map(p => ({ personId: p.personId, personName: p.personName })),
  ]
  if (!q) return options
  return options.filter(p => p.personName.toLowerCase().includes(q))
})

// ── Helpers ────────────────────────────────────────────────────────────────
function senderName(id: string): string {
  return personMap.value.get(id)?.name ?? id.slice(-6)
}
function senderType(id: string): string {
  return personMap.value.get(id)?.type ?? 'AI'
}

// ── Inline @mention ────────────────────────────────────────────────────────
function handleTextInput() {
  if (props.chat.type !== 'group') return
  const text = inputText.value
  // Detect trailing @ followed by non-space characters (no @ inside)
  const match = text.match(/@([^\s@]*)$/)
  if (match) {
    mentionQuery.value = match[1]
    mentionAnchorIndex.value = match.index!
  } else {
    closeMention()
  }
}

function closeMention() {
  mentionQuery.value = null
  mentionAnchorIndex.value = -1
}

function selectMentionOption(option: { personId: string | null; personName: string }) {
  const atIdx = mentionAnchorIndex.value
  if (atIdx >= 0) {
    inputText.value = inputText.value.slice(0, atIdx) + `@${option.personName} `
  }
  targetPersonId.value = option.personId
  closeMention()
  nextTick(() => {
    const el = document.querySelector('.el-textarea__inner') as HTMLTextAreaElement | null
    if (el) {
      el.focus()
      const len = inputText.value.length
      el.setSelectionRange(len, len)
    }
  })
}

function handleEnterKey() {
  // If mention popup is open, select first option on Enter
  if (mentionQuery.value !== null) {
    if (mentionList.value.length > 0) {
      selectMentionOption(mentionList.value[0])
    } else {
      closeMention()
    }
    return
  }
  handleSend()
}

// ── Data loading ───────────────────────────────────────────────────────────
async function loadSessions() {
  if (props.chat.type !== 'direct') return
  sessions.value = await chatsApi.listSessions(props.chat.id)
  if (sessions.value.length) {
    const activeSessions = sessions.value.filter(s => s.status === 'active')
    const active = activeSessions[activeSessions.length - 1] ?? sessions.value[sessions.value.length - 1]
    activeSession.value = active
  }
}

function hasMessageDiff(next: ChatMessageDTO[]) {
  if (next.length !== messages.value.length) return true
  for (let i = 0; i < next.length; i += 1) {
    if (next[i].id !== messages.value[i]?.id) return true
  }
  return false
}

async function loadMessages(options?: { silent?: boolean; forceScrollBottom?: boolean }) {
  const silent = options?.silent ?? false
  const forceScrollBottom = options?.forceScrollBottom ?? false
  if (!silent) loading.value = true
  try {
    const shouldStickBottom = isNearBottom()
    const incoming = await chatsApi.getChatMessages(props.chat.id, {
      sessionId: activeSession.value?.id,
      limit: 100,
    })

    if (hasMessageDiff(incoming)) {
      messages.value = incoming
    }

    if (forceScrollBottom || shouldStickBottom) {
      await nextTick()
      scrollEl.value?.scrollTo({
        top: scrollEl.value.scrollHeight,
        behavior: forceScrollBottom ? 'smooth' : 'auto',
      })
    }
  } finally {
    if (!silent) loading.value = false
  }
}

function isNearBottom() {
  const el = scrollEl.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < 96
}

async function handleRefresh() {
  await Promise.all([loadSessions(), loadMessages({ forceScrollBottom: false })])
  emit('refreshChats')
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
  if (s) { activeSession.value = s; loadMessages({ forceScrollBottom: true }) }
}

async function handleCloseSession() {
  if (!activeSession.value || activeSession.value.status === 'closed') return
  try {
    await chatsApi.closeSession(props.chat.id, activeSession.value.id)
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
    await loadMessages({ forceScrollBottom: true })
  } finally {
    creatingSession.value = false
  }
}

async function handleSend() {
  const text = inputText.value.trim()
  if (!text || sending.value || !props.supervisorPersonId) return

  // Validate targetPersonId is still referenced in the text content
  let toPersonId = targetPersonId.value
  if (toPersonId) {
    const person = props.chat.participants.find(p => p.personId === toPersonId)
    if (person && !text.includes(`@${person.personName}`)) {
      toPersonId = null
    }
  }

  inputText.value = ''
  targetPersonId.value = null
  sending.value = true
  const optimistic: ChatMessageDTO = {
    id: `tmp-${Date.now()}`,
    chatId: props.chat.id,
    sessionId: activeSession.value?.id ?? null,
    fromPersonId: props.supervisorPersonId,
    toPersonId: toPersonId ?? null,
    content: text,
    intent: 'CHAT',
    mentionedIds: [],
    relayDepth: 0,
    createdAt: new Date(),
  }
  messages.value.push(optimistic)
  await nextTick()
  scrollEl.value?.scrollTo({ top: scrollEl.value.scrollHeight, behavior: 'smooth' })
  try {
    const result = await chatsApi.sendChatMessage(props.chat.id, {
      fromPersonId: props.supervisorPersonId,
      content: text,
      intent: 'CHAT',
      toPersonId: toPersonId ?? null,
      mentionedIds: [],
      sessionId: activeSession.value?.id ?? null,
    })
    const idx = messages.value.findIndex(m => m.id === optimistic.id)
    if (idx >= 0) {
      messages.value[idx] = { ...messages.value[idx], id: result.messageId }
    }
    await loadMessages({ silent: true })
    emit('refreshChats')
  } catch (err) {
    messages.value = messages.value.filter(m => m.id !== optimistic.id)
    throw err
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

async function handlePromoteToGroup() {
  if (!props.supervisorPersonId || promoteAddIds.value.length === 0) return
  promoting.value = true
  try {
    await chatsApi.promoteToGroup(props.chat.id, {
      addParticipantIds: promoteAddIds.value,
      byPersonId: props.supervisorPersonId,
      name: promoteGroupName.value.trim() || undefined,
    })
    showPromote.value = false
    promoteAddIds.value = []
    promoteGroupName.value = ''
    await loadMessages({ silent: true })
    emit('refreshChats')
  } finally {
    promoting.value = false
  }
}

// ── Init & watchers ────────────────────────────────────────────────────────
onMounted(async () => {
  await personsStore.fetchAll()
  await loadSessions()
  await loadMessages({ forceScrollBottom: true })
  autoRefreshTimer = setInterval(() => {
    loadMessages({ silent: true })
  }, 2500)
})

watch(() => props.chat.id, async () => {
  sessions.value = []
  activeSession.value = null
  messages.value = []
  mentionQuery.value = null
  mentionAnchorIndex.value = -1
  targetPersonId.value = null
  await loadSessions()
  await loadMessages({ forceScrollBottom: true })
})

onBeforeUnmount(() => {
  if (autoRefreshTimer) clearInterval(autoRefreshTimer)
})
</script>

<style scoped>
.chat-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: transparent; /* 让环境光透过 content-card */
  overflow: hidden;
}

/* Header: 透明玻璃, 与消息区融为一体 */
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-5);
  background: transparent;
  border-bottom: 1px solid var(--glass-border);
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

/* Members bar: 头像轻微叠放, 压缩纵向空间 */
.members-bar {
  display: flex; padding: var(--space-2) var(--space-5);
  background: transparent;
  border-bottom: 1px solid var(--glass-border);
  flex-wrap: wrap;
  flex-shrink: 0;
}
.members-bar > * { margin-right: -6px; transition: transform var(--transition-fast); }
.members-bar > *:hover { transform: translateY(-2px) scale(1.08); z-index: 1; }

/* Messages: 宽屏下居中限宽, 保持阅读舒适 */
.messages-area {
  flex: 1; overflow-y: auto;
  padding: var(--space-5) max(var(--space-6), calc((100% - 860px) / 2));
  display: flex; flex-direction: column; gap: var(--space-4);
}
.messages-loading, .messages-empty {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: var(--space-3); color: var(--color-text-tertiary);
  padding: var(--space-12) 0;
}
.empty-icon {
  font-size: 40px;
  width: 88px; height: 88px;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--radius-xl);
  background: linear-gradient(135deg, rgba(99,102,241,.14), rgba(139,92,246,.10));
  border: 1px solid rgba(99,102,241,.18);
}
.empty-text { font-size: 13px; }

/* Message row */
.message-row {
  display: flex; align-items: flex-start; gap: var(--space-3);
}
.message-row.is-mine { flex-direction: row-reverse; }
/* 连发分组: 行距收紧 (messages-area gap 由分组行自身负 margin 抵消) */
.message-row.is-grouped { margin-top: calc(var(--space-4) * -1 + 4px); }
.msg-avatar { flex-shrink: 0; margin-top: 2px; }
.msg-avatar-spacer { width: 28px; flex-shrink: 0; }
.msg-body { max-width: 72%; display: flex; flex-direction: column; gap: 4px; }
.is-mine .msg-body { align-items: flex-end; }

.msg-sender-row {
  display: flex; align-items: center; gap: var(--space-1);
  font-size: 11px; color: var(--color-text-tertiary);
  padding: 0 var(--space-1);
}
.msg-sender { font-weight: 600; color: var(--color-text-secondary); }

.bubble {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  font-size: 14px; line-height: 1.6;
  word-break: break-word;
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-sm);
  box-shadow: var(--shadow-sm);
}
.bubble.mine {
  background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
  color: white; border: none;
  border-bottom-left-radius: var(--radius-lg);
  border-bottom-right-radius: var(--radius-sm);
  box-shadow: 0 2px 8px rgba(94,106,210,.28);
}

/* 过程消息 (AI 汇报/系统通知): 弱化底色 + 左侧色条, 与"人的对话"一眼可分 */
.bubble.bubble-report {
  background: #F0FDF4;
  border-color: #BBF7D0;
  border-left: 3px solid var(--color-success);
}
.bubble.bubble-notify {
  background: #FFFBEB;
  border-color: #FDE68A;
  border-left: 3px solid var(--color-warning);
}

/* intent 徽标 (发送者行内联) */
.intent-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 0 6px;
  border-radius: var(--radius-full);
  line-height: 16px;
}
.intent-chip.intent-report  { background: #DCFCE7; color: #15803D; }
.intent-chip.intent-notify  { background: #FEF3C7; color: #B45309; }
.intent-chip.intent-command { background: var(--color-primary-bg); color: var(--color-primary-dark); }

/* @提及高亮 */
.bubble :deep(.mention-hl) { color: var(--color-primary); font-weight: 600; }
.bubble.mine :deep(.mention-hl) { color: #fff; text-decoration: underline; }

/* ── Markdown content inside bubbles ─────────────────────────────────────── */
.bubble :deep(p) { margin: 0 0 0.5em; }
.bubble :deep(p:last-child) { margin-bottom: 0; }
.bubble :deep(h1), .bubble :deep(h2), .bubble :deep(h3),
.bubble :deep(h4), .bubble :deep(h5), .bubble :deep(h6) {
  margin: 0.6em 0 0.3em; font-weight: 600;
}
.bubble :deep(h1) { font-size: 1.2em; }
.bubble :deep(h2) { font-size: 1.1em; }
.bubble :deep(h3), .bubble :deep(h4) { font-size: 1em; }
.bubble :deep(ul), .bubble :deep(ol) {
  margin: 0.3em 0 0.5em; padding-left: 1.4em;
}
.bubble :deep(li) { margin: 0.15em 0; }
.bubble :deep(code) {
  font-family: 'SF Mono', 'Fira Code', monospace;
  font-size: 0.85em;
  background: rgba(0,0,0,0.08);
  border-radius: 3px;
  padding: 1px 4px;
}
.bubble.mine :deep(code) { background: rgba(255,255,255,0.2); }
.bubble :deep(pre) {
  background: rgba(0,0,0,0.06);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  overflow-x: auto;
  margin: 0.4em 0;
}
.bubble.mine :deep(pre) { background: rgba(255,255,255,0.15); }
.bubble :deep(pre code) { background: none; padding: 0; font-size: 0.82em; }
.bubble :deep(blockquote) {
  border-left: 3px solid var(--color-border);
  margin: 0.3em 0;
  padding: 0.2em 0.8em;
  color: var(--color-text-secondary);
}
.bubble.mine :deep(blockquote) { border-left-color: rgba(255,255,255,0.5); color: rgba(255,255,255,0.8); }
.bubble :deep(strong) { font-weight: 600; }
.bubble :deep(a) { color: var(--color-primary); text-decoration: underline; }
.bubble.mine :deep(a) { color: rgba(255,255,255,0.9); }
.bubble :deep(hr) { border: none; border-top: 1px solid var(--color-border); margin: 0.5em 0; }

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

/* 等待回复提示 */
.awaiting-reply {
  display: flex; align-items: center; gap: var(--space-2);
  font-size: 12px; color: var(--color-text-secondary);
  padding: 0 var(--space-2);
}
.awaiting-dots { display: inline-flex; gap: 3px; }
.awaiting-dots i {
  width: 5px; height: 5px; border-radius: 50%;
  background: var(--color-primary);
  animation: awaiting-bounce 1.2s ease-in-out infinite;
}
.awaiting-dots i:nth-child(2) { animation-delay: .15s; }
.awaiting-dots i:nth-child(3) { animation-delay: .3s; }
@keyframes awaiting-bounce {
  0%, 60%, 100% { transform: translateY(0); opacity: .4; }
  30% { transform: translateY(-4px); opacity: 1; }
}
.input-row.is-waiting { opacity: .75; }

/* Input: 悬浮玻璃 composer, 与消息流同宽居中 */
.input-area {
  position: relative;
  border-top: none;
  background: transparent;
  padding: var(--space-2) max(var(--space-5), calc((100% - 860px) / 2)) var(--space-4);
  display: flex; flex-direction: column; gap: var(--space-2);
  flex-shrink: 0;
}
.input-row {
  background: var(--glass-bg-strong);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--surface-highlight), 0 6px 20px rgba(17,19,24,.08);
  padding: var(--space-2);
}
.input-row :deep(.el-textarea__inner) {
  background: transparent;
  box-shadow: none !important;
  border: none;
}

/* Inline @mention popup */
.mention-popup {
  position: absolute;
  bottom: calc(100% + 4px);
  left: var(--space-5);
  right: var(--space-5);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  max-height: 200px;
  overflow-y: auto;
  z-index: 100;
}
.mention-option {
  display: flex; align-items: center;
  padding: var(--space-2) var(--space-3);
  cursor: pointer;
  font-size: 13px;
  color: var(--color-text-primary);
  transition: background var(--transition-fast);
}
.mention-option:hover { background: var(--color-bg-hover); }
.mention-at {
  color: var(--color-primary);
  font-weight: 600;
  margin-right: 2px;
}

.input-row { display: flex; gap: var(--space-3); align-items: flex-end; }
:deep(.el-textarea__inner) {
  border-radius: var(--radius-md); resize: none;
  font-family: var(--font-sans); font-size: 14px;
}

.send-btn {
  width: 40px; height: 40px; border-radius: var(--radius-md);
  background: linear-gradient(135deg, var(--color-primary-light), var(--color-primary-dark));
  color: white; border: none;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  font-size: 18px; flex-shrink: 0; align-self: flex-end;
  box-shadow: 0 2px 8px rgba(94,106,210,.30);
  transition: box-shadow var(--transition-fast), transform var(--transition-fast), opacity var(--transition-fast);
}
.send-btn:hover:not(:disabled) { box-shadow: 0 4px 14px rgba(94,106,210,.45); transform: translateY(-1px); }
.send-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.no-supervisor-warn {
  padding: var(--space-3) var(--space-5);
  font-size: 12px; color: var(--color-text-tertiary);
  border-top: 1px solid var(--color-border);
  display: flex; align-items: center; gap: var(--space-2);
}

:deep(.is-active-item) { color: var(--color-primary); background: var(--color-primary-bg); }
</style>
