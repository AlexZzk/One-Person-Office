import client from './client'

export const LLM_PROVIDERS = ['anthropic', 'openai', 'custom'] as const
export type LLMProviderId = typeof LLM_PROVIDERS[number]

/** 后端返回的公司模型配置 (token 不回显明文, 只有 hasToken / hasAuthToken). */
export interface CompanyLLMConfigDTO {
  id: string
  companyId: string
  label: string
  provider: LLMProviderId
  model: string
  hasToken: boolean
  hasAuthToken: boolean
  baseUrl: string | null
  skipSsl: boolean
  bypassProxy: boolean
  noProxy: string | null
  timeoutMs: number | null
  maxTokens: number | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateCompanyLLMConfigInput {
  label: string
  provider: LLMProviderId
  model: string
  token?: string
  baseUrl?: string
  authToken?: string
  skipSsl?: boolean
  bypassProxy?: boolean
  noProxy?: string
  timeoutMs?: number
  maxTokens?: number
  notes?: string
}

export type UpdateCompanyLLMConfigInput = Partial<CreateCompanyLLMConfigInput>

export function listCompanyLLMConfigs(companyId: string) {
  return client.get<CompanyLLMConfigDTO[]>(`/companies/${companyId}/llm-configs`).then(r => r.data)
}

export function createCompanyLLMConfig(companyId: string, dto: CreateCompanyLLMConfigInput) {
  return client.post<CompanyLLMConfigDTO>(`/companies/${companyId}/llm-configs`, dto).then(r => r.data)
}

export function updateCompanyLLMConfig(companyId: string, id: string, dto: UpdateCompanyLLMConfigInput) {
  return client.patch<CompanyLLMConfigDTO>(`/companies/${companyId}/llm-configs/${id}`, dto).then(r => r.data)
}

export function deleteCompanyLLMConfig(companyId: string, id: string, opts: { force?: boolean } = {}) {
  const qs = opts.force ? '?force=1' : ''
  return client.delete(`/companies/${companyId}/llm-configs/${id}${qs}`).then(r => r.data)
}

/** 查谁在引用此 LLM 配置 (前端删除/编辑前用) */
export function listCompanyLLMConfigReferences(companyId: string, id: string) {
  return client.get<Array<{ personId: string; personName: string }>>(
    `/companies/${companyId}/llm-configs/${id}/references`,
  ).then(r => r.data)
}

export const PROVIDER_LABELS: Record<LLMProviderId, string> = {
  anthropic: 'Claude (Anthropic)',
  openai: 'OpenAI (GPT)',
  custom: '自定义 (OpenAI 兼容协议)',
}
