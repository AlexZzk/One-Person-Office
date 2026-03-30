import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator'

export class UpdateIdentityDto {
  @IsOptional()
  @IsString()
  name?: string

  @IsOptional()
  @IsString()
  role?: string

  @IsOptional()
  @IsString()
  avatarAssetId?: string
}

export class UpdateSoulDto {
  @IsOptional()
  @IsString()
  backstory?: string

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  personality?: string[]

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  values?: string[]

  @IsOptional()
  @IsString()
  communicationStyle?: string
}

export class UpdateCognitionDto {
  @IsOptional()
  @IsEnum(['LLM', 'RULE'])
  mode?: string

  @IsOptional()
  @IsEnum(['personal', 'company'])
  modelSource?: string

  // 主对话模型
  @IsOptional()
  @IsString()
  provider?: string   // 'anthropic' | 'openai' | 'custom'

  @IsOptional()
  @IsString()
  model?: string

  @IsOptional()
  @IsString()
  token?: string      // 留空则保持已有 token 不变

  // 自定义 OpenAI 兼容协议（provider = 'custom' 时有效）
  @IsOptional()
  @IsString()
  customBaseUrl?: string

  @IsOptional()
  @IsString()
  customModelAlias?: string

  @IsOptional()
  @IsBoolean()
  customSkipSsl?: boolean

  @IsOptional()
  @IsBoolean()
  customBypassProxy?: boolean

  @IsOptional()
  @IsString()
  customNoProxy?: string      // 不走代理的域名/IP 列表（逗号分隔）

  // 审视模型（心跳/自主性检测）
  @IsOptional()
  @IsString()
  watchProvider?: string

  @IsOptional()
  @IsString()
  watchModel?: string

  @IsOptional()
  @IsString()
  watchToken?: string

  @IsOptional()
  @IsString()
  watchBaseUrl?: string

  // RULE 模式（E4+）
  @IsOptional()
  @IsString()
  ruleEngine?: string
}

export class UpdatePersonDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateIdentityDto)
  identity?: UpdateIdentityDto

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateSoulDto)
  soul?: UpdateSoulDto

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateCognitionDto)
  cognition?: UpdateCognitionDto
}

// ─── Skill 管理 DTO ───────────────────────────────────────────────────────────

export class AddSkillDto {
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

export class UpdateSkillDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  proficiency?: number

  @IsOptional()
  @IsString()
  description?: string
}
