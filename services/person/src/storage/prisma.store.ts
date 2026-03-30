import { Injectable } from '@nestjs/common'

// 使用运行时加载而非静态 import，避免 Prisma 类型链问题：
// @claw/data-access → @prisma/client → .prisma/client/default.d.ts
// 而 .prisma/client/ 只在执行过 prisma generate 后才存在。
// 将 require 赋值给 any 类型后，TypeScript 不会对其参数做模块路径静态解析。
// PrismaStore 仅在 STORAGE_ADAPTER=prisma 时实例化，届时 prisma generate 必然已执行。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const _req: any = typeof require !== 'undefined' ? require : null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma: any = _req?.('@claw/data-access')?.prisma ?? null
import { IStore } from './store.interface'
import type {
  CognitionCreateInput,
  CognitionUpdateInput,
  CreatePersonInput,
  DbCognition,
  DbConversation,
  DbConversationWithMessages,
  DbMessage,
  DbPersonWithRelations,
  DbSkill,
  DbTodo,
  UpdatePersonInput,
} from './types'

const PERSON_INCLUDE = { skills: true, cognition: true } as const

@Injectable()
export class PrismaStore extends IStore {
  // ── Person ─────────────────────────────────────────────────────────────────

  async createPerson(input: CreatePersonInput): Promise<DbPersonWithRelations> {
    return prisma.person.create({
      data: {
        cognitiveType: input.cognitiveType,
        name: input.name,
        role: input.role,
        avatarAssetId: input.avatarAssetId,
        backstory: input.backstory,
        personality: input.personality,
        values: input.values,
        communicationStyle: input.communicationStyle,
        skills: input.skills?.length
          ? { create: input.skills.map(s => ({ name: s.name, type: s.type, proficiency: s.proficiency, description: s.description })) }
          : undefined,
        cognition: input.cognition
          ? { create: { mode: input.cognition.mode, llmProvider: input.cognition.llmProvider, llmModel: input.cognition.llmModel, llmToken: input.cognition.llmToken, ruleConfig: input.cognition.ruleConfig } as any }
          : undefined,
      },
      include: PERSON_INCLUDE,
    }) as unknown as DbPersonWithRelations
  }

  async findPersons(filter?: { cognitiveType?: string; status?: string }): Promise<DbPersonWithRelations[]> {
    const persons = await prisma.person.findMany({
      where: {
        ...(filter?.cognitiveType && { cognitiveType: filter.cognitiveType }),
        ...(filter?.status && { status: filter.status }),
      },
      include: PERSON_INCLUDE,
      orderBy: { createdAt: 'desc' },
    })
    return persons as unknown as DbPersonWithRelations[]
  }

  async findPerson(id: string): Promise<DbPersonWithRelations | null> {
    const p = await prisma.person.findUnique({ where: { id }, include: PERSON_INCLUDE })
    return p as unknown as DbPersonWithRelations | null
  }

  async findPersonBasic(id: string): Promise<{ id: string; name: string } | null> {
    return prisma.person.findUnique({ where: { id }, select: { id: true, name: true } })
  }

