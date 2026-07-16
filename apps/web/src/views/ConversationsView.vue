<template>
  <div class="conv-view">
    <!-- ── Left Sidebar ────────────────────────────────────────────── -->
    <aside class="conv-sidebar">
      <div class="sidebar-header">
        <h2 class="sidebar-title">消息</h2>
        <div class="header-actions">
          <el-button :icon="RefreshRight" text class="new-chat-btn" title="刷新会话" :loading="chatsStore.loading" @click="refreshChats" />
          <el-button :icon="Plus" text class="new-chat-btn" title="新建对话" @click="showPersonPicker = true" />
        </div>
      </div>

      <!-- Search -->
      <div class="sidebar-search">
        <el-input v-model="sidebarSearch" placeholder="搜索…" :prefix-icon="Search" clearable size="small" />
      </div>

      <div class="sidebar-list">
        <!-- ═══ 我的对话 ═══ -->
        <div class="section-header">
          <span class="section-label">我的对话</span>
          <el-button :icon="Plus" text size="small" title="新建对话" @click="showPersonPicker = true" />
        </div>

        <template v-if="chatsStore.loading && !chatsStore.list.length">
          <div v-for="i in 3" :key="i" class="sidebar-skeleton"><el-skeleton animated :rows="1" /></div>
        </template>
        <template v-else-if="filteredMyChats.length">
          <div
            v-for="chat in filteredMyChats"
            :key="chat.id"
            class="sidebar-item"
            :class="{ active: activeChatId === chat.id, 'has-unread': chat.unreadCount > 0 && activeChatId !== chat.id }"
            @click="openChat(chat.id)"
          >
            <PersonAvatar
              v-if="otherParticipant(chat)"
              :name="otherParticipant(chat)!.personName"
              :type="otherParticipant(chat)!.cognitiveType ?? 'AI'"
              size="sm"
              class="item-avatar"
            />
            <div v-else class="item-avatar direct-icon"><el-icon><ChatDotRound /></el-icon></div>
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ directChatTitle(chat) }}</span>
                <span class="item-time">{{ formatRelative(new Date(chat.updatedAt)) }}</span>
              </div>
              <div class="item-bottom">
                <span class="item-preview">{{ chatPreview(chat) }}</span>
                <span v-if="chat.unreadCount > 0 && activeChatId !== chat.id" class="unread-badge">
                  {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                </span>
              </div>
            </div>
          </div>
        </template>
        <div v-else class="section-empty">
          <template v-if="!identityStore.personId">
            请先在
            <router-link to="/settings">设置</router-link>
            中选择身份
          </template>
          <el-button v-else link size="small" @click="showPersonPicker = true">开始一次对话</el-button>
        </div>

        <!-- ═══ AI 间对话（管理员视角，只读）═══ -->
        <div class="section-header" style="margin-top: var(--space-4)">
          <span class="section-label">AI 间对话</span>
          <el-tag size="small" type="info">只读</el-tag>
        </div>

        <template v-if="filteredAiChats.length">
          <div
            v-for="chat in filteredAiChats"
            :key="chat.id"
            class="sidebar-item"
            :class="{ active: activeChatId === chat.id }"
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
            :class="{ active: activeChatId === chat.id, 'has-unread': chat.unreadCount > 0 && activeChatId !== chat.id }"
            @click="openChat(chat.id)"
          >
            <div class="item-avatar group-icon"><el-icon><UserFilled /></el-icon></div>
            <div class="item-body">
              <div class="item-top">
                <span class="item-name">{{ displayChatName(chat.name, '群聊') }}</span>
                <span class="item-time">{{ formatRelative(new Date(chat.updatedAt)) }}</span>
              </div>
              <div class="item-bottom">
                <span class="item-preview">
                  {{ chat.participants.length }} 人
                  <template v-if="chatPreview(chat)"> · {{ chatPreview(chat) }}</template>
                </span>
                <span v-if="chat.unreadCount > 0 && activeChatId !== chat.id" class="unread-badge">
                  {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                </span>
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

      <!-- 未设置身份 -->
      <div v-if="!identityStore.personId && !activeChatId" class="no-chat">
        <div class="no-chat-icon">👤</div>
        <h3 class="no-chat-title">请先选择你的身份</h3>
        <p class="no-chat-desc">在设置中选择代表你的 Person，才能发起对话。</p>
        <el-button type="primary" @click="$router.push('/settings')">前往设置</el-button>
      </div>

      <!-- 有 activeChat 时展示 ChatPanel -->
      <!-- key 绑定 chat.id: 每个会话独立实例, 避免"等待回复中"等本地状态跨会话泄漏
           (给 A 发完在等回复时, 切到 B 不应继承 A 的禁发状态) -->
      <template v-else-if="activeChat">
        <ChatPanel
          :key="activeChat.id"
          :chat="activeChat"
          :supervisor-person-id="identityStore.personId"
          @refresh-chats="refreshChats"
        />
      </template>

      <!-- 默认空态 -->
      <div v-else class="no-chat">
        <div class="no-chat-icon">💬</div>
        <h3 class="no-chat-title">选择或开始一个对话</h3>
        <p class="no-chat-desc">从左侧选择已有对话，或点击 + 开始新对话。</p>
        <el-button type="primary" :icon="Plus" @click="showPersonPicker = true">新建对话</el-button>
      </div>
    </main>

    <!-- ── Dialogs ─────────────────────────────────────────────────── -->

    <!-- Person picker（新建直接对话） -->
    <el-dialog append-to-body v-model="showPersonPicker" title="选择 Person 开始对话" width="480px">
      <div v-if="!identityStore.personId" class="picker-warn">
        <el-alert type="warning" :closable="false" title="未设置身份" description="请先在设置中选择代表你的 Person 身份。" />
        <el-button type="primary" style="margin-top: 12px" @click="$router.push('/settings'); showPersonPicker = false">
          前往设置
        </el-button>
      </div>
      <template v-else>
        <div class="picker-search">
          <el-input v-model="pickerSearch" placeholder="搜索姓名或职能…" :prefix-icon="Search" clearable />
        </div>
        <div class="picker-list">
          <div
            v-for="p in filteredPickerPersons"
            :key="p.id"
            class="picker-item"
            @click="startChatWith(p.id)"
          >
            <PersonAvatar :name="p.identity.name" :type="p.cognitiveType" size="sm" />
            <div class="picker-info">
              <div class="picker-name">{{ p.identity.name }}</div>
              <div class="picker-role">{{ p.identity.role }}</div>
            </div>
            <el-tag v-if="hasExistingChat(p.id)" size="small" type="success">已有对话</el-tag>
            <el-icon class="picker-arrow"><ArrowRight /></el-icon>
          </div>
          <div v-if="!filteredPickerPersons.length" class="picker-empty">
            <el-empty description="没有匹配的 Person" :image-size="60" />
          </div>
        </div>
      </template>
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
import { Plus, Search, ArrowRight, ChatDotRound, UserFilled, RefreshRight } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import ChatPanel from '@/components/chat/ChatPanel.vue'
import CreateGroupChatDialog from '@/components/chat/CreateGroupChatDialog.vue'
import { usePersonsStore } from '@/stores/persons'
import { useChatsStore } from '@/stores/chats'
import { useIdentityStore } from '@/stores/identity'
import type { ChatDTO, PersonDTO } from '@claw/shared'
import { displayChatName } from '@/utils/misc'

const route  = useRoute()
const router = useRouter()

const personsStore  = usePersonsStore()
const chatsStore    = useChatsStore()
const identityStore = useIdentityStore()

// ── UI state ──────────────────────────────────────────────────────────────
const sidebarSearch    = ref('')
const showPersonPicker = ref(false)
const pickerSearch     = ref('')
const showCreateGroup  = ref(false)
const activeChatId     = ref<string | null>(null)

// ── Active chat ───────────────────────────────────────────────────────────
const activeChat = computed<ChatDTO | null>(() =>
  activeChatId.value ? (chatsStore.list.find(c => c.id === activeChatId.value) ?? null) : null,
)

// ── Sidebar computed ───────────────────────────────────────────────────────

/** 我的直接对话：我是参与者的 direct chat */
const myDirectChats = computed(() => {
  const myId = identityStore.personId
  if (!myId) return []
  return chatsStore.directChats.filter(c =>
    c.participants.some(p => p.personId === myId),
  )
})

/** AI 间对话：我不在其中的 direct chat */
const aiDirectChats = computed(() => {
  const myId = identityStore.personId
  return chatsStore.directChats.filter(c =>
    !myId || !c.participants.some(p => p.personId === myId),
  )
})

const filteredMyChats = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  if (!q) return myDirectChats.value
  return myDirectChats.value.filter(c =>
    c.participants.some(p => p.personName?.toLowerCase().includes(q)),
  )
})

