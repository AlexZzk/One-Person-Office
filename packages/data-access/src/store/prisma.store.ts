// =============================================================================
// R6 存储层合并: 本文件由 person / company / worker-engine 三服务的 types.ts
// 合并而来 (公司版为基底, 同名分歧取最宽版本)。三服务通过 shim 复用同一份定义。
// =============================================================================

import { Injectable } from '@nestjs/common'
import { IStore } from './store.interface'
import type {
  AddMemberInput,
  CognitionCreateInput,
  CognitionUpdateInput,
  CreateChatInput,
  CreateChatMessageInput,
  CreateCompanyInput,
  CreateEpisodicMemoryInput,
  CreatePersonInput,
  CreateReflectionRecordInput,
  CreateWorkspaceCommitInput,
  CreateWorkspacePushRequestInput,
  CreateWorkspaceSnapshotInput,
  DbChat,
  DbChatMessage,
  DbChatParticipant,
  DbChatSession,
  DbChatWithDetails,
  DbCognition,
  DbCompany,
  DbCompanyMember,
  DbCompanyWithMembers,
  DbEpisodicMemory,
  DbPersonToolAuth,
  DbPersonWithRelations,
  DbReflectionRecord,
  DbTodo,
  DbTool,
  DbWorkspaceCommit,
  DbWorkspacePushRequest,
  DbWorkspaceReview,
  DbWorkspaceSnapshot,
  UpdateCompanyInput,
  UpdatePersonInput,
  UpsertToolInput,
} from './types'

const PERSON_INCLUDE = { cognition: true } as const

@Injectable()
export class PrismaStore extends IStore {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly db: any

