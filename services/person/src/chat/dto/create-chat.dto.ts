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
}

export class CreateChatSessionDto {
  @IsString()
  topic!: string

  @IsString()
  createdByPersonId!: string
}
