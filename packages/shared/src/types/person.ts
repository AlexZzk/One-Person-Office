/**
 * 人员模块共享类型
 * 前端与后端共用同一套类型定义，避免不同步
 *
 * 核心设计：Person 是独立的基础实体，通过组合方式挂载认知层（Cognition）
 *   - HUMAN：真实人类，无需认知层配置（本人自行思考）
 *   - AI：通过大语言模型驱动思考，需要 LLM 认知层配置
 *   - ROBOT：通过规则引擎驱动行为，需要 RULE 认知层配置（Phase E4+）
 *
 * Employee（员工）不是一个类型，而是 Person 加入某公司后的身份标签，属于公司模块范畴。
 * Worker 不是一个类型，而是 Person 处于任务执行状态时的运行时称谓。
 */

// ─── Person 认知类型 ──────────────────────────────────────────────────────────

export type CognitiveType = 'AI' | 'ROBOT' | 'HUMAN'

export type PersonStatus =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'PENDING_ACTIVATION' // 转移后等待新拥有者配置认知凭证

// ─── 身份层（Identity） ───────────────────────────────────────────────────────

export interface PersonIdentity {
  name: string
  role: string              // 职能/头衔，如 "产品经理"、"后端工程师"
  backstory?: string
  personality: string[]     // 性格标签，如 ["严谨", "好奇", "直率"]
  values: string[]          // 价值观，如 ["效率优先", "诚实反馈"]
  communicationStyle?: string
  avatarAssetId?: string    // 视觉模型资产 ID（模型模块）
}

// ─── 能力层（Capability） ─────────────────────────────────────────────────────

export type SkillType = 'technical' | 'domain' | 'communication' | 'management' | 'creative'

export interface Skill {
  id: string
  name: string
  type: SkillType
  proficiency: number       // 0-100，通过反思动态更新
  description?: string
  acquiredAt: Date
  updatedAt: Date
}

// ─── 认知层（Cognition，组合挂载）───────────────────────────────────────────

export type CognitionMode = 'LLM' | 'RULE'

/**
 * LLM 模式：AI 类型使用，通过大语言模型驱动思考
 * model_preference 属于 Person，随 Person 转移
 * credential 属于当前拥有者，任何转移时强制清空
 */
export interface LLMCognitionConfig {
  provider: string          // 'anthropic' | 'openai' | 'zhipu' 等
  model: string             // 'claude-sonnet-4-6' | 'gpt-4o' 等
  hasCredential: boolean    // 是否已配置 token（前端只知道有没有）
}

/**
 * RULE 模式：ROBOT 类型使用，通过规则引擎驱动行为（Phase E4+）
 */
export interface RuleCognitionConfig {
  ruleEngine: string        // 规则引擎标识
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
  currentActivity?: string  // 当前活动描述，如 "正在处理任务 #123"
  isOnline: boolean
  lastSeenAt?: Date
  // 位置信息（办公室模块启用后使用）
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
  identity: PersonIdentity
  skills: Skill[]
  cognition?: Cognition     // HUMAN 类型无此字段
  state: PersonState
  createdAt: Date
  updatedAt: Date
}

// ─── 创建/更新 DTO ────────────────────────────────────────────────────────────

export interface CreatePersonDTO {
  cognitiveType: CognitiveType
  identity: PersonIdentity
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  cognition?: {
    mode: CognitionMode
    provider?: string       // LLM 模式
    model?: string          // LLM 模式
    token?: string          // LLM 模式，创建时可选提供，加密存储
    ruleEngine?: string     // RULE 模式（Phase E4+）
  }
}

export interface UpdatePersonDTO {
  identity?: Partial<PersonIdentity>
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  cognition?: {
    provider?: string
    model?: string
    token?: string
  }
}

// ─── 聊天 DTO ─────────────────────────────────────────────────────────────────

export interface ChatMessageDTO {
  content: string
  sessionId?: string        // 会话 ID，用于关联上下文；不传则创建新会话
}

export interface ChatResponseDTO {
  content: string
  sessionId: string
  personId: string
  timestamp: Date
}