  constructor() {
    super()
    // 惰性加载 Prisma 客户端: 仅在 PrismaStore 真正被实例化时初始化,
    // 不影响 STORAGE_ADAPTER=file 模式的启动 (那时 @prisma/client 可能尚未 generate)。
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      this.db = require('../client').getPrismaClient()
    } catch {
      this.db = null
    }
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
        // AI/ROBOT persons start in 'idle' so the worker-engine can immediately schedule their todos
        activityStatus: input.cognitiveType !== 'HUMAN' ? 'idle' : 'offline',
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
        ...(data.memoryEnabled !== undefined && { memoryEnabled: data.memoryEnabled }),
        ...(data.reflectionEnabled !== undefined && { reflectionEnabled: data.reflectionEnabled }),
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
    const createData: any = {
      personId,
      mode: create.mode,
      llmProvider: create.llmProvider,
      llmModel: create.llmModel,
      llmToken: create.llmToken,
      ruleConfig: create.ruleConfig,
      ...this.extraCognitionFields(create),
    }
    const updateData: any = {
      ...(update.mode && { mode: update.mode }),
      ...(update.llmProvider !== undefined && { llmProvider: update.llmProvider }),
      ...(update.llmModel !== undefined && { llmModel: update.llmModel }),
      ...(update.llmToken !== undefined && { llmToken: update.llmToken }),
      ...(update.ruleConfig !== undefined && { ruleConfig: update.ruleConfig }),
      ...this.extraCognitionFields(update),
    }
    try {
      return await this.db.cognition.upsert({ where: { personId }, create: createData, update: updateData }) as unknown as DbCognition
    } catch (err: any) {
      // M5.x: stale Prisma client 没 companyLlmConfigId 字段时, 剥离重试 — 让其他
      // 字段 (custom auth token 之类) 仍能保存. 用户应跑 pnpm db:push 修根因.
      const msg = err?.message ?? ''
      if (msg.includes('companyLlmConfigId')) {
        delete createData.companyLlmConfigId
        delete updateData.companyLlmConfigId
        console.warn('[upsertCognition] Prisma client missing companyLlmConfigId field; stripped and retried. Run `pnpm db:push` to fix.')
        return await this.db.cognition.upsert({ where: { personId }, create: createData, update: updateData }) as unknown as DbCognition
      }
      throw err
    }
  }

  async deleteCognition(personId: string): Promise<void> {
    await this.db.cognition.delete({ where: { personId } })
  }

  // ── Todos ──────────────────────────────────────────────────────────────────

  async findTodoById(id: string): Promise<DbTodo | null> {
    return this.db.todoItem.findUnique({ where: { id } }) as unknown as DbTodo | null
  }

  async findTodos(personId: string, status?: string): Promise<DbTodo[]> {
    return this.db.todoItem.findMany({
      where: { personId, ...(status && { status }) },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    }) as unknown as DbTodo[]
  }

  async findTodosByPersonIds(
    personIds: string[],
    opts?: { excludeTerminal?: boolean },
  ): Promise<DbTodo[]> {
    if (!personIds.length) return []
    const terminal = ['done', 'cancelled', 'deferred']
    return this.db.todoItem.findMany({
      where: {
        personId: { in: personIds },
        ...(opts?.excludeTerminal ? { status: { notIn: terminal } } : {}),
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    }) as unknown as DbTodo[]
  }

  async createTodo(data: {
    personId: string; title: string; description?: string; priority: number;
    status: string; sourceType: string; sourceId?: string; sourcePersonId?: string | null;
    chatId?: string | null; sessionId?: string | null; projectId?: string | null;
    requirementId?: string | null; codeRepoId?: string | null;
    parentTodoId?: string | null; delegatedByPersonId?: string | null;
    waitingForTodoIds?: string; blockedReason?: string | null; blockedDetail?: string | null;
    interruptable: boolean; dueAt?: Date | null; waitingChatId?: string | null;
    waitingForPersonId?: string | null;
    branch?: string | null;
  }): Promise<DbTodo> {
    return this.db.todoItem.create({ data: data as any }) as unknown as DbTodo
  }

  async updateTodo(id: string, data: {
    status?: string; startedAt?: Date | null; completedAt?: Date | null;
    waitingChatId?: string | null; waitingForPersonId?: string | null;
    waitingForTodoIds?: string; blockedReason?: string | null; blockedDetail?: string | null;
    chatId?: string | null; sessionId?: string | null;
    branch?: string | null;
    projectId?: string | null; requirementId?: string | null; codeRepoId?: string | null;
    dueAt?: Date | null;
  }): Promise<DbTodo> {
    return this.db.todoItem.update({ where: { id }, data: data as any }) as unknown as DbTodo
  }

  // ── Person Activity (Worker Engine) ───────────────────────────────────────

  async updatePersonActivity(id: string, data: {
    activityStatus: string; currentActivity?: string | null; isOnline?: boolean; lastSeenAt?: Date
  }): Promise<void> {
    await this.db.person.update({ where: { id }, data: data as any })
  }

  // ── Company ────────────────────────────────────────────────────────────────

  async createCompany(input: CreateCompanyInput): Promise<DbCompany> {
    return this.db.company.create({
      data: {
        name: input.name,
        description: input.description,
        industry: input.industry,
        logoUrl: input.logoUrl,
        sharedWorkspacePath: input.sharedWorkspacePath,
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
        ...(data.sharedWorkspacePath !== undefined && { sharedWorkspacePath: data.sharedWorkspacePath }),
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
        workspacePath: input.workspacePath,
      },
    }) as unknown as DbCompanyMember
  }

  async updateMember(id: string, data: { role?: string; title?: string; workspacePath?: string }): Promise<DbCompanyMember> {
    return this.db.companyMember.update({
      where: { id },
      data: {
        ...(data.role !== undefined && { role: data.role }),
        ...(data.title !== undefined && { title: data.title }),
        ...(data.workspacePath !== undefined && { workspacePath: data.workspacePath }),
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

  async findPersonCompanies(personId: string): Promise<DbCompanyMember[]> {
    return this.db.companyMember.findMany({ where: { personId } }) as unknown as DbCompanyMember[]
  }

  async findCompanyGroupChat(companyId: string): Promise<DbChatWithDetails | null> {
    const chat = await this.db.chat.findFirst({
      where: { companyId },
      include: this.CHAT_WITH_DETAILS,
    })
    return chat as unknown as DbChatWithDetails | null
  }

  // ── Workspace collaboration ────────────────────────────────────────────────

  async createWorkspaceSnapshot(input: CreateWorkspaceSnapshotInput): Promise<DbWorkspaceSnapshot> {
    return this.db.workspaceSnapshot.create({
      data: {
        companyId: input.companyId,
        personId: input.personId,
        refName: input.refName,
        baseSnapshotId: input.baseSnapshotId,
      },
    }) as unknown as DbWorkspaceSnapshot
  }

  async findLatestWorkspaceSnapshot(companyId: string, refName: string): Promise<DbWorkspaceSnapshot | null> {
    return this.db.workspaceSnapshot.findFirst({
      where: { companyId, refName },
      orderBy: { createdAt: 'desc' },
    }) as unknown as DbWorkspaceSnapshot | null
  }

  async createWorkspaceCommit(input: CreateWorkspaceCommitInput): Promise<DbWorkspaceCommit> {
    return this.db.workspaceCommit.create({
      data: {
        companyId: input.companyId,
        personId: input.personId,
        projectPath: input.projectPath,
        branch: input.branch,
        message: input.message,
        changedFiles: JSON.stringify(input.changedFiles ?? []),
        taskId: input.taskId,
      },
    }) as unknown as DbWorkspaceCommit
  }

  async findWorkspaceCommitsByBranch(companyId: string, personId: string, branch: string): Promise<DbWorkspaceCommit[]> {
    return this.db.workspaceCommit.findMany({
      where: { companyId, personId, branch },
      orderBy: { createdAt: 'desc' },
    }) as unknown as DbWorkspaceCommit[]
  }

  async createWorkspacePushRequest(input: CreateWorkspacePushRequestInput): Promise<DbWorkspacePushRequest> {
    return this.db.workspacePushRequest.create({
      data: {
        companyId: input.companyId,
        personId: input.personId,
        codeRepoId: input.codeRepoId ?? null,
        projectId: input.projectId ?? null,
        projectPath: input.projectPath,
        sourceBranch: input.sourceBranch,
        targetRef: input.targetRef,
        taskId: input.taskId ?? null,
        summary: input.summary,
      },
    }) as unknown as DbWorkspacePushRequest
  }

  async listWorkspacePushRequests(companyId: string, status?: string): Promise<DbWorkspacePushRequest[]> {
    return this.db.workspacePushRequest.findMany({
      where: { companyId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
    }) as unknown as DbWorkspacePushRequest[]
  }

  async listAllWorkspacePushRequests(filter?: { companyId?: string; status?: string; projectPath?: string; personId?: string; projectId?: string; sourceBranch?: string }): Promise<DbWorkspacePushRequest[]> {
    return this.db.workspacePushRequest.findMany({
      where: {
        ...(filter?.companyId ? { companyId: filter.companyId } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.projectPath ? { projectPath: filter.projectPath } : {}),
        ...(filter?.personId ? { personId: filter.personId } : {}),
        ...(filter?.projectId ? { projectId: filter.projectId } : {}),
        ...(filter?.sourceBranch ? { sourceBranch: filter.sourceBranch } : {}),
      },
      orderBy: { createdAt: 'desc' },
    }) as unknown as DbWorkspacePushRequest[]
  }

  async findWorkspacePushRequest(id: string): Promise<DbWorkspacePushRequest | null> {
    return this.db.workspacePushRequest.findUnique({ where: { id } }) as unknown as DbWorkspacePushRequest | null
  }

  async updateWorkspacePushRequest(
    id: string,
    data: Partial<{
      status: string
      reviewComment: string | null
      reviewedByPersonId: string | null
      reviewedAt: Date | null
      mergedByPersonId: string | null
      mergedAt: Date | null
    }>,
  ): Promise<DbWorkspacePushRequest> {
    return this.db.workspacePushRequest.update({
      where: { id },
      data,
    }) as unknown as DbWorkspacePushRequest
  }

  async createWorkspaceReview(data: {
    companyId: string
    pushRequestId: string
    reviewerPersonId: string
    decision: string
    comment?: string | null
  }): Promise<DbWorkspaceReview> {
    return this.db.workspaceReview.create({
      data: {
        companyId: data.companyId,
        pushRequestId: data.pushRequestId,
        reviewerPersonId: data.reviewerPersonId,
        decision: data.decision,
        comment: data.comment,
      },
    }) as unknown as DbWorkspaceReview
  }

  async listWorkspaceReviews(pushRequestId: string): Promise<DbWorkspaceReview[]> {
    return this.db.workspaceReview.findMany({
      where: { pushRequestId },
      orderBy: { createdAt: 'asc' },
    }) as unknown as DbWorkspaceReview[]
  }

  // ── Chat ───────────────────────────────────────────────────────────────────

  private readonly CHAT_WITH_DETAILS = {
    participants: { include: { person: true }, orderBy: { joinedAt: 'asc' } },
    sessions: { orderBy: { createdAt: 'asc' } },
    messages: { orderBy: { createdAt: 'desc' }, take: 1 },
  } as const

  async findDirectChat(personAId: string, personBId: string): Promise<DbChat | null> {
    // Find a direct chat where both persons are participants
    const chat = await this.db.chat.findFirst({
      where: {
        type: 'direct',
        participants: {
          every: { personId: { in: [personAId, personBId] } },
        },
        AND: [
          { participants: { some: { personId: personAId } } },
          { participants: { some: { personId: personBId } } },
        ],
      },
    })
    return chat as unknown as DbChat | null
  }

  async createChat(input: CreateChatInput): Promise<DbChatWithDetails> {
    const chat = await this.db.chat.create({
      data: {
        type: input.type,
        name: input.name ?? null,
        ...(input.companyId ? { companyId: input.companyId } : {}),
        ...(input.projectId ? { projectId: input.projectId } : {}),
        participants: {
          create: input.participantIds.map((pid, i) => ({
            personId: pid,
            role: i === 0 ? 'admin' : 'member',
          })),
        },
        ...(input.type === 'direct' && input.initialSessionTopic ? {
          sessions: {
            create: [{
              topic: input.initialSessionTopic,
              status: 'active',
              createdByPersonId: input.createdByPersonId,
              ...(input.initialSessionProjectId ? { projectId: input.initialSessionProjectId } : {}),
            }],
          },
        } : {}),
      },
      include: this.CHAT_WITH_DETAILS,
    })
    return chat as unknown as DbChatWithDetails
  }

  async findChat(id: string): Promise<DbChatWithDetails | null> {
    const chat = await this.db.chat.findUnique({
      where: { id },
      include: this.CHAT_WITH_DETAILS,
    })
    return chat as unknown as DbChatWithDetails | null
  }

  async listChats(personId?: string): Promise<DbChatWithDetails[]> {
    const chats = await this.db.chat.findMany({
      where: personId ? { participants: { some: { personId } } } : undefined,
      include: this.CHAT_WITH_DETAILS,
      orderBy: { updatedAt: 'desc' },
    })
    return chats as unknown as DbChatWithDetails[]
  }

  async updateChat(id: string, data: { name?: string; type?: string; projectId?: string | null }): Promise<DbChat> {
    return this.db.chat.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.type !== undefined && { type: data.type }),
        ...(data.projectId !== undefined && { projectId: data.projectId }),
      },
    }) as unknown as DbChat
  }

  async addChatParticipant(chatId: string, personId: string, role = 'member'): Promise<DbChatParticipant> {
    return this.db.chatParticipant.create({ data: { chatId, personId, role } }) as unknown as DbChatParticipant
  }

  async removeChatParticipant(chatId: string, personId: string): Promise<void> {
    await this.db.chatParticipant.deleteMany({ where: { chatId, personId } })
  }

  async findChatParticipant(chatId: string, personId: string): Promise<DbChatParticipant | null> {
    return this.db.chatParticipant.findUnique({
      where: { chatId_personId: { chatId, personId } },
    }) as unknown as DbChatParticipant | null
  }

  async createChatSession(data: { chatId: string; topic: string; createdByPersonId: string; projectId?: string | null }): Promise<DbChatSession> {
    return this.db.chatSession.create({ data: { ...data, status: 'active' } as any }) as unknown as DbChatSession
  }

  async findChatSessions(chatId: string): Promise<DbChatSession[]> {
    return this.db.chatSession.findMany({ where: { chatId }, orderBy: { createdAt: 'asc' } }) as unknown as DbChatSession[]
  }

  async updateChatSession(sessionId: string, data: { topic?: string; projectId?: string | null }): Promise<DbChatSession> {
    return this.db.chatSession.update({
      where: { id: sessionId },
      data: {
        ...(data.topic !== undefined && { topic: data.topic }),
        ...(data.projectId !== undefined && { projectId: data.projectId }),
      },
    }) as unknown as DbChatSession
  }

  async closeChatSession(sessionId: string): Promise<DbChatSession> {
    return this.db.chatSession.update({ where: { id: sessionId }, data: { status: 'closed', closedAt: new Date() } }) as unknown as DbChatSession
  }

  async createChatMessage(input: CreateChatMessageInput): Promise<DbChatMessage> {
    return this.db.chatMessage.create({
      data: {
        chatId: input.chatId,
        sessionId: input.sessionId ?? null,
        fromPersonId: input.fromPersonId,
        toPersonId: input.toPersonId ?? null,
        content: input.content,
        intent: input.intent ?? null,
        mentionedIds: JSON.stringify(input.mentionedIds ?? []),
        relayDepth: input.relayDepth ?? 0,
        metadata: input.metadata ?? null,
      },
    }) as unknown as DbChatMessage
  }

  async findChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }): Promise<DbChatMessage[]> {
    let skip: number | undefined
    if (opts?.offset) {
      const total = await this.countChatMessages(chatId, opts.sessionId)
      const end = total - opts.offset
      skip = opts.limit ? Math.max(0, end - opts.limit) : 0
    }
    const msgs = await this.db.chatMessage.findMany({
      where: { chatId, ...(opts?.sessionId !== undefined && { sessionId: opts.sessionId }) },
      orderBy: { createdAt: 'asc' },
      ...(opts?.limit && { take: opts.limit }),
      ...(skip !== undefined && { skip }),
    })
    return msgs as unknown as DbChatMessage[]
  }

  async countChatMessages(chatId: string, sessionId?: string): Promise<number> {
    return this.db.chatMessage.count({ where: { chatId, ...(sessionId !== undefined && { sessionId }) } })
  }

  async findChatsByProjectId(projectId: string): Promise<DbChat[]> {
    return this.db.chat.findMany({
      where: { projectId },
      orderBy: { updatedAt: 'desc' },
    }) as unknown as DbChat[]
  }

  async touchChat(id: string): Promise<void> {
    await this.db.chat.update({ where: { id }, data: { updatedAt: new Date() } })
  }

  async clearAllCompanies(): Promise<void> {
    await this.db.company.deleteMany({})
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private extraCognitionFields(src: Partial<CognitionCreateInput & CognitionUpdateInput>) {
    // 切回 personal 时 FE 显式传 '' 清空 companyLlmConfigId; 转成 null 让 Prisma 实际清表.
    // 同时 undefined / '' 都不写入, 防止 stale Prisma client (未 db:push) 抛 "Unknown argument".
    const companyLlmCfg =
      src.companyLlmConfigId === undefined
        ? undefined
        : src.companyLlmConfigId === ''
          ? null
          : src.companyLlmConfigId
    return {
      ...(src.modelSource !== undefined && { modelSource: src.modelSource }),
      ...(companyLlmCfg !== undefined && { companyLlmConfigId: companyLlmCfg }),
      ...(src.customBaseUrl !== undefined && { customBaseUrl: src.customBaseUrl }),
      ...(src.customAuthToken !== undefined && { customAuthToken: src.customAuthToken }),
      ...(src.customModelAlias !== undefined && { customModelAlias: src.customModelAlias }),
      ...(src.customSkipSsl !== undefined && { customSkipSsl: src.customSkipSsl }),
      ...(src.customBypassProxy !== undefined && { customBypassProxy: src.customBypassProxy }),
      ...(src.customNoProxy !== undefined && { customNoProxy: src.customNoProxy }),
      ...(src.llmTimeoutMs !== undefined && { llmTimeoutMs: src.llmTimeoutMs }),
      ...(src.llmMaxTokens !== undefined && { llmMaxTokens: src.llmMaxTokens }),
      ...(src.watchProvider !== undefined && { watchProvider: src.watchProvider }),
      ...(src.watchModel !== undefined && { watchModel: src.watchModel }),
      ...(src.watchToken !== undefined && { watchToken: src.watchToken }),
      ...(src.watchBaseUrl !== undefined && { watchBaseUrl: src.watchBaseUrl }),
      // Phase E2: Embedding config
      ...(src.embeddingProvider !== undefined && { embeddingProvider: src.embeddingProvider }),
      ...(src.embeddingModel !== undefined && { embeddingModel: src.embeddingModel }),
      ...(src.embeddingToken !== undefined && { embeddingToken: src.embeddingToken }),
      ...(src.embeddingBaseUrl !== undefined && { embeddingBaseUrl: src.embeddingBaseUrl }),
    }
  }

  // ── Episodic Memory (Phase E2) ─────────────────────────────────────────────

  private _vectorAvailable: boolean | null = null

  async isVectorAvailable(): Promise<boolean> {
    if (this._vectorAvailable !== null) return this._vectorAvailable
    try {
      await this.db.$queryRaw`SELECT 1 FROM episodic_memories LIMIT 1`
      this._vectorAvailable = true
    } catch {
      this._vectorAvailable = false
    }
    return this._vectorAvailable
  }

  async createEpisodicMemory(input: CreateEpisodicMemoryInput): Promise<DbEpisodicMemory> {
    // Create without embedding first (Prisma ORM handles ID generation)
    const record = await this.db.episodicMemory.create({
      data: {
        personId: input.personId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        chatId: input.chatId ?? null,
        summary: input.summary,
        importance: input.importance ?? 0.5,
      },
    })

    // If embedding vector provided, set it via raw SQL (Unsupported type)
    if (input.embedding?.length) {
      const vectorStr = `[${input.embedding.join(',')}]`
      await this.db.$executeRaw`
        UPDATE episodic_memories SET embedding = ${vectorStr}::vector WHERE id = ${record.id}
      `
    }

    return record as unknown as DbEpisodicMemory
  }

  async searchEpisodicMemoriesByVector(
    personId: string,
    embedding: number[],
    topK = 5,
  ): Promise<DbEpisodicMemory[]> {
    const available = await this.isVectorAvailable()
    if (!available) return []

    const vectorStr = `[${embedding.join(',')}]`
    const results = await this.db.$queryRaw`
      SELECT
        id,
        person_id      AS "personId",
        source_type    AS "sourceType",
        source_id      AS "sourceId",
        chat_id        AS "chatId",
        summary,
        importance,
        access_count   AS "accessCount",
        accessed_at    AS "accessedAt",
        created_at     AS "createdAt"
      FROM episodic_memories
      WHERE person_id = ${personId}
        AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vectorStr}::vector
      LIMIT ${topK}
    `
    return results as unknown as DbEpisodicMemory[]
  }

  async findEpisodicMemories(personId: string, limit = 20): Promise<DbEpisodicMemory[]> {
    const records = await this.db.episodicMemory.findMany({
      where: { personId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    return records as unknown as DbEpisodicMemory[]
  }

  // ── Reflection (Phase E3) ──────────────────────────────────────────────────

  async createReflectionRecord(input: CreateReflectionRecordInput): Promise<DbReflectionRecord> {
    const record = await this.db.reflectionRecord.create({
      data: {
        personId:    input.personId,
        sourceType:  input.sourceType,
        sourceId:    input.sourceId,
        chatId:      input.chatId ?? null,
        summary:     input.summary,
        insights:    JSON.stringify(input.insights),
        rawOutput:   input.rawOutput ?? null,
      },
    })
    return record as unknown as DbReflectionRecord
  }

  async findReflectionRecords(personId: string, limit = 20): Promise<DbReflectionRecord[]> {
    const records = await this.db.reflectionRecord.findMany({
      where: { personId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    return records as unknown as DbReflectionRecord[]
  }

  // ── Tool management ───────────────────────────────────────────────────────

  async findTools(): Promise<DbTool[]> {
    return this.db.tool.findMany() as unknown as DbTool[]
  }

  async findToolById(id: string): Promise<DbTool | null> {
    // Try by cuid first, then by handler (toolId may be a handler string from file-mode callers)
    const byId = await this.db.tool.findUnique({ where: { id } }).catch(() => null)
    if (byId) return byId as unknown as DbTool
    return this.db.tool.findFirst({ where: { handler: id } }) as unknown as DbTool | null
  }

  async findToolByHandler(handler: string): Promise<DbTool | null> {
    return this.db.tool.findFirst({ where: { handler } }) as unknown as DbTool | null
  }

  async upsertToolByHandler(data: UpsertToolInput): Promise<DbTool> {
    const existing = await this.db.tool.findFirst({ where: { handler: data.handler } })
    if (existing) return existing as unknown as DbTool
    return this.db.tool.create({
      data: {
        name: data.name, type: data.type, description: data.description,
        version: data.version ?? '1.0.0', handler: data.handler,
        handlerType: data.handlerType ?? 'builtin',
        handlerUrl: data.handlerUrl ?? null,
        inputSchema: JSON.stringify(data.inputSchema ?? {}),
        outputSchema: JSON.stringify(data.outputSchema ?? {}),
        configSchema: JSON.stringify(data.configSchema ?? {}),
        config: JSON.stringify(data.config ?? {}),
        enabled: data.enabled ?? true,
        builtIn: data.builtIn ?? true,
      },
    }) as unknown as DbTool
  }

  async createTool(data: UpsertToolInput): Promise<DbTool> {
    return this.db.tool.create({
      data: {
        name: data.name, type: data.type, description: data.description,
        version: data.version ?? '1.0.0', handler: data.handler,
        handlerType: data.handlerType ?? 'builtin',
        handlerUrl: data.handlerUrl ?? null,
        inputSchema: JSON.stringify(data.inputSchema ?? {}),
        outputSchema: JSON.stringify(data.outputSchema ?? {}),
        configSchema: JSON.stringify(data.configSchema ?? {}),
        config: JSON.stringify(data.config ?? {}),
        enabled: data.enabled ?? true,
        builtIn: data.builtIn ?? false,
      },
    }) as unknown as DbTool
  }

  async updateToolById(id: string, data: Partial<UpsertToolInput>): Promise<DbTool> {
    const updateData: Record<string, unknown> = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.description !== undefined) updateData.description = data.description
    if (data.enabled !== undefined) updateData.enabled = data.enabled
    if (data.handlerUrl !== undefined) updateData.handlerUrl = data.handlerUrl
    if (data.config !== undefined) updateData.config = JSON.stringify(data.config)
    return this.db.tool.update({ where: { id }, data: updateData }) as unknown as DbTool
  }

  async deleteToolById(id: string): Promise<void> {
    await this.db.tool.delete({ where: { id } })
  }

  // ── Tool authorization ────────────────────────────────────────────────────

  async findPersonToolAuths(personId: string): Promise<Array<DbPersonToolAuth & { tool: DbTool }>> {
    const auths = await this.db.personToolAuthorization.findMany({
      where: { personId },
      include: { tool: true },
    })
    return auths as unknown as Array<DbPersonToolAuth & { tool: DbTool }>
  }

  async getPersonToolAuth(personId: string, toolId: string): Promise<DbPersonToolAuth | null> {
    // toolId may be a cuid or a handler string
    let auth = await this.db.personToolAuthorization.findFirst({ where: { personId, toolId } }).catch(() => null)
    if (!auth) {
      const tool = await this.db.tool.findFirst({ where: { handler: toolId } }).catch(() => null)
      if (tool) {
        auth = await this.db.personToolAuthorization.findFirst({ where: { personId, toolId: tool.id } }).catch(() => null)
      }
    }
    return auth as unknown as DbPersonToolAuth | null
  }

  async upsertPersonToolAuth(personId: string, toolId: string, config: Record<string, unknown>): Promise<void> {
    // Resolve handler → cuid if needed
    let resolvedId = toolId
    const byId = await this.db.tool.findUnique({ where: { id: toolId } }).catch(() => null)
    if (!byId) {
      const byHandler = await this.db.tool.findFirst({ where: { handler: toolId } }).catch(() => null)
      if (byHandler) resolvedId = byHandler.id
    }
    const configJson = JSON.stringify(config)
    await this.db.personToolAuthorization.upsert({
      where: { personId_toolId: { personId, toolId: resolvedId } },
      create: { personId, toolId: resolvedId, config: configJson },
      update: { config: configJson },
    })
  }

  async deletePersonToolAuth(personId: string, toolId: string): Promise<void> {
    let resolvedId = toolId
    const byId = await this.db.tool.findUnique({ where: { id: toolId } }).catch(() => null)
    if (!byId) {
      const byHandler = await this.db.tool.findFirst({ where: { handler: toolId } }).catch(() => null)
      if (byHandler) resolvedId = byHandler.id
    }
    await this.db.personToolAuthorization.deleteMany({ where: { personId, toolId: resolvedId } })
  }

  // ── Project (Phase P1) ─────────────────────────────────────────────────────

  async createProject(input: import('./types').CreateProjectInput): Promise<import('./types').DbProject> {
    return this.db.project.create({ data: { companyId: input.companyId, name: input.name, description: input.description, createdByPersonId: input.createdByPersonId } }) as unknown as import('./types').DbProject
  }

  async findProjects(companyId: string, status?: string): Promise<import('./types').DbProject[]> {
    return this.db.project.findMany({ where: { companyId, ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' } }) as unknown as import('./types').DbProject[]
  }

  async findProject(id: string): Promise<import('./types').DbProject | null> {
    return this.db.project.findUnique({ where: { id } }) as unknown as import('./types').DbProject | null
  }

  async updateProject(id: string, data: { name?: string; description?: string; status?: string; archiveTagName?: string | null }): Promise<import('./types').DbProject> {
    return this.db.project.update({ where: { id }, data: data as any }) as unknown as import('./types').DbProject
  }

  async deleteProject(id: string): Promise<void> {
    await this.db.project.delete({ where: { id } })
  }

  // M0.5: ProjectDocument / PersonalProjectCopy / PersonalDocument 已删除
  // (git 单轨制,所有项目内容存于文件系统;通过 listProjectFiles 等 API 操作)

  // ── BehaviorLog (M2.5) ───────────────────────────────────────────────────

  async createBehaviorLog(input: { personId: string; behaviorType: string; triggeredBy: string; result?: string | null }): Promise<void> {
    await this.db.behaviorLog.create({
      data: {
        personId: input.personId,
        behaviorType: input.behaviorType,
        triggeredBy: input.triggeredBy,
        result: input.result ?? null,
      },
    })
  }

  async findBehaviorLogs(personId: string, limit = 50) {
    return this.db.behaviorLog.findMany({
      where: { personId },
      orderBy: { executedAt: 'desc' },
      take: limit,
    })
  }

  async findBehaviorLogsByPersonIds(personIds: string[], limit = 30) {
    if (personIds.length === 0) return []
    return this.db.behaviorLog.findMany({
      where: { personId: { in: personIds } },
      orderBy: { executedAt: 'desc' },
      take: limit,
    })
  }

  // ── Company-level Tool authorization (M2.5) ─────────────────────────────

  async upsertCompanyToolAuth(companyId: string, toolId: string, config: Record<string, unknown>): Promise<void> {
    let resolvedId = toolId
    const byHandler = await this.db.tool.findFirst({ where: { handler: toolId } }).catch(() => null)
    if (byHandler) resolvedId = byHandler.id
    const configJson = JSON.stringify(config)
    await this.db.companyToolAuthorization.upsert({
      where: { companyId_toolId: { companyId, toolId: resolvedId } },
      create: { companyId, toolId: resolvedId, config: configJson },
      update: { config: configJson },
    })
  }

  async deleteCompanyToolAuth(companyId: string, toolId: string): Promise<void> {
    let resolvedId = toolId
    const byHandler = await this.db.tool.findFirst({ where: { handler: toolId } }).catch(() => null)
    if (byHandler) resolvedId = byHandler.id
    await this.db.companyToolAuthorization.deleteMany({ where: { companyId, toolId: resolvedId } })
  }

  async findCompanyToolAuths(companyId: string) {
    const auths = await this.db.companyToolAuthorization.findMany({
      where: { companyId },
      orderBy: { grantedAt: 'desc' },
    })
    if (!auths.length) return []
    const toolIds = auths.map((a: any) => a.toolId)
    const tools = await this.db.tool.findMany({ where: { id: { in: toolIds } } })
    const byId = new Map<string, any>(tools.map((t: any) => [t.id, t]))
    return auths
      .map((a: any) => {
        const tool = byId.get(a.toolId) ?? { id: a.toolId, name: a.toolId, handler: a.toolId, type: 'config', description: 'system config', configSchema: '{}' }
        return { companyId: a.companyId, toolId: a.toolId, config: a.config, grantedAt: a.grantedAt, tool }
      })
      .filter(Boolean) as any[]
  }

  // ── PersonRelationship (M4.1) ─────────────────────────────────────────

  async bumpRelationship(fromPersonId: string, toPersonId: string, trustDelta: number): Promise<void> {
    if (fromPersonId === toPersonId) return
    const now = new Date()
    await this.db.$transaction(async (tx: any) => {
      const existing = await tx.personRelationship.findUnique({
        where: { fromPersonId_toPersonId: { fromPersonId, toPersonId } },
      }).catch(() => null)
      if (existing) {
        const next = Math.max(-100, Math.min(100, (existing.trustScore ?? 0) + trustDelta))
        await tx.personRelationship.update({
          where: { fromPersonId_toPersonId: { fromPersonId, toPersonId } },
          data: { trustScore: next, collaborationCount: { increment: 1 }, lastInteractionAt: now },
        })
      } else {
        await tx.personRelationship.create({
          data: {
            fromPersonId, toPersonId,
            trustScore: Math.max(-100, Math.min(100, trustDelta)),
            collaborationCount: 1, lastInteractionAt: now,
          },
        })
      }
    })
  }

  async findRelationship(fromPersonId: string, toPersonId: string) {
    const r = await this.db.personRelationship.findUnique({
      where: { fromPersonId_toPersonId: { fromPersonId, toPersonId } },
    }).catch(() => null)
    return r ? this.shapeRel(r) : null
  }

  async findRelationshipsForPerson(fromPersonId: string) {
    const rows = await this.db.personRelationship.findMany({
      where: { fromPersonId },
      orderBy: [{ trustScore: 'desc' }, { collaborationCount: 'desc' }],
    })
    return rows.map((r: any) => this.shapeRel(r))
  }

  private shapeRel(r: any) {
    return {
      fromPersonId: r.fromPersonId,
      toPersonId: r.toPersonId,
      trustScore: r.trustScore ?? 0,
      collaborationCount: r.collaborationCount ?? 0,
      lastInteractionAt: r.lastInteractionAt ?? null,
      notes: r.notes ?? null,
    }
  }

  // ── M5.3 Phase 1: CodeRepo / ProjectRepo / Requirement (PrismaStore) ──

  async createCodeRepo(input: any) {
    return this.db.codeRepo.create({
      data: {
        companyId: input.companyId,
        name: input.name,
        description: input.description ?? null,
        kind: input.kind ?? 'project',
        bareRepoPath: input.bareRepoPath,
        defaultBranch: input.defaultBranch ?? 'main',
        status: 'active',
        createdByPersonId: input.createdByPersonId,
      },
    }) as any
  }

  async findCodeRepo(id: string) {
    return this.db.codeRepo.findUnique({ where: { id } }) as any
  }

  async findCodeReposByCompany(companyId: string, filter?: any) {
    return this.db.codeRepo.findMany({
      where: {
        companyId,
        ...(filter?.kind && { kind: filter.kind }),
        ...(filter?.status && { status: filter.status }),
      },
      orderBy: { updatedAt: 'desc' },
    }) as any
  }

  async updateCodeRepo(id: string, patch: any) {
    return this.db.codeRepo.update({ where: { id }, data: patch }) as any
  }

  async deleteCodeRepo(id: string) {
    await this.db.codeRepo.delete({ where: { id } })
  }

  async addProjectRepo(projectId: string, codeRepoId: string, role: string | null = null) {
    return this.db.projectRepo.upsert({
      where: { projectId_codeRepoId: { projectId, codeRepoId } },
      create: { projectId, codeRepoId, role },
      update: { role },
    }) as any
  }

  async removeProjectRepo(projectId: string, codeRepoId: string) {
    await this.db.projectRepo.deleteMany({ where: { projectId, codeRepoId } })
  }

  async findProjectRepos(projectId: string) {
    return this.db.projectRepo.findMany({ where: { projectId } }) as any
  }

  async findProjectsByCodeRepo(codeRepoId: string) {
    return this.db.projectRepo.findMany({ where: { codeRepoId } }) as any
  }

  async createRequirement(input: any) {
    return this.db.requirement.create({
      data: {
        companyId: input.companyId,
        projectId: input.projectId ?? null,
        codeRepoId: input.codeRepoId ?? null,
        title: input.title,
        description: input.description ?? null,
        status: input.status ?? 'planning',
        assigneePersonId: input.assigneePersonId ?? null,
        createdByPersonId: input.createdByPersonId,
      },
    }) as any
  }

  async findRequirement(id: string) {
    return this.db.requirement.findUnique({ where: { id } }) as any
  }

  async findRequirements(filter: any) {
    return this.db.requirement.findMany({
      where: {
        companyId: filter.companyId,
        ...(filter.projectId !== undefined  && { projectId: filter.projectId }),
        ...(filter.codeRepoId               && { codeRepoId: filter.codeRepoId }),
        ...(filter.assigneePersonId         && { assigneePersonId: filter.assigneePersonId }),
        ...(filter.status                   && { status: filter.status }),
      },
      orderBy: { createdAt: 'desc' },
    }) as any
  }

  async updateRequirement(id: string, patch: any) {
    return this.db.requirement.update({ where: { id }, data: patch }) as any
  }

  async deleteRequirement(id: string) {
    await this.db.requirement.delete({ where: { id } })
  }

  // ─── M5.x: 公司共有 LLM 配置 ────────────────────────────────────────────

  /**
   * 用前先校验 Prisma client 是否已包含 CompanyLLMConfig 模型.
   * 拉了新 schema 但忘记跑 `pnpm db:push` (它会同时 push + prisma generate),
   * 旧 client 没有这个模型, this.db.companyLLMConfig === undefined,
   * 直接调用会抛 "Cannot read properties of undefined (reading 'findMany')".
   * 这里给一个清晰可操作的错误.
   */
  private llmConfigModel() {
    const m = (this.db as any).companyLLMConfig
    if (!m) {
      throw new Error(
        'Prisma client 缺少 CompanyLLMConfig 模型 — schema 更新后未重新生成 client. ' +
        '请在仓库根目录运行 `pnpm db:push` (会同时执行 prisma db push + prisma generate), ' +
        '然后重启 company-service.',
      )
    }
    return m
  }

  async createCompanyLLMConfig(input: any) {
    return this.llmConfigModel().create({
      data: {
        companyId: input.companyId,
        label: input.label,
        provider: input.provider,
        model: input.model,
        token: input.token ?? null,
        baseUrl: input.baseUrl ?? null,
        authToken: input.authToken ?? null,
        skipSsl: input.skipSsl ?? false,
        bypassProxy: input.bypassProxy ?? false,
        noProxy: input.noProxy ?? null,
        timeoutMs: input.timeoutMs ?? null,
        maxTokens: input.maxTokens ?? null,
        notes: input.notes ?? null,
      },
    })
  }

  async findCompanyLLMConfig(id: string) {
    return this.llmConfigModel().findUnique({ where: { id } })
  }

  async findCompanyLLMConfigsByCompany(companyId: string) {
    return this.llmConfigModel().findMany({
      where: { companyId },
      orderBy: { createdAt: 'asc' },
    })
  }

  async updateCompanyLLMConfig(id: string, patch: any) {
    return this.llmConfigModel().update({ where: { id }, data: patch })
  }

  async deleteCompanyLLMConfig(id: string) {
    await this.llmConfigModel().delete({ where: { id } })
  }

  async findPersonsReferencingLLMConfig(configId: string) {
    const cogs = await this.db.cognition.findMany({
      where: { companyLlmConfigId: configId },
      select: { personId: true, person: { select: { name: true } } },
    })
    return cogs.map((c: any) => ({ personId: c.personId, personName: c.person?.name ?? c.personId }))
  }
  async clearAllChats(): Promise<void> {
    await this.db.chat.deleteMany({})
  }

  async clearAllPersons(): Promise<void> {
    await this.db.person.deleteMany({})
  }

  async countUnreadMessages(chatId: string, since: Date, excludeFromPersonId: string): Promise<number> {
    return this.db.chatMessage.count({
      where: {
        chatId,
        fromPersonId: { not: excludeFromPersonId },
        createdAt: { gt: since },
      },
    })
  }

  async findTodosByChatId(chatId: string): Promise<DbTodo[]> {
    return this.db.todoItem.findMany({ where: { chatId } }) as unknown as DbTodo[]
  }

  async markChatAsRead(chatId: string, personId: string): Promise<void> {
    await this.db.chatParticipant.updateMany({
      where: { chatId, personId },
      data: { lastReadAt: new Date() },
    })
  }

  async findChildTodos(parentTodoId: string): Promise<DbTodo[]> {
    return this.db.todoItem.findMany({
      where: { parentTodoId },
      orderBy: { createdAt: 'asc' },
    }) as unknown as DbTodo[]
  }

  async findCoordinationGroupChat(parentTodoId: string): Promise<DbChatWithDetails | null> {
    // name 形如 '_coord:<parentTodoId>|<标题截断>', 前缀匹配查回
    const chat = await this.db.chat.findFirst({
      where: { type: 'group', name: { startsWith: `_coord:${parentTodoId}` } },
      include: this.CHAT_WITH_DETAILS,
    })
    return chat as unknown as DbChatWithDetails | null
  }

}
