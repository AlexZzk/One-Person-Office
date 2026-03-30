import { Injectable, NotFoundException } from '@nestjs/common'
import { prisma } from '@claw/data-access'
import { toCognitionDto, toPersonDto, toSkillDto } from './person.mapper'
import type { CreatePersonDto } from './dto/create-person.dto'
import type {
  AddSkillDto,
  UpdateCognitionDto,
  UpdatePersonDto,
  UpdateSkillDto,
} from './dto/update-person.dto'

const PERSON_INCLUDE = { skills: true, cognition: true } as const

@Injectable()
export class PersonService {
  // ─── CRUD ─────────────────────────────────────────────────────────────────

  async create(dto: CreatePersonDto) {
    const person = await prisma.person.create({
      data: {
        cognitiveType: dto.cognitiveType,

        // Identity
        name: dto.identity.name,
        role: dto.identity.role,
        avatarAssetId: dto.identity.avatarAssetId,

        // SOUL
        backstory: dto.soul.backstory,
        personality: JSON.stringify(dto.soul.personality),
        values: JSON.stringify(dto.soul.values),
        communicationStyle: dto.soul.communicationStyle,

        // Capability（初始技能）
        skills: dto.skills?.length
          ? {
              create: dto.skills.map(s => ({
                name: s.name,
                type: s.type,
                proficiency: s.proficiency,
                description: s.description,
              })),
            }
          : undefined,

        // Cognition（认知驱动，AI/ROBOT 类型需要）
        cognition: dto.cognition
          ? {
              create: {
                mode: dto.cognition.mode,
                llmProvider: dto.cognition.provider,
                llmModel: dto.cognition.model,
                llmToken: dto.cognition.token,
                ruleConfig: dto.cognition.ruleEngine,
              },
            }
          : undefined,
      },
      include: PERSON_INCLUDE,
    })

    return toPersonDto(person)
  }

  async findAll(filters?: { cognitiveType?: string; status?: string }) {
    const persons = await prisma.person.findMany({
      where: {
        ...(filters?.cognitiveType && { cognitiveType: filters.cognitiveType }),
        ...(filters?.status && { status: filters.status }),
      },
      include: PERSON_INCLUDE,
      orderBy: { createdAt: 'desc' },
    })
    return persons.map(toPersonDto)
  }

  async findOne(id: string) {
    const person = await prisma.person.findUnique({
      where: { id },
      include: PERSON_INCLUDE,
    })
    if (!person) throw new NotFoundException(`Person ${id} not found`)
    return toPersonDto(person)
  }

  async update(id: string, dto: UpdatePersonDto) {
    await this.assertExists(id)

    const person = await prisma.person.update({
      where: { id },
      data: {
        // Identity 字段（只更新提供的字段）
        ...(dto.identity?.name !== undefined && { name: dto.identity.name }),
        ...(dto.identity?.role !== undefined && { role: dto.identity.role }),
        ...(dto.identity?.avatarAssetId !== undefined && {
          avatarAssetId: dto.identity.avatarAssetId,
        }),

        // SOUL 字段
        ...(dto.soul?.backstory !== undefined && { backstory: dto.soul.backstory }),
        ...(dto.soul?.personality !== undefined && {
          personality: JSON.stringify(dto.soul.personality),
        }),
        ...(dto.soul?.values !== undefined && {
          values: JSON.stringify(dto.soul.values),
        }),
        ...(dto.soul?.communicationStyle !== undefined && {
          communicationStyle: dto.soul.communicationStyle,
        }),

        // Cognition：upsert
        ...(dto.cognition && {
          cognition: {
            upsert: {
              create: {
                mode: dto.cognition.mode ?? 'LLM',
                llmProvider: dto.cognition.provider,
                llmModel: dto.cognition.model,
                llmToken: dto.cognition.token,
                ruleConfig: dto.cognition.ruleEngine,
              },
              update: {
                ...(dto.cognition.mode && { mode: dto.cognition.mode }),
                ...(dto.cognition.provider !== undefined && {
                  llmProvider: dto.cognition.provider,
                }),
                ...(dto.cognition.model !== undefined && { llmModel: dto.cognition.model }),
                ...(dto.cognition.token !== undefined && { llmToken: dto.cognition.token }),
                ...(dto.cognition.ruleEngine !== undefined && {
                  ruleConfig: dto.cognition.ruleEngine,
                }),
              },
            },
          },
        }),
      },
      include: PERSON_INCLUDE,
    })

    return toPersonDto(person)
  }

  async remove(id: string) {
    await this.assertExists(id)
    await prisma.person.delete({ where: { id } })
  }

