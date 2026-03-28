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
  @IsString()
  provider?: string

  @IsOptional()
  @IsString()
  model?: string

  @IsOptional()
  @IsString()
  token?: string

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
