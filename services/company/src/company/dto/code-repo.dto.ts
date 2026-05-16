import { IsString, IsOptional, IsIn, IsEnum, Matches, IsNotEmpty } from 'class-validator'

/**
 * M5.3: 创建公司级 CodeRepo 的 DTO。
 *
 * 支持两种基线来源:
 *   - source.type='empty': git init --bare,空仓
 *   - source.type='git-url': git clone --mirror <url>,从已有远程仓克隆作为基线
 */
export class CreateCodeRepoDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, {
    message: 'name must start with alphanumeric and contain only A-Za-z0-9._-',
  })
  name!: string

  @IsOptional() @IsString()
  description?: string

  @IsOptional() @IsIn(['standard', 'project', 'docs'])
  kind?: 'standard' | 'project' | 'docs'   // 'archive' 仅系统内部使用,不允许 API 直接创建

  @IsOptional() @IsString()
  defaultBranch?: string   // 默认 "main"

  @IsString()
  @IsNotEmpty()
  createdByPersonId!: string

  /** 基线来源 (Phase 2 仅支持 empty / git-url) */
  @IsOptional()
  source?: { type: 'empty' } | { type: 'git-url'; url: string }
}

export class UpdateCodeRepoDto {
  @IsOptional() @IsString() name?: string
  @IsOptional() @IsString() description?: string
  @IsOptional() @IsIn(['standard', 'project', 'docs']) kind?: 'standard' | 'project' | 'docs'
  @IsOptional() @IsString() defaultBranch?: string
  @IsOptional() @IsIn(['active', 'archived']) status?: 'active' | 'archived'
}

export class AddProjectRepoDto {
  @IsString() @IsNotEmpty()
  codeRepoId!: string

  @IsOptional() @IsString()
  role?: string   // "frontend" | "backend" | "ui-design" | etc — 自由文本
}
