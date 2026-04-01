/**
 * MessageService — 统一消息入口 + Intent 路由
 *
 * 一条消息进来后的完整流程：
 *
 *   1. 查找或创建 Conversation（会话上下文）
 *   2. 把用户消息写入存储（role = user）
 *   3. 按 intent 路由：
 *      COMMAND / DELEGATION  → 创建 TodoItem（不调 LLM）→ 返回 todoItemId
 *      CHAT / OPINION_REQUEST → 调 CognitionService → 把回复写入存储 → 返回回复
 *      NOTIFY / FEEDBACK / RESULT_REPORT / SYSTEM_NOTICE → 存储即可
 *   4. 返回统一 MessageResult
 *
 * deliveryMode：
 *   sync  = 本函数内完成所有步骤，返回完整结果（默认）
 *   async = 对 CHAT 类消息也立即返回（TODO Phase E2 Worker 队列接管）
 */

import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { IStore } from '../storage/store.interface'
import { CognitionService } from '../cognition/cognition.service'
import type { SendMessageDto } from './dto/send-message.dto'

export interface MessageResult {
  messageId: string
  conversationId: string
  sessionId: string
  status: 'replied' | 'queued' | 'delivered' | 'accepted'
  reply?: string
  todoItemId?: string
  timestamp: Date
}

@Injectable()
export class MessageService {
  private readonly logger = new Logger(MessageService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognitionService: CognitionService,
  ) {}

  async send(personId: string, dto: SendMessageDto): Promise<MessageResult> {
    const startAt = Date.now()
    // 1. 确认 Person 存在
    const person = await this.store.findPersonBasic(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    const intent = dto.intent ?? 'CHAT'

    // 2. 查找或创建 Conversation
    const sessionId = dto.sessionId ?? randomUUID()
    const conversation = await this.getOrCreateConversation(personId, sessionId)
    this.logger.log(
      `[CHAT] person=${person.name}(${personId}) session=${sessionId} conversation=${conversation.id} intent=${intent}`,
    )

    // 3. 写入用户消息
    const userMsg = await this.store.createMessage({
      conversationId: conversation.id,
      role: 'user',
      content: dto.content,
      intent,
      senderPersonId: dto.senderPersonId ?? null,
      deliveryMode: dto.deliveryMode ?? 'sync',
    })
    this.logger.log(
      `[CHAT] user-message persisted id=${userMsg.id} len=${dto.content.length}`,
    )

    // 4. 统一走 CHAT：由 Person 自主判断是回复 / 创建 Todo / 传话
    this.logger.log(`[LLM] start person=${person.name} provider-driven reply generation`)
    const llmStartAt = Date.now()
    const rawReply = await this.cognitionService.think(personId, conversation.id, dto.content)
    this.logger.log(
      `[LLM] completed in ${Date.now() - llmStartAt}ms preview="${this.preview(rawReply)}"`,
    )
    const { reply, action } = this.extractAction(rawReply)
    this.logger.log(
      `[CHAT] parsed action=${action?.type ?? 'reply'} replyLen=${reply.length}`,
    )

    const assistantMsg = await this.store.createMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content: reply,
      deliveryMode: 'sync',
    })

    let todoItemId: string | undefined
    if (action?.type === 'todo' && action.title) {
      const todoItem = await this.store.createTodo({
        personId,
        title: action.title,
        description: action.description,
        priority: action.priority ?? 50,
        status: 'pending',
        sourceType: 'SELF',
        sourceId: userMsg.id,
        sourcePersonId: dto.senderPersonId ?? null,
        interruptable: true,
        dueAt: null,
      })
      todoItemId = todoItem.id
      this.logger.log(`[CHAT] todo created id=${todoItemId} title="${action.title}"`)
    }

    if (action?.type === 'relay' && action.targetPersonName && action.message) {
      this.logger.log(`[CHAT] relay requested target="${action.targetPersonName}"`)
      await this.relayToPerson(personId, action.targetPersonName, action.message)
    }

    await this.store.touchConversation(conversation.id)

    this.logger.log(
      `[CHAT] done person=${person.name} session=${sessionId} total=${Date.now() - startAt}ms`,
    )

