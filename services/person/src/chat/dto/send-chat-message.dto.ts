import type { MessageIntent } from '@claw/shared'

export class SendChatMessageDto {
  /** 发送方 Person ID */
  fromPersonId!: string

  /** 消息正文 */
  content!: string

  /** 消息意图（默认 CHAT） */
  intent?: MessageIntent

  /**
   * 定向接收方 Person ID（group 聊天时有效）
   * null / 不填 = 群发（group）或发给对方（direct）
   */
  toPersonId?: string | null

  /**
   * @mention 的 Person ID 列表（group 聊天中触发特定 Person 回复）
   */
  mentionedIds?: string[]

  /**
   * direct 聊天专属：关联的 ChatSession ID
   * 不填则使用 chat 下最新 active session；若无 session 则创建默认 session
   */
  sessionId?: string | null

  /** 内部传递用：relay 深度（防止无限循环），用户调用时无需填写 */
  _relayDepth?: number
}
