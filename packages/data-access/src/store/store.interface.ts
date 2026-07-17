// =============================================================================
// R6 存储层合并: 本文件由 person / company / worker-engine 三服务的 types.ts
// 合并而来 (公司版为基底, 同名分歧取最宽版本)。三服务通过 shim 复用同一份定义。
// =============================================================================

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
  /** M2: 批量按 personIds 查 todos (用于公司看板) — 可选过滤掉终态 */
  abstract findTodosByPersonIds(
    personIds: string[],
    opts?: { excludeTerminal?: boolean },
  ): Promise<DbTodo[]>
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
    // M5.3: 需求 + 代码仓 (任务真正在哪干活)
    requirementId?: string | null
    codeRepoId?: string | null
    // M1: 委派树
    parentTodoId?: string | null
    delegatedByPersonId?: string | null
    waitingForTodoIds?: string
    blockedReason?: string | null
    blockedDetail?: string | null
    interruptable: boolean
    dueAt?: Date | null
    waitingChatId?: string | null
    waitingForPersonId?: string | null
    // T1-8: 任务级开发分支 (mid-task collaboration). PM delegate 时生成, 子任务继承.
    branch?: string | null
  }): Promise<DbTodo>
  abstract updateTodo(id: string, data: {
    status?: string
    startedAt?: Date | null
    completedAt?: Date | null
    waitingChatId?: string | null
    waitingForPersonId?: string | null
    // M1: 委派树状态变更
    waitingForTodoIds?: string
    blockedReason?: string | null
    blockedDetail?: string | null
    // 协作群聊: 第二次委派时把已有兄弟子任务从直聊迁到群聊
    chatId?: string | null
    sessionId?: string | null
    // T1-8: 任务级开发分支 (向上回填, 如 PM 中途确定 branch 名)
    branch?: string | null
    // setup_project: 立项后把项目/需求/代码仓回填到当前任务
    projectId?: string | null
    requirementId?: string | null
    codeRepoId?: string | null
    // 系统级重试: 中断恢复时延后再调度 (IdleLoop 会跳过 dueAt 在未来的任务)
    dueAt?: Date | null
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
  abstract updateProject(id: string, data: { name?: string; description?: string; status?: string; archiveTagName?: string | null }): Promise<DbProject>
  abstract deleteProject(id: string): Promise<void>

  // M0.5: ProjectDocument / PersonalProjectCopy / PersonalDocument 已删除
  // (git 单轨制,所有项目内容存于文件系统)

  // ── Chat ───────────────────────────────────────────────────────────────────
  abstract findDirectChat(personAId: string, personBId: string): Promise<DbChat | null>
  abstract createChat(input: CreateChatInput): Promise<DbChatWithDetails>
  abstract findChat(id: string): Promise<DbChatWithDetails | null>
  abstract listChats(personId?: string): Promise<DbChatWithDetails[]>
  abstract updateChat(id: string, data: { name?: string; type?: string; projectId?: string | null }): Promise<DbChat>
  abstract addChatParticipant(chatId: string, personId: string, role?: string): Promise<DbChatParticipant>
  abstract removeChatParticipant(chatId: string, personId: string): Promise<void>
  abstract findChatParticipant(chatId: string, personId: string): Promise<DbChatParticipant | null>
  abstract createChatSession(data: { chatId: string; topic: string; createdByPersonId: string; projectId?: string | null }): Promise<DbChatSession>
  abstract findChatSessions(chatId: string): Promise<DbChatSession[]>
  abstract updateChatSession(sessionId: string, data: { topic?: string; projectId?: string | null }): Promise<DbChatSession>
  abstract closeChatSession(sessionId: string): Promise<DbChatSession>
  abstract createChatMessage(input: CreateChatMessageInput): Promise<DbChatMessage>
  abstract findChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }): Promise<DbChatMessage[]>
  abstract countChatMessages(chatId: string, sessionId?: string): Promise<number>
  /** M4.3: 找 project 下所有 chat (用于归档详情聚合 + 项目档案搜索) */
  abstract findChatsByProjectId(projectId: string): Promise<DbChat[]>
  abstract touchChat(id: string): Promise<void>
  abstract clearAllCompanies(): Promise<void>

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

  abstract createBehaviorLog(input: {
    personId: string
    behaviorType: string
    triggeredBy: string
    result?: string | null
  }): Promise<void>

  abstract findBehaviorLogs(personId: string, limit?: number): Promise<Array<{
    id: string
    personId: string
    behaviorType: string
    triggeredBy: string
    result: string | null
    executedAt: Date
  }>>

  abstract findBehaviorLogsByPersonIds(personIds: string[], limit?: number): Promise<Array<{
    id: string
    personId: string
    behaviorType: string
    triggeredBy: string
    result: string | null
    executedAt: Date
  }>>

  // ── Company-level Tool authorization (M2.5) ─────────────────────────────

  abstract upsertCompanyToolAuth(companyId: string, toolId: string, config: Record<string, unknown>): Promise<void>

  abstract deleteCompanyToolAuth(companyId: string, toolId: string): Promise<void>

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

  // ── M5.3 Phase 1: CodeRepo / ProjectRepo / Requirement (CRUD 骨架) ────────
  //
  // 业务路径接入留到 Phase 2+;本阶段只保证 schema + IStore 可用,
  // 不动现有 workspace-pr / file-write / clone 路径。

  abstract createCodeRepo(input: import('./types').CreateCodeRepoInput): Promise<import('./types').DbCodeRepo>
  abstract findCodeRepo(id: string): Promise<import('./types').DbCodeRepo | null>
  abstract findCodeReposByCompany(companyId: string, filter?: { kind?: string; status?: string }): Promise<import('./types').DbCodeRepo[]>
  abstract updateCodeRepo(id: string, patch: Partial<{ name: string; description: string | null; kind: string; defaultBranch: string; status: string }>): Promise<import('./types').DbCodeRepo>
  abstract deleteCodeRepo(id: string): Promise<void>

  abstract addProjectRepo(projectId: string, codeRepoId: string, role?: string | null): Promise<import('./types').DbProjectRepo>
  abstract removeProjectRepo(projectId: string, codeRepoId: string): Promise<void>
  abstract findProjectRepos(projectId: string): Promise<import('./types').DbProjectRepo[]>
  abstract findProjectsByCodeRepo(codeRepoId: string): Promise<import('./types').DbProjectRepo[]>

  abstract createRequirement(input: import('./types').CreateRequirementInput): Promise<import('./types').DbRequirement>
  abstract findRequirement(id: string): Promise<import('./types').DbRequirement | null>
  abstract findRequirements(filter: { companyId: string; projectId?: string | null; codeRepoId?: string; assigneePersonId?: string; status?: string }): Promise<import('./types').DbRequirement[]>
  abstract updateRequirement(id: string, patch: Partial<{ title: string; description: string | null; status: string; assigneePersonId: string | null; codeRepoId: string | null; projectId: string | null; completedAt: Date | null }>): Promise<import('./types').DbRequirement>
  abstract deleteRequirement(id: string): Promise<void>

  // ─── M5.x: 公司共有 LLM 配置 (一个 company 可以挂多条, AI Person 引用) ──
  abstract createCompanyLLMConfig(input: import('./types').CreateCompanyLLMConfigInput): Promise<import('./types').DbCompanyLLMConfig>
  abstract findCompanyLLMConfig(id: string): Promise<import('./types').DbCompanyLLMConfig | null>
  abstract findCompanyLLMConfigsByCompany(companyId: string): Promise<import('./types').DbCompanyLLMConfig[]>
  abstract updateCompanyLLMConfig(id: string, patch: Partial<import('./types').UpdateCompanyLLMConfigPatch>): Promise<import('./types').DbCompanyLLMConfig>
  abstract deleteCompanyLLMConfig(id: string): Promise<void>
  /** 删除前查谁还在引用此 LLM 配置 (Cognition.companyLlmConfigId). 返回 person 简要信息. */
  abstract findPersonsReferencingLLMConfig(configId: string): Promise<Array<{ personId: string; personName: string }>>
  abstract clearAllChats(): Promise<void>

  abstract clearAllPersons(): Promise<void>

  abstract countUnreadMessages(chatId: string, since: Date, excludeFromPersonId: string): Promise<number>

  /** M3.4: 找 chat 关联的所有 todo (用于归档前盘点未完成 todo) */
  abstract findTodosByChatId(chatId: string): Promise<DbTodo[]>

  abstract markChatAsRead(chatId: string, personId: string): Promise<void>

  /** M-bug: 委派群是否需要建立, 依据 parentTodoId 下所有曾派出过的子任务 (含已完成),
   *  而非仅活跃 waitingForTodoIds — 修复"顺序委派不建群"的回归 */
  abstract findChildTodos(parentTodoId: string): Promise<DbTodo[]>

  /**
   * 协作群聊查找 (按约定 name='_coord:<parentTodoId>' 标识).
   * 委派 ≥2 个受派人时, 用这个查/创群把 PM + 所有受派人放一起.
   */
  abstract findCoordinationGroupChat(parentTodoId: string): Promise<DbChatWithDetails | null>

}
