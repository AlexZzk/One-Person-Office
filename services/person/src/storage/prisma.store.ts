import { Injectable } from '@nestjs/common'
import { IStore } from './store.interface'
import type {
  AddMemberInput,
  CognitionCreateInput,
  CognitionUpdateInput,
  CreateCompanyInput,
  CreatePersonInput,
  DbCognition,
  DbCompany,
  DbCompanyMember,
  DbCompanyWithMembers,
  DbConversation,
  DbConversationWithMessages,
  DbMessage,
  DbPersonWithRelations,
  DbSkill,
  DbTodo,
  UpdateCompanyInput,
  UpdatePersonInput,
} from './types'

const PERSON_INCLUDE = { skills: true, cognition: true } as const

@Injectable()
export class PrismaStore extends IStore {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly db: any

  constructor() {
    super()
    // 在构造函数（而非模块顶层）加载 @claw/data-access，确保仅在 PrismaStore
    // 真正被实例化时才触发 require，不影响 STORAGE_ADAPTER=file 模式的启动。
    // 使用 any 类型的中间变量让 TypeScript 跳过 @prisma/client 的类型链解析。
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const _req: any = typeof require !== 'undefined' ? require : null
    this.db = _req?.('@claw/data-access')?.prisma
    if (!this.db) {
      throw new Error(
        '[PrismaStore] 初始化失败：prisma generate 尚未执行。\n' +
        '请运行 pnpm db:push，或在 .env 中设置 STORAGE_ADAPTER=file 改用文件存储。',
      )
    }
  }

  // ── Person ─────────────────────────────────────────────────────────────────

