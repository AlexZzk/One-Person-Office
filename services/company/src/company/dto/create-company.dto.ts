import { IsOptional, IsString, MaxLength } from 'class-validator'

export class CreateCompanyDto {
  @IsString()
  @MaxLength(100)
  name!: string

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
}
