import client from './client'
import type { ToolDTO, PersonToolDTO, CreateToolDTO, UpdateToolDTO, ExecuteToolDTO, ToolExecutionDTO } from '@claw/shared'

export function listTools() {
  return client.get<ToolDTO[]>('/tools').then(r => r.data)
}

export function getTool(id: string) {
  return client.get<ToolDTO>(`/tools/${id}`).then(r => r.data)
}

export function createTool(dto: CreateToolDTO) {
  return client.post<ToolDTO>('/tools', dto).then(r => r.data)
}

export function updateTool(id: string, dto: UpdateToolDTO) {
  return client.patch<ToolDTO>(`/tools/${id}`, dto).then(r => r.data)
}

export function deleteTool(id: string) {
  return client.delete(`/tools/${id}`)
}

export function executeTool(id: string, dto: ExecuteToolDTO) {
  return client.post(`/tools/${id}/execute`, dto).then(r => r.data)
}

export function getToolExecutions(id: string, limit = 20) {
  return client.get<ToolExecutionDTO[]>(`/tools/${id}/executions`, { params: { limit } }).then(r => r.data)
}

export function listPersonTools(personId: string) {
  return client.get<PersonToolDTO[]>(`/persons/${personId}/tools`).then(r => r.data)
}

export function grantToolToPerson(personId: string, toolId: string, config?: Record<string, unknown>) {
  return client.post(`/persons/${personId}/tools/${toolId}`, { config })
}

export function revokeToolFromPerson(personId: string, toolId: string) {
  return client.delete(`/persons/${personId}/tools/${toolId}`)
}