const filteredAiChats = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  if (!q) return aiDirectChats.value
  return aiDirectChats.value.filter(c =>
    c.participants.some(p => p.personName?.toLowerCase().includes(q)),
  )
})

const filteredGroupChats = computed(() => {
  const q = sidebarSearch.value.trim().toLowerCase()
  return chatsStore.groupChats.filter(c => {
    if (!q) return true
    return (c.name ?? '').toLowerCase().includes(q)
  })
})

// ── Person picker ──────────────────────────────────────────────────────────
const filteredPickerPersons = computed<PersonDTO[]>(() => {
  const myId = identityStore.personId
  const q = pickerSearch.value.trim().toLowerCase()
  // 排除自己
  let list = personsStore.list.filter(p => p.id !== myId)
  if (q) {
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) || p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

function hasExistingChat(personId: string): boolean {
  const myId = identityStore.personId
  if (!myId) return false
  return chatsStore.directChats.some(c =>
    c.participants.some(p => p.personId === myId) &&
    c.participants.some(p => p.personId === personId),
  )
}

// ── Navigation ────────────────────────────────────────────────────────────
function openChat(chatId: string) {
  activeChatId.value = chatId
  chatsStore.openChat(chatId)
  // 标记已读：清除该会话的未读角标
  if (identityStore.personId) {
    chatsStore.markChatAsRead(chatId, identityStore.personId)
  }
  router.replace({ query: { chatId } })
}

async function startChatWith(targetPersonId: string) {
  showPersonPicker.value = false
  pickerSearch.value = ''

  const myId = identityStore.personId
  if (!myId) {
    ElMessage.warning('请先在设置中选择你的身份')
    router.push('/settings')
    return
  }

  // 查找或创建 direct chat
  const existing = chatsStore.directChats.find(c =>
    c.participants.some(p => p.personId === myId) &&
    c.participants.some(p => p.personId === targetPersonId),
  )
  if (existing) {
    openChat(existing.id)
    return
  }

  const chat = await chatsStore.createChat({
    type: 'direct',
    participantIds: [myId, targetPersonId],
    initialSessionTopic: '默认',
    createdByPersonId: myId,
  })
  openChat(chat.id)
}

async function onGroupCreated(chatId: string) {
  await chatsStore.fetchAll()
  openChat(chatId)
}

async function refreshChats() {
  await chatsStore.fetchAll(identityStore.personId ?? undefined)
}

// ── Chat display helpers ───────────────────────────────────────────────────

/** 返回 direct chat 中"对方"的参与者（排除自己） */
function otherParticipant(chat: ChatDTO) {
  const myId = identityStore.personId
  if (!myId) return chat.participants[0] ?? null
  return chat.participants.find(p => p.personId !== myId) ?? chat.participants[0] ?? null
}

function directChatTitle(chat: ChatDTO): string {
  const myId = identityStore.personId
  if (!myId) return chat.participants.map(p => p.personName).join(' & ')
  const other = chat.participants.find(p => p.personId !== myId)
  return other?.personName ?? chat.participants.map(p => p.personName).join(' & ')
}

function chatPreview(chat: ChatDTO): string {
  const last = (chat as any).messages?.[0]
  if (!last) return ''
  const content = last.content ?? ''
  return content.length > 28 ? content.slice(0, 28) + '…' : content
}

// ── Time formatting ────────────────────────────────────────────────────────
function formatRelative(date: Date): string {
  const now = Date.now()
  const diff = now - new Date(date).getTime()
  if (diff < 60_000)     return '刚刚'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 172_800_000) return '昨天'
  return new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

// ── Init ──────────────────────────────────────────────────────────────────
onMounted(async () => {
  await Promise.all([personsStore.fetchAll(), chatsStore.fetchAll(identityStore.personId ?? undefined)])

  const qChatId   = route.query.chatId as string | undefined
  const qPersonId = route.query.personId as string | undefined

  if (qChatId) {
    openChat(qChatId)
  } else if (qPersonId && identityStore.personId) {
    // 从 PersonDetailView 跳转过来，打开/创建与该 person 的对话
    await startChatWith(qPersonId)
  } else if (chatsStore.directChats.length || chatsStore.groupChats.length) {
    // 默认打开第一个"我的对话"
    const first = myDirectChats.value[0] ?? chatsStore.groupChats[0]
    if (first) openChat(first.id)
  }
})

watch(
  () => [route.query.personId, route.query.chatId],
  async ([qPersonId, qChatId], [oldP, oldC]) => {
    if (qPersonId === oldP && qChatId === oldC) return
    if (typeof qChatId === 'string') { openChat(qChatId); return }
    if (typeof qPersonId === 'string' && identityStore.personId) {
      await startChatWith(qPersonId)
    }
  },
)
</script>

<style scoped>
.conv-view {
  display: flex;
  height: 100%;
  overflow: hidden;
  background: transparent;
  gap: var(--space-3);
  padding: var(--space-3);
}

/* ── Sidebar ─────────────────────────────────────────────────────────────── */
.conv-sidebar {
  width: 280px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface-gradient-strong);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--surface-highlight), 0 4px 16px rgba(17,19,24,.06);
  overflow: hidden;
  overflow: hidden;
}
.sidebar-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--space-4) var(--space-4) var(--space-2);
  flex-shrink: 0;
}
.header-actions { display: flex; align-items: center; gap: 2px; }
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
  margin: 0 var(--space-2) 2px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}
