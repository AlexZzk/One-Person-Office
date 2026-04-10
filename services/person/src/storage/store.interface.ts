import type {
  AddMemberInput,
  CognitionCreateInput,
  CognitionUpdateInput,
  CreateChatInput,
  CreateChatMessageInput,
  CreateCompanyInput,
  CreateEpisodicMemoryInput,
  CreatePersonInput,
  CreatePersonalDocumentInput,
  CreatePersonalProjectCopyInput,
  CreateProjectDocumentInput,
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
  DbConversation,
  DbConversationWithMessages,
  DbEpisodicMemory,
  DbMessage,
  DbPersonToolAuth,
  DbPersonWithRelations,
  DbPersonalDocument,
  DbPersonalProjectCopy,
  DbProject,
  DbProjectDocument,
  DbReflectionRecord,
  DbSkill,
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

  // ── Skills ─────────────────────────────────────────────────────────────────
  abstract findSkills(personId: string): Promise<DbSkill[]>
  abstract createSkill(data: { personId: string; name: string; type: string; proficiency: number; description?: string }): Promise<DbSkill>
  abstract updateSkill(id: string, data: { proficiency?: number; description?: string }): Promise<DbSkill>
  abstract deleteSkill(id: string): Promise<void>
  abstract findSkill(id: string, personId: string): Promise<DbSkill | null>

  // ── Todos ──────────────────────────────────────────────────────────────────
  abstract findTodos(personId: string, status?: string): Promise<DbTodo[]>
  abstract createTodo(data: {
    personId: string
    title: string
    description?: string
    priority: number
    status: string
    sourceType: string
    sourceId?: string
    sourcePersonId?: string | null
    interruptable: boolean
    dueAt?: Date | null
    waitingChatId?: string | null
  }): Promise<DbTodo>
  abstract updateTodo(id: string, data: {
    status?: string
    startedAt?: Date | null
    completedAt?: Date | null
    waitingChatId?: string | null
  }): Promise<DbTodo>

  // ── Person Activity (Worker Engine) ───────────────────────────────────────
  abstract updatePersonActivity(id: string, data: {
    activityStatus: string
    currentActivity?: string | null
    isOnline?: boolean
    lastSeenAt?: Date
  }): Promise<void>

  // ── Conversations ──────────────────────────────────────────────────────────
  abstract findConversation(personId: string, sessionId: string): Promise<DbConversation | null>
  abstract findConversationWithMessages(personId: string, sessionId: string): Promise<DbConversationWithMessages | null>
  abstract listConversations(personId: string): Promise<DbConversationWithMessages[]>
  abstract createConversation(data: { personId: string; sessionId: string; type: string; status: string }): Promise<DbConversation>
  abstract touchConversation(id: string): Promise<void>

  // ── Messages ───────────────────────────────────────────────────────────────
  abstract createMessage(data: {
    conversationId: string
    role: string
    content: string
    intent?: string | null
    senderPersonId?: string | null
    deliveryMode: string
  }): Promise<DbMessage>
  abstract findMessages(conversationId: string, opts?: { roles?: string[]; limit?: number; offset?: number }): Promise<DbMessage[]>
  abstract countMessages(conversationId: string): Promise<number>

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
  abstract updateProject(id: string, data: { name?: string; description?: string; status?: string }): Promise<DbProject>
  abstract deleteProject(id: string): Promise<void>

  abstract createProjectDocument(input: CreateProjectDocumentInput): Promise<DbProjectDocument>
  abstract findProjectDocuments(projectId: string): Promise<DbProjectDocument[]>
  abstract findProjectDocument(id: string): Promise<DbProjectDocument | null>
  abstract updateProjectDocument(id: string, data: { title?: string; content?: string; contentType?: string; orderIndex?: number }): Promise<DbProjectDocument>
  abstract deleteProjectDocument(id: string): Promise<void>

  abstract createPersonalProjectCopy(input: CreatePersonalProjectCopyInput): Promise<DbPersonalProjectCopy>
  abstract findPersonalProjectCopies(personId: string, companyId?: string): Promise<DbPersonalProjectCopy[]>
  abstract findPersonalProjectCopy(id: string): Promise<DbPersonalProjectCopy | null>
  abstract findActivePersonalProjectCopy(projectId: string, personId: string): Promise<DbPersonalProjectCopy | null>
  abstract updatePersonalProjectCopy(id: string, data: { status?: string; workspaceSnapshotId?: string }): Promise<DbPersonalProjectCopy>

  abstract createPersonalDocument(input: CreatePersonalDocumentInput): Promise<DbPersonalDocument>
  abstract findPersonalDocuments(copyId: string): Promise<DbPersonalDocument[]>
  abstract findPersonalDocument(id: string): Promise<DbPersonalDocument | null>
  abstract updatePersonalDocument(id: string, data: { title?: string; content?: string; hasChanges?: boolean }): Promise<DbPersonalDocument>

  // ── Chat ───────────────────────────────────────────────────────────────────
  abstract findDirectChat(personAId: string, personBId: string): Promise<DbChat | null>
  abstract createChat(input: CreateChatInput): Promise<DbChatWithDetails>
  abstract findChat(id: string): Promise<DbChatWithDetails | null>
  abstract listChats(personId?: string): Promise<DbChatWithDetails[]>
  abstract updateChat(id: string, data: { name?: string }): Promise<DbChat>
  abstract addChatParticipant(chatId: string, personId: string, role?: string): Promise<DbChatParticipant>
  abstract removeChatParticipant(chatId: string, personId: string): Promise<void>
  abstract findChatParticipant(chatId: string, personId: string): Promise<DbChatParticipant | null>
  abstract createChatSession(data: { chatId: string; topic: string; createdByPersonId: string }): Promise<DbChatSession>
  abstract findChatSessions(chatId: string): Promise<DbChatSession[]>
  abstract closeChatSession(sessionId: string): Promise<DbChatSession>
  abstract createChatMessage(input: CreateChatMessageInput): Promise<DbChatMessage>
  abstract findChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }): Promise<DbChatMessage[]>
  abstract countChatMessages(chatId: string, sessionId?: string): Promise<number>
  abstract touchChat(id: string): Promise<void>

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

  /** Persist a reflection record (summary + insights + skill deltas). */
  abstract createReflectionRecord(input: CreateReflectionRecordInput): Promise<DbReflectionRecord>

  /** List reflection records for a person, newest first. */
  abstract findReflectionRecords(personId: string, limit?: number): Promise<DbReflectionRecord[]>
}
