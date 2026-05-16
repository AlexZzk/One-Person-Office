/**
 * Person 模块共享类型
 * 前端与后端共用同一套类型定义，避免不同步
 *
 * Person 完整结构由 7 个独立系统组成（M2.5: 旧 Capability 概念已废弃，未来 Skill 走 Claude-Code 风格 SKILL.md 包按需注入）：
 *   Identity    → 这个人「叫什么、是谁」（客观事实）
 *   SOUL        → 这个人「是什么样的人」（性格核心，驱动 AI Persona）
 *   Memory      → 这个人「记得什么」（对话历史、情节记忆）
 *   Reflection  → 这个人「如何成长」（反思与经验积累）
 *   Relationship→ 这个人「认识谁」（协作关系与信任度）
 *   Action      → 这个人「打算做什么」（TodoList，驱动执行引擎）
 *   Cognition   → 这个人「怎么思考」（LLM/规则引擎，组合挂载，可选）
 *
 * 注意：
 *   - SOUL 仅指性格/价值观/沟通风格，不是以上所有系统的统称
 *   - Employee（员工）是 Person 加入公司后的角色身份，属于公司模块
 *   - Worker 是 Person 处于任务执行状态时的运行时称谓，非独立类型
 */

// ─── 认知类型 ─────────────────────────────────────────────────────────────────

/**
 * 认知类型 (产品当前仅有两种: AI / HUMAN).
 * - AI: LLM 驱动的虚拟员工 (Cognition.mode = LLM)
 * - HUMAN: 人类 (现阶段用此选项标识真人; 未来接系统账号后, 真人通过登录而非
 *   PersonRecord 表达, HUMAN Person 主要用于"被引用为合作者"的场景)
 *
 * ROBOT (规则引擎) 已从前端选项中下架. 数据库 enum 暂保留兼容值, 不再创建.
 */
export type CognitiveType = 'AI' | 'HUMAN'

export type PersonStatus =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'PENDING_ACTIVATION' // 转移后等待新拥有者配置认知凭证

// ─── Identity（身份标识）──────────────────────────────────────────────────────
// 回答「这个人叫什么、是谁」的客观事实性信息

export interface PersonIdentity {
  name: string
  role: string              // 职能/头衔，如 "产品经理"、"后端工程师"
  avatarAssetId?: string    // 视觉形象资产 ID（模型模块）
}

// ─── SOUL（灵魂）─────────────────────────────────────────────────────────────
// 回答「这个人是什么样的人」
// 这是构建 AI Prompt 中 Persona 部分的唯一来源
// System Prompt Persona = backstory + personality + values + communicationStyle

export interface PersonSOUL {
  backstory?: string        // 背景故事，塑造 SOUL 形成的来源
  personality: string[]     // 性格标签，如 ["严谨", "好奇", "直率"]
  values: string[]          // 核心价值观，如 ["效率优先", "诚实反馈"]
  communicationStyle?: string // 沟通风格，如 "简洁直接，不拐弯抹角"
}

// ─── Action（行动）── TodoList ────────────────────────────────────────────────
// 回答「这个人打算做什么」
// 驱动 Worker 执行引擎的工作循环

export type TodoSourceType = 'COMMAND' | 'DELEGATION' | 'REFLECTION' | 'SCHEDULE' | 'SELF' | 'PR_REVIEW'

// M1: 新增 waiting_for_subtasks(delegate 后等子任务) / blocked(NEED_PERSON 等阻塞)
export type TodoStatus =
  | 'pending'
  | 'in_progress'
  | 'waiting_reply'
  | 'waiting_for_subtasks'
  | 'blocked'
  | 'done'
  | 'cancelled'
  | 'deferred'

/** M1: 阻塞原因枚举 */
export type TodoBlockedReason = 'NEED_PERSON' | 'NEED_TOOL' | 'NEED_SKILL' | 'NEED_INFO' | 'OTHER'

export interface TodoItem {
  id: string
  personId: string
  title: string
  description?: string
  priority: number          // 0-100，越高越优先
  status: TodoStatus

  sourceType: TodoSourceType
  sourceId?: string         // 来源记录 ID（消息 ID、反思 ID 等）
  sourcePersonId?: string   // 发起人（DELEGATION 时有值）

  // M0.1: 协作上下文关联
  // chatId    : 决定回报通知发到哪个 chat(Direct/Group 均有效)
  // sessionId : Direct Chat 来源时填;Group Chat 来源时空
  // projectId : 工作类任务有值;闲聊/提醒类可空
  chatId?: string
  sessionId?: string
  projectId?: string

  // M1: 委派树关联
  parentTodoId?: string             // 父任务 ID(顶层任务无)
  delegatedByPersonId?: string      // 派给我的人 ID(=parent.personId,便于直接通知)
  waitingForTodoIds: string[]       // 我在等哪些子任务完成(仅 waiting_for_subtasks 有意义)
  blockedReason?: TodoBlockedReason // 阻塞原因
  blockedDetail?: string            // 阻塞详情(JSON 字符串,例 {roleNeeded:"frontend"})

