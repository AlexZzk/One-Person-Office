/**
 * 员工模块共享类型
 * 前端与后端共用同一套类型定义，避免不同步
 */

// ─── 员工类型 ────────────────────────────────────────────────────────────────

export type EmployeeType = 'AI' | 'HUMAN' | 'HYBRID'

export type EmployeeStatus =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'PENDING_ACTIVATION' // 员工转移后，等待新拥有者配置 credential

// ─── 身份层（Identity） ───────────────────────────────────────────────────────

export interface EmployeeIdentity {
  name: string
  role: string
  backstory?: string
  personality: string[]       // 性格标签，如 ["严谨", "好奇", "直率"]
  values: string[]            // 价值观，如 ["效率优先", "诚实反馈"]
  communicationStyle?: string // 沟通风格描述
  avatarAssetId?: string      // 视觉模型资产 ID（模型模块）
}

// ─── 能力层（Capability） ─────────────────────────────────────────────────────

export type SkillType = 'technical' | 'domain' | 'communication' | 'management' | 'creative'

export interface Skill {
  id: string
  name: string
  type: SkillType
  proficiency: number         // 0-100，通过反思动态更新
  description?: string
  acquiredAt: Date
  updatedAt: Date
}

// ─── 思维引擎配置（BrainConfig，仅 AI 员工）──────────────────────────────────

export interface ModelPreference {
  provider: string            // 'anthropic' | 'openai' | 'zhipu' | 其他
  model: string               // 'claude-sonnet-4-6' | 'gpt-4o' | 等
}

export interface BrainConfig {
  modelPreference: ModelPreference
  // credential 字段不在前端类型中暴露（安全考虑）
  hasCredential: boolean      // 是否已配置 token（前端只知道有没有，不知道值）
}

// ─── 状态层（State） ──────────────────────────────────────────────────────────

export type ActivityStatus = 'idle' | 'busy' | 'reflecting' | 'wandering' | 'offline'

export interface EmployeeState {
  activityStatus: ActivityStatus
  currentActivity?: string    // 当前活动描述，如 "正在处理任务 #123"
  isOnline: boolean
  lastSeenAt?: Date
  // 位置信息（办公室模块启用后使用）
  location?: {
    x: number
    y: number
    roomId?: string
  }
}

// ─── 完整员工 DTO ─────────────────────────────────────────────────────────────

export interface EmployeeDTO {
  id: string
  type: EmployeeType
  status: EmployeeStatus
  isTransferable: boolean
  identity: EmployeeIdentity
  skills: Skill[]
  brainConfig?: BrainConfig   // 仅 AI 员工有此字段
  state: EmployeeState
  createdAt: Date
  updatedAt: Date
}

// ─── 创建/更新 DTO ────────────────────────────────────────────────────────────

export interface CreateEmployeeDTO {
  type: EmployeeType
  identity: EmployeeIdentity
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  brainConfig?: {
    modelPreference: ModelPreference
    token?: string            // 创建时可选提供，加密存储
  }
}

export interface UpdateEmployeeDTO {
  identity?: Partial<EmployeeIdentity>
  skills?: Array<Omit<Skill, 'id' | 'acquiredAt' | 'updatedAt'>>
  brainConfig?: {
    modelPreference?: ModelPreference
    token?: string
  }
}

// ─── 聊天 DTO ─────────────────────────────────────────────────────────────────

export interface ChatMessageDTO {
  content: string
  sessionId?: string          // 会话 ID，用于关联上下文；不传则创建新会话
}

export interface ChatResponseDTO {
  content: string
  sessionId: string
  employeeId: string
  timestamp: Date
}