  async updatePerson(
    id: string,
    data: UpdatePersonInput,
    cognition?: { create: CognitionCreateInput; update: CognitionUpdateInput },
  ): Promise<DbPersonWithRelations> {
    const p = await prisma.person.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.role !== undefined && { role: data.role }),
        ...(data.avatarAssetId !== undefined && { avatarAssetId: data.avatarAssetId }),
        ...(data.backstory !== undefined && { backstory: data.backstory }),
        ...(data.personality !== undefined && { personality: data.personality }),
        ...(data.values !== undefined && { values: data.values }),
        ...(data.communicationStyle !== undefined && { communicationStyle: data.communicationStyle }),
        ...(cognition && {
          cognition: {
            upsert: {
              create: { mode: cognition.create.mode, llmProvider: cognition.create.llmProvider, llmModel: cognition.create.llmModel, llmToken: cognition.create.llmToken, ruleConfig: cognition.create.ruleConfig } as any,
              update: {
                ...(cognition.update.mode && { mode: cognition.update.mode }),
                ...(cognition.update.llmProvider !== undefined && { llmProvider: cognition.update.llmProvider }),
                ...(cognition.update.llmModel !== undefined && { llmModel: cognition.update.llmModel }),
                ...(cognition.update.llmToken !== undefined && { llmToken: cognition.update.llmToken }),
                ...(cognition.update.ruleConfig !== undefined && { ruleConfig: cognition.update.ruleConfig }),
              } as any,
            },
          },
        }),
      },
      include: PERSON_INCLUDE,
    })
    return p as unknown as DbPersonWithRelations
  }

  async deletePerson(id: string): Promise<void> {
    await prisma.person.delete({ where: { id } })
  }

  // ── Cognition ──────────────────────────────────────────────────────────────

  async findCognition(personId: string): Promise<DbCognition | null> {
    return prisma.cognition.findUnique({ where: { personId } }) as unknown as DbCognition | null
  }

  async upsertCognition(
    personId: string,
    create: CognitionCreateInput,
    update: CognitionUpdateInput,
  ): Promise<DbCognition> {
    const result = await prisma.cognition.upsert({
      where: { personId },
      create: { personId, mode: create.mode, llmProvider: create.llmProvider, llmModel: create.llmModel, llmToken: create.llmToken, ruleConfig: create.ruleConfig, ...this.extraCognitionFields(create) } as any,
      update: { ...(update.mode && { mode: update.mode }), ...(update.llmProvider !== undefined && { llmProvider: update.llmProvider }), ...(update.llmModel !== undefined && { llmModel: update.llmModel }), ...(update.llmToken !== undefined && { llmToken: update.llmToken }), ...(update.ruleConfig !== undefined && { ruleConfig: update.ruleConfig }), ...this.extraCognitionFields(update) } as any,
    })
    return result as unknown as DbCognition
  }

  async deleteCognition(personId: string): Promise<void> {
    await prisma.cognition.delete({ where: { personId } })
  }

  // ── Skills ─────────────────────────────────────────────────────────────────

  async findSkills(personId: string): Promise<DbSkill[]> {
    return prisma.skill.findMany({ where: { personId }, orderBy: { acquiredAt: 'asc' } }) as unknown as DbSkill[]
  }

  async createSkill(data: { personId: string; name: string; type: string; proficiency: number; description?: string }): Promise<DbSkill> {
    return prisma.skill.create({ data }) as unknown as DbSkill
  }

  async updateSkill(id: string, data: { proficiency?: number; description?: string }): Promise<DbSkill> {
    return prisma.skill.update({ where: { id }, data }) as unknown as DbSkill
  }

  async deleteSkill(id: string): Promise<void> {
    await prisma.skill.delete({ where: { id } })
  }

  async findSkill(id: string, personId: string): Promise<DbSkill | null> {
    return prisma.skill.findFirst({ where: { id, personId } }) as unknown as DbSkill | null
  }

  // ── Todos ──────────────────────────────────────────────────────────────────

  async findTodos(personId: string, status?: string): Promise<DbTodo[]> {
    return prisma.todoItem.findMany({
      where: { personId, ...(status && { status }) },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    }) as unknown as DbTodo[]
  }

  async createTodo(data: {
    personId: string; title: string; description?: string; priority: number;
    status: string; sourceType: string; sourceId?: string; sourcePersonId?: string | null;
    interruptable: boolean; dueAt?: Date | null
  }): Promise<DbTodo> {
    return prisma.todoItem.create({ data: data as any }) as unknown as DbTodo
  }

  // ── Conversations ──────────────────────────────────────────────────────────

  async findConversation(personId: string, sessionId: string): Promise<DbConversation | null> {
    return prisma.conversation.findFirst({ where: { personId, sessionId, status: 'active' } }) as unknown as DbConversation | null
  }

  async findConversationWithMessages(personId: string, sessionId: string): Promise<DbConversationWithMessages | null> {
    const c = await prisma.conversation.findFirst({
      where: { personId, sessionId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
    return c as unknown as DbConversationWithMessages | null
  }

  async listConversations(personId: string): Promise<DbConversationWithMessages[]> {
    const convs = await prisma.conversation.findMany({
      where: { personId },
      orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    })
    return convs as unknown as DbConversationWithMessages[]
  }

  async createConversation(data: { personId: string; sessionId: string; type: string; status: string }): Promise<DbConversation> {
    return prisma.conversation.create({ data }) as unknown as DbConversation
  }

  async touchConversation(id: string): Promise<void> {
    await prisma.conversation.update({ where: { id }, data: { updatedAt: new Date() } })
  }

  // ── Messages ───────────────────────────────────────────────────────────────

  async createMessage(data: { conversationId: string; role: string; content: string; intent?: string | null; senderPersonId?: string | null; deliveryMode: string }): Promise<DbMessage> {
    return prisma.message.create({ data: data as any }) as unknown as DbMessage
  }

  async findMessages(conversationId: string, opts?: { roles?: string[]; limit?: number }): Promise<DbMessage[]> {
    const msgs = await prisma.message.findMany({
      where: { conversationId, ...(opts?.roles && { role: { in: opts.roles } }) },
      orderBy: { createdAt: 'asc' },
      ...(opts?.limit && { take: opts.limit }),
    })
    return msgs as unknown as DbMessage[]
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private extraCognitionFields(src: Partial<CognitionCreateInput & CognitionUpdateInput>) {
    return {
      ...(src.modelSource !== undefined && { modelSource: src.modelSource }),
      ...(src.customBaseUrl !== undefined && { customBaseUrl: src.customBaseUrl }),
      ...(src.customModelAlias !== undefined && { customModelAlias: src.customModelAlias }),
      ...(src.customSkipSsl !== undefined && { customSkipSsl: src.customSkipSsl }),
      ...(src.customBypassProxy !== undefined && { customBypassProxy: src.customBypassProxy }),
      ...(src.watchProvider !== undefined && { watchProvider: src.watchProvider }),
      ...(src.watchModel !== undefined && { watchModel: src.watchModel }),
      ...(src.watchToken !== undefined && { watchToken: src.watchToken }),
      ...(src.watchBaseUrl !== undefined && { watchBaseUrl: src.watchBaseUrl }),
    }
  }
}