  interruptable: boolean    // 执行中能否被更高优先级任务打断
  dueAt?: Date

  createdAt: Date
  startedAt?: Date
  completedAt?: Date
}

// ─── Cognition（认知驱动，组合挂载）──────────────────────────────────────────
// 回答「这个人怎么思考」
// HUMAN 类型不需要 Cognition（真实人类自行思考）

export type CognitionMode = 'LLM' | 'RULE'
export type ModelSource = 'company' | 'personal'

export interface LLMCognitionConfig {
  provider: string          // 'anthropic' | 'openai' | 'custom'
  model: string             // 'claude-sonnet-4-6' | 'gpt-4o' 等
  modelAlias?: string       // custom provider 的展示别名
  hasCredential: boolean    // 是否已配置 token（前端只知道有没有，不返回原文）
  customBaseUrl?: string    // custom provider 的 API 地址（仅 provider=custom 时返回）
  hasCustomAuthToken?: boolean // custom provider 是否已配置 x-auth-token（不返回明文）
  hasCustomUrl?: boolean    // custom provider 是否已配置 Base URL（兼容旧字段）
  skipSsl?: boolean         // 是否跳过 SSL 证书验证
  bypassProxy?: boolean     // 是否完全绕过系统代理
  noProxy?: string          // 不走代理的域名/IP 列表（逗号分隔），bypassProxy=false 时有效
  llmTimeoutMs?: number     // LLM 请求超时（毫秒）；未设置时使用默认值（10 分钟）
  llmMaxTokens?: number     // 单次回复最大 Token 数；未设置时使用默认值（8192）。推荐值：4096 / 8192 / 16384 / 32768
}

// 审视模型（心跳/自主性检测用）
// 当 AI 处于 idle 状态时，以固定频率调用此模型进行自我状态检查
// 建议使用低成本模型（如 claude-haiku、gpt-4o-mini）以控制 Token 消耗
export interface WatchLLMConfig {
  provider: string          // 继承主模型时此字段与主模型相同
  model: string
  hasCredential: boolean
  customBaseUrl?: string    // custom provider 的 API 地址
  hasCustomUrl?: boolean
}

export interface RuleCognitionConfig {
  ruleEngine: string
  description?: string
}

// Phase E2: 个人 Embedding 配置
export interface EmbeddingConfig {
  provider: string           // 'openai' | 'custom'
  model: string              // e.g. 'text-embedding-3-small', 'nomic-embed-text'
  hasCredential: boolean     // 是否已配置 API Key（前端只知道有没有）
  baseUrl?: string           // custom embedding endpoint (Ollama 等)
}

export interface Cognition {
  mode: CognitionMode
  modelSource: ModelSource   // 'personal'（独立） | 'company'（公司统一）
  /** M5.x: modelSource='company' 时指向 CompanyLLMConfig.id; 否则不存在. */
  companyLlmConfigId?: string
  llm?: LLMCognitionConfig   // mode === 'LLM' 时存在
  watchLLM?: WatchLLMConfig  // 独立审视模型配置（未设置则继承主模型）
  rule?: RuleCognitionConfig // mode === 'RULE' 时存在（E4+）
  embedding?: EmbeddingConfig // Phase E2: 个人 Embedding 配置（可选，覆盖系统默认）
}

// ─── 状态层（State） ──────────────────────────────────────────────────────────

export type ActivityStatus = 'idle' | 'busy' | 'reflecting' | 'wandering' | 'offline'

export interface PersonState {
  activityStatus: ActivityStatus
  currentActivity?: string
  isOnline: boolean
  lastSeenAt?: Date
  location?: {
    x: number
    y: number
    roomId?: string
  }
}

// ─── 完整 Person DTO ──────────────────────────────────────────────────────────

export interface PersonDTO {
  id: string
  cognitiveType: CognitiveType
  status: PersonStatus
  isTransferable: boolean
  memoryEnabled: boolean        // Phase E2: 是否启用跨会话情节记忆检索
  reflectionEnabled: boolean    // Phase E3: 是否在 Session 结束后自动反思
  canCreateProject: boolean     // M5.2: 是否允许该 AI 自主创建公司项目 (人类默认不限制,字段对其无意义)
  identity: PersonIdentity      // 身份标识
  soul: PersonSOUL              // 灵魂性格
  cognition?: Cognition         // 认知驱动（HUMAN 类型无此字段）
  state: PersonState            // 当前状态
  // Memory / Reflection / Relationship / Action 通过各自 API 单独访问
  createdAt: Date
  updatedAt: Date
}

// ─── 创建/更新 DTO ────────────────────────────────────────────────────────────

export interface CognitionInput {
  mode?: CognitionMode
  modelSource?: ModelSource  // 'personal'（默认）| 'company'

  /** M5.x: modelSource='company' 时指向 CompanyLLMConfig.id; 切回 'personal' 应传 '' 显式清空 */
  companyLlmConfigId?: string

  // 主对话模型
  provider?: string          // 'anthropic' | 'openai' | 'custom'
  model?: string
  token?: string             // 加密存储，留空则保持不变

