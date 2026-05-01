// ─── DB row types (mirror Prisma schema) ──────────────────────────────────────
// Defined inline to avoid the Prisma + pnpm virtual-store TypeScript resolution
// issue. These must stay in sync with packages/data-access/prisma/schema.prisma.

export type DbPerson = {
  id: string
  cognitiveType: string
  status: string
  isTransferable: boolean
  name: string
  role: string
  avatarAssetId: string | null
  backstory: string | null
  personality: string   // JSON string
  values: string        // JSON string
  communicationStyle: string | null
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean
  lastSeenAt: Date | null
  locationX: number | null
  locationY: number | null
  locationRoomId: string | null
  episodicMemoryNs: string | null
  semanticMemoryNs: string | null
  memoryEnabled: boolean        // Phase E2: 是否启用跨会话记忆检索
  reflectionEnabled: boolean    // Phase E3: 是否在 Session 结束后自动反思
  createdAt: Date
  updatedAt: Date
}

export type DbCognition = {
  id: string
  updatedAt: Date
  mode: string
  modelSource: string
  llmProvider: string | null
  llmModel: string | null
  llmToken: string | null
  llmTokenOwnerId: string | null
  customBaseUrl: string | null
  customModelAlias: string | null
  customSkipSsl: boolean
  customBypassProxy: boolean
  customNoProxy: string | null
  llmTimeoutMs: number | null
  llmMaxTokens: number | null
  watchProvider: string | null
  watchModel: string | null
  watchToken: string | null
  watchBaseUrl: string | null
  ruleConfig: string | null

  // Phase E2：个人 Embedding 配置（可选，覆盖系统默认）
  embeddingProvider: string | null  // "openai" | "custom"; null = use system env
  embeddingModel: string | null
  embeddingToken: string | null
  embeddingBaseUrl: string | null

  personId: string
}

// Phase E3: Reflection
// SkillDelta: 一次反思对某个技能的影响
export type SkillDelta = {
  skillId: string
  skillName: string
  oldProficiency: number
  newProficiency: number
  delta: number        // newProficiency - oldProficiency (可为 0)
  reason: string       // LLM 给出的理由
}

export type DbReflectionRecord = {
  id: string
  personId: string
  sourceType: string    // "session" | "todo"
  sourceId: string      // ChatSession.id 或 TodoItem.id
  chatId: string | null
  summary: string       // 发生了什么
  insights: string      // JSON: string[]
  skillDeltas: string   // JSON: SkillDelta[]
  rawOutput: string | null
  createdAt: Date
}

export interface CreateReflectionRecordInput {
  personId: string
  sourceType: string
  sourceId: string
  chatId?: string | null
  summary: string
  insights: string[]
  skillDeltas: SkillDelta[]
  rawOutput?: string
}

// Phase E2: Episodic Memory
export type DbEpisodicMemory = {
  id: string
  personId: string
  sourceType: string     // "chat_session" | "reflection"
  sourceId: string       // ChatSession.id or ReflectionRecord.id
  chatId: string | null
  summary: string        // LLM-generated human-readable summary
  // embedding is stored as vector in DB; not returned in normal queries
  importance: number     // 0-1
  accessCount: number
  accessedAt: Date | null
  createdAt: Date
}

export type DbSkill = {
  id: string
  name: string
  type: string
  proficiency: number
  description: string | null
  acquiredAt: Date
  updatedAt: Date
  personId: string
}

export type DbTodo = {
  id: string
  personId: string
  title: string
  description: string | null
  priority: number
  // "pending" | "in_progress" | "waiting_reply" | "done" | "deferred"
  status: string
  sourceType: string
  sourceId: string | null
  sourcePersonId: string | null
  // M0.1: 协作上下文关联
  /** 任务来自哪个 chat（决定完成时回报到哪） */
  chatId: string | null
  /** 任务来自哪个 session（仅 Direct Chat 来源时有值） */
  sessionId: string | null
  /** 任务关联的项目（工作类任务必有，闲聊/提醒类可空） */
  projectId: string | null
  interruptable: boolean
  dueAt: Date | null
  /** ask_colleague 挂起时记录等待的 chatId（status=waiting_reply 时有效） */
  waitingChatId: string | null
  createdAt: Date
  startedAt: Date | null
  completedAt: Date | null
}

// ─── Company types ────────────────────────────────────────────────────────────

export type DbCompany = {
  id: string
  name: string
  description: string | null
  industry: string | null
  logoUrl: string | null
  sharedWorkspacePath: string | null
  status: string
  createdAt: Date
  updatedAt: Date
}

export type DbCompanyMember = {
  id: string
  companyId: string
  personId: string
  role: string
  title: string | null
  workspacePath: string | null
  joinedAt: Date
}

