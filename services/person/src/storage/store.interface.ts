import type {
  AddMemberInput,
  CognitionCreateInput,
  CognitionUpdateInput,
  CreateChatInput,
  CreateChatMessageInput,
  CreateCompanyInput,
  CreateEpisodicMemoryInput,
  CreatePersonInput,
  CreateProjectInput,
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
  DbProject,
  DbReflectionRecord,
  DbTodo,
  DbTool,
  DbWorkspaceCommit,
  DbWorkspacePushRequest,
  DbWorkspaceReview,
  DbWorkspaceSnapshot,
  ListWorkspacePushRequestsFilter,
  UpdateCompanyInput,
  UpdatePersonInput,
  UpsertToolInput,
} from './types'

/**
 * IStore — 存储抽象接口
 *
 * 两个实现：
 *   PrismaStore  — 使用 SQLite/PostgreSQL（需要 prisma generate + db push）
 *   FileStore    — 使用本地 JSON 文件（零依赖，开箱即用）
 *
 * 通过 STORAGE_ADAPTER 环境变量切换：
 *   STORAGE_ADAPTER=file    → FileStore（无数据库环境）
 *   STORAGE_ADAPTER=prisma  → PrismaStore（默认）
 */
export abstract class IStore {
  // ── Person ─────────────────────────────────────────────────────────────────
  abstract createPerson(input: CreatePersonInput): Promise<DbPersonWithRelations>
  abstract findPersons(filter?: { cognitiveType?: string; status?: string }): Promise<DbPersonWithRelations[]>
  abstract findPerson(id: string): Promise<DbPersonWithRelations | null>
  abstract findPersonBasic(id: string): Promise<{ id: string; name: string } | null>
  abstract updatePerson(
    id: string,
    data: UpdatePersonInput,
    cognition?: { create: CognitionCreateInput; update: CognitionUpdateInput },
  ): Promise<DbPersonWithRelations>
  abstract deletePerson(id: string): Promise<void>

  // ── Cognition ──────────────────────────────────────────────────────────────
  abstract findCognition(personId: string): Promise<DbCognition | null>
  abstract upsertCognition(
    personId: string,
    create: CognitionCreateInput,
    update: CognitionUpdateInput,
  ): Promise<DbCognition>
  abstract deleteCognition(personId: string): Promise<void>

  // ── Todos ──────────────────────────────────────────────────────────────────
  abstract findTodos(personId: string, status?: string): Promise<DbTodo[]>
  /** M1: 按 todoId 查找单条 todo (用于委派树:子 todo 完成时反查父 todo) */
  abstract findTodoById(id: string): Promise<DbTodo | null>
  /** M3.4: 找 chat 关联的所有 todo (用于归档前盘点未完成 todo) */
  abstract findTodosByChatId(chatId: string): Promise<DbTodo[]>
  abstract createTodo(data: {
    personId: string
    title: string
    description?: string
    priority: number
    status: string
    sourceType: string
    sourceId?: string
    sourcePersonId?: string | null
    // M0.1: 协作上下文
    chatId?: string | null
    sessionId?: string | null
    projectId?: string | null
    // M5.3: 需求 + 代码仓关联 (任务真正在哪个 codeRepo 干活由这两个字段决定)
    requirementId?: string | null
    codeRepoId?: string | null
    // M1: 委派树
    parentTodoId?: string | null
    delegatedByPersonId?: string | null
    waitingForTodoIds?: string  // JSON array string, defaults to "[]"
    blockedReason?: string | null
    blockedDetail?: string | null
    interruptable: boolean
    dueAt?: Date | null
    waitingChatId?: string | null
    branch?: string | null
  }): Promise<DbTodo>
  abstract updateTodo(id: string, data: {
    status?: string
    startedAt?: Date | null
    completedAt?: Date | null
    waitingChatId?: string | null
    // M1: 委派树状态变更
    waitingForTodoIds?: string
    blockedReason?: string | null
    blockedDetail?: string | null
    // T1-8: 任务级开发分支 (mid-task collaboration)
    branch?: string | null
  }): Promise<DbTodo>

  // ── Person Activity (Worker Engine) ───────────────────────────────────────
  abstract updatePersonActivity(id: string, data: {
    activityStatus: string
    currentActivity?: string | null
    isOnline?: boolean
    lastSeenAt?: Date
  }): Promise<void>

  // ── Company ────────────────────────────────────────────────────────────────
  abstract createCompany(input: CreateCompanyInput): Promise<DbCompany>
  abstract findCompanies(): Promise<DbCompany[]>
  abstract findCompany(id: string): Promise<DbCompanyWithMembers | null>
  abstract updateCompany(id: string, data: UpdateCompanyInput): Promise<DbCompany>
  abstract deleteCompany(id: string): Promise<void>

  // M5.x: 公司共有 LLM 配置 (person-service 在聊天 / 反思 LLM 调用前用此解析)
  abstract findCompanyLLMConfig(id: string): Promise<import('./types').DbCompanyLLMConfig | null>