  // 自定义 OpenAI 兼容协议（provider = 'custom' 时有效）
  customBaseUrl?: string     // API 地址，如 http://localhost:11434/v1
  customAuthToken?: string   // 可选：custom provider 的 x-auth-token（放在请求 Header）
  customModelAlias?: string  // 展示别名，如 "本地 Qwen2.5-72B"
  customSkipSsl?: boolean    // 跳过 SSL 证书验证（自签名证书场景）
  customBypassProxy?: boolean // 绕过系统代理直连（完全不走代理）
  customNoProxy?: string      // 不走代理的域名/IP 列表（逗号分隔，如 "192.168.1.*,localhost"）

  // 审视模型（心跳/自主性检测）
  watchProvider?: string     // 留空 = 继承主模型；'anthropic'|'openai'|'custom'
  watchModel?: string
  watchToken?: string
  watchBaseUrl?: string      // custom 审视模型的 API 地址

  // RULE 模式（E4+）
  ruleEngine?: string

  // Phase E2: 个人 Embedding 配置（可选，覆盖系统默认）
  embeddingProvider?: string  // 'openai' | 'custom'
  embeddingModel?: string     // e.g. 'text-embedding-3-small'
  embeddingToken?: string     // Embedding API Key（留空则保持不变）
  embeddingBaseUrl?: string   // 自定义 endpoint（Ollama 等）
}

export interface CreatePersonDTO {
  cognitiveType: CognitiveType
  identity: PersonIdentity
  soul: PersonSOUL
  cognition?: CognitionInput
}

export interface UpdatePersonDTO {
  identity?: Partial<PersonIdentity>
  soul?: Partial<PersonSOUL>
  cognition?: CognitionInput
  memoryEnabled?: boolean       // Phase E2: 启用/禁用情节记忆检索
  reflectionEnabled?: boolean   // Phase E3: 启用/禁用自动反思
  canCreateProject?: boolean    // M5.2: 启用/禁用 AI 自主创建项目
}

// ─── 通信 DTO ─────────────────────────────────────────────────────────────────
//
// 消息管道全景：
//   发送方 POST /persons/:id/messages
//     → MessageService 按 intent 路由
//       COMMAND / DELEGATION → 创建 TodoItem（不需要 LLM）→ 立即返回 202
//       CHAT                 → CognitionService 调 LLM     → sync:200/async:202
//       NOTIFY               → 存储通知                    → 立即返回 200
//       RESULT_REPORT        → 更新对应 TodoItem 状态      → 立即返回 200
//
// deliveryMode:
//   sync  → 调用方等待结果，适合 CHAT（简单问答）/ NOTIFY
//   async → 立即返回 jobId，调用方轮询，适合 COMMAND / DELEGATION / 慢 LLM

export type MessageIntent =
  | 'COMMAND'           // 指令，接收方直接创建 TodoItem 执行
  | 'DELEGATION'        // 委托，接收方可接受/拒绝/协商后创建 TodoItem
  | 'CHAT'             // 对话，接收方通过 Cognition 生成回复
  | 'NOTIFY'           // 通知，接收方存储，无需回复
  | 'RESULT_REPORT'    // 任务结果汇报，更新发起方的 TodoItem 状态
  | 'OPINION_REQUEST'  // 征求意见，接收方给出 CHAT 类型回复
  | 'FEEDBACK'         // 反馈，接收方存储，可触发 Reflection
  | 'SYSTEM_NOTICE'    // 系统通知（非 Person 发出）

export type DeliveryMode = 'sync' | 'async'

export interface SendMessageDTO {
  intent?: MessageIntent
  content: string                     // 消息正文（自然语言 或 结构化描述）
  sessionId?: string                  // CHAT 会话 ID，不传则创建新会话
  senderPersonId?: string             // Person 互发时填写发送方 ID，用户发则不填
  deliveryMode?: DeliveryMode         // 默认 sync
  priority?: number                   // 0-100，用于 COMMAND/DELEGATION 的 TodoItem 优先级
  // COMMAND / DELEGATION 专属：结构化任务信息（不填则由 content 直接作为 title）
  taskTitle?: string
  taskDescription?: string
  taskDueAt?: string                  // ISO 8601
}

// 统一返回结构
export interface MessageResult {
  messageId: string
  conversationId: string
  sessionId: string
  status: 'replied' | 'queued' | 'delivered' | 'accepted' | 'rejected'
  // sync CHAT 时有值
  reply?: string
  // COMMAND/DELEGATION 时有值（创建了 TodoItem）
  todoItemId?: string
  // async 时有值，可 GET /persons/:id/messages/:jobId/result 轮询
  jobId?: string
  timestamp: Date
}

export interface MessageDTO {
  id: string
  conversationId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  intent?: MessageIntent
  senderPersonId?: string
  deliveryMode: DeliveryMode
  createdAt: Date
}

export interface ConversationDTO {
  id: string
  personId: string
  sessionId: string
  type: 'direct' | 'group'
  status: 'active' | 'closed'
  messages: MessageDTO[]
  createdAt: Date
  updatedAt: Date
}
