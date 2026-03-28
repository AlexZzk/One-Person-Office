import { Type } from 'class-transformer'
import {
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator'

export class IdentityDto {
  @IsString()
  name!: string

  @IsString()
  role!: string

  @IsOptional()
  @IsString()
  avatarAssetId?: string
}

export class SoulDto {
  @IsOptional()
  @IsString()
  backstory?: string

  @IsArray()
  @IsString({ each: true })
  personality!: string[]

  @IsArray()
  @IsString({ each: true })
  values!: string[]

  @IsOptional()
  @IsString()
  communicationStyle?: string
}

export class SkillInputDto {
  @IsString()
  name!: string

  @IsEnum(['technical', 'domain', 'communication', 'management', 'creative'])
  type!: string

  @IsNumber()
  @Min(0)
  @Max(100)
  proficiency!: number

  @IsOptional()
  @IsString()
  description?: string
}

export class CognitionInputDto {
  @IsEnum(['LLM', 'RULE'])
  mode!: string

  /** LLM 模式：AI 厂商，如 "anthropic" | "openai" | "zhipu" */
  @IsOptional()
  @IsString()
  provider?: string

  /** LLM 模式：模型型号，如 "claude-sonnet-4-6" | "gpt-4o" */
  @IsOptional()
  @IsString()
  model?: string

  /**
   * LLM 模式：访问 Token
   * E1 阶段明文存储（TODO E2：加密存储）
   * 属于当前拥有者，Person 转移时强制清空
   */
  @IsOptional()
  @IsString()
  token?: string

  /** RULE 模式：规则引擎标识（Phase E4+） */
  @IsOptional()
  @IsString()
  ruleEngine?: string
}

export class CreatePersonDto {
  @IsEnum(['AI', 'ROBOT', 'HUMAN'])
  cognitiveType!: string

  @ValidateNested()
  @Type(() => IdentityDto)
  identity!: IdentityDto

  @ValidateNested()
  @Type(() => SoulDto)
  soul!: SoulDto

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SkillInputDto)
  skills?: SkillInputDto[]

  /**
   * 认知驱动配置（可选）
   * HUMAN 类型不需要此字段
   * AI 类型需要 mode=LLM + provider + model
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => CognitionInputDto)
  cognition?: CognitionInputDto
}
