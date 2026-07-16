// Tool types — Phase T1 / 工具三分类重构

/**
 * 工具三分类 (按作用域和风险划界):
 *   workspace — 只作用于当前任务绑定的代码仓沙箱内 (file-*, workspace-*);
 *               内置即用, JobProfile 按角色收边界
 *   system    — 触碰宿主机资源, 高风险 (shell-runner / screen-capture / browser-automation);
 *               公司级开关 + JobProfile + 危险命令黑名单
 *   connector — 访问外部世界 (http-request 及未来的 email/calendar/web-search);
 *               需要凭证配置; 禁止访问平台内部服务 (内部能力一律走执行动作)
 */
export type ToolCategory = 'workspace' | 'system' | 'connector'

/** @deprecated 旧分类值仅为兼容存量数据保留; 新工具一律使用 ToolCategory */
export type LegacyToolType = 'search' | 'execute' | 'storage' | 'api' | 'database' | 'communication' | 'custom' | 'vcs'

export type ToolType = ToolCategory | LegacyToolType
export type HandlerType = 'builtin' | 'webhook'
export type ExecutionStatus = 'pending' | 'running' | 'success' | 'error'

export interface ToolDTO {
  id: string
  name: string
  type: ToolType
  description: string
  version: string
  handler: string
  handlerType: HandlerType
  handlerUrl?: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  configSchema: Record<string, unknown>  // declares per-person config fields
  config: Record<string, unknown>
  enabled: boolean
  builtIn: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateToolDTO {
  name: string
  type: ToolType
  description: string
  version?: string
  handler: string
  handlerType?: HandlerType
  handlerUrl?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  config?: Record<string, unknown>
  enabled?: boolean
}

export interface UpdateToolDTO {
  name?: string
  description?: string
  enabled?: boolean
  handlerUrl?: string
  config?: Record<string, unknown>
}

export interface ExecuteToolDTO {
  input: Record<string, unknown>
  personId?: string  // when set, loads person's auth config and passes to handler
}

export interface GrantToolDTO {
  config?: Record<string, unknown>  // person's credentials/settings for this tool
}

/** ToolDTO extended with the person's stored auth config */
export interface PersonToolDTO extends ToolDTO {
  authConfig: Record<string, unknown>
}

export interface ToolExecutionDTO {
  id: string
  toolId: string
  personId?: string
  input: Record<string, unknown>
  output?: ToolOutput
  status: ExecutionStatus
  error?: string
  duration?: number
  startedAt: string
  endedAt?: string
}

export interface ToolArtifact {
  type: 'image' | 'video' | 'file' | 'log'
  name: string
  path: string
  mimeType?: string
}

export interface ToolOutput {
  data: Record<string, unknown>
  artifacts?: ToolArtifact[]
}
