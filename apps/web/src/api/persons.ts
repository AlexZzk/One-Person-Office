import client from './client'
import type { PersonDTO, CreatePersonDTO, UpdatePersonDTO, PersonalProjectCopyDTO } from '@claw/shared'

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

// ─── Skills ───────────────────────────────────────────────────────────────────

export function getSkills(personId: string) {
  return client.get(`/persons/${personId}/skills`).then((r) => r.data)
}

export function addSkill(personId: string, dto: {
  name: string; type: string; proficiency: number; description?: string
}) {
  return client.post(`/persons/${personId}/skills`, dto).then((r) => r.data)
}

export function updateSkill(personId: string, skillId: string, dto: {
  proficiency?: number; description?: string
}) {
  return client.patch(`/persons/${personId}/skills/${skillId}`, dto).then((r) => r.data)
}

export function deleteSkill(personId: string, skillId: string) {
  return client.delete(`/persons/${personId}/skills/${skillId}`)
}

// ─── Reflections (Phase E3) ──────────────────────────────────────────────────

export function getReflections(personId: string, limit = 20) {
  return client.get(`/persons/${personId}/reflections`, { params: { limit } }).then((r) => r.data)
}

// ─── TodoItems ────────────────────────────────────────────────────────────────

export function getTodos(personId: string, status?: string) {
  return client.get(`/persons/${personId}/todos`, { params: { status } }).then((r) => r.data)
}

// ─── Workspace ────────────────────────────────────────────────────────────────

export function getPersonWorkspaceCopies(personId: string, companyId?: string) {
  return client.get<PersonalProjectCopyDTO[]>(`/persons/${personId}/workspace/copies`, { params: { companyId } }).then((r) => r.data)
}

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
