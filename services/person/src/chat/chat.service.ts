/**
 * ChatService — 统一消息通信核心
 *
 * 所有通信均通过 Chat 系统（Person-to-Person / 群聊 / Human↔AI）
 *
 * 设计要点：
 *
 *   1. Direct Chat（两人）
 *      - A 和 B 之间只存在一个 Chat（findDirectChat 保证唯一）
 *      - 不同话题 / 项目通过 ChatSession 隔离
 *      - 任何类型的人（AI / HUMAN / ROBOT）均可作为发送方或接收方
 *
 *   2. Group Chat（多人）
 *      - 无 ChatSession，每条消息直接挂在 Chat 下
 *      - 群名称 = 项目名称
 *      - 消息定向：toPersonId 或 mentionedIds，否则为广播
 *
 *   3. AI 自动回复触发规则
 *      - intent 为 NOTIFY / RESULT_REPORT / FEEDBACK / SYSTEM_NOTICE：不触发
 *      - relayDepth >= MAX_RELAY_DEPTH（3）：不触发（防无限循环）
 *      - direct chat：对方是 AI Person 时触发回复
 *      - group chat：toPersonId 指定的 AI 触发；或 mentionedIds 中的 AI 触发
 *
 *   4. Action 处理（AI 回复中的指令块）
 *      - todo  → 为该 AI Person 创建 TodoItem
 *      - relay → 通过 Chat 系统转发给目标 Person
 *      - relay 也受 relayDepth 限制，避免无限转发
 *
 *   5. P2P 上下文注入
 *      - 当发送方也是 AI Person 时，注入额外指令：避免无意义确认、防止往返循环
 */

import { ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { CognitionService } from '../cognition/cognition.service'
import { MemoryService } from '../memory/memory.service'
import { ReflectionService } from '../reflection/reflection.service'
import { ToolService } from '../tool/tool.service'
import type { CreateChatDto, CreateChatSessionDto, PromoteToGroupDto } from './dto/create-chat.dto'
import type { SendChatMessageDto } from './dto/send-chat-message.dto'
import { mapChat } from './chat.mapper'

// 安全上限：防止极端情况下的无限循环（正常对话由 AI 自主通过 done action 结束）
const MAX_RELAY_DEPTH = 20

// Intent 列表：不需要 AI 自动回复的意图
const SILENT_INTENTS = new Set(['NOTIFY', 'RESULT_REPORT', 'FEEDBACK', 'SYSTEM_NOTICE'])
const ACK_ONLY_RE = /^(?:收到(?:了)?|明白(?:了)?|好的?|ok|okay|了解|嗯|嗯嗯|已知悉|继续推进|保持沟通|有问题随时沟通)[。！!，,\s]*$/i

// 触发 LLM 自动命名的消息条数阈值: 仅在写入第 N 条消息后跑一次
const AUTO_NAME_AFTER_MESSAGES = 3
const DEFAULT_TOPIC_VALUES = new Set(['default', '默认', '', 'unnamed'])

export interface ChatMessageResult {
  messageId: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  /** AI 自动生成的回复 */
  replies?: Array<{ personId: string; personName: string; content: string }>
}

type RelayResult =
  | { ok: true }
  | { ok: false; reason: 'target_not_found' | 'target_is_self' | 'cross_company' }

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognitionService: CognitionService,
    private readonly memoryService: MemoryService,
    private readonly reflectionService: ReflectionService,
    private readonly toolService: ToolService,
  ) {}

  // ── Chat 管理 ──────────────────────────────────────────────────────────────

  /** 创建 Chat（direct / group），direct 类型会先查重，并检查通信权限。
   *
   * 关键策略：
   *   - AI↔AI 的 direct chat：自动升级为带「管理员旁听」的 group chat。
   *     管理人员 = 共同所在公司的 HUMAN 成员 + role 含 admin/owner/manager/HR 的成员。
   *     找不到管理员时（自由职业者 / 跨公司）仍保留 direct，避免强制建空群。
   *   - Human↔AI / Human↔Human 的 direct：维持原 direct 语义。
   */
  async createChat(dto: CreateChatDto) {
    if (dto.type === 'direct') {
      if (dto.participantIds.length !== 2) {
        throw new ConflictException('Direct chat requires exactly 2 participants')
      }
      const [a, b] = dto.participantIds
      const allowed = await this.canCommunicate(a, b)
      if (!allowed) {
        throw new ForbiddenException(`Persons ${a} and ${b} are not in the same company and cannot communicate`)
      }
      const existing = await this.store.findDirectChat(a, b)
      if (existing) {
        const chat = await this.store.findChat(existing.id)
        return mapChat(chat!)
      }

      // AI↔AI ⇒ 尝试升级为带管理员旁听的群聊
      const supervisors = await this.resolveSupervisorsForAIPair(a, b)
      if (supervisors.length > 0) {
        const [aPerson, bPerson] = await Promise.all([
          this.store.findPersonBasic(a),
          this.store.findPersonBasic(b),
        ])
        const memberIds = Array.from(new Set([a, b, ...supervisors]))
        const initialName = dto.name ?? `${aPerson?.name ?? '?'} × ${bPerson?.name ?? '?'} (AI 协作)`
        const created = await this.store.createChat({
          type: 'group',
          name: initialName,
          participantIds: memberIds,
          createdByPersonId: dto.createdByPersonId,
          companyId: dto.companyId,
          projectId: dto.projectId,
        })
        this.logger.log(
          `[CHAT] AI↔AI auto-promoted to supervised group id=${created.id} members=${memberIds.length} supervisors=${supervisors.length}`,
        )
        return mapChat(created)
      }
    }

    const created = await this.store.createChat({
      type: dto.type,
      name: dto.name,
      participantIds: dto.participantIds,
      initialSessionTopic: dto.type === 'direct' ? (dto.initialSessionTopic ?? 'default') : undefined,
      createdByPersonId: dto.createdByPersonId,
      companyId: dto.companyId,
      // M0.1: 协作模型——group chat = 一个需求,挂 project;direct chat 可空
      projectId: dto.projectId,
      initialSessionProjectId: dto.initialSessionProjectId ?? dto.projectId,
    })
    return mapChat(created)
  }

  /** AI↔AI 监管: 找出两人共同公司中的管理人员(HUMAN 或角色含 admin/owner/manager/hr/ceo). */
  /**
   * Bug-fix: 如果 sender 是 HUMAN 且与群里任意成员同公司, 自动把他加入群作为 admin/member.
   * 用于"老板/PM 想随时在任何群里介入"的场景, 避免前端 supervisor 切换跟群成员脱钩报 409.
   *
   * AI sender 不在群里 → 仍然拒绝 (AI 自动跳群会造成混乱).
   * HUMAN sender 跟群所有成员都不同公司 → 仍然拒绝 (跨公司没权限).
   */
  private async tryAutoJoinSupervisor(
    chat: { id: string; participants: Array<{ personId: string }> },
    senderPersonId: string,
  ): Promise<{ id: string; chatId: string; personId: string; role: string; joinedAt: Date } | null> {
    const sender = await this.store.findPerson(senderPersonId).catch(() => null)
    if (!sender || sender.cognitiveType !== 'HUMAN') return null

    // 验证 sender 跟群里至少一个成员同公司 (通信权限)
    const senderMemberships = await this.store.findPersonCompanies(senderPersonId).catch(() => [])
    if (senderMemberships.length === 0) return null
    const senderCompanyIds = new Set(senderMemberships.map(m => m.companyId))

    for (const p of chat.participants) {
      const peerMemberships = await this.store.findPersonCompanies(p.personId).catch(() => [])
      if (peerMemberships.some(m => senderCompanyIds.has(m.companyId))) {
        // 找到同公司证据, 自动加入
        const joined = await this.store.addChatParticipant(chat.id, senderPersonId, 'admin').catch(err => {
          this.logger.warn(`[CHAT] auto-join addParticipant failed: ${err?.message}`)
          return null
        })
        return joined as any
      }
    }
    return null
  }

  private async resolveSupervisorsForAIPair(aId: string, bId: string): Promise<string[]> {
    const [aPerson, bPerson] = await Promise.all([
      this.store.findPerson(aId),
      this.store.findPerson(bId),
    ])
    if (!aPerson || !bPerson) return []
    // 至少一方是 HUMAN 时不需要再加旁听员
    if (aPerson.cognitiveType === 'HUMAN' || bPerson.cognitiveType === 'HUMAN') return []

    const [aMemberships, bMemberships] = await Promise.all([
      this.store.findPersonCompanies(aId),
      this.store.findPersonCompanies(bId),
    ])
    const aCompanyIds = new Set(aMemberships.map(m => m.companyId))
    const sharedCompanyIds = bMemberships.map(m => m.companyId).filter(id => aCompanyIds.has(id))
    if (sharedCompanyIds.length === 0) return []

    const adminRoleRe = /^(admin|owner|manager|hr|ceo|cto|cpo|coo|founder)$/i
    const supervisorIds = new Set<string>()
    for (const cid of sharedCompanyIds) {
      const company = await this.store.findCompany(cid).catch(() => null)
      if (!company) continue
      for (const m of company.members) {
        if (!m.person) continue
        if (m.person.id === aId || m.person.id === bId) continue
        const isHuman = m.person.cognitiveType === 'HUMAN'
        const isAdminRole = adminRoleRe.test(m.role ?? '')
        if (isHuman || isAdminRole) supervisorIds.add(m.person.id)
      }
    }
    return Array.from(supervisorIds)
  }

  /** 查找或创建两人之间的 Direct Chat，并确保存在指定 topic 的 Session */
  async findOrCreateDirectChat(personAId: string, personBId: string, topic: string, createdByPersonId: string) {
    const allowed = await this.canCommunicate(personAId, personBId)
    if (!allowed) {
      throw new ForbiddenException(`Persons ${personAId} and ${personBId} are not in the same company and cannot communicate`)
    }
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
    const fullChat = await this.store.findChat(chat.id)!
    return mapChat(fullChat!)
  }

  /** 获取或创建 Direct Chat 内某 topic 的 Session */
  async findOrCreateSession(chatId: string, topic: string, createdByPersonId: string, projectId?: string | null) {
    const sessions = await this.store.findChatSessions(chatId)
    const existing = sessions.find(s => s.topic === topic && s.status === 'active')
    if (existing) return existing
    return this.store.createChatSession({ chatId, topic, createdByPersonId, projectId })
  }

  async listChats(personId?: string, readerPersonId?: string) {
    const chats = await this.store.listChats(personId)
    // readerPersonId: fallback to personId (fetchByPerson 场景)
    const reader = readerPersonId ?? personId
    if (!reader) return chats.map(mapChat)

    return Promise.all(chats.map(async (chat) => {
      const participant = (chat.participants as any[]).find((p: any) => p.personId === reader)
      if (!participant) return mapChat(chat, 0)
      const since = participant.lastReadAt ? new Date(participant.lastReadAt) : new Date(0)
      const unreadCount = await this.store.countUnreadMessages(chat.id, since, reader)
      return mapChat(chat, unreadCount)
    }))
  }

  async markAsRead(chatId: string, personId: string): Promise<void> {
    await this.store.markChatAsRead(chatId, personId)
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

  /**
   * 把一个 direct chat 升级为 group chat: 加新成员、改类型、关闭历史 session、
   * 用 LLM 总结历史背景做欢迎语让新人接得上前情。
   *
   * 已是 group 的 chat 走"纯加人"路径,同样发欢迎语介绍上下文。
   */
  async promoteToGroup(chatId: string, dto: PromoteToGroupDto) {
    const chat = await this.store.findChat(chatId)
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found`)

    const operator = await this.store.findChatParticipant(chatId, dto.byPersonId)
    if (!operator) {
      throw new ForbiddenException(`Person ${dto.byPersonId} is not a participant of chat ${chatId}`)
    }

    const existingIds = new Set(chat.participants.map(p => p.personId))
    const newcomerIds = dto.addParticipantIds.filter(id => !existingIds.has(id))
    if (newcomerIds.length === 0 && chat.type === 'group') {
      // No-op: 已经全在群里
      return mapChat(chat)
    }

    // 跨公司权限: 每个新成员都必须能与现有任一参与者通信
    for (const newId of newcomerIds) {
      const anyOk = await Promise.all(
        Array.from(existingIds).map(id => this.canCommunicate(id, newId)),
      )
      if (!anyOk.some(Boolean)) {
        throw new ForbiddenException(`Person ${newId} cannot be added: no shared company with existing members`)
      }
    }

    const wasDirect = chat.type === 'direct'

    // 1. direct → group: 改类型 + 关闭还活跃的 session (群聊不用 session)
    if (wasDirect) {
      await this.store.updateChat(chatId, { type: 'group' })
      const sessions = await this.store.findChatSessions(chatId)
      for (const s of sessions) {
        if (s.status === 'active') {
          await this.store.closeChatSession(s.id).catch(() => {})
        }
      }
    }

    // 2. 加人
    for (const id of newcomerIds) {
      await this.store.addChatParticipant(chatId, id).catch(err => {
        this.logger.warn(`[CHAT] addChatParticipant failed chatId=${chatId} person=${id}: ${err?.message}`)
      })
    }

    // 3. 群名: 显式给 / 用现成 / 异步用 LLM 起一个
    if (dto.name) {
      await this.store.updateChat(chatId, { name: dto.name })
    }

    // 4. 用 LLM 总结历史 + 用一条 NOTIFY 消息向新成员介绍背景
    //    挑一个会说话的 AI 来生成摘要(它的 cognition 用作 LLM 凭据);
    //    没有 AI 时只发一条简短系统通知,不调 LLM。
    const reportingPersonId = await this.pickAISummarizer(chatId, dto.byPersonId)
    const newcomerNames = await Promise.all(
      newcomerIds.map(id => this.store.findPersonBasic(id).then(p => p?.name).catch(() => null)),
    )
    const mentionStr = newcomerNames.filter(Boolean).map(n => `@${n}`).join(' ')

    let intro = ''
    if (reportingPersonId) {
      try {
        const summary = await this.cognitionService.summarizeChatForNewcomers(reportingPersonId, chatId)
        intro = summary
      } catch (err: any) {
        this.logger.warn(`[CHAT] promoteToGroup summary failed chatId=${chatId}: ${err?.message}`)
      }
    }
    if (!intro) {
      intro = wasDirect
        ? '本群由原 1v1 私聊升级而来, 之前的全部历史消息已保留, 请向上滚动查看。'
        : '已有新成员加入, 历史消息保留可见, 请向上滚动了解上下文。'
    }

    const welcomeLines = [
      wasDirect ? '✨ 私聊已升级为群聊。' : '✨ 已加入新成员。',
      newcomerNames.length > 0 ? `欢迎: ${mentionStr}` : '',
      '',
      '【前情提要】',
      intro,
    ].filter(Boolean)

    await this.store.createChatMessage({
      chatId,
      sessionId: null,
      fromPersonId: dto.byPersonId,
      toPersonId: null,
      content: welcomeLines.join('\n'),
      intent: 'SYSTEM_NOTICE',
      mentionedIds: newcomerIds,
      relayDepth: 0,
    })
    await this.store.touchChat(chatId)

    // 5. 没有显式群名时, 后台异步用 LLM 起一个主题名
    if (!dto.name && reportingPersonId) {
      this.maybeRenameGroupChat(chatId, reportingPersonId).catch(err => {
        this.logger.warn(`[CHAT] maybeRenameGroupChat failed chatId=${chatId}: ${err?.message}`)
      })
    }

    const refreshed = await this.store.findChat(chatId)
    return mapChat(refreshed!)
  }

  /** 从 chat 参与者里挑一个能调用 LLM 的 AI(cognition!=null), 用于生成主题/摘要. */
  private async pickAISummarizer(chatId: string, preferPersonId?: string): Promise<string | null> {
    const chat = await this.store.findChat(chatId)
    if (!chat) return null
    const candidates = chat.participants.map(p => p.personId)
    const ordered = preferPersonId
      ? [preferPersonId, ...candidates.filter(id => id !== preferPersonId)]
      : candidates
    for (const id of ordered) {
      const person = await this.store.findPerson(id).catch(() => null)
      if (!person) continue
      if (person.cognitiveType === 'HUMAN') continue
      if (!person.cognition) continue
      if (person.cognition.mode !== 'LLM') continue
      return id
    }
    return null
  }

  /**
   * 写入消息后判断是否应触发主题自动命名(后台执行, fire-and-forget).
   *
   *   - direct chat session.topic 还是 default → 用 LLM 总结起名
   *   - group chat name 为空 / 像 fallback 默认值 → 用 LLM 起名
   *   - _coord: 前缀的协作群 / 已有有意义名字 → 跳过
   */
  private scheduleAutoNaming(chatId: string, sessionId: string | null): void {
    void (async () => {
      try {
        const chat = await this.store.findChat(chatId)
        if (!chat) return
        const messageCount = await this.store.countChatMessages(chatId, sessionId ?? undefined).catch(() => 0)
        if (messageCount < AUTO_NAME_AFTER_MESSAGES) return

        const reporter = await this.pickAISummarizer(chatId)
        if (!reporter) return

        if (chat.type === 'direct' && sessionId) {
          const sessions = await this.store.findChatSessions(chatId)
          const session = sessions.find(s => s.id === sessionId)
          if (!session) return
          if (!DEFAULT_TOPIC_VALUES.has((session.topic ?? '').trim().toLowerCase())) return
          const topic = await this.cognitionService.summarizeForTopic(reporter, chatId, sessionId)
          if (topic) {
            await this.store.updateChatSession(sessionId, { topic })
            this.logger.log(`[CHAT] session topic auto-named id=${sessionId} → "${topic}"`)
          }
        } else if (chat.type === 'group') {
          await this.maybeRenameGroupChat(chatId, reporter)
        }
      } catch (err: any) {
        this.logger.warn(`[CHAT] auto-naming failed chatId=${chatId}: ${err?.message}`)
      }
    })()
  }

  /** 群聊名: 仅在(无名 / 默认占位 / 升级遗留)时用 LLM 起新名; `_coord:` 协作群保留原名. */
  private async maybeRenameGroupChat(chatId: string, reportingPersonId: string): Promise<void> {
    const chat = await this.store.findChat(chatId)
    if (!chat) return
    const name = (chat.name ?? '').trim()
    if (name.startsWith('_coord:')) return  // 协作群名有自己的语义,不动
    const looksDefault =
      !name ||
      DEFAULT_TOPIC_VALUES.has(name.toLowerCase()) ||
      /AI 协作\)$/.test(name) ||
      /×/.test(name)
    if (!looksDefault) return

    const topic = await this.cognitionService.summarizeForTopic(reportingPersonId, chatId, null)
    if (topic) {
      await this.store.updateChat(chatId, { name: topic })
      this.logger.log(`[CHAT] group name auto-set id=${chatId} → "${topic}"`)
    }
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

  /**
   * 关闭 Session（用户主动操作，标志项目完成）
   *
   * 关闭后触发情节记忆写入：
   *   对 Chat 内所有 memoryEnabled=true 的 AI Person 生成并存储本次 Session 摘要
   */
  /**
   * M3.3: 归档整条 Chat (需求/群聊级别)。
   *
   * 1. 关闭所有还在 active 的 session — 每条触发其自身的 session-level 反思 (已有路径)
   * 2. 对每位 AI 参与者 (reflectionEnabled) 触发一次 chat-level 跨 session 反思,
   *    把整个 chat 的对话作为材料 → reflectionRecords + EpisodicMemory(若 memoryEnabled)
   *
   * 失败容忍:反思在 background promise 里跑,不影响 archive 主流程。
   */
  async archiveChat(chatId: string): Promise<void> {
    const chat = await this.store.findChat(chatId)
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found`)

    // M3.4: 归档前盘点未完成 todo,在 chat 里发一条系统消息提示
    await this.flagUnfinishedTodosBeforeArchive(chat).catch(err => {
      this.logger.warn(`[Archive] flagUnfinishedTodos failed chat=${chatId}: ${err?.message}`)
    })

    // 关闭所有 active session (会各自触发 session reflection)
    const sessions = await this.store.findChatSessions(chatId)
    for (const s of sessions) {
      if (s.status !== 'closed') {
        try {
          await this.closeSession(chatId, s.id)
        } catch (err: any) {
          this.logger.warn(`[Archive] failed to close session ${s.id}: ${err?.message}`)
        }
      }
    }

    // 跨 session 的需求级反思
    const participantIds = chat.participants.map(p => p.personId)
    for (const personId of participantIds) {
      const person = await this.store.findPerson(personId)
      if (!person || person.cognitiveType === 'HUMAN') continue
      if (!person.reflectionEnabled) continue
      this.reflectionService.reflect(personId, 'chat', chatId, chatId).catch(err => {
        this.logger.warn(`[Archive] chat-level reflect failed person=${personId}: ${err?.message}`)
      })
    }
    this.logger.log(`[CHAT] archived id=${chatId} participants=${participantIds.length}`)
  }

  async closeSession(chatId: string, sessionId: string): Promise<void> {
    const chat = await this.store.findChat(chatId)
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found`)

    const sessions = await this.store.findChatSessions(chatId)
    const session = sessions.find(s => s.id === sessionId)
    if (!session) throw new NotFoundException(`Session ${sessionId} not found in chat ${chatId}`)
    if (session.status === 'closed') return  // Already closed, idempotent

    // Mark session as closed
    await this.store.closeChatSession(sessionId)
    this.logger.log(`[CHAT] session closed id=${sessionId} chat=${chatId}`)

    // 对每个 AI 参与者触发反思和/或记忆写入（异步，不阻塞响应）
    const participantIds = chat.participants.map(p => p.personId)
    for (const personId of participantIds) {
      const person = await this.store.findPerson(personId)
      if (!person) continue
      if (person.cognitiveType === 'HUMAN') continue

      if (person.reflectionEnabled) {
        // E3：反思 → 技能成长 + insights 写入记忆（如 memoryEnabled）
        this.reflectionService.reflect(personId, 'session', sessionId, chatId).catch(err => {
          this.logger.warn(`[Reflection] background reflect failed person=${personId}: ${err?.message}`)
        })
      } else if (person.memoryEnabled) {
        // E2 降级：无反思则直接写原始摘要（仅当 memoryEnabled）
        this.memoryService.summarizeAndStore(personId, chatId, sessionId).catch(err => {
          this.logger.warn(`[Memory] background summarize failed person=${personId}: ${err?.message}`)
        })
      }
    }
  }

  // ── 消息发送 ───────────────────────────────────────────────────────────────

  /**
   * 发送消息到 Chat（统一入口）
   *
   * 流程：
   * 1. 校验 Chat & 发送方参与资格
   * 2. 确定 sessionId（direct 聊天）
   * 3. 持久化消息
   * 4. 触发接收方 AI 自动回复（含 action 处理：todo / relay）
   * 5. 更新 Chat 时间戳
   */
  async sendMessage(chatId: string, dto: SendChatMessageDto): Promise<ChatMessageResult> {
    const chat = await this.getChat(chatId)
    const relayDepth = dto._relayDepth ?? 0

    // 验证发送方是 Chat 参与者
    // BUG-FIX (multi-agent-fix v0.x): 之前在群聊里若 sender 不在群, 直接 409 Conflict.
    // 但实际场景: HUMAN owner / admin 想以"代表自己"的身份介入任何群聊 (即便他不是群里那一个 Person);
    // 前端把 supervisorPersonId 当作发送方, 这个 supervisor 不一定预先加入了群.
    // 改为: 若 sender 是与群同公司的 HUMAN owner / admin, 自动把他加入群再发. 不静默忽略身份, 仍走通信权限校验.
    let senderParticipant = await this.store.findChatParticipant(chatId, dto.fromPersonId)
    if (!senderParticipant) {
      const auto = await this.tryAutoJoinSupervisor(chat, dto.fromPersonId)
      if (auto) {
        senderParticipant = auto
        this.logger.log(`[CHAT] auto-joined supervisor person=${dto.fromPersonId} into chat=${chatId} (HUMAN owner/admin)`)
      } else {
        throw new ConflictException(`Person ${dto.fromPersonId} is not a participant of chat ${chatId}`)
      }
    }

    const intent = dto.intent ?? 'CHAT'

    // ── 确定 sessionId（direct chat only）
    let sessionId: string | null = null
    if (chat.type === 'direct') {
      if (dto.sessionId) {
        sessionId = dto.sessionId
      } else {
        const sessions = await this.store.findChatSessions(chatId)
        const active = sessions
          .filter(s => s.status === 'active')
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
        if (active) {
          sessionId = active.id
        } else {
          const s = await this.store.createChatSession({
            chatId,
            topic: 'default',
            createdByPersonId: dto.fromPersonId,
          })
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
      // T1-5: 透传 metadata, 例如错误回退会打 {systemError:true} 用于历史过滤
      ...(((dto as any).metadata !== undefined) && { metadata: (dto as any).metadata as string }),
    })
    this.logger.log(
      `[CHAT] message saved id=${msg.id} chat=${chatId} from=${dto.fromPersonId} intent=${intent} depth=${relayDepth}`,
    )

    await this.store.touchChat(chatId)

    // 触发主题自动命名(后台跑,失败不影响返回): 仅在到达条数阈值且 topic/name 仍是默认占位时实际调 LLM
    this.scheduleAutoNaming(chatId, sessionId)

    // ── 触发 AI 自动回复
    const replies: ChatMessageResult['replies'] = []

    const sender = await this.store.findPerson(dto.fromPersonId)
    const senderIsAI = !!sender && sender.cognitiveType !== 'HUMAN'
    const suppressBecauseAckLoop = senderIsAI && this.shouldSuppressAutoReplyForAck(dto.content)

    const shouldAutoReply = !SILENT_INTENTS.has(intent) && relayDepth < MAX_RELAY_DEPTH && !suppressBecauseAckLoop
    if (shouldAutoReply) {
      const recipientIds = this.resolveRecipients(chat, dto)
      this.logger.log(`[CHAT] recipients=${recipientIds.join(',')} chat=${chatId}`)

      for (const recipientId of recipientIds) {
        if (recipientId === dto.fromPersonId) continue
        const person = await this.store.findPerson(recipientId)
        if (!person) continue
        if (person.cognitiveType === 'HUMAN') continue
        if (!person.cognition) continue

        const reply = await this.generateAIReply(
          chatId,
          sessionId,
          recipientId,
          dto.fromPersonId,
          dto.content,
          relayDepth,
          chat.type as 'direct' | 'group',
        )
        if (reply) {
          replies.push({ personId: recipientId, personName: person.name, content: reply })
        }
      }
    }

    return { messageId: msg.id, chatId, sessionId, fromPersonId: dto.fromPersonId, replies }
  }

  /**
   * M3.4: 归档 Chat 之前盘点未完成 todo (status 不在 done/cancelled/deferred 终态)。
   *
   * 找到任意一条 → 在 chat 里发一条 RESULT_REPORT 系统消息列出问题清单,
   * 让参与者(尤其是负责人)在 chat 里回答"真没做完"还是"只是没更新过"。
   * 不阻断 archive 流程,只是把问题留痕 + 通知对方。
   */
  private async flagUnfinishedTodosBeforeArchive(chat: import('../storage/types').DbChatWithDetails): Promise<void> {
    const todos = await this.store.findTodosByChatId(chat.id).catch(() => [] as any[])
    const terminal = new Set(['done', 'cancelled', 'deferred', 'rejected'])
    const open = todos.filter((t: any) => !terminal.has(t.status))
    if (open.length === 0) return

    // 用 chat 第一位参与者作为系统消息的发送方 (避免 null fromPersonId)
    const first = chat.participants[0]
    if (!first) return

    // 找一个 active session 关联消息;没有则不绑定 sessionId
    const sessions = await this.store.findChatSessions(chat.id).catch(() => [] as any[])
    const sessionId = (sessions.find((s: any) => s.status === 'active') ?? sessions[sessions.length - 1])?.id ?? null

    const lines: string[] = []
    lines.push(`⚠️ 归档前盘点：本聊天还有 ${open.length} 个未完成 todo`)
    for (const t of open.slice(0, 8)) {
      lines.push(`  • [${t.status}] ${t.title} (assignee=${t.personId.slice(0, 6)})`)
    }
    if (open.length > 8) lines.push(`  …还有 ${open.length - 8} 条未列出`)
    lines.push('')
    lines.push('请负责人确认：这些是真没做完，还是只是没更新过状态？如确实完成，记得改成 done 再归档。')

    try {
      await this.store.createChatMessage({
        chatId: chat.id,
        sessionId,
        fromPersonId: first.personId,
        toPersonId: null,
        content: lines.join('\n'),
        intent: 'RESULT_REPORT',
        mentionedIds: [],
        relayDepth: 0,
      } as any)
      await this.store.touchChat(chat.id)
      this.logger.log(`[Archive] flagged ${open.length} unfinished todos in chat=${chat.id}`)
    } catch (err: any) {
      this.logger.warn(`[Archive] failed to post unfinished-todo summary chat=${chat.id}: ${err?.message}`)
    }
  }

  /**
   * 防止 AI↔AI 在“仅确认/无新增信息”语句上反复互相回复。
   * 仅做轻量启发式判断，避免误伤正常讨论。
   */
  private shouldSuppressAutoReplyForAck(content: string): boolean {
    const trimmed = content.trim()
    if (!trimmed) return true
    if (trimmed.includes('?') || trimmed.includes('？')) return false
    return ACK_ONLY_RE.test(trimmed)
  }

  /**
   * M0.1: 解析任务关联的项目 ID。
   *
   *   - Group Chat（一个群聊 = 一个需求）→ 取 chat.projectId
   *   - Direct Chat（1v1）→ 取 session.projectId（不同 session 可关联不同项目，可空）
   *
   * 找不到项目时返回 null（闲聊/咨询/提醒类任务允许）。
   */
  private async resolveProjectIdForChat(chatId: string, sessionId: string | null): Promise<string | null> {
    const chat = await this.store.findChat(chatId).catch(() => null)
    if (!chat) return null
    if (chat.type === 'group') {
      return chat.projectId ?? null
    }
    // direct chat: session 维度
    if (sessionId) {
      const session = (chat.sessions as any[]).find((s: any) => s.id === sessionId)
      if (session?.projectId) return session.projectId
    }
    return null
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
      const sender = await this.store.findPersonBasic(senderPersonId)
      const senderPerson = await this.store.findPerson(senderPersonId)
      const senderIsAI = senderPerson?.cognitiveType !== 'HUMAN'
      const recipient = await this.store.findPersonBasic(recipientId)

      // 获取 Person 授权的工具描述（注入系统 Prompt，Phase T1）
      const toolDescriptions = await this.toolService.getToolDescriptionsForPerson(recipientId).catch(() => [])

      // 调用 LLM（历史直接从 ChatMessage 加载，无需虚拟 Conversation）
      const rawReply = await this.cognitionService.thinkForChat(
        recipientId,
        chatId,
        sessionId,
        userMessage,
        {
          isP2P: senderIsAI,
          senderName: sender?.name,
          chatType,
          relayDepth: currentDepth,
        },
        toolDescriptions.length > 0 ? toolDescriptions : undefined,
      )

      if (!rawReply) return null

      // 解析 action block
      const { reply: cleanReply, action } = this.extractAction(rawReply)
      if (!cleanReply && !action) return null

      // 群聊回复：确保内容以 @发送者姓名 开头，让消息读者清晰知道回复对象
      let finalContent = cleanReply || ''
      if (chatType === 'group' && sender?.name) {
        const expectedPrefix = `@${sender.name}`
        if (finalContent && !finalContent.trimStart().startsWith('@')) {
          finalContent = `${expectedPrefix}，${finalContent}`
        }
      }

      // 处理 action：todo（带重复检测）
      if (action?.type === 'todo' && action.title) {
        // 防止重复创建：若相同标题的活跃 todo 已存在则跳过
        const existingTodos = await this.store.findTodos(recipientId).catch(() => [])
        const titleNorm = action.title.trim().toLowerCase()
        const isDuplicate = existingTodos.some(t =>
          (t.status === 'pending' || t.status === 'in_progress' || t.status === 'waiting_reply') &&
          t.title.trim().toLowerCase() === titleNorm,
        )

        if (isDuplicate) {
          this.logger.log(`[CHAT] todo skipped (duplicate) title="${action.title}" for person=${recipientId}`)
        } else {
          // 解析 dueAt（ISO 8601 字符串 → Date，无效值忽略）
          let dueAt: Date | null = null
          if (action.dueAt) {
            const parsed = new Date(action.dueAt)
            if (!isNaN(parsed.getTime())) dueAt = parsed
          }

          // M0.1: 计算 projectId（group 取 chat.projectId，direct 取 session.projectId）
          // 这样 worker engine 知道任务在哪个项目工作；完成时通过 chatId/sessionId 精准回报
          const inheritedProjectId = await this.resolveProjectIdForChat(chatId, sessionId)

          const todo = await this.store.createTodo({
            personId: recipientId,
            title: action.title,
            description: action.description,
            priority: action.priority ?? 50,
            status: 'pending',
            sourceType: 'SELF',
            sourceId: chatId,
            sourcePersonId: senderPersonId,
            // M0.1: 协作上下文继承——决定完成回报去处 + 工作项目定位
            chatId,
            sessionId: chatType === 'direct' ? sessionId : null,
            projectId: inheritedProjectId,
            interruptable: true,
            dueAt,
          })
          this.logger.log(`[CHAT] todo created id=${todo.id} title="${action.title}" dueAt=${dueAt?.toISOString() ?? 'none'} for person=${recipientId}`)
        }
      }

      // 处理 action：relay（在同一 Chat 系统内转发；done action 不触发 relay）
      if (action?.type === 'relay' && action.targetPersonName && action.message && currentDepth + 1 < MAX_RELAY_DEPTH) {
        this.logger.log(`[CHAT] relay requested target="${action.targetPersonName}" from=${recipientId}`)
        const relayResult = await this.relayToPerson(
          recipientId,
          action.targetPersonName,
          action.message,
          currentDepth + 1,
          chatId,
          chatType,
        )

        if (!relayResult.ok) {
          if (relayResult.reason === 'cross_company' || relayResult.reason === 'target_not_found') {
            finalContent = `我在当前公司找不到员工「${action.targetPersonName}」，请确认姓名或成员归属。`
          } else if (relayResult.reason === 'target_is_self') {
            finalContent = '我无法把消息转发给自己，请指定其他同事。'
          }
        }
      }

      if (!finalContent) {
        finalContent = action?.type === 'relay' ? '好的，我来处理。' : '收到。'
      }

      // done action：AI 主动结束对话，存为 NOTIFY（不触发后续自动回复）
      const replyIntent = action?.type === 'done' ? 'NOTIFY' : 'CHAT'

      // 使用统一 sendMessage 流程写入 AI 回复：
      // - 复用接收方解析逻辑（direct/group）
      // - 在 intent=CHAT 时可继续触发对端 AI 回复
      // - 在 intent=NOTIFY（done action）时自然终止
      await this.sendMessage(chatId, {
        fromPersonId: recipientId,
        toPersonId: senderPersonId,
        content: finalContent,
        intent: replyIntent,
        sessionId,
        mentionedIds: [],
        _relayDepth: currentDepth + 1,
      })

      this.logger.log(
        `[CHAT] AI reply from=${recipient?.name ?? recipientId} depth=${currentDepth + 1} len=${finalContent.length} action=${action?.type ?? 'none'}`,
      )

      return finalContent
    } catch (err: any) {
      const errorMessage = err?.message ? String(err.message) : '未知错误'
      this.logger.error(`[CHAT] AI reply failed for person=${recipientId}: ${errorMessage}`, err?.stack)
      // 将后端错误原因（脱敏后）透出给前端，便于快速定位模型/鉴权/地址配置问题。
      // T1-5: 落库时打 metadata.systemError=true, loadChatHistory 会按此标记过滤,
      // 避免下次 LLM 调用时把这条错误回退当成 assistant 真实回复读回去 → 防上下文污染.
      const fallbackContent = `抱歉，我在生成回复时遇到问题：${errorMessage}`
      try {
        await this.sendMessage(chatId, {
          fromPersonId: recipientId,
          toPersonId: senderPersonId,
          content: fallbackContent,
          intent: 'NOTIFY',
          sessionId,
          mentionedIds: [],
          _relayDepth: currentDepth + 1,
          metadata: JSON.stringify({ systemError: true, errorMessage: errorMessage.slice(0, 500) }),
        } as any)
      } catch {
        // best-effort only
      }
      return fallbackContent
    }
  }

  // ── Relay ──────────────────────────────────────────────────────────────────

  /** AI 主动将消息转发给另一个 Person（通过 Chat 系统） */
  private async relayToPerson(
    fromPersonId: string,
    targetPersonName: string,
    content: string,
    relayDepth: number,
    sourceChatId?: string,
    sourceChatType?: 'direct' | 'group',
  ): Promise<RelayResult> {
    const persons = await this.store.findPersons()
    const target =
      persons.find(p => p.name === targetPersonName) ??
      persons.find(p => p.name.includes(targetPersonName) || targetPersonName.includes(p.name))
    if (!target) return { ok: false, reason: 'target_not_found' }
    if (target.id === fromPersonId) return { ok: false, reason: 'target_is_self' }

    // 检查通信权限（公司边界）
    const allowed = await this.canCommunicate(fromPersonId, target.id)
    if (!allowed) {
      this.logger.warn(`[RELAY] blocked: ${fromPersonId} and ${target.id} are not in the same company`)
      return { ok: false, reason: 'cross_company' }
    }

    // 确保两人之间存在 Direct Chat（用于通知目标 AI）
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

    // 确定 active session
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
      relayDepth,
    })

    await this.store.touchChat(chat.id)
    this.logger.log(`[RELAY] P2P relay from=${fromPersonId} to=${target.id} chat=${chat.id} depth=${relayDepth}`)

    if (target.cognitiveType !== 'HUMAN' && relayDepth < MAX_RELAY_DEPTH) {
      const targetPerson = await this.store.findPerson(target.id)
      if (!targetPerson?.cognition) return { ok: true }

      // 如果来源是群聊，且目标 AI 是群成员，则让目标 AI 直接在群里回复
      if (sourceChatType === 'group' && sourceChatId) {
        const groupChat = await this.store.findChat(sourceChatId)
        const isGroupMember = groupChat?.participants.some(p => p.personId === target.id)
        if (isGroupMember) {
          this.logger.log(`[RELAY] target=${target.name} is group member → posting to group chat=${sourceChatId}`)
          await this.generateAIReply(sourceChatId, null, target.id, fromPersonId, content, relayDepth, 'group')
          return { ok: true }
        }
      }

      // 默认：在 P2P 直聊中触发回复
      await this.generateAIReply(chat.id, sessionId, target.id, fromPersonId, content, relayDepth, 'direct')
    }
    return { ok: true }
  }

  // ── 确定接收方 ─────────────────────────────────────────────────────────────

  private resolveRecipients(
    chat: { id: string; type: string; participants: Array<{ personId: string }> },
    dto: SendChatMessageDto,
  ): string[] {
    const allParticipants = chat.participants.map(p => p.personId)

    if (chat.type === 'direct') {
      return allParticipants.filter(id => id !== dto.fromPersonId)
    }

    // 群聊：检测 @all / @所有人 语义（消息内容或 mentionedIds 中的特殊标记）
    const content = dto.content ?? ''
    const isAtAll =
      /@\s*(所有人|all|everyone|全体成员?)/i.test(content) ||
      (dto.mentionedIds ?? []).includes('__all__')

    if (isAtAll) {
      this.logger.log(`[CHAT] group @all detected, targeting all participants`)
      return allParticipants.filter(id => id !== dto.fromPersonId)
    }

    const recipients = new Set<string>()

    if (dto.toPersonId) {
      recipients.add(dto.toPersonId)
    }

    if (dto.mentionedIds?.length) {
      for (const id of dto.mentionedIds) recipients.add(id)
    }

    if (recipients.size === 0) {
      this.logger.log(`[CHAT] group broadcast (no specific recipient) - skipping auto-reply`)
      return []
    }

    return Array.from(recipients)
  }

  // ── 通信权限检查 ───────────────────────────────────────────────────────────

  /**
   * 检查两人是否可以相互通信。
   *
   * 规则：
   *  - 其中一方是 HUMAN → 始终可以（真人不受公司边界限制）
   *  - 任意一方没有公司归属 → 可以（自由职业者不受限）
   *  - 双方均有公司归属，且共享至少一个公司 → 可以
   *  - 双方有公司但没有交集 → 不可以
   */
  async canCommunicate(personAId: string, personBId: string): Promise<boolean> {
    const [personA, personB] = await Promise.all([
      this.store.findPerson(personAId),
      this.store.findPerson(personBId),
    ])
    if (!personA || !personB) return false
    // HUMAN 不受限
    if (personA.cognitiveType === 'HUMAN' || personB.cognitiveType === 'HUMAN') return true

    const [companiesA, companiesB] = await Promise.all([
      this.store.findPersonCompanies(personAId),
      this.store.findPersonCompanies(personBId),
    ])
    // 自由职业者（无公司归属）不受限
    if (companiesA.length === 0 || companiesB.length === 0) return true

    // 检查是否共享至少一个公司
    const setA = new Set(companiesA.map(m => m.companyId))
    return companiesB.some(m => setA.has(m.companyId))
  }

  // ── Action Block 解析 ──────────────────────────────────────────────────────

  /**
   * 从 LLM 原始回复中提取 <action> 块，并清除所有内部系统 XML 标签。
   * 被清除的标签包括：<action>、<execution>、<spawn>、<tool>、<command>
   * 这些标签是 LLM 指令格式，不应出现在存储或展示的消息内容中。
   */
  private extractAction(rawReply: string): {
    reply: string
    action?: {
      type: 'todo' | 'relay' | 'done'
      title?: string
      description?: string
      priority?: number
      targetPersonName?: string
      message?: string
      dueAt?: string
    }
  } {
    // 提取 <action> 块
    const match = rawReply.match(/<action>([\s\S]*?)<\/action>/i)

    // 去除所有系统 XML 标签（无论是否匹配到 action）
    const strippedReply = rawReply
      .replace(/<action>[\s\S]*?<\/action>/gi, '')
      .replace(/<execution>[\s\S]*?<\/execution>/gi, '')
      .replace(/<spawn[\s\S]*?<\/spawn>/gi, '')
      .replace(/<tool>[\s\S]*?<\/tool>/gi, '')
      .replace(/<command>[\s\S]*?<\/command>/gi, '')
      .trim()

    if (!match) return { reply: strippedReply }

    const cleanedReply = strippedReply
    try {
      const parsed = JSON.parse(match[1]) as {
        type?: string
        title?: string
        description?: string
        priority?: number
        targetPersonName?: string
        message?: string
        dueAt?: string
      }
      if (parsed.type === 'todo' || parsed.type === 'relay' || parsed.type === 'done') {
        return {
          reply: cleanedReply,
          action: {
            type: parsed.type as 'todo' | 'relay' | 'done',
            title: parsed.title,
            description: parsed.description,
            priority: parsed.priority,
            targetPersonName: parsed.targetPersonName,
            message: parsed.message,
            dueAt: parsed.dueAt,
          },
        }
      }
      return { reply: cleanedReply }
    } catch {
      return { reply: cleanedReply }
    }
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
