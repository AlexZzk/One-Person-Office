// Tool types — Phase T1

export type ToolType = 'search' | 'execute' | 'storage' | 'api' | 'database' | 'communication' | 'custom'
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
  personId?: string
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
