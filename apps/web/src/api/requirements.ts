import client from './client'

export const REQUIREMENT_STATUSES = [
  'planning',
  'developing',
  'reviewing',
  'testing',
  'done',
  'cancelled',
] as const

export type RequirementStatus = typeof REQUIREMENT_STATUSES[number]

export interface RequirementDTO {
  id: string
  companyId: string
  projectId: string | null
  codeRepoId: string | null
  title: string
  description: string | null
  status: RequirementStatus
  assigneePersonId: string | null
  createdByPersonId: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface CreateRequirementInput {
  title: string
  description?: string
  projectId?: string
  codeRepoId?: string
  assigneePersonId?: string
  status?: RequirementStatus
  createdByPersonId: string
}

export interface UpdateRequirementInput {
  title?: string
  description?: string
  status?: RequirementStatus
  assigneePersonId?: string | null
  codeRepoId?: string | null
  projectId?: string | null
}

export interface ListRequirementsFilter {
  status?: RequirementStatus
  /** 传字符串 'null' 表示只列 standalone */
  projectId?: string
  codeRepoId?: string
  assigneePersonId?: string
}

export function createRequirement(companyId: string, dto: CreateRequirementInput) {
  return client
    .post<RequirementDTO>(`/companies/${companyId}/requirements`, dto)
    .then(r => r.data)
}

export function listRequirements(companyId: string, filter?: ListRequirementsFilter) {
  return client
    .get<RequirementDTO[]>(`/companies/${companyId}/requirements`, { params: filter })
    .then(r => r.data)
}

export function getRequirement(companyId: string, id: string) {
  return client
    .get<RequirementDTO>(`/companies/${companyId}/requirements/${id}`)
    .then(r => r.data)
}

export function updateRequirement(companyId: string, id: string, dto: UpdateRequirementInput) {
  return client
    .patch<RequirementDTO>(`/companies/${companyId}/requirements/${id}`, dto)
    .then(r => r.data)
}

export function deleteRequirement(companyId: string, id: string) {
  return client.delete(`/companies/${companyId}/requirements/${id}`).then(r => r.data)
}

export interface DispatchRequirementResult {
  todoId: string
  deduplicated: boolean
}

/**
 * 派工: 给需求的 assignee 创建一个 todo, 带 requirementId + codeRepoId + projectId.
 * 幂等: 已有 pending/in_progress 同需求 todo 时返回原 todo (deduplicated=true).
 */
export function dispatchRequirement(companyId: string, id: string, dispatchedByPersonId: string) {
  return client
    .post<DispatchRequirementResult>(`/companies/${companyId}/requirements/${id}/dispatch`, { dispatchedByPersonId })
    .then(r => r.data)
}

// ─── UI helpers ─────────────────────────────────────────────────────────────

export const REQUIREMENT_STATUS_META: Record<RequirementStatus, { label: string; type: '' | 'success' | 'warning' | 'info' | 'danger'; order: number }> = {
  planning:   { label: '规划中', type: 'info',    order: 0 },
  developing: { label: '开发中', type: '',        order: 1 },
  reviewing:  { label: '评审中', type: 'warning', order: 2 },
  testing:    { label: '测试中', type: 'warning', order: 3 },
  done:       { label: '已完成', type: 'success', order: 4 },
  cancelled:  { label: '已取消', type: 'info',    order: 5 },
}