export type DbCompanyWithMembers = DbCompany & {
  members: Array<DbCompanyMember & { person: DbPerson }>
}

export interface CreateCompanyInput {
  name: string
  description?: string
  industry?: string
  logoUrl?: string
  sharedWorkspacePath?: string
}

export interface UpdateCompanyInput {
  name?: string
  description?: string
  industry?: string
  logoUrl?: string
  sharedWorkspacePath?: string
  status?: string
}

export interface AddMemberInput {
  companyId: string
  personId: string
  role: string
  title?: string
  workspacePath?: string
}

// ─── Workspace collaboration types ────────────────────────────────────────────

export type DbWorkspaceSnapshot = {
  id: string
  companyId: string
  personId: string
  refName: string
  baseSnapshotId: string | null
  createdAt: Date
}

export type DbWorkspaceCommit = {
  id: string
  companyId: string
  personId: string
  projectPath: string
  branch: string
  message: string
  changedFiles: string // JSON string: string[]
  taskId: string
  createdAt: Date
}

export type DbWorkspacePushRequest = {
  id: string
  companyId: string
  personId: string
  projectPath: string
  sourceBranch: string
  targetRef: string
  taskId: string
  summary: string
  status: string // "open" | "approved" | "merged" | "rejected"
  reviewComment: string | null
  reviewedByPersonId: string | null
  reviewedAt: Date | null
  mergedByPersonId: string | null
  mergedAt: Date | null
  createdAt: Date
}

export type DbWorkspaceReview = {
  id: string
  companyId: string
  pushRequestId: string
  reviewerPersonId: string
  decision: string // "approved" | "changes_requested" | "rejected"
  comment: string | null
  createdAt: Date
}

export interface CreateWorkspaceSnapshotInput {
  companyId: string
  personId: string
  refName: string
  baseSnapshotId?: string | null
}

export interface CreateWorkspaceCommitInput {
  companyId: string
  personId: string
  projectPath: string
  branch: string
  message: string
  changedFiles: string[]
  taskId: string
}

export interface CreateWorkspacePushRequestInput {
  companyId: string
  personId: string
  projectPath: string
  sourceBranch: string
  targetRef: string
  taskId: string
  summary: string
}

export interface ListWorkspacePushRequestsFilter {
  companyId?: string
  status?: string
  projectPath?: string
  // M0.4: 用于 workspace-pr 工具的幂等查重
  personId?: string
  projectId?: string
  sourceBranch?: string
}

// ─── Chat types ───────────────────────────────────────────────────────────────

export type DbChat = {
  id: string
  type: string        // "direct" | "group"
  name: string | null
  /** 公司官方团队群聊时设置（Company Group Chat） */
  companyId: string | null
  /** M0.1: 关联项目 ID（group chat 通常有；direct chat 可空） */
  projectId: string | null
  createdAt: Date
  updatedAt: Date
}

export type DbChatParticipant = {
  id: string
  chatId: string
  personId: string
  role: string        // "member" | "admin"
  joinedAt: Date
  lastReadAt?: Date | null
}

export type DbChatSession = {
  id: string
  chatId: string
  topic: string
  status: string      // "active" | "closed"
  createdByPersonId: string
  /** M0.1: 该 Session 讨论的项目（仅 Direct Chat 使用，可空） */
  projectId: string | null
  createdAt: Date
  closedAt: Date | null
}

export type DbChatMessage = {
  id: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  toPersonId: string | null
  content: string
  intent: string | null
  mentionedIds: string  // JSON string: string[]
  relayDepth: number
  metadata: string | null
  createdAt: Date
}

export type DbChatWithDetails = DbChat & {
  participants: Array<DbChatParticipant & { person: DbPerson }>
  sessions: DbChatSession[]
  messages: DbChatMessage[]
}

export interface CreateChatInput {
  type: 'direct' | 'group'
  name?: string
  participantIds: string[]
  initialSessionTopic?: string  // direct chat 的初始话题
  createdByPersonId: string
  /** 公司官方群聊时传入，标记归属 */
  companyId?: string
  /** M0.1: 关联项目（group chat 推荐有；direct chat 通常空） */
  projectId?: string
  /** M0.1: direct chat 初始 session 关联的项目 */
  initialSessionProjectId?: string
}

export interface CreateChatMessageInput {
  chatId: string
  sessionId?: string | null
  fromPersonId: string
  toPersonId?: string | null
  content: string
  intent?: string | null
  mentionedIds?: string[]
  relayDepth?: number
  metadata?: string | null
}

// ─── Composite types ──────────────────────────────────────────────────────────

export type DbPersonWithRelations = DbPerson & {
  skills: DbSkill[]
  cognition: DbCognition | null
}

