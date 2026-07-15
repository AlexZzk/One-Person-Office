import client from './client'
import type { PersonDTO, CreatePersonDTO, UpdatePersonDTO } from '@claw/shared'

// ─── Person CRUD ─────────────────────────────────────────────────────────────

export function listPersons(params?: { cognitiveType?: string; status?: string }) {
  return client.get<PersonDTO[]>('/persons', { params }).then((r) => r.data)
}

export function getPerson(id: string) {
  return client.get<PersonDTO>(`/persons/${id}`).then((r) => r.data)
}

export function createPerson(dto: CreatePersonDTO) {
  return client.post<PersonDTO>('/persons', dto).then((r) => r.data)
}

export function updatePerson(id: string, dto: UpdatePersonDTO) {
  return client.patch<PersonDTO>(`/persons/${id}`, dto).then((r) => r.data)
}

export function deletePerson(id: string) {
  return client.delete(`/persons/${id}`)
}

// ─── Cognition ────────────────────────────────────────────────────────────────

export function getCognition(personId: string) {
  return client.get(`/persons/${personId}/cognition`).then((r) => r.data)
}

export function setCognition(personId: string, dto: Record<string, unknown>) {
  return client.patch(`/persons/${personId}/cognition`, dto).then((r) => r.data)
}

export function removeCognition(personId: string) {
  return client.delete(`/persons/${personId}/cognition`)
}

// ─── SOUL Profile Files ─────────────────────────────────────────────────────

export function getSoulProfile(personId: string) {
  return client.get(`/persons/${personId}/soul-profile`).then((r) => r.data)
}

export function saveSoulProfile(personId: string, dto: {
  content: string
  format?: 'json' | 'markdown'
  sourceName?: string
}) {
  return client.patch(`/persons/${personId}/soul-profile`, dto).then((r) => r.data)
}

export function generateSoulProfile(personId: string) {
  return client.post(`/persons/${personId}/soul-profile/generate`).then((r) => r.data)
}

export function deleteSoulProfile(personId: string) {
  return client.delete(`/persons/${personId}/soul-profile`)
}

// ─── Reflections (Phase E3) ──────────────────────────────────────────────────

export function getReflections(personId: string, limit = 20) {
  return client.get(`/persons/${personId}/reflections`, { params: { limit } }).then((r) => r.data)
}

// ─── TodoItems ────────────────────────────────────────────────────────────────

export function getTodos(personId: string, status?: string) {
  return client.get(`/persons/${personId}/todos`, { params: { status } }).then((r) => r.data)
}

/** M3.2: 手动更新某个 todo 的状态 (主要用于把 blocked 拉回 pending 重试)。 */
export function updateTodoStatus(personId: string, todoId: string, status: 'pending' | 'in_progress' | 'done' | 'deferred' | 'cancelled') {
  return client.patch(`/persons/${personId}/todos/${todoId}`, { status }).then((r) => r.data)
}

/** 主管手动回复某个任务 (兜底解卡: 补充信息并把卡住的任务拉回 pending)。 */
export function replyTodo(personId: string, todoId: string, content: string, fromPersonId?: string) {
  return client
    .post(`/persons/${personId}/todos/${todoId}/reply`, { content, fromPersonId })
    .then((r) => r.data)
}

// ─── Workspace ────────────────────────────────────────────────────────────────

// M0.5: getPersonWorkspaceCopies 已删除(PersonalProjectCopy 表废止);
//       工作目录信息现在通过 GET /persons/:id/companies 取(每条带 workspacePath)

export interface PersonCompanyInfo {
  companyId: string
  companyName: string
  memberRole: string
  memberTitle?: string
  workspacePath?: string
  sharedWorkspacePath?: string
  joinedAt: Date
}

export function getPersonCompanies(personId: string) {
  return client.get<PersonCompanyInfo[]>(`/persons/${personId}/companies`).then((r) => r.data)
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export function clearPersonData(types: ('persons' | 'chats')[]) {
  return client.post<{ cleared: string[] }>('/persons/clear-data', { types }).then((r) => r.data)
}

/** 公司模型一键应用到全员 (AI 成员) */
export function applyCompanyLlmToAll(companyId: string, companyLlmConfigId: string) {
  return client.post<{ applied: number; total: number }>('/persons/apply-company-llm', { companyId, companyLlmConfigId }).then(r => r.data)
}
