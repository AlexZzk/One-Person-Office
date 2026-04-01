<template>
  <div class="conv-view">
    <!-- ── Left Sidebar ────────────────────────────────────────────── -->
    <aside class="conv-sidebar">
      <div class="sidebar-header">
        <h2 class="sidebar-title">消息</h2>
        <el-button :icon="Plus" text class="new-chat-btn" title="新建对话" @click="showPersonPicker = true" />
      </div>

      <!-- Search -->
      <div class="sidebar-search">
        <el-input v-model="sidebarSearch" placeholder="搜索…" :prefix-icon="Search" clearable size="small" />
      </div>

      <div class="sidebar-list">
        <!-- ═══ 我的对话（Human ↔ AI）═══ -->
        <div class="section-header">
          <span class="section-label">我的对话</span>
          <el-button :icon="Plus" text size="small" title="新建对话" @click="showPersonPicker = true" />
        </div>

        <template v-if="convsStore.loading">
          <div v-for="i in 3" :key="i" class="sidebar-skeleton"><el-skeleton animated :rows="1" /></div>
        </template>
        <template v-else-if="filteredConvEntries.length">
          <div
            v-for="entry in filteredConvEntries"
            :key="entry.personId + entry.sessionId"
            class="sidebar-item"
            :class="{ active: activeMode === 'conv' && convsStore.activePersonId === entry.personId }"
            @click="openConvEntry(entry)"
          >
            <PersonAvatar :name="entry.personName" :type="entry.cognitiveType" size="sm" class="item-avatar" />
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ entry.personName }}</span>
                <span class="item-time">{{ formatRelative(entry.updatedAt) }}</span>
              </div>
              <div class="item-preview">{{ previewConv(entry.lastMessage) }}</div>
            </div>
          </div>
        </template>
        <div v-else class="section-empty">
          <el-button link size="small" @click="showPersonPicker = true">开始一次对话</el-button>
        </div>

        <!-- ═══ AI 间对话（管理员视角）═══ -->
        <div class="section-header" style="margin-top: var(--space-4)">
          <span class="section-label">AI 间对话</span>
          <el-tag size="small" type="info">只读</el-tag>
        </div>

        <template v-if="chatsStore.loading && !chatsStore.directChats.length">
          <div class="section-empty">加载中…</div>
        </template>
        <template v-else-if="filteredDirectChats.length">
          <div
            v-for="chat in filteredDirectChats"
            :key="chat.id"
            class="sidebar-item"
            :class="{ active: activeMode === 'chat' && activeChatId === chat.id }"
            @click="openChat(chat.id)"
          >
            <div class="item-avatar direct-icon"><el-icon><ChatDotRound /></el-icon></div>
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ directChatTitle(chat) }}</span>
                <span class="item-time">{{ formatRelative(new Date(chat.updatedAt)) }}</span>
              </div>
              <div class="item-preview">{{ chatPreview(chat) }}</div>
            </div>
          </div>
        </template>
        <div v-else class="section-empty">暂无 AI 间对话</div>

        <!-- ═══ 群聊 ═══ -->
        <div class="section-header" style="margin-top: var(--space-4)">
          <span class="section-label">群聊</span>
          <el-button :icon="Plus" text size="small" title="新建群聊" @click="showCreateGroup = true" />
        </div>

        <template v-if="filteredGroupChats.length">
          <div
            v-for="chat in filteredGroupChats"
            :key="chat.id"
            class="sidebar-item"
            :class="{ active: activeMode === 'chat' && activeChatId === chat.id }"
            @click="openChat(chat.id)"
          >
            <div class="item-avatar group-icon"><el-icon><UserFilled /></el-icon></div>
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ chat.name ?? '群聊' }}</span>
                <span class="item-time">{{ formatRelative(new Date(chat.updatedAt)) }}</span>
              </div>
              <div class="item-preview">
                {{ chat.participants.length }} 人
                <template v-if="chatPreview(chat)"> · {{ chatPreview(chat) }}</template>
              </div>
            </div>
          </div>
        </template>
        <div v-else class="section-empty">
          <el-button link size="small" @click="showCreateGroup = true">新建项目群聊</el-button>
        </div>
      </div>
    </aside>

    <!-- ── Right: Main Area ────────────────────────────────────────── -->
    <main class="conv-main">

      <!-- ── 模式：普通会话（Human ↔ AI）─────────────────────────── -->
      <template v-if="activeMode === 'conv'">
        <div v-if="!activePerson" class="no-chat">
          <div class="no-chat-icon">💬</div>
          <h3 class="no-chat-title">选择或开始一个对话</h3>
          <p class="no-chat-desc">从左侧选择已有对话，或点击 + 开始新对话。</p>
          <el-button type="primary" :icon="Plus" @click="showPersonPicker = true">新建对话</el-button>
        </div>

        <template v-else>
          <!-- Chat header -->
          <div class="chat-header">
            <PersonAvatar :name="activePerson.personName" :type="activePerson.cognitiveType" size="sm" />
            <div class="chat-header-info">
              <div class="chat-header-name">{{ activePerson.personName }}</div>
              <div class="chat-header-session">
                <el-dropdown trigger="click" @command="switchSession">
                  <span class="session-selector">
                    {{ currentSessionLabel }}
                    <el-icon class="session-caret"><ArrowDown /></el-icon>
                  </span>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item
                        v-for="(s, i) in personSessions"
                        :key="s.sessionId"
                        :command="s.sessionId"
                        :class="{ 'is-active-item': s.sessionId === chatStore.sessionId }"
                      >
                        <span>会话 #{{ personSessions.length - i }}</span>
                        <span class="session-meta">{{ formatDate(s.createdAt) }} · {{ s.messageCount }} 条</span>
                      </el-dropdown-item>
                      <el-dropdown-item divided command="__new__">
                        <el-icon><Plus /></el-icon> 新建会话
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </div>
            <div class="chat-header-actions">
              <el-button :icon="Plus" size="small" @click="handleNewSession">新建会话</el-button>
              <el-button :icon="User" size="small" text title="查看 Person 详情" @click="goToPersonDetail" />
            </div>
          </div>
          <ChatWindow
            :person-id="activePerson.personId"
            :person-name="activePerson.personName"
            :person-cognitive-type="activePerson.cognitiveType"
            :session-id="chatStore.sessionId"
            @session-started="onSessionStarted"
          />
        </template>
      </template>

      <!-- ── 模式：Chat（AI 间对话 / 群聊）──────────────────────── -->
      <template v-else-if="activeMode === 'chat' && activeChat">
        <ChatPanel
          :chat="activeChat"
          :supervisor-person-id="supervisorPersonId"
          @refresh-chats="refreshChats"
        />
      </template>

      <!-- ── 默认：无选中 ────────────────────────────────────────── -->
      <div v-else class="no-chat">
        <div class="no-chat-icon">💬</div>
        <h3 class="no-chat-title">选择一个对话或群聊</h3>
        <p class="no-chat-desc">左侧列表中选择，或通过 + 按钮新建。</p>
      </div>
    </main>

    <!-- ── Dialogs ─────────────────────────────────────────────────── -->

    <!-- Person picker (Human ↔ AI) -->
    <el-dialog v-model="showPersonPicker" title="选择 Person 开始对话" width="480px">
      <div class="picker-search">
        <el-input v-model="pickerSearch" placeholder="搜索姓名或职能…" :prefix-icon="Search" clearable />
      </div>
      <div class="picker-list">
        <div
          v-for="p in filteredPersons"
          :key="p.id"
          class="picker-item"
          @click="startChatWith(p)"
        >
          <PersonAvatar :name="p.identity.name" :type="p.cognitiveType" size="sm" />
          <div class="picker-info">
            <div class="picker-name">{{ p.identity.name }}</div>
            <div class="picker-role">{{ p.identity.role }}</div>
          </div>
          <el-tag v-if="hasExistingConv(p.id)" size="small" type="success">已有对话</el-tag>
          <el-icon class="picker-arrow"><ArrowRight /></el-icon>
        </div>
        <div v-if="!filteredPersons.length" class="picker-empty">
          <el-empty description="没有匹配的 Person" :image-size="60" />
        </div>
      </div>
    </el-dialog>

    <!-- Create Group Chat dialog -->
    <CreateGroupChatDialog
      v-model="showCreateGroup"
      @created="onGroupCreated"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus, Search, ArrowDown, ArrowRight, User, ChatDotRound, UserFilled } from '@element-plus/icons-vue'
