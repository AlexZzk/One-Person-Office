import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'

export class UpdateCompanyDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string

  @IsOptional()
  @IsString()
  @MaxLength(100)
  industry?: string

  @IsOptional()
  @IsString()
  logoUrl?: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  sharedWorkspacePath?: string

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string
}

export class AddMemberDto {
  @IsString()
  personId!: string

  @IsOptional()
  @IsIn(['owner', 'admin', 'member'])
  role?: string

  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  workspacePath?: string
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(['owner', 'admin', 'member'])
  role?: string

  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  workspacePath?: string
}
