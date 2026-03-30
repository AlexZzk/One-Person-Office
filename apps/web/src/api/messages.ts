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