import { randomUUID } from '@/utils/misc'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import ChatWindow from '@/components/chat/ChatWindow.vue'
import ChatPanel from '@/components/chat/ChatPanel.vue'
import CreateGroupChatDialog from '@/components/chat/CreateGroupChatDialog.vue'
import { useChatStore } from '@/stores/chat'
import { useConversationsStore, type ConversationSummary } from '@/stores/conversations'
import { usePersonsStore } from '@/stores/persons'
import { useChatsStore } from '@/stores/chats'
import { useIdentityStore } from '@/stores/identity'
import type { PersonDTO, ChatDTO } from '@claw/shared'

const route  = useRoute()
const router = useRouter()

const chatStore     = useChatStore()
const convsStore    = useConversationsStore()
const personsStore  = usePersonsStore()
const chatsStore    = useChatsStore()
const identityStore = useIdentityStore()

// ── UI state ──────────────────────────────────────────────────────────────
const sidebarSearch    = ref('')
const showPersonPicker = ref(false)
const pickerSearch     = ref('')
const showCreateGroup  = ref(false)

// active mode: 'conv' = Human↔AI (old system), 'chat' = AI Chat / Group (new system)
const activeMode  = ref<'conv' | 'chat'>('conv')
const activeChatId = ref<string | null>(null)

