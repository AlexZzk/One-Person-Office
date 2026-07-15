import client from './client'
import type {
  ChatDTO,
  ChatMessageDTO,
  ChatMessageResult,
  ChatSessionDTO,
  CreateChatDTO,
  CreateChatSessionDTO,
  SendChatMessageDTO,
} from '@claw/shared'

// ── Chat CRUD ─────────────────────────────────────────────────────────────────

export function createChat(dto: CreateChatDTO) {
  return client.post<ChatDTO>('/chats', dto).then(r => r.data)
}

export function listChats(personId?: string, readerPersonId?: string) {
  const params: Record<string, string> = {}
  if (personId) params.personId = personId
  if (readerPersonId) params.readerPersonId = readerPersonId
  return client.get<ChatDTO[]>('/chats', { params: Object.keys(params).length ? params : undefined }).then(r => r.data)
}

export function markChatAsRead(chatId: string, personId: string) {
  return client.post(`/chats/${chatId}/read`, { personId }).then(r => r.data)
}

export function getChat(id: string) {
  return client.get<ChatDTO>(`/chats/${id}`).then(r => r.data)
}

export function updateChat(id: string, data: { name?: string }) {
  return client.patch<ChatDTO>(`/chats/${id}`, data).then(r => r.data)
}

// ── Participants ───────────────────────────────────────────────────────────────

export function addParticipant(chatId: string, personId: string) {
  return client.post(`/chats/${chatId}/participants`, { personId }).then(r => r.data)
}

export function removeParticipant(chatId: string, personId: string) {
  return client.delete(`/chats/${chatId}/participants/${personId}`).then(r => r.data)
}

/** 把 1v1 私聊升级为群聊, 拉新成员, 并自动生成前情提要欢迎语 */
export function promoteToGroup(
  chatId: string,
  dto: { addParticipantIds: string[]; byPersonId: string; name?: string },
) {
  return client.post<ChatDTO>(`/chats/${chatId}/promote-to-group`, dto).then(r => r.data)
}

// ── Sessions ──────────────────────────────────────────────────────────────────

export function listSessions(chatId: string) {
  return client.get<ChatSessionDTO[]>(`/chats/${chatId}/sessions`).then(r => r.data)
}

export function createSession(chatId: string, dto: CreateChatSessionDTO) {
  return client.post<ChatSessionDTO>(`/chats/${chatId}/sessions`, dto).then(r => r.data)
}

export function closeSession(chatId: string, sessionId: string) {
  return client.post(`/chats/${chatId}/sessions/${sessionId}/close`).then(r => r.data)
}

// ── Messages ──────────────────────────────────────────────────────────────────

export function sendChatMessage(chatId: string, dto: SendChatMessageDTO) {
  // 对话式协作不是实时问答: 后端要等 AI 生成完才返回, 可能数分钟。
  // timeout: 0 = 不限时 (全局默认 30s 只适用于普通 CRUD), 等真实异常而不是假超时。
  return client.post<ChatMessageResult>(`/chats/${chatId}/messages`, dto, { timeout: 0 }).then(r => r.data)
}

export function getChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }) {
  return client.get<ChatMessageDTO[]>(`/chats/${chatId}/messages`, { params: opts }).then(r => r.data)
}
