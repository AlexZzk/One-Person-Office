import path from 'node:path'
import type { CompanyDTO, CompanyMemberDTO } from '@claw/shared'
import type { DbCompany, DbCompanyMember, DbCompanyWithMembers, DbPerson } from '../storage/types'

const DEFAULT_WORKSPACE_ROOT = process.env.CLAW_WORKSPACE_ROOT ?? (process.platform === 'win32' ? 'C:\\workspace' : '/workspace')

function joinWorkspacePath(...segments: string[]): string {
  if (/^[A-Za-z]:\\/.test(DEFAULT_WORKSPACE_ROOT)) {
    return path.win32.join(DEFAULT_WORKSPACE_ROOT, ...segments)
  }
  return path.posix.join(DEFAULT_WORKSPACE_ROOT, ...segments)
}

function defaultSharedWorkspacePath(companyId: string): string {
  return joinWorkspacePath('companies', companyId, 'shared')
}

function defaultMemberWorkspacePath(companyId: string, personId: string): string {
  return joinWorkspacePath('companies', companyId, 'members', personId)
}

export function toCompanyDto(company: DbCompany, memberCount = 0): CompanyDTO {
  return {
    id: company.id,
    name: company.name,
    description: company.description ?? undefined,
    industry: company.industry ?? undefined,
    logoUrl: company.logoUrl ?? undefined,
    sharedWorkspacePath: company.sharedWorkspacePath ?? defaultSharedWorkspacePath(company.id),
    status: company.status as CompanyDTO['status'],
    memberCount,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
  }
}

export function toCompanyWithMembersDto(company: DbCompanyWithMembers): CompanyDTO & { members: CompanyMemberDTO[] } {
  const members = company.members.map(m => toMemberDto(m, m.person))
  return {
    ...toCompanyDto(company, members.length),
    members,
  }
}

export function toMemberDto(member: DbCompanyMember, person: DbPerson): CompanyMemberDTO {
  return {
    id: member.id,
    companyId: member.companyId,
    personId: member.personId,
    role: member.role as CompanyMemberDTO['role'],
    title: member.title ?? undefined,
    workspacePath: member.workspacePath ?? defaultMemberWorkspacePath(member.companyId, member.personId),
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
