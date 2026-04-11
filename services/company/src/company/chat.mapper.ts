/**
 * chat.mapper.ts (company-service)
 *
 * 将 IStore 返回的 DbChatWithDetails 映射为前端期望的 ChatDTO。
 * 与 person-service 的 chat.mapper.ts 保持一致。
 */

import type { DbChatMessage, DbChatSession, DbChatWithDetails } from '../storage/types'

export function mapChat(raw: DbChatWithDetails) {
  return {
    id:        raw.id,
    type:      raw.type,
    name:      raw.name,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    participants: raw.participants.map((p: any) => ({
      id:           p.id,
      chatId:       p.chatId,
      personId:     p.personId,
      personName:   p.person?.name   ?? p.personId,
      personRole:   p.person?.role   ?? '',
      cognitiveType: p.person?.cognitiveType ?? 'AI',
      role:     p.role,
      joinedAt: p.joinedAt,
    })),
    sessions: raw.sessions.map(mapSession),
    messages: raw.messages.map(mapMessage),
    lastMessage: raw.messages[0] ? mapMessage(raw.messages[0]) : null,
  }
}

export function mapSession(s: DbChatSession) {
  return {
    id:                s.id,
    chatId:            s.chatId,
    topic:             s.topic,
    status:            s.status,
    createdByPersonId: s.createdByPersonId,
    createdAt:         s.createdAt,
    closedAt:          s.closedAt,
  }
}

export function mapMessage(m: DbChatMessage) {
  let mentionedIds: string[] = []
  try { mentionedIds = JSON.parse(m.mentionedIds as unknown as string) } catch { /* noop */ }
  return {
    id:           m.id,
    chatId:       m.chatId,
    sessionId:    m.sessionId,
    fromPersonId: m.fromPersonId,
    toPersonId:   m.toPersonId,
    content:      m.content,
    intent:       m.intent,
    mentionedIds,
    relayDepth:   m.relayDepth,
    metadata:     m.metadata,
    createdAt:    m.createdAt,
  }
}
