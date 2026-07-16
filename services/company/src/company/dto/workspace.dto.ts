import { IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'

export class SyncWorkspaceDto {
  @IsString()
  personId!: string

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fromRef?: string
}

export class CreateWorkspaceCommitDto {
  @IsString()
  personId!: string

  @IsString()
  @MaxLength(300)
  projectPath!: string

  @IsString()
  @MaxLength(120)
  branch!: string

  @IsString()
  @MaxLength(500)
  @MinLength(3)
  message!: string

  @IsArray()
  @IsString({ each: true })
  changedFiles!: string[]

  @IsString()
  @MaxLength(100)
  taskId!: string
}

export class CreateWorkspacePushRequestDto {
  @IsString()
  personId!: string

  @IsOptional()
  @IsString()
  @MaxLength(100)
  projectId?: string

  /** R4 codeRepo 单轨: PR 分支所在的代码仓; merge/diff 按它解析 bare repo */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  codeRepoId?: string

  @IsString()
  @MaxLength(300)
  projectPath!: string

  @IsString()
  @MaxLength(120)
  sourceBranch!: string

  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetRef?: string

  @IsOptional()
  @IsString()
  @MaxLength(100)
  taskId?: string

  @IsString()
  @MaxLength(1200)
  summary!: string
}

export class ReviewWorkspacePushRequestDto {
  @IsString()
  reviewerPersonId!: string

  @IsIn(['approved', 'changes_requested', 'rejected'])
  decision!: 'approved' | 'changes_requested' | 'rejected'

  @IsOptional()
  @IsString()
  @MaxLength(1200)
  comment?: string
}

export class MergeWorkspacePushRequestDto {
  @IsString()
  mergedByPersonId!: string
}