// ── Supervisor (当前身份) ──────────────────────────────────────────────────
const supervisorPersonId = computed<string | null>(() => identityStore.personId)

// ── Sidebar filtering ─────────────────────────────────────────────────────
const filteredConvEntries = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  if (!q) return convsStore.sidebarEntries
  return convsStore.sidebarEntries.filter(e =>
    e.personName.toLowerCase().includes(q) ||
    (e.lastMessage?.content ?? '').toLowerCase().includes(q)
  )
})
const filteredDirectChats = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  return chatsStore.directChats.filter(c => {
    if (!q) return true
    const names = c.participants.map(p => p.personName).join(' ')
    return names.toLowerCase().includes(q)
  })
})
const filteredGroupChats = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  return chatsStore.groupChats.filter(c => {
    if (!q) return true
    return (c.name ?? '').toLowerCase().includes(q)
  })
})

// ── Active items ──────────────────────────────────────────────────────────
const activePerson = computed<ConversationSummary | null>(() => {
  if (activeMode.value !== 'conv' || !convsStore.activePersonId) return null
  return convsStore.sidebarEntries.find(e => e.personId === convsStore.activePersonId) ?? null
})
const activeChat = computed<ChatDTO | null>(() => {
  if (activeMode.value !== 'chat' || !activeChatId.value) return null
  return chatsStore.list.find(c => c.id === activeChatId.value) ?? null
})
const personSessions = computed(() =>
  convsStore.personSessions[convsStore.activePersonId ?? ''] ?? []
)
const currentSessionLabel = computed(() => {
  const sessions = personSessions.value
  if (!sessions.length) return '新会话'
  const idx = sessions.findIndex(s => s.sessionId === chatStore.sessionId)
  return idx < 0 ? '新会话' : `会话 #${sessions.length - idx}`
})

// ── Chat helpers ──────────────────────────────────────────────────────────
function directChatTitle(chat: ChatDTO): string {
  return chat.participants.map(p => p.personName).join(' & ')
}
function chatPreview(chat: ChatDTO): string {
  const last = chat.messages[0]
  if (!last) return ''
  const content = (last as any).content ?? ''
  return content.length > 28 ? content.slice(0, 28) + '…' : content
}

// ── Navigation ────────────────────────────────────────────────────────────
function openConvEntry(entry: ConversationSummary) {
  activeMode.value = 'conv'
  activeChatId.value = null
  convsStore.setActive(entry.personId, entry.sessionId)
  convsStore.fetchPersonSessions(entry.personId)
  chatStore.loadLatest(entry.personId, entry.sessionId)
  router.replace({ query: { personId: entry.personId, sessionId: entry.sessionId } })
}

function openChat(chatId: string) {
  activeMode.value = 'chat'
  activeChatId.value = chatId
  router.replace({ query: { chatId } })
}

async function startChatWith(person: PersonDTO) {
  showPersonPicker.value = false
  pickerSearch.value = ''
  await openOrCreateConversationForPerson(person.id)
}

async function openOrCreateConversationForPerson(personId: string) {
  const existingEntry = convsStore.sidebarEntries.find(e => e.personId === personId)
  if (existingEntry) { openConvEntry(existingEntry); return }
  const person = personsStore.list.find(p => p.id === personId)
  if (!person) return
  const newSessionId = randomUUID()
  activeMode.value = 'conv'
  activeChatId.value = null
  convsStore.setActive(person.id, newSessionId)
  chatStore.initSession(person.id, newSessionId)
  convsStore.addOrUpdateSummary({
    conversationId: '', sessionId: newSessionId,
    personId: person.id, personName: person.identity.name,
    cognitiveType: person.cognitiveType,
    updatedAt: new Date(), createdAt: new Date(),
    messageCount: 0, lastMessage: null,
  })
  convsStore.personSessions[person.id] = []
  router.replace({ query: { personId: person.id, sessionId: newSessionId } })
}

