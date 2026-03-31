/**
 * ConversationsStore — 全局会话列表
 *
 * 管理左侧边栏：所有 Person 的最近会话摘要，以及当前活跃的
 * personId + sessionId。
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as messagesApi from '@/api/messages'

export interface ConversationSummary {
  conversationId: string
  sessionId: string
  personId: string
  personName: string
  cognitiveType: string
  updatedAt: Date
  createdAt: Date
  messageCount: number
  lastMessage: { content: string; role: string; createdAt: Date } | null
}

export interface SessionSummary {
  sessionId: string
  conversationId: string
  createdAt: Date
  updatedAt: Date
  messageCount: number
  lastMessage: { content: string; role: string; createdAt: Date } | null
}

export const useConversationsStore = defineStore('conversations', () => {
  const list        = ref<ConversationSummary[]>([])
  const loading     = ref(false)
  const activePersonId  = ref<string | null>(null)
  const activeSessionId = ref<string | null>(null)
  // Per-person session list (loaded on demand)
  const personSessions = ref<Record<string, SessionSummary[]>>({})

  // Sidebar entries: one per person, showing the most-recent session
  const sidebarEntries = computed<ConversationSummary[]>(() => {
    const map = new Map<string, ConversationSummary>()
    for (const c of list.value) {
      const existing = map.get(c.personId)
      if (!existing || c.updatedAt > existing.updatedAt) {
        map.set(c.personId, c)
      }
    }
    return [...map.values()].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  })

  async function fetchAll() {
    loading.value = true
    try {
      const raw = await messagesApi.listAllConversations()
      list.value = raw.map((r) => ({
        ...r,
        updatedAt: new Date(r.updatedAt),
        createdAt: new Date(r.createdAt),
        lastMessage: r.lastMessage
          ? { ...r.lastMessage, createdAt: new Date(r.lastMessage.createdAt) }
          : null,
      }))
    } finally {
      loading.value = false
    }
  }

  async function fetchPersonSessions(personId: string) {
    const raw: Array<{
      id: string; sessionId: string; createdAt: string; updatedAt: string
      messages: Array<{ content: string; role: string; createdAt: string }>
    }> = await messagesApi.listConversations(personId)

    // Also get message counts from the full list we already have
    personSessions.value[personId] = raw.map((c) => {
      const lastMsg = c.messages[0] ?? null
      const fromList = list.value.find((x) => x.sessionId === c.sessionId)
      return {
        sessionId: c.sessionId,
        conversationId: c.id,
        createdAt: new Date(c.createdAt),
        updatedAt: new Date(c.updatedAt),
        messageCount: fromList?.messageCount ?? 0,
        lastMessage: lastMsg ? { ...lastMsg, createdAt: new Date(lastMsg.createdAt) } : null,
      }
    }).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  }

  function setActive(personId: string, sessionId: string) {
    activePersonId.value  = personId
    activeSessionId.value = sessionId
  }

  /** 在前端新增一个会话摘要（创建新会话后立即反映到侧边栏） */
  function addOrUpdateSummary(entry: ConversationSummary) {
    const idx = list.value.findIndex(
      (c) => c.personId === entry.personId && c.sessionId === entry.sessionId,
    )
    if (idx >= 0) {
      list.value[idx] = entry
    } else {
      list.value.unshift(entry)
    }
  }

  /** 消息发送后，更新侧边栏预览 */
  function updateLastMessage(
    personId: string,
    sessionId: string,
    msg: { content: string; role: string; createdAt: Date },
  ) {
    const entry = list.value.find((c) => c.personId === personId && c.sessionId === sessionId)
    if (entry) {
      entry.lastMessage = msg
      entry.updatedAt   = msg.createdAt
      entry.messageCount += 1
    }
  }

  return {
    list, loading, activePersonId, activeSessionId, personSessions, sidebarEntries,
    fetchAll, fetchPersonSessions, setActive, addOrUpdateSummary, updateLastMessage,
  }
})
