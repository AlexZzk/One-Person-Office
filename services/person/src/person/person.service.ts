import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { toCognitionDto, toPersonDto, toSkillDto } from './person.mapper'
import { ReflectionService } from '../reflection/reflection.service'
import { SoulProfileService, type SoulProfilePayload } from './soul-profile.service'
import type { CreatePersonDto } from './dto/create-person.dto'
import type {
  AddSkillDto,
  UpdateCognitionDto,
  UpdatePersonDto,
  UpdateSkillDto,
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
      skills: dto.skills?.map(s => ({ name: s.name, type: s.type, proficiency: s.proficiency, description: s.description })),
      cognition: dto.cognition
        ? { personId: '', mode: dto.cognition.mode ?? 'LLM', llmProvider: dto.cognition.provider, llmModel: dto.cognition.model, llmToken: dto.cognition.token, ruleConfig: dto.cognition.ruleEngine }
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
      },
      dto.cognition
        ? {
            create: { personId: id, mode: dto.cognition.mode ?? 'LLM', llmProvider: dto.cognition.provider, llmModel: dto.cognition.model, llmToken: dto.cognition.token, ruleConfig: dto.cognition.ruleEngine },
            update: { mode: dto.cognition.mode, llmProvider: dto.cognition.provider, llmModel: dto.cognition.model, llmToken: dto.cognition.token, ruleConfig: dto.cognition.ruleEngine },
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

  // ─── Skills ───────────────────────────────────────────────────────────────

  async getSkills(personId: string) {
    await this.assertExists(personId)
    const skills = await this.store.findSkills(personId)
    return skills.map(toSkillDto)
  }

  async addSkill(personId: string, dto: AddSkillDto) {
    await this.assertExists(personId)
    const skill = await this.store.createSkill({ personId, name: dto.name, type: dto.type, proficiency: dto.proficiency, description: dto.description })
    return toSkillDto(skill)
  }

  async updateSkill(personId: string, skillId: string, dto: UpdateSkillDto) {
    await this.assertSkillBelongsToPerson(personId, skillId)
    const skill = await this.store.updateSkill(skillId, {
      ...(dto.proficiency !== undefined && { proficiency: dto.proficiency }),
      ...(dto.description !== undefined && { description: dto.description }),
    })
    return toSkillDto(skill)
  }

  async removeSkill(personId: string, skillId: string) {
    await this.assertSkillBelongsToPerson(personId, skillId)
    await this.store.deleteSkill(skillId)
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
    return this.store.updateTodo(todoId, {
      status,
      completedAt: status === 'done' ? new Date() : null,
    })
  }

  // ─── Reflections (Phase E3) ───────────────────────────────────────────────

  async getReflections(personId: string, limit = 20) {
    await this.assertExists(personId)
    return this.reflectionService.listReflections(personId, limit)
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

  private async assertSkillBelongsToPerson(personId: string, skillId: string) {
    const skill = await this.store.findSkill(skillId, personId)
    if (!skill) throw new NotFoundException(`Skill ${skillId} not found for Person ${personId}`)
    return skill
  }
}
