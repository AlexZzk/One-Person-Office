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
