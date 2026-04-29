/**
 * Chat 模块共享类型
 *
 * 覆盖两种场景：
 *   Direct Chat  — 两个 Person 之间的私聊，含 ChatSession 隔离不同话题/项目
 *   Group Chat   — 多人项目群，群名 = 项目名，主管必须在群内
 *
 * 关键约束：
 *   - A 和 B 之间只存在一个 ChatDirect（不重复创建）
 *   - B 向 A 回复时在同一 Chat 内选择对应 Session
 *   - 群聊消息必须有指向性（toPersonId 或 mentionedIds），广播不触发 AI 自动回复
 *   - relayDepth >= 3 时不再触发 AI 自动回复（防无限循环）
 */

import type { MessageIntent } from './person'

// ─── Chat ────────────────────────────────────────────────────────────────────

export type ChatType = 'direct' | 'group'

export interface ChatParticipantDTO {
  id: string
  chatId: string
  personId: string
  personName: string
  personRole: string
  cognitiveType: string
  role: 'member' | 'admin'
  joinedAt: Date
}

/** 直接聊天内的话题隔离单元 */
export interface ChatSessionDTO {
  id: string
  chatId: string
  topic: string
  status: 'active' | 'closed'
  createdByPersonId: string
  /** M0.1: 关联讨论的项目(Direct Chat 内可选;Group Chat 不使用 Session) */
  projectId?: string | null
  createdAt: Date
  closedAt?: Date
}

export interface ChatMessageDTO {
  id: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  toPersonId: string | null
  content: string
  intent: MessageIntent | null
  mentionedIds: string[]
  relayDepth: number
  createdAt: Date
}

export interface ChatDTO {
  id: string
  type: ChatType
  /** group 聊天的项目名称 */
  name: string | null
  /** 公司归属(可空) */
  companyId?: string | null
  /** M0.1: 关联的项目 ID
   *  - Group Chat: 必有(一个群聊 = 一个需求;需求挂在 Project 下)
   *  - Direct Chat: 可空(纯闲聊/咨询时无项目) */
  projectId?: string | null
  participants: ChatParticipantDTO[]
  /** direct 聊天的话题列表 */
  sessions: ChatSessionDTO[]
  /** 最后一条消息（预览用） */
  lastMessage: ChatMessageDTO | null
  /** 当前查看者的未读消息数（listChats 传入 readerPersonId 时有值，否则为 0） */
  unreadCount: number
  createdAt: Date
  updatedAt: Date
}

// ─── 创建/操作 DTO ────────────────────────────────────────────────────────────

export interface CreateChatDTO {
  type: ChatType
  /** group 聊天：需求/项目名称 */
  name?: string
  /** 参与者 ID 列表（direct = 2 人，group >= 2 人） */
  participantIds: string[]
  /** direct 聊天：初始话题（不填则默认 "default"） */
  initialSessionTopic?: string
  /** 发起人 Person ID */
  createdByPersonId: string
  /** 公司归属(group 通常需要) */
  companyId?: string
  /** M0.1: 关联项目 ID(group chat 推荐有值;direct chat 通常空) */
  projectId?: string
  /** M0.1: direct chat 初始 session 关联的项目(可空) */
  initialSessionProjectId?: string
}

export interface CreateChatSessionDTO {
  topic: string
  createdByPersonId: string
  /** M0.1: 该 session 讨论的项目 ID(可空) */
  projectId?: string
}

export interface SendChatMessageDTO {
  fromPersonId: string
  content: string
  intent?: MessageIntent
  /**
   * 定向接收方（group 聊天点名某人回复）
   * null / 不填 = 群发（group）或发给对方（direct）
   */
  toPersonId?: string | null
  /** @mention 的 Person ID 列表（触发特定人的 AI 自动回复） */
  mentionedIds?: string[]
  /** direct 聊天：关联的 Session ID；不填则使用最新 active session */
  sessionId?: string | null
}

// ─── 回复结构 ─────────────────────────────────────────────────────────────────

export interface ChatMessageResult {
  messageId: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  /** AI 自动生成的回复（每个接收方 AI 各一条） */
  replies?: Array<{
    personId: string
    personName: string
    content: string
  }>
}
