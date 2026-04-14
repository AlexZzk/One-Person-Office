import nodePath from 'node:path'
import type { CompanyDTO, CompanyMemberDTO } from '@claw/shared'
import type { DbCompany, DbCompanyMember, DbCompanyWithMembers, DbPerson } from '../storage/types'

/**
 * 工作空间路径规则
 * -------------------------------------------------
 * 公司管理员设置「工作空间根目录」(workspaceRoot)，例：
 *   /workspace/companies/abc123
 *
 * 从根目录派生：
 *   共享空间：{root}/share
 *   员工空间：{root}/worker/{personId}
 *
 * 数据库字段 Company.sharedWorkspacePath 现在存储「根目录」，
 * 而非共享路径本身（语义变更，字段名保留以避免 DB 迁移）。
 */

const DEFAULT_WORKSPACE_ROOT = process.env.CLAW_WORKSPACE_ROOT ?? (process.platform === 'win32' ? 'C:\\workspace' : '/workspace')

/** 判断路径是否为 Windows 绝对路径 */
function isWindowsPath(p: string): boolean {
  return /^[A-Za-z]:[/\\]/.test(p)
}

/** 跨平台路径 join（根据路径格式自动选择 win32/posix） */
export function joinPath(base: string, ...segments: string[]): string {
  if (isWindowsPath(base)) {
    return nodePath.win32.join(base, ...segments)
  }
  return nodePath.posix.join(base, ...segments)
}

/** 默认公司工作空间根目录（当 DB 未配置时使用） */
function defaultWorkspaceRoot(companyId: string): string {
  if (isWindowsPath(DEFAULT_WORKSPACE_ROOT)) {
    return nodePath.win32.join(DEFAULT_WORKSPACE_ROOT, 'company', companyId)
  }
  return nodePath.posix.join(DEFAULT_WORKSPACE_ROOT, 'company', companyId)
}

/**
 * 从根目录派生「共享空间」路径
 * {root}/share
 */
export function deriveSharedPath(workspaceRoot: string): string {
  return joinPath(workspaceRoot, 'share')
}

/**
 * 从根目录派生「员工工作空间」路径
 * {root}/workers/{personId}
 */
export function deriveMemberPath(workspaceRoot: string, personId: string): string {
  return joinPath(workspaceRoot, 'workers', personId)
}

// ─── DTO mappers ──────────────────────────────────────────────────────────────

export function toCompanyDto(company: DbCompany, memberCount = 0): CompanyDTO {
  // sharedWorkspacePath 字段存储的是「工作空间根目录」（见上方注释）
  const workspaceRoot = company.sharedWorkspacePath ?? defaultWorkspaceRoot(company.id)
  return {
    id: company.id,
    name: company.name,
    description: company.description ?? undefined,
    industry: company.industry ?? undefined,
    logoUrl: company.logoUrl ?? undefined,
    sharedWorkspacePath: workspaceRoot,   // ← 存的是 root，UI 标签改为「工作空间根目录」
    status: company.status as CompanyDTO['status'],
    memberCount,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
  }
}

export function toCompanyWithMembersDto(company: DbCompanyWithMembers): CompanyDTO & { members: CompanyMemberDTO[] } {
  const workspaceRoot = company.sharedWorkspacePath ?? defaultWorkspaceRoot(company.id)
  const members = company.members.map(m => toMemberDto(m, m.person, workspaceRoot))
  return {
    ...toCompanyDto(company, members.length),
    members,
  }
}

export function toMemberDto(member: DbCompanyMember, person: DbPerson, companyWorkspaceRoot?: string): CompanyMemberDTO {
  // 员工工作空间：DB 有值则用 DB 值；否则从公司根目录派生
  let workspacePath: string
  if (member.workspacePath) {
    workspacePath = member.workspacePath
  } else if (companyWorkspaceRoot) {
    workspacePath = deriveMemberPath(companyWorkspaceRoot, member.personId)
  } else {
    // fallback：没有公司根目录，用旧默认逻辑
    workspacePath = deriveMemberPath(defaultWorkspaceRoot(member.companyId), member.personId)
  }

  return {
    id: member.id,
    companyId: member.companyId,
    personId: member.personId,
    role: member.role as CompanyMemberDTO['role'],
    title: member.title ?? undefined,
    workspacePath,
    joinedAt: member.joinedAt,
    person: {
      id: person.id,
      name: person.name,
      role: person.role,
      cognitiveType: person.cognitiveType,
      activityStatus: person.activityStatus,
      isOnline: person.isOnline,
      avatarAssetId: person.avatarAssetId ?? undefined,
    },
  }
}