async function handleNewSession() {
  if (!convsStore.activePersonId) return
  const personId = convsStore.activePersonId
  const newSessionId = randomUUID()
  chatStore.initSession(personId, newSessionId)
  convsStore.setActive(personId, newSessionId)
  await convsStore.fetchPersonSessions(personId)
  router.replace({ query: { personId, sessionId: newSessionId } })
}

async function switchSession(command: string) {
  if (!convsStore.activePersonId) return
  if (command === '__new__') { await handleNewSession(); return }
  convsStore.setActive(convsStore.activePersonId, command)
  await chatStore.loadLatest(convsStore.activePersonId, command)
  router.replace({ query: { personId: convsStore.activePersonId, sessionId: command } })
}

function goToPersonDetail() {
  if (convsStore.activePersonId) router.push(`/persons/${convsStore.activePersonId}`)
}

async function onSessionStarted(personId: string, sessionId: string) {
  await convsStore.fetchAll()
  await convsStore.fetchPersonSessions(personId)
}

async function onGroupCreated(chatId: string) {
  await chatsStore.fetchAll()
  openChat(chatId)
}

async function refreshChats() {
  await chatsStore.fetchAll()
}

// ── Helpers ───────────────────────────────────────────────────────────────
function hasExistingConv(personId: string) {
  return convsStore.sidebarEntries.some(e => e.personId === personId)
}
const filteredPersons = computed<PersonDTO[]>(() => {
  const q = pickerSearch.value.trim().toLowerCase()
  return q
    ? personsStore.list.filter(p =>
        p.identity.name.toLowerCase().includes(q) || p.identity.role.toLowerCase().includes(q)
      )
    : personsStore.list
})
function previewConv(lastMsg: ConversationSummary['lastMessage']): string {
  if (!lastMsg) return '点击开始对话'
  const prefix = lastMsg.role === 'user' ? '你: ' : ''
  const text = lastMsg.content.replace(/\n/g, ' ')
  return prefix + (text.length > 30 ? text.slice(0, 30) + '…' : text)
}
function formatRelative(date: Date): string {
  const now = Date.now()
  const diff = now - new Date(date).getTime()
  if (diff < 60_000)    return '刚刚'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 172_800_000) return '昨天'
  return new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

// ── Init ──────────────────────────────────────────────────────────────────
onMounted(async () => {
  await Promise.all([convsStore.fetchAll(), personsStore.fetchAll(), chatsStore.fetchAll()])

  const qPersonId  = route.query.personId as string | undefined
  const qSessionId = route.query.sessionId as string | undefined
  const qChatId    = route.query.chatId as string | undefined

  if (qChatId) {
    openChat(qChatId)
  } else if (qPersonId && qSessionId) {
    activeMode.value = 'conv'
    convsStore.setActive(qPersonId, qSessionId)
    await convsStore.fetchPersonSessions(qPersonId)
    const existing = convsStore.sidebarEntries.find(e => e.personId === qPersonId)
    if (existing) await chatStore.loadLatest(qPersonId, qSessionId)
    else chatStore.initSession(qPersonId, qSessionId)
  } else if (qPersonId) {
    activeMode.value = 'conv'
    await openOrCreateConversationForPerson(qPersonId)
  } else if (convsStore.sidebarEntries.length) {
    openConvEntry(convsStore.sidebarEntries[0])
  }
})

watch(
  () => [route.query.personId, route.query.sessionId, route.query.chatId],
  async ([qPersonId, qSessionId, qChatId], [oldP, oldS, oldC]) => {
    if (qPersonId === oldP && qSessionId === oldS && qChatId === oldC) return
    if (typeof qChatId === 'string') { openChat(qChatId); return }
    if (typeof qPersonId !== 'string') return
    if (typeof qSessionId === 'string') {
      activeMode.value = 'conv'
      convsStore.setActive(qPersonId, qSessionId)
      await convsStore.fetchPersonSessions(qPersonId)
      const existing = convsStore.sidebarEntries.find(e => e.personId === qPersonId)
      if (existing) await chatStore.loadLatest(qPersonId, qSessionId)
      else chatStore.initSession(qPersonId, qSessionId)
      return
    }
    activeMode.value = 'conv'
    await openOrCreateConversationForPerson(qPersonId)
  },
)
</script>

<style scoped>
.conv-view {
  display: flex;
  height: 100vh;
  overflow: hidden;
  background: var(--color-bg-base);
}