  // ─── Cognition ────────────────────────────────────────────────────────────

  async getCognition(personId: string) {
    await this.assertExists(personId)
    const cognition = await prisma.cognition.findUnique({ where: { personId } })
    if (!cognition) throw new NotFoundException(`Person ${personId} has no Cognition configured`)
    return toCognitionDto(cognition)
  }

  async setCognition(personId: string, dto: UpdateCognitionDto) {
    await this.assertExists(personId)

    // 将 DTO 映射到数据库字段（新字段通过 any 兼容旧版 Prisma 类型）
    const newFields: Record<string, unknown> = {
      ...(dto.modelSource !== undefined && { modelSource: dto.modelSource }),
      ...(dto.customBaseUrl !== undefined && { customBaseUrl: dto.customBaseUrl }),
      ...(dto.customModelAlias !== undefined && { customModelAlias: dto.customModelAlias }),
      ...(dto.customSkipSsl !== undefined && { customSkipSsl: dto.customSkipSsl }),
      ...(dto.customBypassProxy !== undefined && { customBypassProxy: dto.customBypassProxy }),
      ...(dto.watchProvider !== undefined && { watchProvider: dto.watchProvider }),
      ...(dto.watchModel !== undefined && { watchModel: dto.watchModel }),
      ...(dto.watchToken !== undefined && { watchToken: dto.watchToken }),
      ...(dto.watchBaseUrl !== undefined && { watchBaseUrl: dto.watchBaseUrl }),
    }

    const cognition = await prisma.cognition.upsert({
      where: { personId },
      create: {
        personId,
        mode: dto.mode ?? 'LLM',
        llmProvider: dto.provider,
        llmModel: dto.model,
        llmToken: dto.token,
        ruleConfig: dto.ruleEngine,
        ...newFields,
      } as any,
      update: {
        ...(dto.mode && { mode: dto.mode }),
        ...(dto.provider !== undefined && { llmProvider: dto.provider }),
        ...(dto.model !== undefined && { llmModel: dto.model }),
        ...(dto.token !== undefined && { llmToken: dto.token }),
        ...(dto.ruleEngine !== undefined && { ruleConfig: dto.ruleEngine }),
        ...newFields,
      } as any,
    })
    return toCognitionDto(cognition)
  }

  async removeCognition(personId: string) {
    await this.assertExists(personId)
    const existing = await prisma.cognition.findUnique({ where: { personId } })
    if (!existing) throw new NotFoundException(`Person ${personId} has no Cognition to remove`)
    await prisma.cognition.delete({ where: { personId } })
  }

  // ─── Skills ───────────────────────────────────────────────────────────────

  async getSkills(personId: string) {
    await this.assertExists(personId)
    const skills = await prisma.skill.findMany({
      where: { personId },
      orderBy: { acquiredAt: 'asc' },
    })
    return skills.map(toSkillDto)
  }

  async addSkill(personId: string, dto: AddSkillDto) {
    await this.assertExists(personId)
    const skill = await prisma.skill.create({
      data: {
        personId,
        name: dto.name,
        type: dto.type,
        proficiency: dto.proficiency,
        description: dto.description,
      },
    })
    return toSkillDto(skill)
  }

  async updateSkill(personId: string, skillId: string, dto: UpdateSkillDto) {
    await this.assertSkillBelongsToPerson(personId, skillId)
    const skill = await prisma.skill.update({
      where: { id: skillId },
      data: {
        ...(dto.proficiency !== undefined && { proficiency: dto.proficiency }),
        ...(dto.description !== undefined && { description: dto.description }),
      },
    })
    return toSkillDto(skill)
  }

  async removeSkill(personId: string, skillId: string) {
    await this.assertSkillBelongsToPerson(personId, skillId)
    await prisma.skill.delete({ where: { id: skillId } })
  }

  // ─── TodoItems ────────────────────────────────────────────────────────────

  async getTodos(personId: string, status?: string) {
    await this.assertExists(personId)
    return prisma.todoItem.findMany({
      where: {
        personId,
        ...(status && { status }),
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    })
  }

  // ─── Internal helpers ─────────────────────────────────────────────────────

  private async assertExists(id: string) {
    const exists = await prisma.person.findUnique({ where: { id }, select: { id: true } })
    if (!exists) throw new NotFoundException(`Person ${id} not found`)
  }

  private async assertSkillBelongsToPerson(personId: string, skillId: string) {
    const skill = await prisma.skill.findFirst({ where: { id: skillId, personId } })
    if (!skill) throw new NotFoundException(`Skill ${skillId} not found for Person ${personId}`)
    return skill
  }
}
