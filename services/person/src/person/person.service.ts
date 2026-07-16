import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { toCognitionDto, toPersonDto } from './person.mapper'
import { ReflectionService } from '../reflection/reflection.service'
import { SoulProfileService, type SoulProfilePayload } from './soul-profile.service'
import type { CreatePersonDto } from './dto/create-person.dto'
import type {
  UpdateCognitionDto,
  UpdatePersonDto,
} from './dto/update-person.dto'

@Injectable()
export class PersonService {
  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly reflectionService: ReflectionService,
    private readonly soulProfileService: SoulProfileService,
  ) {}

  // ─── CRUD ─────────────────────────────────────────────────────────────────

  async create(dto: CreatePersonDto) {
    const person = await this.store.createPerson({
      cognitiveType: dto.cognitiveType,
      name: dto.identity.name,
      role: dto.identity.role,
      avatarAssetId: dto.identity.avatarAssetId,
      backstory: dto.soul.backstory,
      personality: JSON.stringify(dto.soul.personality),
      values: JSON.stringify(dto.soul.values),
      communicationStyle: dto.soul.communicationStyle,
      cognition: dto.cognition
        ? {
            personId: '',
            mode: dto.cognition.mode ?? 'LLM',
            llmProvider: dto.cognition.provider,
            llmModel: dto.cognition.model,
            llmToken: dto.cognition.token,
            ruleConfig: dto.cognition.ruleEngine,
            ...(dto.cognition.customBaseUrl !== undefined && { customBaseUrl: dto.cognition.customBaseUrl }),
            ...(dto.cognition.customAuthToken !== undefined && { customAuthToken: dto.cognition.customAuthToken }),
            ...(dto.cognition.customSkipSsl !== undefined && { customSkipSsl: dto.cognition.customSkipSsl }),
            ...(dto.cognition.customBypassProxy !== undefined && { customBypassProxy: dto.cognition.customBypassProxy }),
          }
        : undefined,
    })
    return toPersonDto(person)
  }

  async findAll(filters?: { cognitiveType?: string; status?: string }) {
    const persons = await this.store.findPersons(filters)
    return persons.map(toPersonDto)
  }

  async findOne(id: string) {
    const person = await this.store.findPerson(id)
    if (!person) throw new NotFoundException(`Person ${id} not found`)
    return toPersonDto(person)
  }

  async update(id: string, dto: UpdatePersonDto) {
    await this.assertExists(id)

    const person = await this.store.updatePerson(
      id,
      {
        ...(dto.identity?.name !== undefined && { name: dto.identity.name }),
        ...(dto.identity?.role !== undefined && { role: dto.identity.role }),
        ...(dto.identity?.avatarAssetId !== undefined && { avatarAssetId: dto.identity.avatarAssetId }),
        ...(dto.soul?.backstory !== undefined && { backstory: dto.soul.backstory }),
        ...(dto.soul?.personality !== undefined && { personality: JSON.stringify(dto.soul.personality) }),
        ...(dto.soul?.values !== undefined && { values: JSON.stringify(dto.soul.values) }),
        ...(dto.soul?.communicationStyle !== undefined && { communicationStyle: dto.soul.communicationStyle }),
        ...(dto.memoryEnabled !== undefined && { memoryEnabled: dto.memoryEnabled }),
        ...(dto.reflectionEnabled !== undefined && { reflectionEnabled: dto.reflectionEnabled }),
        ...(dto.canCreateProject !== undefined && { canCreateProject: dto.canCreateProject }),
      },
      dto.cognition
        ? {
            create: {
              personId: id, mode: dto.cognition.mode ?? 'LLM',
              llmProvider: dto.cognition.provider, llmModel: dto.cognition.model,
              llmToken: dto.cognition.token, ruleConfig: dto.cognition.ruleEngine,
              ...(dto.cognition.customBaseUrl !== undefined && { customBaseUrl: dto.cognition.customBaseUrl }),
              ...(dto.cognition.customAuthToken !== undefined && { customAuthToken: dto.cognition.customAuthToken }),
              ...(dto.cognition.customSkipSsl !== undefined && { customSkipSsl: dto.cognition.customSkipSsl }),
              ...(dto.cognition.customBypassProxy !== undefined && { customBypassProxy: dto.cognition.customBypassProxy }),
            },
            update: {
              mode: dto.cognition.mode, llmProvider: dto.cognition.provider, llmModel: dto.cognition.model,
              llmToken: dto.cognition.token, ruleConfig: dto.cognition.ruleEngine,
              ...(dto.cognition.customBaseUrl !== undefined && { customBaseUrl: dto.cognition.customBaseUrl }),
              ...(dto.cognition.customAuthToken !== undefined && { customAuthToken: dto.cognition.customAuthToken }),
              ...(dto.cognition.customSkipSsl !== undefined && { customSkipSsl: dto.cognition.customSkipSsl }),
              ...(dto.cognition.customBypassProxy !== undefined && { customBypassProxy: dto.cognition.customBypassProxy }),
            },
          }
        : undefined,
    )

    return toPersonDto(person)
  }

  async remove(id: string) {
    await this.assertExists(id)
    await this.store.deletePerson(id)
  }

  async clearData(types: string[]): Promise<{ cleared: string[] }> {
    const cleared: string[] = []
    if (types.includes('persons')) {
      await this.store.clearAllPersons()
      cleared.push('persons')
    }
    if (types.includes('chats')) {
      await this.store.clearAllChats()
      cleared.push('chats')
    }
    return { cleared }
  }

  // ─── Cognition ────────────────────────────────────────────────────────────

  async getCognition(personId: string) {
    await this.assertExists(personId)
    const cognition = await this.store.findCognition(personId)
    if (!cognition) throw new NotFoundException(`Person ${personId} has no Cognition configured`)
    return toCognitionDto(cognition)
  }

  /**
   * 一键覆盖: 把某个公司级 LLM 配置应用到该公司全部 AI 员工。
   * 员工 cognition 只改 modelSource/companyLlmConfigId (upsert 的 update 分支
   * 只写传入字段, 个人 token 等不受影响); 之后想改回独立配置到员工设置页切换即可。
   */
  async applyCompanyLlmToAllMembers(companyId: string, companyLlmConfigId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    const cfg = await this.store.findCompanyLLMConfig(companyLlmConfigId)
    if (!cfg || (cfg as any).companyId !== companyId) {
      throw new NotFoundException(`LLM config ${companyLlmConfigId} not found in company ${companyId}`)
    }

    const members = ((company as any).members ?? []) as Array<{ personId: string; person?: { cognitiveType: string; status: string } }>
    const targets = members.filter(m => m.person && m.person.cognitiveType !== 'HUMAN' && m.person.status === 'ACTIVE')

    let applied = 0
    for (const m of targets) {
      await this.store.upsertCognition(
        m.personId,
        {
          personId: m.personId,
          mode: 'LLM',
          modelSource: 'company',
          companyLlmConfigId,
        } as any,
        {
          mode: 'LLM',
          modelSource: 'company',
          companyLlmConfigId,
        } as any,
      )
      applied++
    }
    console.info(`[Cognition] company llm config ${companyLlmConfigId} applied to ${applied} member(s) of company ${companyId}`)
    return { applied, total: targets.length }
  }

  async setCognition(personId: string, dto: UpdateCognitionDto) {
    await this.assertExists(personId)

    const cognition = await this.store.upsertCognition(
      personId,
      {
        personId,
        mode: dto.mode ?? 'LLM',
        llmProvider: dto.provider,
        llmModel: dto.model,
        llmToken: dto.token,
        ruleConfig: dto.ruleEngine,
        modelSource: dto.modelSource,
        companyLlmConfigId: dto.companyLlmConfigId,
        customBaseUrl: dto.customBaseUrl,
        customAuthToken: dto.customAuthToken,
        customModelAlias: dto.customModelAlias,
        customSkipSsl: dto.customSkipSsl,
        customBypassProxy: dto.customBypassProxy,
        customNoProxy: dto.customNoProxy,
        llmTimeoutMs: dto.llmTimeoutMs,
        llmMaxTokens: dto.llmMaxTokens,
        watchProvider: dto.watchProvider,
        watchModel: dto.watchModel,
        watchToken: dto.watchToken,
        watchBaseUrl: dto.watchBaseUrl,
        embeddingProvider: dto.embeddingProvider,
        embeddingModel: dto.embeddingModel,
        embeddingToken: dto.embeddingToken,
        embeddingBaseUrl: dto.embeddingBaseUrl,
      },
      {
        mode: dto.mode,
        llmProvider: dto.provider,
        llmModel: dto.model,
        llmToken: dto.token,
        ruleConfig: dto.ruleEngine,
        modelSource: dto.modelSource,
        companyLlmConfigId: dto.companyLlmConfigId,
        customBaseUrl: dto.customBaseUrl,
        customAuthToken: dto.customAuthToken,
        customModelAlias: dto.customModelAlias,
        customSkipSsl: dto.customSkipSsl,
        customBypassProxy: dto.customBypassProxy,
        customNoProxy: dto.customNoProxy,
        llmTimeoutMs: dto.llmTimeoutMs,
        llmMaxTokens: dto.llmMaxTokens,
        watchProvider: dto.watchProvider,
        watchModel: dto.watchModel,
        watchToken: dto.watchToken,
        watchBaseUrl: dto.watchBaseUrl,
        embeddingProvider: dto.embeddingProvider,
        embeddingModel: dto.embeddingModel,
        embeddingToken: dto.embeddingToken,
        embeddingBaseUrl: dto.embeddingBaseUrl,
      },
    )
    return toCognitionDto(cognition)
  }

  async removeCognition(personId: string) {
    await this.assertExists(personId)
    const existing = await this.store.findCognition(personId)
    if (!existing) throw new NotFoundException(`Person ${personId} has no Cognition to remove`)
    await this.store.deleteCognition(personId)
  }

  // ─── TodoItems ────────────────────────────────────────────────────────────

  async getTodos(personId: string, status?: string) {
    await this.assertExists(personId)
    return this.store.findTodos(personId, status)
  }

  async updateTodoStatus(personId: string, todoId: string, status: string) {
    await this.assertExists(personId)
    const validStatuses = ['pending', 'in_progress', 'done', 'deferred', 'cancelled']
    if (!validStatuses.includes(status)) {
      throw new Error(`Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}`)
    }
    // M3.2: 重试 blocked → pending 时清理 blockedReason / blockedDetail / startedAt,
    //       让 IdleLoop 把它当全新 pending 重新分发。
    const patch: any = {
      status,
      completedAt: status === 'done' ? new Date() : null,
    }
    if (status === 'pending') {
      patch.blockedReason = null
      patch.blockedDetail = null
      patch.startedAt = null
    }
    return this.store.updateTodo(todoId, patch)
  }

  /**
   * 主管手动回复某个任务 (兜底解卡)。
   *
   * 场景: 任务因阻塞 (blocked)、延期 (deferred)、或等待回复 (waiting_reply) 卡住,
   * 主管在待办详情里看到阻塞/延期原因后, 直接给出补充信息让任务继续。
   *
   * 行为:
   *   1. 把回复写成一条 CHAT 消息, 落到任务的协作会话 (waitingChatId ?? chatId);
   *      若该任务没有任何关联会话, 则回退到主管↔该员工的私聊 (按需创建)。
   *   2. 若任务处于 blocked/deferred/waiting_reply, 重置为 pending 并清理阻塞标记,
   *      让 Worker Engine 的 IdleLoop 重新调度它 (带着主管刚补充的上下文)。
   */
  async replyTodo(personId: string, todoId: string, content: string, fromPersonId?: string) {
    await this.assertExists(personId)
    const text = (content ?? '').trim()
    if (!text) throw new Error('Reply content must not be empty')

    const todo = await this.store.findTodoById(todoId)
    if (!todo || todo.personId !== personId) {
      throw new NotFoundException(`Todo ${todoId} not found for person ${personId}`)
    }

    // 确定回复者: 显式传入优先, 否则回退到任意一个 HUMAN 主管
    let senderId = fromPersonId ?? null
    if (!senderId) {
      const humans = await this.store.findPersons({ cognitiveType: 'HUMAN' }).catch(() => [])
      senderId = humans[0]?.id ?? null
    }
    if (!senderId) {
      throw new Error('No human supervisor available to send the reply as')
    }

    // 选定落地会话: waitingChatId (ask_colleague 挂起时记录) → chatId → 私聊兜底
    let chatId = todo.waitingChatId ?? todo.chatId ?? null
    let sessionId: string | null = null
    if (chatId) {
      const chat = await this.store.findChat(chatId).catch(() => null)
      if (!chat) chatId = null
      else {
        const sessions = await this.store.findChatSessions(chatId).catch(() => [])
        const active = sessions.filter(s => s.status === 'active')
        sessionId = (active[active.length - 1] ?? sessions[sessions.length - 1])?.id ?? null
      }
    }
    if (!chatId) {
      // 无任何关联会话 → 建/取主管↔员工私聊
      const direct = await this.store.findDirectChat(senderId, personId).catch(() => null)
      const chat = direct ?? await this.store.createChat({
        type: 'direct',
        participantIds: [senderId, personId],
        initialSessionTopic: 'default',
        createdByPersonId: senderId,
      })
      chatId = chat.id
      const sessions = await this.store.findChatSessions(chatId).catch(() => [])
      sessionId = sessions[sessions.length - 1]?.id ?? null
    }

    await this.store.createChatMessage({
      chatId,
      sessionId,
      fromPersonId: senderId,
      toPersonId: personId,
      content: text,
      intent: 'CHAT',
      mentionedIds: [personId],
      relayDepth: 0,
    })
    await this.store.touchChat(chatId).catch(() => {})

    // 卡住的任务 → 重置为 pending 让 IdleLoop 带着新上下文重新拾取
    const reopenable = ['blocked', 'deferred', 'waiting_reply']
    let updated = todo
    if (reopenable.includes(todo.status)) {
      updated = await this.store.updateTodo(todoId, {
        status: 'pending',
        blockedReason: null,
        blockedDetail: null,
        waitingChatId: null,
        startedAt: null,
      })
    }
    return { todo: updated, chatId, reopened: reopenable.includes(todo.status) }
  }

  // ─── Reflections (Phase E3) ───────────────────────────────────────────────

  async getReflections(personId: string, limit = 20) {
    await this.assertExists(personId)
    return this.reflectionService.listReflections(personId, limit)
  }

  /**
   * M4.1: 列出该 person 视角下的所有 relationship,带 toPerson 的 name/role 便于 UI 直显。
   */
  async getRelationships(personId: string) {
    await this.assertExists(personId)
    const rels = await this.store.findRelationshipsForPerson(personId)
    if (!rels.length) return []
    const enriched: any[] = []
    for (const r of rels) {
      const p = await this.store.findPersonBasic(r.toPersonId).catch(() => null)
      enriched.push({
        toPersonId: r.toPersonId,
        toPersonName: p?.name ?? r.toPersonId.slice(0, 6),
        trustScore: r.trustScore,
        collaborationCount: r.collaborationCount,
        lastInteractionAt: r.lastInteractionAt,
        notes: r.notes,
      })
    }
    return enriched
  }

  /** M3.3: 主动触发反思 (跨服务调用入口)。返回 ack;实际反思在 background 执行。 */
  async triggerReflect(
    personId: string,
    sourceType: 'session' | 'todo' | 'chat' | 'project',
    sourceId: string,
    chatId?: string,
  ): Promise<{ accepted: true; personId: string; sourceType: string; sourceId: string }> {
    await this.assertExists(personId)
    void this.reflectionService.reflect(personId, sourceType, sourceId, chatId)
    return { accepted: true, personId, sourceType, sourceId }
  }

  // ─── SOUL 文件（可插拔）────────────────────────────────────────────────────

  async getSoulProfile(personId: string) {
    return this.soulProfileService.getProfile(personId)
  }

  async putSoulProfile(personId: string, payload: SoulProfilePayload) {
    return this.soulProfileService.putProfile(personId, payload)
  }

  async generateSoulProfile(personId: string) {
    return this.soulProfileService.generateFromPerson(personId)
  }

  async removeSoulProfile(personId: string) {
    return this.soulProfileService.deleteProfile(personId)
  }

  /**
   * 获取 Person 所属公司列表（含工作空间路径）。
   * R4: 原实现位于 person 服务内的 company 死代码目录 (公司逻辑早已迁到
   * company-service), 该目录删除后此方法移入 PersonService。
   */
  async getPersonCompanies(personId: string) {
    const path = await import('node:path')
    const joinPath = (base: string, ...segments: string[]) =>
      /^[A-Za-z]:[\\/]/.test(base) || base.includes('\\')
        ? path.win32.join(base, ...segments)
        : path.posix.join(base, ...segments)

    const memberships = await this.store.findPersonCompanies(personId)
    return Promise.all(memberships.map(async (m) => {
      const company = await this.store.findCompany(m.companyId)
      // sharedWorkspacePath 是根目录，从中派生共享和员工路径
      const workspaceRoot = company?.sharedWorkspacePath ?? null
      const workspacePath = m.workspacePath ?? (workspaceRoot ? joinPath(workspaceRoot, 'worker', personId) : undefined)
      return {
        companyId: m.companyId,
        companyName: company?.name ?? m.companyId,
        memberRole: m.role,
        memberTitle: m.title ?? undefined,
        workspacePath,
        sharedWorkspacePath: workspaceRoot ?? undefined,
        joinedAt: m.joinedAt,
      }
    }))
  }

  // ─── Internal helpers ─────────────────────────────────────────────────────

  private async assertExists(id: string) {
    const p = await this.store.findPersonBasic(id)
    if (!p) throw new NotFoundException(`Person ${id} not found`)
  }
}
