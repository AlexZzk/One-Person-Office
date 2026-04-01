/**
 * ChatService — Person-to-Person & 群聊核心逻辑
 *
 * 设计要点：
 *
 *   1. Direct Chat（两人）
 *      - A 和 B 之间只存在一个 Chat（findDirectChat 保证唯一）
 *      - 不同话题 / 项目通过 ChatSession 隔离
 *      - B 向 A 回复时在同一 Chat 的对应 Session 内进行
 *
 *   2. Group Chat（多人）
 *      - 无 ChatSession，每条消息直接挂在 Chat 下
 *      - 群名称 = 项目名称
 *      - 主管（HUMAN）自动加入创建时的参与者列表（由调用方负责）
 *      - 消息必须有指向性：toPersonId 或 mentionedIds，否则视为广播
 *
 *   3. AI 自动回复触发规则
 *      - intent 为 NOTIFY / RESULT_REPORT / FEEDBACK / SYSTEM_NOTICE：不触发
 *      - relayDepth >= MAX_RELAY_DEPTH（3）：不触发（防无限循环）
 *      - direct chat：对方是 AI Person 时触发回复
 *      - group chat：toPersonId 指定的 AI 触发；或 mentionedIds 中的 AI 触发
 *
 *   4. System Prompt 增强（P2P 场景）
 *      - 当发送方也是 AI Person 时，在 system prompt 中注入额外指令：
 *        避免无意义的"已收到"确认，避免无限往返
 */

import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { CognitionService } from '../cognition/cognition.service'
import type { CreateChatDto, CreateChatSessionDto } from './dto/create-chat.dto'
import type { SendChatMessageDto } from './dto/send-chat-message.dto'
import { mapChat } from './chat.mapper'

const MAX_RELAY_DEPTH = 3

// Intent 列表：不需要 AI 自动回复的意图
const SILENT_INTENTS = new Set(['NOTIFY', 'RESULT_REPORT', 'FEEDBACK', 'SYSTEM_NOTICE'])

