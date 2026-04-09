/**
 * Company 模块共享类型
 *
 * Phase C1：公司 CRUD + Person 关联（company_member 表）
 *   - Company 是组织实体，Person 通过 CompanyMember 获得「员工」身份
 *   - MemberRole 定义成员在公司内的角色权限
 *
 * Employee（员工）= Person + CompanyMember
 *   - 员工不是独立类型，而是 Person 加入公司后的角色身份
 *   - 同一个 Person 可以是多家公司的成员
 */

// ─── Company 状态 ─────────────────────────────────────────────────────────────

export type CompanyStatus = 'ACTIVE' | 'INACTIVE'

export type MemberRole = 'owner' | 'admin' | 'member'

// ─── Company DTO ──────────────────────────────────────────────────────────────

export interface CompanyDTO {
  id: string
  name: string
  description?: string
  industry?: string
  logoUrl?: string
  sharedWorkspacePath?: string
  status: CompanyStatus
  memberCount: number
  createdAt: Date
  updatedAt: Date
}

// ─── CompanyMember DTO ────────────────────────────────────────────────────────

export interface CompanyMemberDTO {
  id: string
  companyId: string
  personId: string
  role: MemberRole
  title?: string
  workspacePath?: string
  joinedAt: Date
  // 关联 Person 基础信息（列表展示用）
  person: {
    id: string
    name: string
    role: string
    cognitiveType: string
    activityStatus: string
    isOnline: boolean
    avatarAssetId?: string
  }
}

// ─── 创建 / 更新 DTO ──────────────────────────────────────────────────────────

export interface CreateCompanyDTO {
  name: string
  description?: string
  industry?: string
  logoUrl?: string
  sharedWorkspacePath?: string
}

export interface UpdateCompanyDTO {
  name?: string
  description?: string
  industry?: string
  logoUrl?: string
  sharedWorkspacePath?: string
  status?: CompanyStatus
}

export interface AddMemberDTO {
  personId: string
  role?: MemberRole
  title?: string
  workspacePath?: string
}

export interface UpdateMemberDTO {
  role?: MemberRole
  title?: string
  workspacePath?: string
}
