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

import { Inject, Injectable, NotFoundException } from '@nestjs/common'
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
  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognitionService: CognitionService,
  ) {}

  async send(personId: string, dto: SendMessageDto): Promise<MessageResult> {
    // 1. 确认 Person 存在
    const person = await this.store.findPersonBasic(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    // 2. 查找或创建 Conversation
    const sessionId = dto.sessionId ?? randomUUID()
    const conversation = await this.getOrCreateConversation(personId, sessionId)

    // 3. 写入用户消息
    const userMsg = await this.store.createMessage({
      conversationId: conversation.id,
      role: 'user',
      content: dto.content,
      intent: dto.intent,
      senderPersonId: dto.senderPersonId ?? null,
      deliveryMode: dto.deliveryMode ?? 'sync',
    })

    // 4. Intent 路由
    switch (dto.intent) {
      // ── COMMAND / DELEGATION → TodoItem（不需要 LLM）────────────────────
      case 'COMMAND':
      case 'DELEGATION': {
        const todoItem = await this.store.createTodo({
          personId,
          title: dto.taskTitle ?? dto.content.slice(0, 100),
          description: dto.taskDescription ?? (dto.taskTitle ? dto.content : undefined),
          priority: dto.priority ?? 50,
          status: 'pending',
          sourceType: dto.intent,
          sourceId: userMsg.id,
          sourcePersonId: dto.senderPersonId ?? null,
          interruptable: dto.intent === 'DELEGATION',
          dueAt: dto.taskDueAt ? new Date(dto.taskDueAt) : null,
        })

        return {
          messageId: userMsg.id,
          conversationId: conversation.id,
          sessionId,
          status: 'accepted',
          todoItemId: todoItem.id,
          timestamp: userMsg.createdAt,
        }
      }

      // ── CHAT / OPINION_REQUEST → Cognition（调 LLM）─────────────────────
      case 'CHAT':
      case 'OPINION_REQUEST': {
        const reply = await this.cognitionService.think(personId, conversation.id, dto.content)

        const assistantMsg = await this.store.createMessage({
          conversationId: conversation.id,
          role: 'assistant',
          content: reply,
          deliveryMode: 'sync',
        })

        await this.store.touchConversation(conversation.id)

        return {
          messageId: assistantMsg.id,
          conversationId: conversation.id,
          sessionId,
          status: 'replied',
          reply,
          timestamp: assistantMsg.createdAt,
        }
      }

      // ── NOTIFY / FEEDBACK / RESULT_REPORT / SYSTEM_NOTICE → 存储即可 ──
      default:
        return {
          messageId: userMsg.id,
          conversationId: conversation.id,
          sessionId,
          status: 'delivered',
          timestamp: userMsg.createdAt,
        }
    }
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
}
