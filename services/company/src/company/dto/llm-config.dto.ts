import { IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'

export const LLM_PROVIDERS = ['anthropic', 'openai', 'custom'] as const
export type LLMProviderId = typeof LLM_PROVIDERS[number]

export class CreateCompanyLLMConfigDto {
  @IsString() @MinLength(1) @MaxLength(80) label!: string
  @IsIn([...LLM_PROVIDERS]) provider!: LLMProviderId
  @IsString() @MinLength(1) model!: string
  @IsOptional() @IsString() token?: string
  @IsOptional() @IsString() baseUrl?: string
  @IsOptional() @IsString() authToken?: string
  @IsOptional() @IsBoolean() skipSsl?: boolean
  @IsOptional() @IsBoolean() bypassProxy?: boolean
  @IsOptional() @IsString() noProxy?: string
  @IsOptional() @IsInt() timeoutMs?: number
  @IsOptional() @IsInt() maxTokens?: number
  @IsOptional() @IsString() notes?: string
}

export class UpdateCompanyLLMConfigDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) label?: string
  @IsOptional() @IsIn([...LLM_PROVIDERS]) provider?: LLMProviderId
  @IsOptional() @IsString() @MinLength(1) model?: string
  @IsOptional() @IsString() token?: string | null
  @IsOptional() @IsString() baseUrl?: string | null
  @IsOptional() @IsString() authToken?: string | null
  @IsOptional() @IsBoolean() skipSsl?: boolean
  @IsOptional() @IsBoolean() bypassProxy?: boolean
  @IsOptional() @IsString() noProxy?: string | null
  @IsOptional() @IsInt() timeoutMs?: number | null
  @IsOptional() @IsInt() maxTokens?: number | null
  @IsOptional() @IsString() notes?: string | null
}
