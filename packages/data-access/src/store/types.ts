// =============================================================================
// R6 存储层合并: 本文件由 person / company / worker-engine 三服务的 types.ts
// 合并而来 (公司版为基底, 同名分歧取最宽版本)。三服务通过 shim 复用同一份定义。
// =============================================================================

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
  canCreateProject?: boolean    // M5.2: 允许该 AI 自主创建公司项目
  createdAt: Date
  updatedAt: Date
}

export type DbCognition = {
  id: string
  updatedAt: Date
  mode: string
  modelSource: string
  // M5.x: modelSource='company' 时指向 CompanyLLMConfig.id; 'personal' 时为 null
  companyLlmConfigId: string | null
  llmProvider: string | null
  llmModel: string | null
  llmToken: string | null
  llmTokenOwnerId: string | null
  customBaseUrl: string | null
  customAuthToken: string | null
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
export type DbReflectionRecord = {
  id: string
  personId: string
  sourceType: string    // "session" | "todo"
  sourceId: string      // ChatSession.id 或 TodoItem.id
  chatId: string | null
  summary: string       // 发生了什么
  insights: string      // JSON: string[]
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

export type DbTodo = {
  id: string
  personId: string
  title: string
  description: string | null
  priority: number
  // M1: 新增 waiting_for_subtasks(等子任务完成) / blocked(NEED_PERSON 等阻塞)
  // "pending" | "in_progress" | "waiting_reply" | "waiting_for_subtasks" | "blocked"
  // | "done" | "cancelled" | "deferred"
  status: string
  sourceType: string
  sourceId: string | null
  sourcePersonId: string | null
  // M0.1: 协作上下文关联
  chatId: string | null
  sessionId: string | null
  projectId: string | null
  // M5.3: 需求 + 代码仓关联 (任务真正在哪个 codeRepo 干活由这两个字段决定)
  requirementId?: string | null
  codeRepoId?: string | null
  // M1: 委派树关联
  parentTodoId: string | null
  delegatedByPersonId: string | null
  waitingForTodoIds: string
  blockedReason: string | null
  blockedDetail: string | null
  interruptable: boolean
  dueAt: Date | null
  waitingChatId: string | null
  /** ask_colleague 具体在等谁的回复; 有值时 resume 只认这个人的消息 */
  waitingForPersonId?: string | null
  /** T1-8: 任务级开发分支 (mid-task collaboration), 父子任务共享, 系统自动维护 */
  branch: string | null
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
  projectId: string | null  // references Project.id (git-based workflow)
  codeRepoId: string | null // R4: PR 分支所在的代码仓
  projectPath: string
  sourceBranch: string
  targetRef: string
  taskId: string | null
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
  projectId?: string | null
  /** R4 codeRepo 单轨: PR 分支所在的代码仓 */
  codeRepoId?: string | null
  projectPath: string
  sourceBranch: string
  targetRef: string
  taskId?: string | null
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
  canCreateProject?: boolean
}

export interface CognitionCreateInput {
  personId: string
  mode: string
  modelSource?: string
  companyLlmConfigId?: string | null
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customAuthToken?: string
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
  companyLlmConfigId?: string | null
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customAuthToken?: string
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
  // M5.3 扩展
  pmPersonId?: string | null
  archiveTagName?: string | null
  archivedAt?: Date | null
}

// M0.5: 已删除——
//   DbProjectDocument / DbPersonalProjectCopy / DbPersonalDocument
//   CreateProjectDocumentInput / CreatePersonalProjectCopyInput / CreatePersonalDocumentInput
// (git 单轨制,所有项目内容存于文件系统)

// M5.3: CodeRepo / ProjectRepo / Requirement 模型类型 (Phase 1: schema only)
export type DbCodeRepo = {
  id: string
  companyId: string
  name: string
  description: string | null
  kind: string                // "standard" | "project"
  bareRepoPath: string
  defaultBranch: string
  status: string              // "active" | "archived"
  createdByPersonId: string
  createdAt: Date
  updatedAt: Date
}

export type DbProjectRepo = {
  id: string
  projectId: string
  codeRepoId: string
  role: string | null
  addedAt: Date
}

export type DbRequirement = {
  id: string
  companyId: string
  projectId: string | null
  codeRepoId: string | null
  title: string
  description: string | null
  status: string              // "planning" | "developing" | "reviewing" | "testing" | "done" | "cancelled"
  assigneePersonId: string | null
  createdByPersonId: string
  createdAt: Date
  updatedAt: Date
  completedAt: Date | null
}

export interface CreateCodeRepoInput {
  companyId: string
  name: string
  description?: string
  kind?: 'standard' | 'project' | 'docs' | 'archive'
  bareRepoPath: string
  defaultBranch?: string
  createdByPersonId: string
}

export interface CreateRequirementInput {
  companyId: string
  projectId?: string | null
  codeRepoId?: string | null
  title: string
  description?: string
  status?: string
  assigneePersonId?: string
  createdByPersonId: string
}

export interface CreateProjectInput {
  companyId: string
  name: string
  description?: string
  createdByPersonId: string
}

// ─── M5.x: 公司共有 LLM 配置 ──────────────────────────────────────────────────

export type DbCompanyLLMConfig = {
  id: string
  companyId: string
  label: string
  provider: string             // "anthropic" | "openai" | "custom"
  model: string
  token: string | null
  baseUrl: string | null
  authToken: string | null
  skipSsl: boolean
  bypassProxy: boolean
  noProxy: string | null
  timeoutMs: number | null
  maxTokens: number | null
  notes: string | null
  createdAt: Date
  updatedAt: Date
}

export interface CreateCompanyLLMConfigInput {
  companyId: string
  label: string
  provider: string
  model: string
  token?: string | null
  baseUrl?: string | null
  authToken?: string | null
  skipSsl?: boolean
  bypassProxy?: boolean
  noProxy?: string | null
  timeoutMs?: number | null
  maxTokens?: number | null
  notes?: string | null
}

export interface UpdateCompanyLLMConfigPatch {
  label: string
  provider: string
  model: string
  token: string | null
  baseUrl: string | null
  authToken: string | null
  skipSsl: boolean
  bypassProxy: boolean
  noProxy: string | null
  timeoutMs: number | null
  maxTokens: number | null
  notes: string | null
}

export type DbProjectRepoLink = {
  id: string
  projectId: string
  codeRepoId: string
  role: string | null
}
