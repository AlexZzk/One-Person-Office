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

export type MessageIntent =
  | 'COMMAND'
  | 'DELEGATION'
  | 'CHAT'
  | 'NOTIFY'
  | 'RESULT_REPORT'
  | 'OPINION_REQUEST'
  | 'FEEDBACK'
  | 'SYSTEM_NOTICE'

export interface SendMessageDTO {
  intent: MessageIntent
  content: string
  sessionId?: string          // CHAT 模式用于关联上下文
  priority?: 'low' | 'normal' | 'high' | 'urgent'
}

export interface MessageResponseDTO {
  content: string
  personId: string
  messageId: string
  sessionId?: string
  timestamp: Date
}
