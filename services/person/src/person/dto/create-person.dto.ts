import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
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

  // provider='custom' (OpenAI 兼容协议) 的扩展字段; 创建时只采集核心几项, 更细的去 CognitionEditDialog
  @IsOptional() @IsString() customBaseUrl?: string
  @IsOptional() @IsString() customAuthToken?: string
  @IsOptional() @IsBoolean() customSkipSsl?: boolean
  @IsOptional() @IsBoolean() customBypassProxy?: boolean
}

export class CreatePersonDto {
  // ROBOT 已下架; 仅接受 AI / HUMAN. 历史 ROBOT 记录在 DB 中保留, 不再创建.
  @IsEnum(['AI', 'HUMAN'])
  cognitiveType!: string

  @ValidateNested()
  @Type(() => IdentityDto)
  identity!: IdentityDto

  @ValidateNested()
  @Type(() => SoulDto)
  soul!: SoulDto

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
