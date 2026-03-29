/**
 * MessageService — 统一消息入口 + Intent 路由
 *
 * 一条消息进来后的完整流程：
 *
 *   1. 查找或创建 Conversation（会话上下文）
 *   2. 把用户消息写入 DB（role = user）
 *   3. 按 intent 路由：
 *      COMMAND / DELEGATION  → 创建 TodoItem（不调 LLM）→ 返回 todoItemId
 *      CHAT / OPINION_REQUEST → 调 CognitionService → 把回复写入 DB → 返回回复
 *      NOTIFY / FEEDBACK / RESULT_REPORT / SYSTEM_NOTICE → 存储即可
 *   4. 返回统一 MessageResult
 *
 * deliveryMode：
 *   sync  = 本函数内完成所有步骤，返回完整结果（默认）
 *   async = 对 CHAT 类消息也立即返回（TODO Phase E2 Worker 队列接管）
 */

import {
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'crypto'
import { prisma } from '@claw/data-access'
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
  constructor(private readonly cognitionService: CognitionService) {}

  async send(personId: string, dto: SendMessageDto): Promise<MessageResult> {
    // 1. 确认 Person 存在
    const person = await prisma.person.findUnique({
      where: { id: personId },
      select: { id: true, name: true },
    })
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    // 2. 查找或创建 Conversation
    const sessionId = dto.sessionId ?? randomUUID()
    const conversation = await this.getOrCreateConversation(personId, sessionId)

    // 3. 写入用户消息
    const userMsg = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: 'user',
        content: dto.content,
        intent: dto.intent,
        senderPersonId: dto.senderPersonId ?? null,
        deliveryMode: dto.deliveryMode ?? 'sync',
      },
    })

    // 4. Intent 路由
    const mode = dto.deliveryMode ?? 'sync'

    switch (dto.intent) {
      // ── COMMAND / DELEGATION → TodoItem（不需要 LLM）─────────────────────
      case 'COMMAND':
      case 'DELEGATION': {
        const todoItem = await prisma.todoItem.create({
          data: {
            personId,
            title: dto.taskTitle ?? dto.content.slice(0, 100),
            description: dto.taskDescription ?? (dto.taskTitle ? dto.content : undefined),
            priority: dto.priority ?? 50,
            status: 'pending',
            sourceType: dto.intent,          // 'COMMAND' | 'DELEGATION'
            sourceId: userMsg.id,            // 关联来源消息
            sourcePersonId: dto.senderPersonId ?? null,
            interruptable: dto.intent === 'DELEGATION', // DELEGATION 可打断
            dueAt: dto.taskDueAt ? new Date(dto.taskDueAt) : null,
          },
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

      // ── CHAT / OPINION_REQUEST → Cognition（调 LLM）──────────────────────
      case 'CHAT':
      case 'OPINION_REQUEST': {
        if (mode === 'async') {
          // Phase E2: Worker 队列接管；现阶段降级为同步
          // TODO: 投递到队列，返回 jobId
        }

        const reply = await this.cognitionService.think(
          personId,
          conversation.id,
          dto.content,
        )

        // 把 AI 回复写入 DB
        const assistantMsg = await prisma.message.create({
          data: {
            conversationId: conversation.id,
            role: 'assistant',
            content: reply,
            deliveryMode: 'sync',
          },
        })

        // 顺手更新 Conversation 的 updatedAt
        await prisma.conversation.update({
          where: { id: conversation.id },
          data: { updatedAt: new Date() },
        })

        return {
          messageId: assistantMsg.id,
          conversationId: conversation.id,
          sessionId,
          status: 'replied',
          reply,
          timestamp: assistantMsg.createdAt,
        }
      }

      // ── NOTIFY / FEEDBACK / RESULT_REPORT / SYSTEM_NOTICE → 存储即可 ────
      default: {
        return {
          messageId: userMsg.id,
          conversationId: conversation.id,
          sessionId,
          status: 'delivered',
          timestamp: userMsg.createdAt,
        }
      }
    }
  }

  /** 获取会话历史消息 */
  async getHistory(personId: string, sessionId: string) {
    await this.assertPersonExists(personId)

    const conversation = await prisma.conversation.findFirst({
      where: { personId, sessionId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!conversation) throw new NotFoundException(`No conversation with sessionId "${sessionId}"`)

    return conversation
  }

  /** 列出 Person 的所有会话 */
  async listConversations(personId: string) {
    await this.assertPersonExists(personId)

    return prisma.conversation.findMany({
      where: { personId },
      orderBy: { updatedAt: 'desc' },
      include: {
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1, // 只返回最新一条消息（预览）
        },
      },
    })
  }

  // ─── Internal helpers ──────────────────────────────────────────────────────

  private async getOrCreateConversation(personId: string, sessionId: string) {
    const existing = await prisma.conversation.findFirst({
      where: { personId, sessionId, status: 'active' },
    })
    if (existing) return existing

    return prisma.conversation.create({
      data: { personId, sessionId, type: 'direct', status: 'active' },
    })
  }

  private async assertPersonExists(personId: string) {
    const exists = await prisma.person.findUnique({
      where: { id: personId },
      select: { id: true },
    })
    if (!exists) throw new NotFoundException(`Person ${personId} not found`)
  }
}