  // ── CompanyMember ──────────────────────────────────────────────────────────
  abstract addMember(input: AddMemberInput): Promise<DbCompanyMember>
  abstract updateMember(id: string, data: { role?: string; title?: string; workspacePath?: string }): Promise<DbCompanyMember>
  abstract removeMember(id: string): Promise<void>
  abstract findMember(companyId: string, personId: string): Promise<DbCompanyMember | null>
  abstract findMemberById(id: string): Promise<DbCompanyMember | null>
  /** 查询某 Person 所属的所有公司成员记录（含 companyId） */
  abstract findPersonCompanies(personId: string): Promise<DbCompanyMember[]>
  /** 查询某公司的官方团队群聊（companyId 标记） */
  abstract findCompanyGroupChat(companyId: string): Promise<DbChatWithDetails | null>

  // ── Workspace collaboration ────────────────────────────────────────────────
  abstract createWorkspaceSnapshot(input: CreateWorkspaceSnapshotInput): Promise<DbWorkspaceSnapshot>
  abstract findLatestWorkspaceSnapshot(companyId: string, refName: string): Promise<DbWorkspaceSnapshot | null>
  abstract createWorkspaceCommit(input: CreateWorkspaceCommitInput): Promise<DbWorkspaceCommit>
  abstract findWorkspaceCommitsByBranch(
    companyId: string,
    personId: string,
    branch: string,
  ): Promise<DbWorkspaceCommit[]>
  abstract createWorkspacePushRequest(input: CreateWorkspacePushRequestInput): Promise<DbWorkspacePushRequest>
  abstract listWorkspacePushRequests(
    companyId: string,
    status?: string,
  ): Promise<DbWorkspacePushRequest[]>
  abstract listAllWorkspacePushRequests(filter?: ListWorkspacePushRequestsFilter): Promise<DbWorkspacePushRequest[]>
  abstract findWorkspacePushRequest(id: string): Promise<DbWorkspacePushRequest | null>
  abstract updateWorkspacePushRequest(
    id: string,
    data: Partial<{
      status: string
      reviewComment: string | null
      reviewedByPersonId: string | null
      reviewedAt: Date | null
      mergedByPersonId: string | null
      mergedAt: Date | null
    }>,
  ): Promise<DbWorkspacePushRequest>
  abstract createWorkspaceReview(data: {
    companyId: string
    pushRequestId: string
    reviewerPersonId: string
    decision: string
    comment?: string | null
  }): Promise<DbWorkspaceReview>
  abstract listWorkspaceReviews(pushRequestId: string): Promise<DbWorkspaceReview[]>

  // ── Project (Phase P1) ─────────────────────────────────────────────────────
  abstract createProject(input: CreateProjectInput): Promise<DbProject>
  abstract findProjects(companyId: string, status?: string): Promise<DbProject[]>
  abstract findProject(id: string): Promise<DbProject | null>
  abstract updateProject(id: string, data: { name?: string; description?: string; status?: string }): Promise<DbProject>
  abstract deleteProject(id: string): Promise<void>

  // M0.5: ProjectDocument / PersonalProjectCopy / PersonalDocument 已删除
  // (git 单轨制,所有项目内容存于文件系统;通过 listProjectFiles / readProjectFile 等 API 操作)

