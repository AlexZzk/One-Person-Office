<template>
  <div class="conv-view">
    <!-- ── Left Sidebar: conversation list ─────────────────────────── -->
    <aside class="conv-sidebar">
      <div class="sidebar-header">
        <h2 class="sidebar-title">会话</h2>
        <el-button :icon="Plus" text class="new-chat-btn" title="新建对话" @click="showPersonPicker = true" />
      </div>

      <!-- Search -->
      <div class="sidebar-search">
        <el-input
          v-model="sidebarSearch"
          placeholder="搜索..."
          :prefix-icon="Search"
          clearable
          size="small"
        />
      </div>

      <!-- Conversation list -->
      <div class="sidebar-list">
        <template v-if="convsStore.loading">
          <div v-for="i in 4" :key="i" class="sidebar-skeleton">
            <el-skeleton animated :rows="1" />
          </div>
        </template>

        <template v-else-if="filteredEntries.length">
          <div
            v-for="entry in filteredEntries"
            :key="entry.personId + entry.sessionId"
            class="sidebar-item"
            :class="{ active: isActiveEntry(entry) }"
            @click="openEntry(entry)"
          >
            <PersonAvatar :name="entry.personName" :type="entry.cognitiveType" size="sm" class="item-avatar" />
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ entry.personName }}</span>
                <span class="item-time">{{ formatRelative(entry.updatedAt) }}</span>
              </div>
              <div class="item-preview">{{ previewText(entry.lastMessage) }}</div>
            </div>
            <el-badge
              v-if="entry.messageCount > 0"
              :value="entry.messageCount"
              :max="99"
              class="item-count"
            />
          </div>
        </template>

        <!-- Empty sidebar -->
        <div v-else class="sidebar-empty">
          <div class="sidebar-empty-icon">💬</div>
          <div class="sidebar-empty-text">还没有对话</div>
          <el-button size="small" type="primary" @click="showPersonPicker = true">开始第一次对话</el-button>
        </div>
      </div>
    </aside>

    <!-- ── Right: Chat Area ─────────────────────────────────────────── -->
    <main class="conv-main">
      <!-- No active conversation -->
      <div v-if="!activePerson" class="no-chat">
        <div class="no-chat-icon">💬</div>
        <h3 class="no-chat-title">选择一个对话</h3>
        <p class="no-chat-desc">从左侧选择一个已有对话，或开始一次新对话。</p>
        <el-button type="primary" :icon="Plus" @click="showPersonPicker = true">新建对话</el-button>
      </div>

      <!-- Active conversation -->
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
            <el-button
              :icon="User"
              size="small"
              text
              title="查看 Person 详情"
              @click="goToPersonDetail"
            />
          </div>
        </div>

        <!-- Chat window -->
        <ChatWindow
          v-if="activePerson"
          :person-id="activePerson.personId"
          :person-name="activePerson.personName"
          :person-cognitive-type="activePerson.cognitiveType"
          :session-id="chatStore.sessionId"
          @session-started="onSessionStarted"
        />
      </template>
    </main>

    <!-- ── Person picker dialog ─────────────────────────────────────── -->
    <el-dialog v-model="showPersonPicker" title="选择 Person 开始对话" width="480px" :close-on-click-modal="true">
      <div class="picker-search">
        <el-input v-model="pickerSearch" placeholder="搜索姓名或职能..." :prefix-icon="Search" clearable />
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
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus, Search, ArrowDown, ArrowRight, User } from '@element-plus/icons-vue'
import { randomUUID } from '@/utils/misc'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import ChatWindow from '@/components/chat/ChatWindow.vue'
import { useChatStore } from '@/stores/chat'
import { useConversationsStore, type ConversationSummary } from '@/stores/conversations'
import { usePersonsStore } from '@/stores/persons'
import type { PersonDTO } from '@claw/shared'

const route  = useRoute()
const router = useRouter()

const chatStore  = useChatStore()
const convsStore = useConversationsStore()
const personsStore = usePersonsStore()

const sidebarSearch  = ref('')
const showPersonPicker = ref(false)
const pickerSearch   = ref('')

// ── Sidebar filtering ────────────────────────────────────────────────────────
const filteredEntries = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  if (!q) return convsStore.sidebarEntries
  return convsStore.sidebarEntries.filter((e) =>
    e.personName.toLowerCase().includes(q) ||
    (e.lastMessage?.content ?? '').toLowerCase().includes(q),
  )
})

// ── Active person ────────────────────────────────────────────────────────────
const activePerson = computed<ConversationSummary | null>(() => {
  if (!convsStore.activePersonId) return null
  return convsStore.sidebarEntries.find((e) => e.personId === convsStore.activePersonId) ?? null
})

