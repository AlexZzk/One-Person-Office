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
  CreateProjectDTO,
  UpdateProjectDTO,
  WorkspacePRDiffDTO,
  ProjectFileEntryDTO,
  ProjectFilesListDTO,
  ProjectFileContentDTO,
  WriteProjectFileDTO,
  WriteProjectFileResultDTO,
} from '@claw/shared'

// ─── Company CRUD ─────────────────────────────────────────────────────────────

export function listCompanies() {
  return client.get<CompanyDTO[]>('/companies').then((r) => r.data)
}

export function getCompany(id: string) {
  return client.get<CompanyDTO & { members: CompanyMemberDTO[] }>(`/companies/${id}`).then((r) => r.data)
}

// ─── M2 Dashboard ─────────────────────────────────────────────────────────────

export interface DashboardMember {
  personId: string
  name: string
  role: string
  title: string | null
  activityStatus: string  // 'idle' | 'busy' | 'reflecting' | 'wandering' | 'offline'
  currentActivity: string | null
  isOnline: boolean
  lastSeenAt: string | null
  cognitiveType: 'AI' | 'ROBOT' | 'HUMAN'
}

export interface DashboardTodo {
  id: string
  personId: string
  title: string
  description: string | null
  priority: number
  status: string
  sourceType: string
  sourcePersonId: string | null
  chatId: string | null
  sessionId: string | null
  projectId: string | null
  parentTodoId: string | null
  delegatedByPersonId: string | null
  waitingForTodoIds: string[]
  blockedReason: string | null
  blockedDetail: string | null
  createdAt: string
  startedAt: string | null
  completedAt: string | null
}

export interface DashboardBehaviorLog {
  id: string
  personId: string
  behaviorType: string
  triggeredBy: string
  result: string | null
  executedAt: string
}

export interface CompanyDashboardDTO {
  companyId: string
  companyName: string
  generatedAt: string
  members: DashboardMember[]
  projects: ProjectDTO[]
  pushRequests: WorkspacePushRequestDTO[]
  todos: DashboardTodo[]
  // M2.5: AI 活动流（最近 30 条 BehaviorLog）
  behaviorLogs?: DashboardBehaviorLog[]
}

export function getCompanyDashboard(companyId: string) {
  return client.get<CompanyDashboardDTO>(`/companies/${companyId}/dashboard`).then((r) => r.data)
}

// ─── M2.5: 公司 Skill 列表 + 详情 ────────────────────────────────────────

export interface CompanySkillSummary {
  id: string
  name: string
  version: string
  description: string
  trigger?: string
  tags: string[]
  source: 'builtin' | 'company'
}

export interface CompanySkillDetail extends CompanySkillSummary {
  content: string
}

export function listCompanySkills(companyId: string) {
  return client.get<CompanySkillSummary[]>(`/companies/${companyId}/skills`).then((r) => r.data)
}

export function readCompanySkill(companyId: string, skillId: string) {
  return client.get<CompanySkillDetail>(`/companies/${companyId}/skills/${skillId}`).then((r) => r.data)
}

// ─── M2.5: 公司级 Tool 授权 ──────────────────────────────────────────────

export interface CompanyToolAuthDTO {
  toolId: string
  tool: {
    id: string
    name: string
    handler: string
    type: string
    description: string
    configSchema: Record<string, unknown>
  }
  config: Record<string, unknown>
  grantedAt: string
}

export function listCompanyToolAuths(companyId: string) {
  return client.get<CompanyToolAuthDTO[]>(`/companies/${companyId}/tool-authorizations`).then((r) => r.data)
}

export function grantCompanyTool(companyId: string, toolId: string, config: Record<string, unknown> = {}) {
  return client.put<{ ok: boolean }>(`/companies/${companyId}/tool-authorizations/${toolId}`, { config }).then((r) => r.data)
}