/* ── Sidebar ─────────────────────────────────────────────────────────────── */
.conv-sidebar {
  width: 260px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-surface);
  border-right: 1px solid var(--color-border);
  overflow: hidden;
}
.sidebar-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--space-4) var(--space-4) var(--space-2);
  flex-shrink: 0;
}
.sidebar-title { font-size: 15px; font-weight: 600; margin: 0; color: var(--color-text-primary); }
.new-chat-btn { font-size: 18px; padding: 4px; }
.sidebar-search { padding: 0 var(--space-3) var(--space-3); flex-shrink: 0; }
.sidebar-list { flex: 1; overflow-y: auto; padding-bottom: var(--space-4); }

/* Section headers */
.section-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--space-2) var(--space-3) var(--space-1);
}
.section-label {
  font-size: 11px; font-weight: 600; text-transform: uppercase;
  letter-spacing: 0.6px; color: var(--color-text-tertiary); opacity: 0.8;
}
.section-empty {
  padding: var(--space-1) var(--space-4) var(--space-3);
  font-size: 12px; color: var(--color-text-tertiary); text-align: center;
}

/* Sidebar items */
.sidebar-item {
  display: flex; align-items: center; gap: var(--space-3);
  padding: 8px var(--space-3); cursor: pointer;
  transition: background var(--transition-fast);
}
.sidebar-item:hover { background: var(--color-bg-hover); }
.sidebar-item.active { background: var(--color-primary-bg); }
.sidebar-item.active .item-name { color: var(--color-primary); }

.item-avatar { flex-shrink: 0; }
.direct-icon, .group-icon {
  width: 28px; height: 28px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  font-size: 14px; color: white; flex-shrink: 0;
}
.direct-icon { background: #7c3aed; }
.group-icon  { background: var(--color-primary); }

.item-body { flex: 1; min-width: 0; }
.item-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 2px; }
.item-name {
  font-size: 13px; font-weight: 500; color: var(--color-text-primary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.item-time { font-size: 11px; color: var(--color-text-tertiary); flex-shrink: 0; margin-left: var(--space-1); }
.item-preview {
  font-size: 12px; color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.sidebar-skeleton { padding: 10px var(--space-3); }

/* ── Main area ───────────────────────────────────────────────────────────── */
.conv-main { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-width: 0; }

.no-chat {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: var(--space-4); color: var(--color-text-secondary);
}
.no-chat-icon { font-size: 48px; opacity: 0.3; }
.no-chat-title { font-size: 18px; font-weight: 600; color: var(--color-text-primary); margin: 0; }
.no-chat-desc  { font-size: 14px; color: var(--color-text-tertiary); margin: 0; }

/* ── Chat header (conv mode) ─────────────────────────────────────────────── */
.chat-header {
  display: flex; align-items: center; gap: var(--space-3);
  padding: var(--space-3) var(--space-6);
  background: var(--color-bg-surface); border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.chat-header-info { flex: 1; min-width: 0; }
.chat-header-name { font-size: 15px; font-weight: 600; color: var(--color-text-primary); line-height: 1.2; }
.chat-header-session { margin-top: 1px; }
.session-selector {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--color-text-tertiary); cursor: pointer;
  padding: 2px 0; border-radius: var(--radius-sm);
  transition: color var(--transition-fast);
}
.session-selector:hover { color: var(--color-primary); }
.session-caret { font-size: 10px; }
.chat-header-actions { display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0; }
.session-meta { font-size: 11px; color: var(--color-text-tertiary); margin-left: var(--space-3); }
:deep(.el-dropdown-menu__item.is-active-item) { color: var(--color-primary); background: var(--color-primary-bg); }

/* ── Person picker ───────────────────────────────────────────────────────── */
.picker-search { margin-bottom: var(--space-3); }
.picker-list { max-height: 360px; overflow-y: auto; }
.picker-item {
  display: flex; align-items: center; gap: var(--space-3);
  padding: var(--space-3) var(--space-2); border-radius: var(--radius-sm);
  cursor: pointer; transition: background var(--transition-fast);
}
.picker-item:hover { background: var(--color-bg-hover); }
.picker-info { flex: 1; min-width: 0; }
.picker-name { font-size: 14px; font-weight: 500; color: var(--color-text-primary); }
.picker-role { font-size: 12px; color: var(--color-text-tertiary); }
.picker-arrow { color: var(--color-text-tertiary); font-size: 14px; }
.picker-empty { padding: var(--space-6) 0; }
</style>
