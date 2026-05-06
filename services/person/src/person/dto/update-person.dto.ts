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
  customAuthToken?: string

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

  @IsOptional()
  @IsNumber()
  llmTimeoutMs?: number       // LLM 请求超时（毫秒）；建议私有化部署时设置为 600000+

  @IsOptional()
  @IsNumber()
  llmMaxTokens?: number       // 单次回复最大 Token 数；推荐值：4096 / 8192 / 16384 / 32768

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

  // Phase E2：个人 Embedding 配置（可选，覆盖系统默认）
  @IsOptional()
  @IsString()
  embeddingProvider?: string  // 'openai' | 'custom'

  @IsOptional()
  @IsString()
  embeddingModel?: string     // e.g. 'text-embedding-3-small'

  @IsOptional()
  @IsString()
  embeddingToken?: string     // Embedding API Key

  @IsOptional()
  @IsString()
  embeddingBaseUrl?: string   // Custom embedding endpoint (Ollama 等)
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

  /** Phase E2: 是否启用跨会话情节记忆检索（需要 pgvector）*/
  @IsOptional()
  @IsBoolean()
  memoryEnabled?: boolean

  /** Phase E3: 是否在 Session 关闭后自动进行反思（需要 LLM 配置）*/
  @IsOptional()
  @IsBoolean()
  reflectionEnabled?: boolean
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
