import client from './client'
import type { SendMessageDTO, MessageResult } from '@claw/shared'

export function sendMessage(personId: string, dto: SendMessageDTO) {
  return client.post<MessageResult>(`/persons/${personId}/messages`, dto).then((r) => r.data)
}

export function listConversations(personId: string) {
  return client.get(`/persons/${personId}/conversations`).then((r) => r.data)
}

export function getConversation(personId: string, sessionId: string) {
  return client.get(`/persons/${personId}/conversations/${sessionId}`).then((r) => r.data)
}

export function getPagedMessages(personId: string, sessionId: string, offset = 0, limit = 50) {
  return client.get<{
    items: Array<{ id: string; role: string; content: string; intent?: string; createdAt: string }>
    total: number; offset: number; limit: number
  }>(`/persons/${personId}/conversations/${sessionId}/messages`, { params: { offset, limit } }).then((r) => r.data)
}

export function listAllConversations() {
  return client.get<Array<{
    conversationId: string; sessionId: string; personId: string; personName: string
    cognitiveType: string; updatedAt: string; createdAt: string; messageCount: number
    lastMessage: { content: string; role: string; createdAt: string } | null
  }>>('/conversations').then((r) => r.data)
}
