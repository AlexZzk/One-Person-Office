import { defineStore } from 'pinia'
import { ref } from 'vue'
import { randomUUID } from '@/utils/misc'
import * as messagesApi from '@/api/messages'
import type { MessageIntent } from '@claw/shared'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  intent?: MessageIntent
  timestamp: Date
  // COMMAND 创建的 TodoItem
  todoItemId?: string
  // 消息状态
  status: 'sending' | 'sent' | 'error'
}

export const useChatStore = defineStore('chat', () => {
  const personId   = ref<string | null>(null)
  const sessionId  = ref<string>(randomUUID())
  const messages   = ref<ChatMessage[]>([])
  const sending    = ref(false)

  function initSession(pId: string, sId?: string) {
    personId.value  = pId
    sessionId.value = sId ?? randomUUID()
    messages.value  = []
  }

  function newSession() {
    sessionId.value = randomUUID()
    messages.value  = []
  }

  async function send(content: string, intent: MessageIntent, extra?: {
    taskTitle?: string
    taskDescription?: string
    taskDueAt?: string
    priority?: number
  }) {
    if (!personId.value) return

    // 乐观追加用户消息
    const userMsg: ChatMessage = {
      id: randomUUID(),
      role: 'user',
      content,
      intent,
      timestamp: new Date(),
      status: 'sending',
    }
    messages.value.push(userMsg)
    sending.value = true

    try {
      const result = await messagesApi.sendMessage(personId.value, {
        intent,
        content,
        sessionId: sessionId.value,
        deliveryMode: 'sync',
        ...extra,
      })

      userMsg.status = 'sent'

      // CHAT → 追加 AI 回复
      if (result.reply) {
        messages.value.push({
          id: result.messageId,
          role: 'assistant',
          content: result.reply,
          timestamp: result.timestamp ? new Date(result.timestamp) : new Date(),
          status: 'sent',
        })
      }

      // COMMAND / DELEGATION → 系统提示
      if (result.todoItemId) {
        userMsg.todoItemId = result.todoItemId
        messages.value.push({
          id: randomUUID(),
          role: 'system',
          content: `✓ 任务已创建 #${result.todoItemId.slice(-6)}`,
          timestamp: new Date(),
          status: 'sent',
        })
      }

      return result
    } catch {
      userMsg.status = 'error'
    } finally {
      sending.value = false
    }
  }

  async function loadHistory(pId: string, sId: string) {
    const conv = await messagesApi.getConversation(pId, sId)
    personId.value  = pId
    sessionId.value = sId
    messages.value  = conv.messages.map((m: {
      id: string; role: string; content: string; intent?: MessageIntent; createdAt: string
    }) => ({
      id: m.id,
      role: m.role as 'user' | 'assistant' | 'system',
      content: m.content,
      intent: m.intent,
      timestamp: new Date(m.createdAt),
      status: 'sent' as const,
    }))
  }

  return {
    personId, sessionId, messages, sending,
    initSession, newSession, send, loadHistory,
  }
})