// ── Session list for active person ──────────────────────────────────────────
const personSessions = computed(() =>
  convsStore.personSessions[convsStore.activePersonId ?? ''] ?? [],
)

const currentSessionLabel = computed(() => {
  const sessions = personSessions.value
  if (!sessions.length) return '新会话'
  const idx = sessions.findIndex((s) => s.sessionId === chatStore.sessionId)
  if (idx < 0) return '新会话'
  return `会话 #${sessions.length - idx}`
})

// ── Person picker ────────────────────────────────────────────────────────────
const filteredPersons = computed<PersonDTO[]>(() => {
  const q = pickerSearch.value.trim().toLowerCase()
  let list = personsStore.list
  if (q) {
    list = list.filter(
      (p) =>
        p.identity.name.toLowerCase().includes(q) ||
        p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

function hasExistingConv(personId: string) {
  return convsStore.sidebarEntries.some((e) => e.personId === personId)
}

// ── Navigation helpers ───────────────────────────────────────────────────────
function isActiveEntry(entry: ConversationSummary) {
  return convsStore.activePersonId === entry.personId
}

async function openEntry(entry: ConversationSummary) {
  convsStore.setActive(entry.personId, entry.sessionId)
  await convsStore.fetchPersonSessions(entry.personId)
  await chatStore.loadLatest(entry.personId, entry.sessionId)
  router.replace({ query: { personId: entry.personId, sessionId: entry.sessionId } })
}

async function startChatWith(person: PersonDTO) {
  showPersonPicker.value = false
  pickerSearch.value = ''
  await openOrCreateConversationForPerson(person.id)
}

async function openOrCreateConversationForPerson(personId: string) {
  const existingEntry = convsStore.sidebarEntries.find((e) => e.personId === personId)
  if (existingEntry) {
    await openEntry(existingEntry)
    return
  }

  const person = personsStore.list.find((p) => p.id === personId)
  if (!person) return

  const newSessionId = randomUUID()
  convsStore.setActive(person.id, newSessionId)
  chatStore.initSession(person.id, newSessionId)
  convsStore.addOrUpdateSummary({
    conversationId: '',
    sessionId: newSessionId,
    personId: person.id,
    personName: person.identity.name,
    cognitiveType: person.cognitiveType,
    updatedAt: new Date(),
    createdAt: new Date(),
    messageCount: 0,
    lastMessage: null,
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
  // Reload session list
  await convsStore.fetchPersonSessions(personId)
  router.replace({ query: { personId, sessionId: newSessionId } })
}

async function switchSession(command: string) {
  if (!convsStore.activePersonId) return
  if (command === '__new__') {
    await handleNewSession()
    return
  }
  convsStore.setActive(convsStore.activePersonId, command)
  await chatStore.loadLatest(convsStore.activePersonId, command)
  router.replace({ query: { personId: convsStore.activePersonId, sessionId: command } })
}

function goToPersonDetail() {
  if (convsStore.activePersonId) {
    router.push(`/persons/${convsStore.activePersonId}`)
  }
}

/** Called by ChatWindow when the first message in a new session is sent */
async function onSessionStarted(personId: string, sessionId: string) {
  await convsStore.fetchAll()
  await convsStore.fetchPersonSessions(personId)
}

// ── Init ─────────────────────────────────────────────────────────────────────
onMounted(async () => {
  await Promise.all([convsStore.fetchAll(), personsStore.fetchAll()])

  // Restore from query params
  const qPersonId  = route.query.personId as string | undefined
  const qSessionId = route.query.sessionId as string | undefined
  if (qPersonId && qSessionId) {
    convsStore.setActive(qPersonId, qSessionId)
    await convsStore.fetchPersonSessions(qPersonId)
    const existingEntry = convsStore.sidebarEntries.find((e) => e.personId === qPersonId)
    if (existingEntry) {
      await chatStore.loadLatest(qPersonId, qSessionId)
    } else {
      chatStore.initSession(qPersonId, qSessionId)
    }
  } else if (qPersonId) {
    await openOrCreateConversationForPerson(qPersonId)
  } else if (convsStore.sidebarEntries.length) {
    // Auto-open most recent
    await openEntry(convsStore.sidebarEntries[0])
  }
})

watch(
  () => [route.query.personId, route.query.sessionId],
  async ([qPersonId, qSessionId], [oldPersonId, oldSessionId]) => {
    if (qPersonId === oldPersonId && qSessionId === oldSessionId) return
    if (typeof qPersonId !== 'string') return

    if (typeof qSessionId === 'string') {
      convsStore.setActive(qPersonId, qSessionId)
      await convsStore.fetchPersonSessions(qPersonId)
      const existingEntry = convsStore.sidebarEntries.find((e) => e.personId === qPersonId)
      if (existingEntry) {
        await chatStore.loadLatest(qPersonId, qSessionId)
      } else {
        chatStore.initSession(qPersonId, qSessionId)
      }
      return
    }

    await openOrCreateConversationForPerson(qPersonId)
  },
)

// ── Utils ─────────────────────────────────────────────────────────────────────
function previewText(lastMsg: ConversationSummary['lastMessage']): string {
  if (!lastMsg) return '点击开始对话'
  const prefix = lastMsg.role === 'user' ? '你: ' : ''
  const text = lastMsg.content.replace(/\n/g, ' ')
  return prefix + (text.length > 32 ? text.slice(0, 32) + '…' : text)
}

function formatRelative(date: Date): string {
  const now = Date.now()
  const diff = now - date.getTime()
  if (diff < 60_000)   return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 172_800_000) return '昨天'
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-4) var(--space-4) var(--space-2);
  flex-shrink: 0;
}
.sidebar-title {
  font-size: 15px;
  font-weight: 600;
  margin: 0;
  color: var(--color-text-primary);
}
.new-chat-btn {
  font-size: 18px;
  padding: 4px;
}

.sidebar-search {
  padding: 0 var(--space-3) var(--space-3);
  flex-shrink: 0;
}

.sidebar-list {
  flex: 1;
  overflow-y: auto;
}

.sidebar-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 10px var(--space-3);
  cursor: pointer;
  transition: background var(--transition-fast);
  position: relative;
}
.sidebar-item:hover { background: var(--color-bg-hover); }
.sidebar-item.active { background: var(--color-primary-bg); }
.sidebar-item.active .item-name { color: var(--color-primary); }

.item-avatar { flex-shrink: 0; }

.item-body {
  flex: 1;
  min-width: 0;
}
.item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
}
.item-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item-time {
  font-size: 11px;
  color: var(--color-text-tertiary);
  flex-shrink: 0;
  margin-left: var(--space-2);
}
.item-preview {
  font-size: 12px;
  color: var(--color-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item-count {
  flex-shrink: 0;
}
:deep(.item-count .el-badge__content) {
  font-size: 10px;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  background: var(--color-text-tertiary);
}

.sidebar-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-10) var(--space-4);
  text-align: center;
}
.sidebar-empty-icon { font-size: 32px; opacity: 0.4; }
.sidebar-empty-text { font-size: 13px; color: var(--color-text-tertiary); }

.sidebar-skeleton { padding: 10px var(--space-3); }

/* ── Main chat area ──────────────────────────────────────────────────────── */
.conv-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

.no-chat {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  color: var(--color-text-secondary);
}
.no-chat-icon { font-size: 48px; opacity: 0.3; }
.no-chat-title { font-size: 18px; font-weight: 600; color: var(--color-text-primary); margin: 0; }
.no-chat-desc  { font-size: 14px; color: var(--color-text-tertiary); margin: 0; }

/* ── Chat header ─────────────────────────────────────────────────────────── */
.chat-header {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-6);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.chat-header-info {
  flex: 1;
  min-width: 0;
}
.chat-header-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-primary);
  line-height: 1.2;
}
.chat-header-session {
  margin-top: 1px;
}
.session-selector {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-tertiary);
  cursor: pointer;
  padding: 2px 0;
  border-radius: var(--radius-sm);
  transition: color var(--transition-fast);
}
.session-selector:hover { color: var(--color-primary); }
.session-caret { font-size: 10px; }

.chat-header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

/* ── Session dropdown ────────────────────────────────────────────────────── */
:deep(.el-dropdown-menu__item.is-active-item) {
  color: var(--color-primary);
  background: var(--color-primary-bg);
}
.session-meta {
  font-size: 11px;
  color: var(--color-text-tertiary);
  margin-left: var(--space-3);
}

/* ── Person picker dialog ────────────────────────────────────────────────── */
.picker-search { margin-bottom: var(--space-3); }
.picker-list {
  max-height: 360px;
  overflow-y: auto;
}
.picker-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--transition-fast);
}
.picker-item:hover { background: var(--color-bg-hover); }
.picker-info { flex: 1; min-width: 0; }
.picker-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-primary);
}
.picker-role {
  font-size: 12px;
  color: var(--color-text-tertiary);
}
.picker-arrow {
  color: var(--color-text-tertiary);
  font-size: 14px;
}
.picker-empty { padding: var(--space-6) 0; }
</style>
