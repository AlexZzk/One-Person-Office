/**
 * Person 模块共享类型
 * 前端与后端共用同一套类型定义，避免不同步
 *
 * Person 完整结构由 8 个独立系统组成：
 *   Identity    → 这个人「叫什么、是谁」（客观事实）
 *   SOUL        → 这个人「是什么样的人」（性格核心，驱动 AI Persona）
 *   Capability  → 这个人「能做什么」（技能与熟练度）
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

export type CognitiveType = 'AI' | 'ROBOT' | 'HUMAN'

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

// ─── Capability（能力）───────────────────────────────────────────────────────
// 回答「这个人能做什么」
// Skill（技能）≠ Tool（工具）：Skill 是内在能力，Tool 是外部独立资产

export type SkillType = 'technical' | 'domain' | 'communication' | 'management' | 'creative'

export interface Skill {
  id: string
  name: string
  type: SkillType
  proficiency: number       // 0-100，由 Reflection 系统动态更新
  description?: string
  acquiredAt: Date
  updatedAt: Date
}

// ─── Action（行动）── TodoList ────────────────────────────────────────────────
// 回答「这个人打算做什么」
// 驱动 Worker 执行引擎的工作循环

export type TodoSourceType = 'COMMAND' | 'DELEGATION' | 'REFLECTION' | 'SCHEDULE' | 'SELF'
export type TodoStatus = 'pending' | 'in_progress' | 'done' | 'cancelled' | 'deferred'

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

export interface LLMCognitionConfig {
  provider: string          // 'anthropic' | 'openai' | 'zhipu' 等
  model: string             // 'claude-sonnet-4-6' | 'gpt-4o' 等
  hasCredential: boolean    // 是否已配置 token（前端只知道有没有）
}

export interface RuleCognitionConfig {
  ruleEngine: string
  description?: string
}

export interface Cognition {
  mode: CognitionMode
  llm?: LLMCognitionConfig   // mode === 'LLM' 时存在
  rule?: RuleCognitionConfig // mode === 'RULE' 时存在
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
  identity: PersonIdentity   // 身份标识
  soul: PersonSOUL           // 灵魂性格
  skills: Skill[]            // 能力层
  cognition?: Cognition      // 认知驱动（HUMAN 类型无此字段）
  state: PersonState         // 当前状态
  // Memory / Reflection / Relationship / Action 通过各自 API 单独访问
  createdAt: Date
  updatedAt: Date
}

// ─── 创建/更新 DTO ────────────────────────────────────────────────────────────

export interface CreatePersonDTO {
  cognitiveType: CognitiveType
  identity: PersonIdentity
  soul: PersonSOUL
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  cognition?: {
    mode: CognitionMode
    provider?: string         // LLM 模式
    model?: string            // LLM 模式
    token?: string            // LLM 模式，创建时可选提供，加密存储
    ruleEngine?: string       // RULE 模式（Phase E4+）
  }
}

export interface UpdatePersonDTO {
  identity?: Partial<PersonIdentity>
  soul?: Partial<PersonSOUL>
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  cognition?: {
    provider?: string
    model?: string
    token?: string
  }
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
  intent: MessageIntent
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
