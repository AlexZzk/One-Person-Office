import { IsString, IsOptional, IsIn } from 'class-validator'

export const REQUIREMENT_STATUSES = [
  'planning',
  'developing',
  'reviewing',
  'testing',
  'done',
  'cancelled',
] as const

export type RequirementStatus = typeof REQUIREMENT_STATUSES[number]

export class CreateRequirementDto {
  @IsString() title!: string
  @IsOptional() @IsString() description?: string
  /** 不填 = standalone 需求 (跨项目 / 暂未归项目) */
  @IsOptional() @IsString() projectId?: string
  /** 关联到某个代码仓 (可选). 若同时填 projectId, 必须是该项目关联的仓 */
  @IsOptional() @IsString() codeRepoId?: string
  @IsOptional() @IsString() assigneePersonId?: string
  @IsOptional() @IsIn([...REQUIREMENT_STATUSES]) status?: RequirementStatus
  @IsString() createdByPersonId!: string
}

export class UpdateRequirementDto {
  @IsOptional() @IsString() title?: string
  @IsOptional() @IsString() description?: string
  @IsOptional() @IsIn([...REQUIREMENT_STATUSES]) status?: RequirementStatus
  @IsOptional() @IsString() assigneePersonId?: string | null
  @IsOptional() @IsString() codeRepoId?: string | null
  @IsOptional() @IsString() projectId?: string | null
}

/** GET /companies/:id/requirements?... 的可选过滤参数 */
export class ListRequirementsQueryDto {
  @IsOptional() @IsIn([...REQUIREMENT_STATUSES]) status?: RequirementStatus
  /** "null" 字符串表示只列 standalone (projectId IS NULL); 其它值表示具体 projectId */
  @IsOptional() @IsString() projectId?: string
  @IsOptional() @IsString() codeRepoId?: string
  @IsOptional() @IsString() assigneePersonId?: string
}

/** POST /companies/:cid/requirements/:rid/dispatch — 派工到 assignee */
export class DispatchRequirementDto {
  @IsString() dispatchedByPersonId!: string
}
