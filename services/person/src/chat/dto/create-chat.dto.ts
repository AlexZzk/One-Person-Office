import { ArrayMinSize, IsArray, IsEnum, IsOptional, IsString } from 'class-validator'

export class CreateChatDto {
  @IsEnum(['direct', 'group'])
  type!: 'direct' | 'group'

  @IsOptional()
  @IsString()
  name?: string

  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(2)
  participantIds!: string[]

  @IsOptional()
  @IsString()
  initialSessionTopic?: string

  @IsString()
  createdByPersonId!: string

  @IsOptional()
  @IsString()
  companyId?: string

  /** M0.1: 关联项目 ID（group chat 通常需要；direct chat 可空） */
  @IsOptional()
  @IsString()
  projectId?: string

  /** M0.1: direct chat 初始 session 关联的项目 */
  @IsOptional()
  @IsString()
  initialSessionProjectId?: string
}

export class CreateChatSessionDto {
  @IsString()
  topic!: string

  @IsString()
  createdByPersonId!: string

  /** M0.1: 该 session 讨论的项目（可空） */
  @IsOptional()
  @IsString()
  projectId?: string
}

/** 把现有 1v1 私聊升级为群聊, 拉新成员入群, 并向新成员介绍历史背景 */
export class PromoteToGroupDto {
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  addParticipantIds!: string[]

  @IsString()
  byPersonId!: string

  /** 可选群名; 留空则后台用 LLM 根据历史消息自动生成 */
  @IsOptional()
  @IsString()
  name?: string
}
