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

  // ─── Internal helpers ─────────────────────────────────────────────────────

  private async assertExists(id: string) {
    const p = await this.store.findPersonBasic(id)
    if (!p) throw new NotFoundException(`Person ${id} not found`)
  }
}
