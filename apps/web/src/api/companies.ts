import client from './client'
import type {
  CompanyDTO,
  CompanyMemberDTO,
  CreateCompanyDTO,
  UpdateCompanyDTO,
  AddMemberDTO,
  UpdateMemberDTO,
  WorkspaceCommitDTO,
  WorkspaceCommitResultDTO,
  WorkspacePushRequestDTO,
  WorkspaceSyncDTO,
  WorkspaceSyncResultDTO,
  CreateWorkspacePushRequestDTO,
  ReviewWorkspacePushRequestDTO,
  MergeWorkspacePushRequestDTO,
  MergeWorkspacePushRequestResultDTO,
  WorkspaceReviewDTO,
  WorkspaceGlobalPushRequestDTO,
} from '@claw/shared'

// ─── Company CRUD ─────────────────────────────────────────────────────────────

export function listCompanies() {
  return client.get<CompanyDTO[]>('/companies').then((r) => r.data)
}

export function getCompany(id: string) {
  return client.get<CompanyDTO & { members: CompanyMemberDTO[] }>(`/companies/${id}`).then((r) => r.data)
}

export function createCompany(dto: CreateCompanyDTO) {
  return client.post<CompanyDTO>('/companies', dto).then((r) => r.data)
}

export function updateCompany(id: string, dto: UpdateCompanyDTO) {
  return client.patch<CompanyDTO>(`/companies/${id}`, dto).then((r) => r.data)
}

export function deleteCompany(id: string) {
  return client.delete(`/companies/${id}`)
}

// ─── Members ──────────────────────────────────────────────────────────────────

export function getMembers(companyId: string) {
  return client.get<CompanyMemberDTO[]>(`/companies/${companyId}/members`).then((r) => r.data)
}

export function addMember(companyId: string, dto: AddMemberDTO) {
  return client.post<CompanyMemberDTO>(`/companies/${companyId}/members`, dto).then((r) => r.data)
}

export function updateMember(companyId: string, memberId: string, dto: UpdateMemberDTO) {
  return client.patch<CompanyMemberDTO>(`/companies/${companyId}/members/${memberId}`, dto).then((r) => r.data)
}

export function removeMember(companyId: string, memberId: string) {
  return client.delete(`/companies/${companyId}/members/${memberId}`)
}

// ─── Group Chat & Workspace ────────────────────────────────────────────────────

export function getOrCreateGroupChat(companyId: string, creatorPersonId: string) {
  return client.post<any>(`/companies/${companyId}/group-chat`, { creatorPersonId }).then((r) => r.data)
}

export function getWorkspace(companyId: string) {
  return client.get<any>(`/companies/${companyId}/workspace`).then((r) => r.data)
}

// ─── Workspace Collaboration (Skeleton) ──────────────────────────────────────

export function syncWorkspace(companyId: string, dto: WorkspaceSyncDTO) {
  return client.post<WorkspaceSyncResultDTO>(`/companies/${companyId}/workspace/sync`, dto).then((r) => r.data)
}

export function createWorkspaceCommit(companyId: string, dto: WorkspaceCommitDTO) {
  return client.post<WorkspaceCommitResultDTO>(`/companies/${companyId}/workspace/commits`, dto).then((r) => r.data)
}

export function createWorkspacePushRequest(companyId: string, dto: CreateWorkspacePushRequestDTO) {
  return client.post<WorkspacePushRequestDTO>(`/companies/${companyId}/workspace/push-requests`, dto).then((r) => r.data)
}

export function listWorkspacePushRequests(
  companyId: string,
  status?: WorkspacePushRequestDTO['status'],
) {
  return client.get<WorkspacePushRequestDTO[]>(`/companies/${companyId}/workspace/push-requests`, {
    params: { status },
  }).then((r) => r.data)
}

export function listGlobalWorkspacePushRequests(params?: {
  companyId?: string
  status?: WorkspacePushRequestDTO['status']
  projectPath?: string
}) {
  return client.get<WorkspaceGlobalPushRequestDTO[]>('/companies/workspace/push-requests', {
    params,
  }).then((r) => r.data)
}

export function reviewWorkspacePushRequest(
  companyId: string,
  pushRequestId: string,
  dto: ReviewWorkspacePushRequestDTO,
) {
  return client.post<WorkspacePushRequestDTO & { reviews: WorkspaceReviewDTO[] }>(
    `/companies/${companyId}/workspace/push-requests/${pushRequestId}/reviews`,
    dto,
  ).then((r) => r.data)
}

export function listWorkspacePushRequestReviews(
  companyId: string,
  pushRequestId: string,
) {
  return client.get<WorkspaceReviewDTO[]>(
    `/companies/${companyId}/workspace/push-requests/${pushRequestId}/reviews`,
  ).then((r) => r.data)
}

export function mergeWorkspacePushRequest(
  companyId: string,
  pushRequestId: string,
  dto: MergeWorkspacePushRequestDTO,
) {
  return client.post<MergeWorkspacePushRequestResultDTO>(
    `/companies/${companyId}/workspace/push-requests/${pushRequestId}/merge`,
    dto,
  ).then((r) => r.data)
}