    return {
      messageId: assistantMsg.id,
      conversationId: conversation.id,
      sessionId,
      status: 'replied',
      reply,
      ...(todoItemId && { todoItemId }),
      timestamp: assistantMsg.createdAt,
    }
  }

  private preview(text: string, length = 100): string {
    const singleLine = text.replace(/\s+/g, ' ').trim()
    return singleLine.length > length ? `${singleLine.slice(0, length)}...` : singleLine
  }

  /** 获取会话历史消息 */
  async getHistory(personId: string, sessionId: string) {
    await this.assertPersonExists(personId)
    const conv = await this.store.findConversationWithMessages(personId, sessionId)
    if (!conv) throw new NotFoundException(`No conversation with sessionId "${sessionId}"`)
    return conv
  }

  /** 分页获取会话消息（最新消息在前，offset 从末尾计） */
  async getPagedMessages(personId: string, sessionId: string, offset: number, limit: number) {
    await this.assertPersonExists(personId)
    const conv = await this.store.findConversation(personId, sessionId)
    if (!conv) throw new NotFoundException(`No conversation with sessionId "${sessionId}"`)
    const [items, total] = await Promise.all([
      this.store.findMessages(conv.id, { offset, limit }),
      this.store.countMessages(conv.id),
    ])
    return { items, total, offset, limit, sessionId, conversationId: conv.id }
  }

  /** 列出 Person 的所有会话 */
  async listConversations(personId: string) {
    await this.assertPersonExists(personId)
    return this.store.listConversations(personId)
  }

  /** 列出全部 Person 的最近会话（用于 ConversationsView 侧边栏） */
  async listAllConversations() {
    const persons = await this.store.findPersons()
    const allConvs: Array<{
      conversationId: string; sessionId: string; personId: string; personName: string
      cognitiveType: string; updatedAt: Date; createdAt: Date; messageCount: number
      lastMessage: { content: string; role: string; createdAt: Date } | null
    }> = []

    await Promise.all(persons.map(async (person) => {
      const convs = await this.store.listConversations(person.id)
      for (const conv of convs) {
        const lastMsg = conv.messages[0] ?? null
        const total = await this.store.countMessages(conv.id)
        allConvs.push({
          conversationId: conv.id,
          sessionId: conv.sessionId,
          personId: person.id,
          personName: person.name,
          cognitiveType: person.cognitiveType,
          updatedAt: conv.updatedAt,
          createdAt: conv.createdAt,
          messageCount: total,
          lastMessage: lastMsg ? { content: lastMsg.content, role: lastMsg.role, createdAt: lastMsg.createdAt } : null,
        })
      }
    }))

    return allConvs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }

  // ─── Internal helpers ──────────────────────────────────────────────────────

  private async getOrCreateConversation(personId: string, sessionId: string) {
    const existing = await this.store.findConversation(personId, sessionId)
    if (existing) return existing
    return this.store.createConversation({ personId, sessionId, type: 'direct', status: 'active' })
  }

  private async assertPersonExists(personId: string) {
    const p = await this.store.findPersonBasic(personId)
    if (!p) throw new NotFoundException(`Person ${personId} not found`)
  }

  private extractAction(rawReply: string): {
    reply: string
    action?: {
      type: 'reply' | 'todo' | 'relay'
      title?: string
      description?: string
      priority?: number
      targetPersonName?: string
      message?: string
    }
  } {
    const match = rawReply.match(/<action>([\s\S]*?)<\/action>/i)
    if (!match) return { reply: rawReply.trim() }

    const cleanedReply = rawReply.replace(match[0], '').trim()
    try {
      const parsed = JSON.parse(match[1]) as {
        type?: 'reply' | 'todo' | 'relay'
        title?: string
        description?: string
        priority?: number
        targetPersonName?: string
        message?: string
      }
      if (!parsed.type) return { reply: cleanedReply || rawReply.trim() }
      if (parsed.type === 'reply' || parsed.type === 'todo' || parsed.type === 'relay') {
        return {
          reply: cleanedReply || rawReply.trim(),
          action: {
            type: parsed.type,
            title: parsed.title,
            description: parsed.description,
            priority: parsed.priority,
            targetPersonName: parsed.targetPersonName,
            message: parsed.message,
          },
        }
      }
      return { reply: cleanedReply || rawReply.trim() }
    } catch {
      return { reply: cleanedReply || rawReply.trim() }
    }
  }

  private async relayToPerson(fromPersonId: string, targetPersonName: string, content: string) {
    const persons = await this.store.findPersons()
    const target = persons.find((p) => p.name === targetPersonName)
      ?? persons.find((p) => p.name.includes(targetPersonName) || targetPersonName.includes(p.name))
    if (!target || target.id === fromPersonId) return

    // 使用新的 Chat 系统创建 Person-to-Person 对话（而不是旧的 Conversation 系统）
    // 这样主管只能通过 GET /chats 查看 AI 间对话，不会污染人工会话列表
    let chat = await this.store.findDirectChat(fromPersonId, target.id)
    if (!chat) {
      const created = await this.store.createChat({
        type: 'direct',
        participantIds: [fromPersonId, target.id],
        initialSessionTopic: 'default',
        createdByPersonId: fromPersonId,
      })
      chat = created
    }

    const sessions = await this.store.findChatSessions(chat.id)
    let sessionId: string | null = null
    if (sessions.length > 0) {
      const active = sessions.find(s => s.status === 'active') ?? sessions[sessions.length - 1]
      sessionId = active.id
    } else {
      const newSession = await this.store.createChatSession({
        chatId: chat.id,
        topic: 'default',
        createdByPersonId: fromPersonId,
      })
      sessionId = newSession.id
    }

    await this.store.createChatMessage({
      chatId: chat.id,
      sessionId,
      fromPersonId,
      toPersonId: target.id,
      content,
      intent: 'NOTIFY',
      relayDepth: 0,
    })

    await this.store.touchChat(chat.id)
    this.logger.log(`[RELAY] P2P chat message created from=${fromPersonId} to=${target.id} chat=${chat.id}`)
  }
}