.sidebar-item:hover { background: var(--color-primary-bg); }
.sidebar-item.active {
  background: linear-gradient(120deg, rgba(99,102,241,.16), rgba(139,92,246,.10));
  border-color: rgba(99,102,241,.25);
}
.sidebar-item.has-unread .item-name { font-weight: 700; }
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
.item-bottom { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.item-preview {
  font-size: 12px; color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  flex: 1; min-width: 0;
}
.unread-badge {
  flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 16px; height: 16px; padding: 0 4px;
  background: #f56c6c; color: #fff;
  font-size: 10px; font-weight: 600; border-radius: 8px;
  line-height: 1;
}
.sidebar-item.has-unread .item-name { font-weight: 600; }
.sidebar-skeleton { padding: 10px var(--space-3); }

/* ── Main area ───────────────────────────────────────────────────────────── */
.conv-main {
  flex: 1; display: flex; flex-direction: column; overflow: hidden; min-width: 0;
  background: var(--surface-gradient);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--surface-highlight), 0 4px 16px rgba(17,19,24,.06);
}

.no-chat {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: var(--space-4); color: var(--color-text-secondary);
}
.no-chat-icon { font-size: 48px; opacity: 0.3; }
.no-chat-title { font-size: 18px; font-weight: 600; color: var(--color-text-primary); margin: 0; }
.no-chat-desc  { font-size: 14px; color: var(--color-text-tertiary); margin: 0; }

/* ── Person picker ───────────────────────────────────────────────────────── */
.picker-warn { text-align: center; padding: var(--space-4); }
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