// ─── Input types ──────────────────────────────────────────────────────────────

export interface CreatePersonInput {
  cognitiveType: string
  name: string
  role: string
  avatarAssetId?: string
  backstory?: string
  personality: string
  values: string
  communicationStyle?: string
  skills?: Array<{ name: string; type: string; proficiency: number; description?: string }>
  cognition?: CognitionCreateInput
}

export interface UpdatePersonInput {
  name?: string
  role?: string
  avatarAssetId?: string
  backstory?: string
  personality?: string
  values?: string
  communicationStyle?: string
  memoryEnabled?: boolean
  reflectionEnabled?: boolean
}

export interface CognitionCreateInput {
  personId: string
  mode: string
  modelSource?: string
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customModelAlias?: string
  customSkipSsl?: boolean
  customBypassProxy?: boolean
  customNoProxy?: string
  llmTimeoutMs?: number
  llmMaxTokens?: number
  watchProvider?: string
  watchModel?: string
  watchToken?: string
  watchBaseUrl?: string
  // Phase E2: Embedding config
  embeddingProvider?: string
  embeddingModel?: string
  embeddingToken?: string
  embeddingBaseUrl?: string
}

export interface CognitionUpdateInput {
  mode?: string
  modelSource?: string
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customModelAlias?: string
  customSkipSsl?: boolean
  customBypassProxy?: boolean
  customNoProxy?: string
  llmTimeoutMs?: number
  llmMaxTokens?: number
  watchProvider?: string
  watchModel?: string
  watchToken?: string
  watchBaseUrl?: string
  // Phase E2: Embedding config
  embeddingProvider?: string
  embeddingModel?: string
  embeddingToken?: string
  embeddingBaseUrl?: string
}

// ─── Tool types ───────────────────────────────────────────────────────────────

export type DbTool = {
  id: string        // In FileStore: equals handler. In PrismaStore: cuid.
  name: string
  type: string
  description: string
  version: string
  handler: string   // logical unique ID (e.g. "shell-runner")
  handlerType: string
  handlerUrl: string | null
  inputSchema: string   // JSON
  outputSchema: string  // JSON
  configSchema: string  // JSON
  config: string        // JSON
  enabled: boolean
  builtIn: boolean
  createdAt: Date
  updatedAt: Date
}

export type DbPersonToolAuth = {
  id: string
  personId: string
  toolId: string   // references DbTool.id
  config: string   // JSON
  createdAt: Date
  updatedAt: Date
}

export interface UpsertToolInput {
  name: string
  type: string
  description: string
  version?: string
  handler: string
  handlerType?: string
  handlerUrl?: string | null
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  configSchema?: Record<string, unknown>
  config?: Record<string, unknown>
  enabled?: boolean
  builtIn?: boolean
}

// Phase E2: Episodic Memory creation input
export interface CreateEpisodicMemoryInput {
  personId: string
  sourceType: string       // "chat_session" | "reflection"
  sourceId: string         // ChatSession.id or ReflectionRecord.id
  chatId?: string | null
  summary: string
  embedding?: number[]     // vector (optional; stored via raw SQL if provided)
  importance?: number      // 0-1, default 0.5
}

// ─── Project types (Phase P1) ────────────────────────────────────────────────

export type DbProject = {
  id: string
  companyId: string
  name: string
  description: string | null
  status: string            // "active" | "archived"
  createdByPersonId: string
  createdAt: Date
  updatedAt: Date
}

export type DbProjectDocument = {
  id: string
  projectId: string
  title: string
  contentType: string       // "markdown" | "text"
  content: string
  orderIndex: number
  createdByPersonId: string
  createdAt: Date
  updatedAt: Date
}

export type DbPersonalProjectCopy = {
  id: string
  projectId: string
  companyId: string
  personId: string
  workspaceSnapshotId: string | null
  branch: string
  status: string            // "active" | "pr_submitted" | "merged" | "closed"
  clonedAt: Date
  updatedAt: Date
}

export type DbPersonalDocument = {
  id: string
  copyId: string
  originalDocId: string | null
  title: string
  contentType: string
  content: string
  hasChanges: boolean
  createdAt: Date
  updatedAt: Date
}

export interface CreateProjectInput {
  companyId: string
  name: string
  description?: string
  createdByPersonId: string
}

export interface CreateProjectDocumentInput {
  projectId: string
  title: string
  contentType?: string
  content?: string
  orderIndex?: number
  createdByPersonId: string
}

export interface CreatePersonalProjectCopyInput {
  projectId: string
  companyId: string
  personId: string
  workspaceSnapshotId?: string
  branch: string
}

export interface CreatePersonalDocumentInput {
  copyId: string
  originalDocId?: string | null
  title: string
  contentType?: string
  content?: string
}