export function revokeCompanyTool(companyId: string, toolId: string) {
  return client.delete(`/companies/${companyId}/tool-authorizations/${toolId}`).then((r) => r.data)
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

export interface WorkspaceReviewPolicyConfigDTO {
  minReviewers: number
  reviewerPersonIds: string[]
  mergerPersonIds: string[]
}

export function getWorkspaceReviewPolicy(companyId: string) {
  return client.get<WorkspaceReviewPolicyConfigDTO>(`/companies/${companyId}/workspace/review-policy`).then((r) => r.data)
}

export function updateWorkspaceReviewPolicy(companyId: string, dto: WorkspaceReviewPolicyConfigDTO) {
  return client.put<WorkspaceReviewPolicyConfigDTO>(`/companies/${companyId}/workspace/review-policy`, dto).then((r) => r.data)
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

// ─── M4.3: 项目归档详情 ─────────────────────────────────────────────────

export interface ArchiveDetailDTO {
  project: ProjectDTO
  chats: Array<{ id: string; type: string; name: string | null; updatedAt: string; messageCount: number }>
  pushRequests: WorkspacePushRequestDTO[]
  deliveryManifests: Array<{ pushRequestId: string; path: string; exists: boolean }>
}

export function getProjectArchiveDetail(companyId: string, projectId: string) {
  return client.get<ArchiveDetailDTO>(`/companies/${companyId}/projects/${projectId}/archive-detail`).then((r) => r.data)
}

// ─── M4.4: 项目档案关键字搜索 ──────────────────────────────────────────

export interface ArchiveSearchHit {
  kind: 'project' | 'chat' | 'message'
  id: string
  projectId?: string
  chatId?: string
  title: string
  snippet: string
}

export function searchArchive(companyId: string, q: string, limit = 30) {
  return client.get<{ matches: ArchiveSearchHit[]; keyword?: string; totalSearched?: number }>(
    `/companies/${companyId}/archive-search`,
    { params: { q, limit } },
  ).then((r) => r.data)
}

// ─── M5.3 Phase 2: CodeRepo (代码 / 资源仓) ────────────────────────────

export type CodeRepoKind = 'standard' | 'project' | 'archive'
export type CodeRepoStatus = 'active' | 'archived'

export interface CodeRepoDTO {
  id: string
  companyId: string
  name: string
  description: string | null
  kind: CodeRepoKind
  bareRepoPath: string
  defaultBranch: string
  status: CodeRepoStatus
  createdByPersonId: string
  createdAt: string
  updatedAt: string
}

export interface CreateCodeRepoBody {
  name: string
  description?: string
  /** API 只接受 standard / project; archive 是系统专属由 createProject 自动创建 */
  kind?: 'standard' | 'project'
  defaultBranch?: string
  createdByPersonId: string
  source?: { type: 'empty' } | { type: 'git-url'; url: string }
}

export function listCodeRepos(companyId: string, params?: { kind?: CodeRepoKind; status?: CodeRepoStatus }) {
  return client.get<CodeRepoDTO[]>(`/companies/${companyId}/code-repos`, { params }).then((r) => r.data)
}

export function createCodeRepo(companyId: string, body: CreateCodeRepoBody) {
  return client.post<CodeRepoDTO>(`/companies/${companyId}/code-repos`, body).then((r) => r.data)
}

export function updateCodeRepo(companyId: string, repoId: string, patch: Partial<{ name: string; description: string | null; kind: 'standard' | 'project'; defaultBranch: string; status: CodeRepoStatus }>) {
  return client.patch<CodeRepoDTO>(`/companies/${companyId}/code-repos/${repoId}`, patch).then((r) => r.data)
}

export function deleteCodeRepo(companyId: string, repoId: string) {
  return client.delete(`/companies/${companyId}/code-repos/${repoId}`).then((r) => r.data)
}

export interface ProjectRepoLinkDTO {
  projectId: string
  codeRepoId: string
  role: string | null
  addedAt: string
  repo: CodeRepoDTO
}

export function listProjectRepos(companyId: string, projectId: string) {
  return client.get<ProjectRepoLinkDTO[]>(`/companies/${companyId}/projects/${projectId}/repos`).then((r) => r.data)
}

export function addProjectRepo(companyId: string, projectId: string, body: { codeRepoId: string; role?: string }) {
  return client.post<ProjectRepoLinkDTO>(`/companies/${companyId}/projects/${projectId}/repos`, body).then((r) => r.data)
}

export function removeProjectRepo(companyId: string, projectId: string, codeRepoId: string) {
  return client.delete(`/companies/${companyId}/projects/${projectId}/repos/${codeRepoId}`).then((r) => r.data)
}

export interface MigrateProjectReposResult {
  companyId: string
  scanned: number
  mainCreated: number
  archiveCreated: number
  skipped: number
  errors: Array<{ projectId: string; projectName: string; phase: 'main' | 'archive'; reason: string }>
}

export function migrateProjectRepos(companyId: string) {
  return client
    .post<MigrateProjectReposResult>(`/companies/${companyId}/migrate-project-repos`)
    .then((r) => r.data)
}

export function createProject(companyId: string, dto: CreateProjectDTO) {
  return client.post<ProjectDTO>(`/companies/${companyId}/projects`, dto).then((r) => r.data)
}

export function getProject(companyId: string, projectId: string) {
  return client.get<ProjectDTO>(`/companies/${companyId}/projects/${projectId}`).then((r) => r.data)
}

export function updateProject(companyId: string, projectId: string, dto: UpdateProjectDTO) {
  return client.patch<ProjectDTO>(`/companies/${companyId}/projects/${projectId}`, dto).then((r) => r.data)
}

export function deleteProject(companyId: string, projectId: string) {
  return client.delete(`/companies/${companyId}/projects/${projectId}`)
}

// ─── Project Files (M0.5: git 单轨制,取代旧 ProjectDocument / PersonalDocument)──

/** 列出 person 工作副本下某目录的文件清单 */
export function listProjectFiles(companyId: string, projectId: string, personId: string, path: string = '') {
  return client.get<ProjectFilesListDTO>(`/companies/${companyId}/projects/${projectId}/files`, {
    params: { personId, path },
  }).then((r) => r.data)
}

/** 读取 person 工作副本下的文件内容 */
export function readProjectFile(companyId: string, projectId: string, personId: string, path: string) {
  return client.get<ProjectFileContentDTO>(`/companies/${companyId}/projects/${projectId}/file`, {
    params: { personId, path },
  }).then((r) => r.data)
}

/** 写入 person 工作副本的文件 */
export function writeProjectFile(companyId: string, projectId: string, dto: WriteProjectFileDTO) {
  return client.put<WriteProjectFileResultDTO>(`/companies/${companyId}/projects/${projectId}/file`, dto).then((r) => r.data)
}

/** 删除 person 工作副本的文件 */
export function deleteProjectFile(companyId: string, projectId: string, personId: string, path: string) {
  return client.delete(`/companies/${companyId}/projects/${projectId}/file`, {
    params: { personId, path },
  }).then((r) => r.data)
}

export function getWorkspacePRDiff(companyId: string, pushRequestId: string) {
  return client.get<WorkspacePRDiffDTO>(`/companies/${companyId}/workspace/push-requests/${pushRequestId}/diff`).then((r) => r.data)
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export function clearCompanyData(types: ('companies')[]) {
  return client.post<{ cleared: string[] }>('/companies/clear-data', { types }).then((r) => r.data)
}
