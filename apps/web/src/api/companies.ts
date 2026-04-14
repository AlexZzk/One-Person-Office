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
  ProjectDTO,
  ProjectDocumentDTO,
  CreateProjectDTO,
  UpdateProjectDTO,
  CreateProjectDocumentDTO,
  UpdateProjectDocumentDTO,
  CloneProjectDTO,
  CloneProjectResultDTO,
  PersonalProjectCopyDTO,
  PersonalDocumentDTO,
  UpdatePersonalDocumentDTO,
  WorkspacePRDiffDTO,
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

export function initWorkspace(companyId: string) {
  return client.post<{ created: string[] }>(`/companies/${companyId}/workspace/init`).then((r) => r.data)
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

// ─── Project (Phase P1) ────────────────────────────────────────────────────────

export function listProjects(companyId: string, status?: string) {
  return client.get<ProjectDTO[]>(`/companies/${companyId}/projects`, { params: { status } }).then((r) => r.data)
}

export function createProject(companyId: string, dto: CreateProjectDTO) {
  return client.post<ProjectDTO>(`/companies/${companyId}/projects`, dto).then((r) => r.data)
}

export function getProject(companyId: string, projectId: string) {
  return client.get<ProjectDTO & { documents: ProjectDocumentDTO[] }>(`/companies/${companyId}/projects/${projectId}`).then((r) => r.data)
}

export function updateProject(companyId: string, projectId: string, dto: UpdateProjectDTO) {
  return client.patch<ProjectDTO>(`/companies/${companyId}/projects/${projectId}`, dto).then((r) => r.data)
}

export function deleteProject(companyId: string, projectId: string) {
  return client.delete(`/companies/${companyId}/projects/${projectId}`)
}

export function listProjectDocuments(companyId: string, projectId: string) {
  return client.get<ProjectDocumentDTO[]>(`/companies/${companyId}/projects/${projectId}/documents`).then((r) => r.data)
}

export function createProjectDocument(companyId: string, projectId: string, dto: CreateProjectDocumentDTO) {
  return client.post<ProjectDocumentDTO>(`/companies/${companyId}/projects/${projectId}/documents`, dto).then((r) => r.data)
}

export function updateProjectDocument(companyId: string, projectId: string, docId: string, dto: UpdateProjectDocumentDTO) {
  return client.patch<ProjectDocumentDTO>(`/companies/${companyId}/projects/${projectId}/documents/${docId}`, dto).then((r) => r.data)
}

export function deleteProjectDocument(companyId: string, projectId: string, docId: string) {
  return client.delete(`/companies/${companyId}/projects/${projectId}/documents/${docId}`)
}

export function cloneProject(companyId: string, projectId: string, dto: CloneProjectDTO) {
  return client.post<CloneProjectResultDTO>(`/companies/${companyId}/projects/${projectId}/clone`, dto).then((r) => r.data)
}

export function getPersonWorkspaceCopies(companyId: string, personId: string) {
  return client.get<PersonalProjectCopyDTO[]>(`/companies/${companyId}/workspace/my-copies`, { params: { personId } }).then((r) => r.data)
}

export function getPersonalCopyDocuments(companyId: string, copyId: string) {
  return client.get<PersonalDocumentDTO[]>(`/companies/${companyId}/workspace/copies/${copyId}/documents`).then((r) => r.data)
}

export function updatePersonalDocument(companyId: string, copyId: string, docId: string, dto: UpdatePersonalDocumentDTO) {
  return client.patch<PersonalDocumentDTO>(`/companies/${companyId}/workspace/copies/${copyId}/documents/${docId}`, dto).then((r) => r.data)
}

export function getWorkspacePRDiff(companyId: string, pushRequestId: string) {
  return client.get<WorkspacePRDiffDTO>(`/companies/${companyId}/workspace/push-requests/${pushRequestId}/diff`).then((r) => r.data)
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export function clearCompanyData(types: ('companies')[]) {
  return client.post<{ cleared: string[] }>('/companies/clear-data', { types }).then((r) => r.data)
}
