/**
 * chat.mapper.ts
 *
 * 将 IStore 返回的 DbChatWithDetails（Prisma raw shape）映射为前端
 * 期望的 ChatDTO（participants 展平，mentionedIds 解析为数组）。
 *
 * 后续如需添加账号/权限字段，在此文件统一处理。
 */

import type { DbChat, DbChatMessage, DbChatSession, DbChatWithDetails } from '../storage/types'

export function mapChat(raw: DbChatWithDetails, unreadCount = 0) {
  return {
    id:        raw.id,
    type:      raw.type,
    name:      raw.name,
    companyId: raw.companyId,
    projectId: raw.projectId,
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
    unreadCount,
  }
}

export function mapSession(s: DbChatSession) {
  return {
    id:                s.id,
    chatId:            s.chatId,
    topic:             s.topic,
    status:            s.status,
    createdByPersonId: s.createdByPersonId,
    projectId:         s.projectId,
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