  async createPerson(input: CreatePersonInput): Promise<DbPersonWithRelations> {
    return this.db.person.create({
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
    const persons = await this.db.person.findMany({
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
    const p = await this.db.person.findUnique({ where: { id }, include: PERSON_INCLUDE })
    return p as unknown as DbPersonWithRelations | null
  }

  async findPersonBasic(id: string): Promise<{ id: string; name: string } | null> {
    return this.db.person.findUnique({ where: { id }, select: { id: true, name: true } })
  }

  async updatePerson(
    id: string,
    data: UpdatePersonInput,
    cognition?: { create: CognitionCreateInput; update: CognitionUpdateInput },
  ): Promise<DbPersonWithRelations> {
    const p = await this.db.person.update({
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
    await this.db.person.delete({ where: { id } })
  }

  // ── Cognition ──────────────────────────────────────────────────────────────

  async findCognition(personId: string): Promise<DbCognition | null> {
    return this.db.cognition.findUnique({ where: { personId } }) as unknown as DbCognition | null
  }

  async upsertCognition(
    personId: string,
    create: CognitionCreateInput,
    update: CognitionUpdateInput,
  ): Promise<DbCognition> {
    const result = await this.db.cognition.upsert({
      where: { personId },
      create: { personId, mode: create.mode, llmProvider: create.llmProvider, llmModel: create.llmModel, llmToken: create.llmToken, ruleConfig: create.ruleConfig, ...this.extraCognitionFields(create) } as any,
      update: { ...(update.mode && { mode: update.mode }), ...(update.llmProvider !== undefined && { llmProvider: update.llmProvider }), ...(update.llmModel !== undefined && { llmModel: update.llmModel }), ...(update.llmToken !== undefined && { llmToken: update.llmToken }), ...(update.ruleConfig !== undefined && { ruleConfig: update.ruleConfig }), ...this.extraCognitionFields(update) } as any,
    })
    return result as unknown as DbCognition
  }

  async deleteCognition(personId: string): Promise<void> {
    await this.db.cognition.delete({ where: { personId } })
  }

  // ── Skills ─────────────────────────────────────────────────────────────────

  async findSkills(personId: string): Promise<DbSkill[]> {
    return this.db.skill.findMany({ where: { personId }, orderBy: { acquiredAt: 'asc' } }) as unknown as DbSkill[]
  }

  async createSkill(data: { personId: string; name: string; type: string; proficiency: number; description?: string }): Promise<DbSkill> {
    return this.db.skill.create({ data }) as unknown as DbSkill
  }

  async updateSkill(id: string, data: { proficiency?: number; description?: string }): Promise<DbSkill> {
    return this.db.skill.update({ where: { id }, data }) as unknown as DbSkill
  }

  async deleteSkill(id: string): Promise<void> {
    await this.db.skill.delete({ where: { id } })
  }

  async findSkill(id: string, personId: string): Promise<DbSkill | null> {
    return this.db.skill.findFirst({ where: { id, personId } }) as unknown as DbSkill | null
  }

  // ── Todos ──────────────────────────────────────────────────────────────────

  async findTodos(personId: string, status?: string): Promise<DbTodo[]> {
    return this.db.todoItem.findMany({
      where: { personId, ...(status && { status }) },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    }) as unknown as DbTodo[]
  }

  async createTodo(data: {
    personId: string; title: string; description?: string; priority: number;
    status: string; sourceType: string; sourceId?: string; sourcePersonId?: string | null;
    interruptable: boolean; dueAt?: Date | null
  }): Promise<DbTodo> {
    return this.db.todoItem.create({ data: data as any }) as unknown as DbTodo
  }

  // ── Conversations ──────────────────────────────────────────────────────────

  async findConversation(personId: string, sessionId: string): Promise<DbConversation | null> {
    return this.db.conversation.findFirst({ where: { personId, sessionId, status: 'active' } }) as unknown as DbConversation | null
  }

  async findConversationWithMessages(personId: string, sessionId: string): Promise<DbConversationWithMessages | null> {
    const c = await this.db.conversation.findFirst({
      where: { personId, sessionId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
    return c as unknown as DbConversationWithMessages | null
  }

  async listConversations(personId: string): Promise<DbConversationWithMessages[]> {
    const convs = await this.db.conversation.findMany({
      where: { personId },
      orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    })
    return convs as unknown as DbConversationWithMessages[]
  }

  async createConversation(data: { personId: string; sessionId: string; type: string; status: string }): Promise<DbConversation> {
    return this.db.conversation.create({ data }) as unknown as DbConversation
  }

  async touchConversation(id: string): Promise<void> {
    await this.db.conversation.update({ where: { id }, data: { updatedAt: new Date() } })
  }

  // ── Messages ───────────────────────────────────────────────────────────────

  async createMessage(data: { conversationId: string; role: string; content: string; intent?: string | null; senderPersonId?: string | null; deliveryMode: string }): Promise<DbMessage> {
    return this.db.message.create({ data: data as any }) as unknown as DbMessage
  }

  async findMessages(conversationId: string, opts?: { roles?: string[]; limit?: number; offset?: number }): Promise<DbMessage[]> {
    // offset is "from the end"; convert to skip from start using total count
    let skip: number | undefined
    if (opts?.offset) {
      const total = await this.countMessages(conversationId)
      const end = total - opts.offset
      skip = opts.limit ? Math.max(0, end - opts.limit) : 0
    }
    const msgs = await this.db.message.findMany({
      where: { conversationId, ...(opts?.roles && { role: { in: opts.roles } }) },
      orderBy: { createdAt: 'asc' },
      ...(opts?.limit && { take: opts.limit }),
      ...(skip !== undefined && { skip }),
    })
    return msgs as unknown as DbMessage[]
  }

  async countMessages(conversationId: string): Promise<number> {
    return this.db.message.count({ where: { conversationId } })
  }

  // ── Company ────────────────────────────────────────────────────────────────

  async createCompany(input: CreateCompanyInput): Promise<DbCompany> {
    return this.db.company.create({
      data: {
        name: input.name,
        description: input.description,
        industry: input.industry,
        logoUrl: input.logoUrl,
      },
    }) as unknown as DbCompany
  }

  async findCompanies(): Promise<DbCompany[]> {
    return this.db.company.findMany({
      orderBy: { createdAt: 'desc' },
    }) as unknown as DbCompany[]
  }

  async findCompany(id: string): Promise<DbCompanyWithMembers | null> {
    const c = await this.db.company.findUnique({
      where: { id },
      include: {
        members: {
          include: { person: true },
          orderBy: { joinedAt: 'asc' },
        },
      },
    })
    return c as unknown as DbCompanyWithMembers | null
  }

  async updateCompany(id: string, data: UpdateCompanyInput): Promise<DbCompany> {
    return this.db.company.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.industry !== undefined && { industry: data.industry }),
        ...(data.logoUrl !== undefined && { logoUrl: data.logoUrl }),
        ...(data.status !== undefined && { status: data.status }),
      },
    }) as unknown as DbCompany
  }

  async deleteCompany(id: string): Promise<void> {
    await this.db.company.delete({ where: { id } })
  }

  // ── CompanyMember ──────────────────────────────────────────────────────────

  async addMember(input: AddMemberInput): Promise<DbCompanyMember> {
    return this.db.companyMember.create({
      data: {
        companyId: input.companyId,
        personId: input.personId,
        role: input.role,
        title: input.title,
      },
    }) as unknown as DbCompanyMember
  }

  async updateMember(id: string, data: { role?: string; title?: string }): Promise<DbCompanyMember> {
    return this.db.companyMember.update({
      where: { id },
      data: {
        ...(data.role !== undefined && { role: data.role }),
        ...(data.title !== undefined && { title: data.title }),
      },
    }) as unknown as DbCompanyMember
  }

  async removeMember(id: string): Promise<void> {
    await this.db.companyMember.delete({ where: { id } })
  }

  async findMember(companyId: string, personId: string): Promise<DbCompanyMember | null> {
    return this.db.companyMember.findUnique({
      where: { companyId_personId: { companyId, personId } },
    }) as unknown as DbCompanyMember | null
  }

  async findMemberById(id: string): Promise<DbCompanyMember | null> {
    return this.db.companyMember.findUnique({ where: { id } }) as unknown as DbCompanyMember | null
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private extraCognitionFields(src: Partial<CognitionCreateInput & CognitionUpdateInput>) {
    return {
      ...(src.modelSource !== undefined && { modelSource: src.modelSource }),
      ...(src.customBaseUrl !== undefined && { customBaseUrl: src.customBaseUrl }),
      ...(src.customModelAlias !== undefined && { customModelAlias: src.customModelAlias }),
      ...(src.customSkipSsl !== undefined && { customSkipSsl: src.customSkipSsl }),
      ...(src.customBypassProxy !== undefined && { customBypassProxy: src.customBypassProxy }),
      ...(src.customNoProxy !== undefined && { customNoProxy: src.customNoProxy }),
      ...(src.watchProvider !== undefined && { watchProvider: src.watchProvider }),
      ...(src.watchModel !== undefined && { watchModel: src.watchModel }),
      ...(src.watchToken !== undefined && { watchToken: src.watchToken }),
      ...(src.watchBaseUrl !== undefined && { watchBaseUrl: src.watchBaseUrl }),
    }
  }
}
