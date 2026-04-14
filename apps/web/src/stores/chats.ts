/**
 * useChatsStore — Chat 列表 & 当前 Chat 状态管理
 *
 * 覆盖两种 Chat：
 *   Direct Chat  — Person-to-Person，含 sessions
 *   Group Chat   — 多人项目群
 *
 * 主管视角：listAll() 返回所有 Chat（含他未参与的 Direct Chat）
 */

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as chatsApi from '@/api/chats'
import type {
  ChatDTO,
  ChatMessageDTO,
  ChatMessageResult,
  ChatSessionDTO,
  CreateChatDTO,
  CreateChatSessionDTO,
  SendChatMessageDTO,
} from '@claw/shared'

export const useChatsStore = defineStore('chats', () => {
  // ── State ──────────────────────────────────────────────────────────────────
  const list          = ref<ChatDTO[]>([])
  const loading       = ref(false)
  const activeChat    = ref<ChatDTO | null>(null)
  const activeSession = ref<ChatSessionDTO | null>(null)
  const messages      = ref<ChatMessageDTO[]>([])
  const sending       = ref(false)

  // ── Computed ───────────────────────────────────────────────────────────────
  const directChats = computed(() => list.value.filter(c => c.type === 'direct'))
  const groupChats  = computed(() => list.value.filter(c => c.type === 'group'))

  // ── Chat List ──────────────────────────────────────────────────────────────

  /** 获取全部 Chat（主管视角）。传入 readerPersonId 时顺带计算未读数。 */
  async function fetchAll(readerPersonId?: string) {
    loading.value = true
    try {
      list.value = await chatsApi.listChats(undefined, readerPersonId)
    } finally {
      loading.value = false
    }
  }

  /** 获取某 Person 参与的 Chat（含未读数） */
  async function fetchByPerson(personId: string) {
    loading.value = true
    try {
      list.value = await chatsApi.listChats(personId)
    } finally {
      loading.value = false
    }
  }

  /** 标记会话为已读，并立即将本地未读数清零 */
  async function markChatAsRead(chatId: string, personId: string) {
    try {
      await chatsApi.markChatAsRead(chatId, personId)
      const idx = list.value.findIndex(c => c.id === chatId)
      if (idx >= 0) list.value[idx] = { ...list.value[idx], unreadCount: 0 }
    } catch {
      // 静默失败，不影响主流程
    }
  }

  // ── Active Chat ────────────────────────────────────────────────────────────

  async function openChat(chatId: string, sessionId?: string) {
    activeChat.value = await chatsApi.getChat(chatId)
    activeSession.value = null
    messages.value = []

    if (activeChat.value.type === 'direct') {
      if (sessionId) {
        const s = activeChat.value.sessions.find(s => s.id === sessionId)
        activeSession.value = s ?? null
      } else if (activeChat.value.sessions.length > 0) {
        // 默认打开最新 active session
        const active = activeChat.value.sessions.filter(s => s.status === 'active').at(-1)
        activeSession.value = active ?? activeChat.value.sessions.at(-1) ?? null
      }
    }

    await loadMessages()
  }

  async function loadMessages() {
    if (!activeChat.value) return
    messages.value = await chatsApi.getChatMessages(activeChat.value.id, {
      sessionId: activeSession.value?.id,
      limit: 100,
    })
  }

  function switchSession(session: ChatSessionDTO) {
    activeSession.value = session
    loadMessages()
  }

  // ── Create / Update ────────────────────────────────────────────────────────

  async function createChat(dto: CreateChatDTO) {
    const chat = await chatsApi.createChat(dto)
    // 更新本地列表（插入或更新）
    const idx = list.value.findIndex(c => c.id === chat.id)
    if (idx >= 0) list.value[idx] = chat
    else list.value.unshift(chat)
    return chat
  }

  async function renameGroupChat(chatId: string, name: string) {
    const updated = await chatsApi.updateChat(chatId, { name })
    const idx = list.value.findIndex(c => c.id === chatId)
    if (idx >= 0) {
      list.value[idx] = { ...list.value[idx], name: updated.name }
    }
    if (activeChat.value?.id === chatId) {
      activeChat.value = { ...activeChat.value, name: updated.name }
    }
  }

  // ── Participants ───────────────────────────────────────────────────────────

  async function addParticipant(chatId: string, personId: string) {
    await chatsApi.addParticipant(chatId, personId)
    // 刷新当前 chat 详情
    if (activeChat.value?.id === chatId) {
      activeChat.value = await chatsApi.getChat(chatId)
    }
  }

  async function removeParticipant(chatId: string, personId: string) {
    await chatsApi.removeParticipant(chatId, personId)
    if (activeChat.value?.id === chatId) {
      activeChat.value = await chatsApi.getChat(chatId)
    }
  }

  // ── Sessions ───────────────────────────────────────────────────────────────

  async function createSession(chatId: string, dto: CreateChatSessionDTO) {
    const session = await chatsApi.createSession(chatId, dto)
    if (activeChat.value?.id === chatId) {
      activeChat.value = { ...activeChat.value, sessions: [...activeChat.value.sessions, session] }
    }
    return session
  }

  async function closeSession(chatId: string, sessionId: string) {
    await chatsApi.closeSession(chatId, sessionId)
    // Update local state: mark session as closed
    if (activeChat.value?.id === chatId) {
      activeChat.value = {
        ...activeChat.value,
        sessions: activeChat.value.sessions.map(s =>
          s.id === sessionId ? { ...s, status: 'closed', closedAt: new Date() } : s,
        ),
      }
    }
  }

  // ── Messages ───────────────────────────────────────────────────────────────

  async function sendMessage(dto: SendChatMessageDTO): Promise<ChatMessageResult | undefined> {
    if (!activeChat.value) return
    sending.value = true

    // 乐观更新：立即显示发送方消息
    const optimistic: ChatMessageDTO = {
      id: `tmp-${Date.now()}`,
      chatId: activeChat.value.id,
      sessionId: activeSession.value?.id ?? null,
      fromPersonId: dto.fromPersonId,
      toPersonId: dto.toPersonId ?? null,
      content: dto.content,
      intent: dto.intent ?? null,
      mentionedIds: dto.mentionedIds ?? [],
      relayDepth: 0,
      createdAt: new Date(),
    }
    messages.value.push(optimistic)

    try {
      const result = await chatsApi.sendChatMessage(activeChat.value.id, {
        ...dto,
        sessionId: dto.sessionId ?? activeSession.value?.id ?? null,
      })

      // 移除乐观消息，重新从服务器加载
      await loadMessages()

      // 更新列表中该 chat 的 updatedAt
      const idx = list.value.findIndex(c => c.id === activeChat.value!.id)
      if (idx >= 0) list.value[idx] = { ...list.value[idx], updatedAt: new Date() }

      return result
    } catch (e) {
      // 移除乐观消息
      messages.value = messages.value.filter(m => m.id !== optimistic.id)
      throw e
    } finally {
      sending.value = false
    }
  }

  return {
    // state
    list, loading, activeChat, activeSession, messages, sending,
    // computed
    directChats, groupChats,
    // actions
    fetchAll, fetchByPerson, markChatAsRead,
    openChat, loadMessages, switchSession,
    createChat, renameGroupChat,
    addParticipant, removeParticipant,
    createSession, closeSession,
    sendMessage,
  }
})
