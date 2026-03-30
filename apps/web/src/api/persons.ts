import client from './client'
import type { PersonDTO, CreatePersonDTO } from '@claw/shared'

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

export function updatePerson(id: string, dto: Partial<CreatePersonDTO>) {
  return client.patch<PersonDTO>(`/persons/${id}`, dto).then((r) => r.data)
}

export function deletePerson(id: string) {
  return client.delete(`/persons/${id}`)
}

// ─── Cognition ────────────────────────────────────────────────────────────────

export function getCognition(personId: string) {
  return client.get(`/persons/${personId}/cognition`).then((r) => r.data)
}

export function setCognition(personId: string, dto: {
  mode: 'LLM' | 'RULE'
  provider?: string
  model?: string
  token?: string
  ruleEngine?: string
}) {
  return client.patch(`/persons/${personId}/cognition`, dto).then((r) => r.data)
}

export function removeCognition(personId: string) {
  return client.delete(`/persons/${personId}/cognition`)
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

// ─── TodoItems ────────────────────────────────────────────────────────────────

export function getTodos(personId: string, status?: string) {
  return client.get(`/persons/${personId}/todos`, { params: { status } }).then((r) => r.data)
}