  // ── Chat ───────────────────────────────────────────────────────────────────
  abstract findDirectChat(personAId: string, personBId: string): Promise<DbChat | null>
  abstract createChat(input: CreateChatInput): Promise<DbChatWithDetails>
  abstract findChat(id: string): Promise<DbChatWithDetails | null>
  abstract listChats(personId?: string): Promise<DbChatWithDetails[]>
  abstract updateChat(id: string, data: { name?: string; type?: string }): Promise<DbChat>
  abstract addChatParticipant(chatId: string, personId: string, role?: string): Promise<DbChatParticipant>
  abstract removeChatParticipant(chatId: string, personId: string): Promise<void>
  abstract findChatParticipant(chatId: string, personId: string): Promise<DbChatParticipant | null>
  abstract createChatSession(data: { chatId: string; topic: string; createdByPersonId: string; projectId?: string | null }): Promise<DbChatSession>
  abstract findChatSessions(chatId: string): Promise<DbChatSession[]>
  abstract updateChatSession(sessionId: string, data: { topic?: string }): Promise<DbChatSession>
  abstract closeChatSession(sessionId: string): Promise<DbChatSession>
  abstract createChatMessage(input: CreateChatMessageInput): Promise<DbChatMessage>
  abstract findChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }): Promise<DbChatMessage[]>
  abstract countChatMessages(chatId: string, sessionId?: string): Promise<number>
  /** M3.3: 找某 project 下的所有 chat (用于项目归档反思跨需求扫描) */
  abstract findChatsByProjectId(projectId: string): Promise<DbChat[]>
  abstract touchChat(id: string): Promise<void>
  abstract markChatAsRead(chatId: string, personId: string): Promise<void>
  abstract countUnreadMessages(chatId: string, since: Date, excludeFromPersonId: string): Promise<number>
  abstract clearAllPersons(): Promise<void>
  abstract clearAllChats(): Promise<void>

  // ── Tool management ───────────────────────────────────────────────────────
  abstract findTools(): Promise<DbTool[]>
  abstract findToolById(id: string): Promise<DbTool | null>
  abstract findToolByHandler(handler: string): Promise<DbTool | null>
  /** Create if not exists (idempotent — checks by handler); used for manifest seeding. */
  abstract upsertToolByHandler(data: UpsertToolInput): Promise<DbTool>
  abstract createTool(data: UpsertToolInput): Promise<DbTool>
  abstract updateToolById(id: string, data: Partial<UpsertToolInput>): Promise<DbTool>
  abstract deleteToolById(id: string): Promise<void>

  // ── Tool authorization ────────────────────────────────────────────────────
  abstract findPersonToolAuths(personId: string): Promise<Array<DbPersonToolAuth & { tool: DbTool }>>
  abstract getPersonToolAuth(personId: string, toolId: string): Promise<DbPersonToolAuth | null>
  abstract upsertPersonToolAuth(personId: string, toolId: string, config: Record<string, unknown>): Promise<void>
  abstract deletePersonToolAuth(personId: string, toolId: string): Promise<void>

  // ── Episodic Memory (Phase E2) ─────────────────────────────────────────────

  /**
   * Check whether pgvector is available (PostgreSQL + pgvector extension).
   * FileStore always returns false. PrismaStore returns false if pgvector not installed.
   * Result is cached after first call.
   */
  abstract isVectorAvailable(): Promise<boolean>

  /** Store a new episodic memory. Embedding is set via raw SQL if provided. */
  abstract createEpisodicMemory(input: CreateEpisodicMemoryInput): Promise<DbEpisodicMemory>

  /**
   * Vector similarity search — returns top-K memories for personId
   * ordered by cosine distance to the query embedding.
   * Returns [] when pgvector is not available.
   */
  abstract searchEpisodicMemoriesByVector(
    personId: string,
    embedding: number[],
    topK?: number,
  ): Promise<DbEpisodicMemory[]>

  /** List recent episodic memories for a person (no vector search). */
  abstract findEpisodicMemories(personId: string, limit?: number): Promise<DbEpisodicMemory[]>

  // ── Reflection (Phase E3) ──────────────────────────────────────────────────

  /** Persist a reflection record (summary + insights). */
  abstract createReflectionRecord(input: CreateReflectionRecordInput): Promise<DbReflectionRecord>

  /** List reflection records for a person, newest first. */
  abstract findReflectionRecords(personId: string, limit?: number): Promise<DbReflectionRecord[]>

  // ── BehaviorLog (Phase E4 / M2.5) ─────────────────────────────────────────

  /** Write one BehaviorLog entry. */
  abstract createBehaviorLog(input: {
    personId: string
    behaviorType: string
    triggeredBy: string
    result?: string | null
  }): Promise<void>

  /** Recent BehaviorLogs for one Person, newest first. */
  abstract findBehaviorLogs(personId: string, limit?: number): Promise<Array<{
    id: string
    personId: string
    behaviorType: string
    triggeredBy: string
    result: string | null
    executedAt: Date
  }>>

  /** Batch read recent BehaviorLogs across many persons (dashboard activity stream). */
  abstract findBehaviorLogsByPersonIds(personIds: string[], limit?: number): Promise<Array<{
    id: string
    personId: string
    behaviorType: string
    triggeredBy: string
    result: string | null
    executedAt: Date
  }>>

  // ── Company-level Tool authorization (M2.5) ─────────────────────────────

  /** Grant a tool to whole company (used as Person-level default). */
  abstract upsertCompanyToolAuth(companyId: string, toolId: string, config: Record<string, unknown>): Promise<void>

  abstract deleteCompanyToolAuth(companyId: string, toolId: string): Promise<void>

  /** List company-level tool authorizations (with the tool joined). */
  abstract findCompanyToolAuths(companyId: string): Promise<Array<{
    companyId: string
    toolId: string
    config: string
    grantedAt: Date
    tool: import('./types').DbTool
  }>>

  // ── PersonRelationship (M4.1) ───────────────────────────────────────────

  abstract bumpRelationship(fromPersonId: string, toPersonId: string, trustDelta: number): Promise<void>

  abstract findRelationship(fromPersonId: string, toPersonId: string): Promise<{
    fromPersonId: string
    toPersonId: string
    trustScore: number
    collaborationCount: number
    lastInteractionAt: Date | null
    notes: string | null
  } | null>

  abstract findRelationshipsForPerson(fromPersonId: string): Promise<Array<{
    fromPersonId: string
    toPersonId: string
    trustScore: number
    collaborationCount: number
    lastInteractionAt: Date | null
    notes: string | null
  }>>
}