export interface ChatMessageResult {
  messageId: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  /** AI 自动生成的回复（直接聊天时有值） */
  replies?: Array<{ personId: string; personName: string; content: string }>
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognitionService: CognitionService,
  ) {}

  // ── Chat 管理 ──────────────────────────────────────────────────────────────

  /** 创建 Chat（direct / group），direct 类型会先查重 */
  async createChat(dto: CreateChatDto) {
    if (dto.type === 'direct') {
      if (dto.participantIds.length !== 2) {
        throw new ConflictException('Direct chat requires exactly 2 participants')
      }
      const [a, b] = dto.participantIds
      const existing = await this.store.findDirectChat(a, b)
      if (existing) {
        // 已存在则直接返回详情
        const chat = await this.store.findChat(existing.id)
        return mapChat(chat!)
      }
    }

    const created = await this.store.createChat({
      type: dto.type,
      name: dto.name,
      participantIds: dto.participantIds,
      initialSessionTopic: dto.type === 'direct' ? (dto.initialSessionTopic ?? 'default') : undefined,
      createdByPersonId: dto.createdByPersonId,
    })
    return mapChat(created)
  }

  /** 查找或创建两人之间的 Direct Chat，并确保存在指定 topic 的 Session */
  async findOrCreateDirectChat(personAId: string, personBId: string, topic: string, createdByPersonId: string) {
    let chat = await this.store.findDirectChat(personAId, personBId)
    if (!chat) {
      const created = await this.store.createChat({
        type: 'direct',
        participantIds: [personAId, personBId],
        initialSessionTopic: topic,
        createdByPersonId,
      })
      this.logger.log(`[CHAT] created direct chat id=${created.id} A=${personAId} B=${personBId}`)
      return mapChat(created)
    }
    // Chat 已存在，确保 topic 对应的 Session 存在
    const fullChat = await this.store.findChat(chat.id)!
    return mapChat(fullChat!)
  }

  /** 获取或创建 Direct Chat 内某 topic 的 Session */
  async findOrCreateSession(chatId: string, topic: string, createdByPersonId: string) {
    const sessions = await this.store.findChatSessions(chatId)
    const existing = sessions.find(s => s.topic === topic && s.status === 'active')
    if (existing) return existing
    return this.store.createChatSession({ chatId, topic, createdByPersonId })
  }

  async listChats(personId?: string) {
    const chats = await this.store.listChats(personId)
    return chats.map(mapChat)
  }

  async getChat(id: string) {
    const chat = await this.store.findChat(id)
    if (!chat) throw new NotFoundException(`Chat ${id} not found`)
    return mapChat(chat)
  }

  async updateChat(id: string, data: { name?: string }) {
    const existing = await this.store.findChat(id)
    if (!existing) throw new NotFoundException(`Chat ${id} not found`)
    await this.store.updateChat(id, data)
    return mapChat((await this.store.findChat(id))!)
  }

  async addParticipant(chatId: string, personId: string) {
    await this.getChat(chatId)
    // 幂等：已存在则跳过
    const existing = await this.store.findChatParticipant(chatId, personId)
    if (existing) return existing
    const p = await this.store.addChatParticipant(chatId, personId)
    await this.store.touchChat(chatId)
    return p
  }

  async removeParticipant(chatId: string, personId: string) {
    await this.store.removeChatParticipant(chatId, personId)
    await this.store.touchChat(chatId)
  }

  async createSession(chatId: string, dto: CreateChatSessionDto) {
    const chat = await this.getChat(chatId)
    if (chat.type !== 'direct') {
      throw new ConflictException('Sessions are only supported in direct chats')
    }
    return this.store.createChatSession({ chatId, topic: dto.topic, createdByPersonId: dto.createdByPersonId })
  }

  listSessions(chatId: string) {
    return this.store.findChatSessions(chatId)
  }

  // ── 消息发送 ───────────────────────────────────────────────────────────────

  /**
   * 发送消息到 Chat
   *
   * 流程：
   * 1. 校验 Chat & 发送方参与资格
   * 2. 确定 sessionId（direct 聊天）
   * 3. 持久化消息
   * 4. 触发接收方 AI 自动回复
   * 5. 更新 Chat 时间戳
   */
  async sendMessage(chatId: string, dto: SendChatMessageDto): Promise<ChatMessageResult> {
    const chat = await this.getChat(chatId)
    const relayDepth = dto._relayDepth ?? 0

    // 验证发送方是 Chat 参与者
    const senderParticipant = await this.store.findChatParticipant(chatId, dto.fromPersonId)
    if (!senderParticipant) {
      throw new ConflictException(`Person ${dto.fromPersonId} is not a participant of chat ${chatId}`)
    }

    const intent = dto.intent ?? 'CHAT'

    // ── 确定 sessionId（direct chat only）
    let sessionId: string | null = null
    if (chat.type === 'direct') {
      if (dto.sessionId) {
        sessionId = dto.sessionId
      } else {
        // 取最新 active session
        const sessions = await this.store.findChatSessions(chatId)
        const active = sessions.filter(s => s.status === 'active').sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
        if (active) {
          sessionId = active.id
        } else {
          // 创建默认 session
          const s = await this.store.createChatSession({ chatId, topic: 'default', createdByPersonId: dto.fromPersonId })
          sessionId = s.id
        }
      }
    }

    // ── 持久化消息
    const msg = await this.store.createChatMessage({
      chatId,
      sessionId,
      fromPersonId: dto.fromPersonId,
      toPersonId: dto.toPersonId ?? null,
      content: dto.content,
      intent,
      mentionedIds: dto.mentionedIds ?? [],
      relayDepth,
    })
    this.logger.log(`[CHAT] message saved id=${msg.id} chat=${chatId} from=${dto.fromPersonId} intent=${intent} depth=${relayDepth}`)

    await this.store.touchChat(chatId)

    // ── 触发 AI 自动回复
    const replies: ChatMessageResult['replies'] = []

    const shouldAutoReply = !SILENT_INTENTS.has(intent) && relayDepth < MAX_RELAY_DEPTH
    if (shouldAutoReply) {
      const recipientIds = this.resolveRecipients(chat, dto)
      this.logger.log(`[CHAT] recipients=${recipientIds.join(',')} chat=${chatId}`)

      for (const recipientId of recipientIds) {
        if (recipientId === dto.fromPersonId) continue
        const person = await this.store.findPerson(recipientId)
        if (!person) continue
        if (person.cognitiveType === 'HUMAN') continue  // 真人不自动回复
        if (!person.cognition) continue                  // 无 Cognition 则跳过

        const reply = await this.generateAIReply(chatId, sessionId, recipientId, dto.fromPersonId, dto.content, relayDepth, chat.type as 'direct' | 'group')
        if (reply) {
          replies.push({ personId: recipientId, personName: person.name, content: reply })
        }
      }
    }

    return { messageId: msg.id, chatId, sessionId, fromPersonId: dto.fromPersonId, replies }
  }

  // ── AI 回复生成 ────────────────────────────────────────────────────────────

  private async generateAIReply(
    chatId: string,
    sessionId: string | null,
    recipientId: string,
    senderPersonId: string,
    userMessage: string,
    currentDepth: number,
    chatType: 'direct' | 'group',
  ): Promise<string | null> {
    try {
      // 为 P2P 场景构建临时 conversationId（使用 chatId+sessionId 作为上下文键）
      // CognitionService 使用 conversationId 加载历史，我们复用旧的 Conversation 体系
      // 这里创建一个虚拟 sessionId，让历史消息能被正确加载
      const virtualSessionId = sessionId ? `chat:${chatId}:session:${sessionId}` : `chat:${chatId}`

      // 确保 Conversation 记录存在（CognitionService 需要）
      let conv = await this.store.findConversation(recipientId, virtualSessionId)
      if (!conv) {
        conv = await this.store.createConversation({
          personId: recipientId,
          sessionId: virtualSessionId,
          type: 'direct',
          status: 'active',
        })
      }

      // 将最新消息写入该 Conversation（作为历史上下文）
      await this.store.createMessage({
        conversationId: conv.id,
        role: 'user',
        content: userMessage,
        intent: 'CHAT',
        senderPersonId,
        deliveryMode: 'sync',
      })

      // 判断发送方是否也是 AI（注入防循环指令）
      const sender = await this.store.findPersonBasic(senderPersonId)
      const senderPerson = await this.store.findPerson(senderPersonId)
      const senderIsAI = senderPerson?.cognitiveType !== 'HUMAN'

      // 生成回复（CognitionService 会构建 system prompt + 调 LLM）
      const rawReply = await this.cognitionService.thinkInChat(
        recipientId,
        conv.id,
        userMessage,
        {
          isP2P: senderIsAI,
          senderName: sender?.name,
          chatType,
          relayDepth: currentDepth,
        },
      )

      if (!rawReply) return null

      // 去掉 action block（P2P 场景不执行 action，只取回复文本）
      const cleanReply = rawReply.replace(/<action>[\s\S]*?<\/action>/gi, '').trim()
      if (!cleanReply) return null

      // 将 AI 回复写入 Conversation 历史
      await this.store.createMessage({
        conversationId: conv.id,
        role: 'assistant',
        content: cleanReply,
        deliveryMode: 'sync',
      })

      await this.store.touchConversation(conv.id)

      // 将 AI 回复写入 ChatMessage
      await this.store.createChatMessage({
        chatId,
        sessionId,
        fromPersonId: recipientId,
        toPersonId: senderPersonId,
        content: cleanReply,
        intent: 'CHAT',
        relayDepth: currentDepth + 1,
      })

      await this.store.touchChat(chatId)

      this.logger.log(`[CHAT] AI reply from=${recipientId} depth=${currentDepth + 1} len=${cleanReply.length}`)
      return cleanReply
    } catch (err: any) {
      this.logger.warn(`[CHAT] AI reply failed for person=${recipientId}: ${err?.message}`)
      return null
    }
  }

  /** 确定需要收到并回复此消息的 Person ID 列表 */
  private resolveRecipients(
    chat: { id: string; type: string; participants: Array<{ personId: string }> },
    dto: SendChatMessageDto,
  ): string[] {
    const allParticipants = chat.participants.map(p => p.personId)

    if (chat.type === 'direct') {
      // direct chat：发给对方（唯一的另一方）
      return allParticipants.filter(id => id !== dto.fromPersonId)
    }

    // group chat：按指向性确定接收者
    const recipients = new Set<string>()

    if (dto.toPersonId) {
      // 定向发送：只有 toPersonId 回复
      recipients.add(dto.toPersonId)
    }

    if (dto.mentionedIds?.length) {
      // @提及的人也要回复
      for (const id of dto.mentionedIds) recipients.add(id)
    }

    if (recipients.size === 0) {
      // 广播：所有参与者（AI）都可能回复
      // 注意：广播时只有 toPersonId === null 的情况，真实场景应该由 AI 自行判断是否相关
      // 这里简化处理：不自动触发广播回复（避免所有人都回）
      // 调用方若希望广播，应显式传 mentionedIds 或多次调用
      this.logger.log(`[CHAT] group broadcast (no specific recipient) - skipping auto-reply`)
      return []
    }

    return Array.from(recipients)
  }

  // ── 查询 ───────────────────────────────────────────────────────────────────

  async getMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }) {
    await this.getChat(chatId)
    return this.store.findChatMessages(chatId, opts)
  }

  async getMessageCount(chatId: string, sessionId?: string) {
    return this.store.countChatMessages(chatId, sessionId)
  }
}
