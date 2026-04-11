import { IsString, IsOptional, IsEnum, IsNumber } from 'class-validator'

export class CreateProjectDto {
  @IsString() name!: string
  @IsOptional() @IsString() description?: string
  @IsString() createdByPersonId!: string
}

export class UpdateProjectDto {
  @IsOptional() @IsString() name?: string
  @IsOptional() @IsString() description?: string
  @IsOptional() @IsEnum(['active', 'archived']) status?: 'active' | 'archived'
}

export class CreateProjectDocumentDto {
  @IsString() title!: string
  @IsOptional() @IsEnum(['markdown', 'text']) contentType?: 'markdown' | 'text'
  @IsOptional() @IsString() content?: string
  @IsOptional() @IsNumber() orderIndex?: number
  @IsString() createdByPersonId!: string
}

export class UpdateProjectDocumentDto {
  @IsOptional() @IsString() title?: string
  @IsOptional() @IsString() content?: string
  @IsOptional() @IsEnum(['markdown', 'text']) contentType?: 'markdown' | 'text'
  @IsOptional() @IsNumber() orderIndex?: number
}

export class CloneProjectDto {
  @IsString() personId!: string
  @IsOptional() @IsString() taskId?: string
}

export class UpdatePersonalDocumentDto {
  @IsOptional() @IsString() title?: string
  @IsOptional() @IsString() content?: string
}
