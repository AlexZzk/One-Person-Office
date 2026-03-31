import { defineStore } from 'pinia'
import { ref } from 'vue'
import { randomUUID } from '@/utils/misc'
import * as messagesApi from '@/api/messages'
import type { MessageIntent } from '@claw/shared'

const PAGE_SIZE = 50

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  intent?: MessageIntent
  timestamp: Date
  todoItemId?: string
  status: 'sending' | 'sent' | 'error'
}

export const useChatStore = defineStore('chat', () => {
  const personId    = ref<string | null>(null)
  const sessionId   = ref<string>(randomUUID())
  const messages    = ref<ChatMessage[]>([])
  const sending     = ref(false)
  const loadingMore = ref(false)
  const totalMessages = ref(0)

  const hasMore = () => messages.value.filter(m => m.status !== 'sending').length < totalMessages.value

  function initSession(pId: string, sId?: string) {
    personId.value      = pId
    sessionId.value     = sId ?? randomUUID()
    messages.value      = []
    totalMessages.value = 0
  }

  function newSession() {
    sessionId.value     = randomUUID()
    messages.value      = []
    totalMessages.value = 0
  }

  /** 加载最新一页消息（初始化时调用） */
  async function loadLatest(pId: string, sId: string) {
    personId.value  = pId
    sessionId.value = sId
    const data = await messagesApi.getPagedMessages(pId, sId, 0, PAGE_SIZE)
    totalMessages.value = data.total
    messages.value = data.items.map(mapMsg)
  }

  /** 加载更多历史消息（滚到顶部触发），返回加载的条数 */
  async function loadMore(): Promise<number> {
    if (!personId.value || loadingMore.value) return 0
    const currentLoaded = messages.value.filter(m => m.status !== 'sending').length
    if (currentLoaded >= totalMessages.value) return 0

    loadingMore.value = true
    try {
      const data = await messagesApi.getPagedMessages(
        personId.value, sessionId.value, currentLoaded, PAGE_SIZE,
      )
      totalMessages.value = data.total
      const older = data.items.map(mapMsg)
      messages.value = [...older, ...messages.value]
      return older.length
    } finally {
      loadingMore.value = false
    }
  }

  async function send(
    content: string,
    intent: MessageIntent,
    extra?: { taskTitle?: string; taskDescription?: string; taskDueAt?: string; priority?: number },
  ) {
    if (!personId.value) return

    const userMsg: ChatMessage = {
      id: randomUUID(), role: 'user', content, intent,
      timestamp: new Date(), status: 'sending',
    }
    messages.value.push(userMsg)
    totalMessages.value += 1
    sending.value = true

    try {
      const result = await messagesApi.sendMessage(personId.value, {
        intent, content, sessionId: sessionId.value, deliveryMode: 'sync', ...extra,
      })

      userMsg.status = 'sent'

      if (result.reply) {
        messages.value.push({
          id: result.messageId, role: 'assistant', content: result.reply,
          timestamp: result.timestamp ? new Date(result.timestamp) : new Date(),
          status: 'sent',
        })
        totalMessages.value += 1
      }

      if (result.todoItemId) {
        userMsg.todoItemId = result.todoItemId
        messages.value.push({
          id: randomUUID(), role: 'system',
          content: `✓ 任务已创建 #${result.todoItemId.slice(-6)}`,
          timestamp: new Date(), status: 'sent',
        })
      }

      return result
    } catch {
      userMsg.status = 'error'
    } finally {
      sending.value = false
    }
  }

  return {
    personId, sessionId, messages, sending, loadingMore, totalMessages,
    hasMore, initSession, newSession, loadLatest, loadMore, send,
  }
})

function mapMsg(m: { id: string; role: string; content: string; intent?: string; createdAt: string }): ChatMessage {
  return {
    id: m.id,
    role: m.role as 'user' | 'assistant' | 'system',
    content: m.content,
    intent: m.intent as MessageIntent | undefined,
    timestamp: new Date(m.createdAt),
    status: 'sent',
  }
}
