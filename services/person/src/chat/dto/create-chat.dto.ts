export class CreateChatDto {
  /** "direct"（两人）| "group"（多人） */
  type!: 'direct' | 'group'

  /**
   * group 聊天名称（= 项目名称）
   * direct 聊天无需填写
   */
  name?: string

  /**
   * 参与者 Person ID 列表
   * direct: 必须恰好 2 个
   * group:  至少 2 个
   */
  participantIds!: string[]

  /**
   * direct 聊天：初始 session 话题（不填则默认 "default"）
   * group 聊天：忽略此字段
   */
  initialSessionTopic?: string

  /** 发起人 Person ID（用于记录 session.createdByPersonId） */
  createdByPersonId!: string
}

export class CreateChatSessionDto {
  /** 话题/项目名称 */
  topic!: string
  /** 发起人 Person ID */
  createdByPersonId!: string
}
