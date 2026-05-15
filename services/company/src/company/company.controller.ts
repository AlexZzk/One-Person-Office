import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { CompanyService } from './company.service'
import { CreateCompanyDto } from './dto/create-company.dto'
import { AddMemberDto, UpdateCompanyDto, UpdateMemberDto } from './dto/update-company.dto'
import {
  CreateWorkspaceCommitDto,
  CreateWorkspacePushRequestDto,
  MergeWorkspacePushRequestDto,
  ReviewWorkspacePushRequestDto,
  SyncWorkspaceDto,
} from './dto/workspace.dto'
import {
  CreateProjectDto,
  UpdateProjectDto,
} from './dto/project.dto'

@Controller('companies')
export class CompanyController {
  constructor(private readonly companyService: CompanyService) {}

  // ─── Company CRUD ──────────────────────────────────────────────────────────

  /**
   * 创建公司
   * POST /companies
   */
  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateCompanyDto) {
    return this.companyService.create(dto)
  }

  /**
   * 列出所有公司
   * GET /companies
   */
  @Get()
  findAll() {
    return this.companyService.findAll()
  }

  /**
   * 全局 PR 列表（按公司/项目聚合）
   * GET /companies/workspace/push-requests
   */
  @Get('workspace/push-requests')
  listGlobalWorkspacePushRequests(
    @Query('companyId') companyId?: string,
    @Query('status') status?: 'open' | 'approved' | 'merged' | 'rejected',
    @Query('projectPath') projectPath?: string,
    // M0.4: workspace-pr 工具幂等查重时使用
    @Query('personId') personId?: string,
    @Query('projectId') projectId?: string,
    @Query('sourceBranch') sourceBranch?: string,
  ) {
    return this.companyService.listGlobalWorkspacePushRequests({ companyId, status, projectPath, personId, projectId, sourceBranch })
  }

  /**
   * 查询单个公司（含成员列表）
   * GET /companies/:id
   */
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.companyService.findOne(id)
  }

  /**
   * M2 看板聚合：成员活动 / 活跃项目 / open PR / 非终态 todo（含委派树字段）
   * GET /companies/:id/dashboard
   */
  @Get(':id/dashboard')
  getDashboard(@Param('id') id: string) {
    return this.companyService.getDashboard(id)
  }

  /**
   * 更新公司信息
   * PATCH /companies/:id
   */
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCompanyDto) {
    return this.companyService.update(id, dto)
  }

  /**
   * 删除公司（级联删除成员关系）
   * DELETE /companies/:id
   */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.companyService.remove(id)
  }

  /**
   * 批量清除数据（危险操作）
   * POST /companies/clear-data
   * Body: { types: ('companies')[] }
   */
  @Post('clear-data')
  clearData(@Body() body: { types: string[] }) {
    return this.companyService.clearData(body.types ?? [])
  }

  // ─── Group Chat ────────────────────────────────────────────────────────────

  /**
   * 获取或创建公司官方群聊
   * POST /companies/:id/group-chat
   * Body: { creatorPersonId: string }
   */
  @Post(':id/group-chat')
  @HttpCode(200)
  getOrCreateGroupChat(
    @Param('id') id: string,
    @Body('creatorPersonId') creatorPersonId: string,
  ) {
    return this.companyService.getOrCreateGroupChat(id, creatorPersonId)
  }

  /**
   * 工作区总览（成员活动状态 + 群聊信息）
   * GET /companies/:id/workspace
   */
  @Get(':id/workspace')
  getWorkspace(@Param('id') id: string) {
    return this.companyService.getWorkspace(id)
  }

  @Get(':id/workspace/review-policy')
  getWorkspaceReviewPolicy(@Param('id') id: string) {
    return this.companyService.getWorkspaceReviewPolicyConfig(id)
  }

  @Put(':id/workspace/review-policy')
  updateWorkspaceReviewPolicy(
    @Param('id') id: string,
    @Body() body: { minReviewers?: number; reviewerPersonIds?: string[]; mergerPersonIds?: string[] },
  ) {
    return this.companyService.updateWorkspaceReviewPolicyConfig(id, body ?? {})
  }

  /**
   * 初始化工作空间目录结构（在服务器磁盘上创建 share/ 和 workers/ 目录）
   * POST /companies/:id/workspace/init
   */
  @Post(':id/workspace/init')
  @HttpCode(200)
  initWorkspace(@Param('id') id: string) {
    return this.companyService.initWorkspaceDirectories(id)
  }

  /**
   * 确保 Person 的工作空间已 clone（git clone bare repo → workers/<personId>/<projectName>/）
   * POST /companies/:id/workspace/clone
   *
   * M0.3: 单一 clone 入口。原 POST .../workspace/ensure-local（cp -r 版）已删除。
   * worker-engine 在执行有 project 的 todo 前会自动调用本接口确保副本就绪。
   */
  @Post(':id/workspace/clone')
  @HttpCode(200)
  ensurePersonWorkspaceClone(
    @Param('id') id: string,
    @Body() body: { projectId: string; personId: string },
  ) {
    return this.companyService.ensurePersonWorkspaceClone(id, body.projectId, body.personId)
      .then(workspacePath => ({ workspacePath }))
  }

  /**
   * 同步公司共享空间到个人工作空间（接口骨架）
   * POST /companies/:id/workspace/sync
   */
  @Post(':id/workspace/sync')
  @HttpCode(200)
  syncWorkspace(@Param('id') id: string, @Body() dto: SyncWorkspaceDto) {
    return this.companyService.syncWorkspace(id, dto)
  }

  /**
   * 提交个人工作空间 commit（接口骨架）
   * POST /companies/:id/workspace/commits
   */
  @Post(':id/workspace/commits')
  @HttpCode(201)
  createWorkspaceCommit(@Param('id') id: string, @Body() dto: CreateWorkspaceCommitDto) {
    return this.companyService.createWorkspaceCommit(id, dto)
  }

  /**
   * 发起 Push Request（接口骨架）
   * POST /companies/:id/workspace/push-requests
   */
  @Post(':id/workspace/push-requests')
  @HttpCode(201)
  createWorkspacePushRequest(@Param('id') id: string, @Body() dto: CreateWorkspacePushRequestDto) {
    return this.companyService.createWorkspacePushRequest(id, dto)
  }

  /**
   * 查询 Push Request 列表（接口骨架）
   * GET /companies/:id/workspace/push-requests?status=open|approved|merged|rejected
   */
  @Get(':id/workspace/push-requests')
  listWorkspacePushRequests(
    @Param('id') id: string,
    @Query('status') status?: 'open' | 'approved' | 'merged' | 'rejected',
  ) {
    return this.companyService.listWorkspacePushRequests(id, status)
  }

  /**
   * 审核 Push Request（接口骨架）
   * POST /companies/:id/workspace/push-requests/:pushRequestId/reviews
   */
  @Post(':id/workspace/push-requests/:pushRequestId/reviews')
  @HttpCode(200)
  reviewWorkspacePushRequest(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
    @Body() dto: ReviewWorkspacePushRequestDto,
  ) {
    return this.companyService.reviewWorkspacePushRequest(id, pushRequestId, dto)
  }

  /**
   * 查询 Push Request 审核记录
   * GET /companies/:id/workspace/push-requests/:pushRequestId/reviews
   */
  @Get(':id/workspace/push-requests/:pushRequestId/reviews')
  listWorkspacePushRequestReviews(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
  ) {
    return this.companyService.listWorkspacePushRequestReviews(id, pushRequestId)
  }

  /**
   * 合并 Push Request 到共享空间（接口骨架）
   * POST /companies/:id/workspace/push-requests/:pushRequestId/merge
   */
  @Post(':id/workspace/push-requests/:pushRequestId/merge')
  @HttpCode(200)
  mergeWorkspacePushRequest(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
    @Body() dto: MergeWorkspacePushRequestDto,
  ) {
    return this.companyService.mergeWorkspacePushRequest(id, pushRequestId, dto)
  }

  // ─── Member management ─────────────────────────────────────────────────────

  /**
   * 获取公司成员列表
   * GET /companies/:id/members
   */
  @Get(':id/members')
  getMembers(@Param('id') id: string) {
    return this.companyService.getMembers(id)
  }

  /**
   * 添加 Person 为公司成员（员工）
   * POST /companies/:id/members
   */
  @Post(':id/members')
  @HttpCode(201)
  addMember(@Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.companyService.addMember(id, dto)
  }

  /**
   * 更新成员角色 / 职位
   * PATCH /companies/:id/members/:memberId
   */
  @Patch(':id/members/:memberId')
  updateMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.companyService.updateMember(id, memberId, dto)
  }

  /**
   * 移除成员（不删除 Person 本身）
   * DELETE /companies/:id/members/:memberId
   */
  @Delete(':id/members/:memberId')
  @HttpCode(204)
  removeMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.companyService.removeMember(id, memberId)
  }

  // ─── Project management (Phase P1) ────────────────────────────────────────

  /** GET /companies/:id/projects */
  @Get(':id/projects')
  listProjects(@Param('id') id: string, @Query('status') status?: string) {
    return this.companyService.listProjects(id, status)
  }

  /** POST /companies/:id/projects */
  @Post(':id/projects')
  @HttpCode(201)
  createProject(@Param('id') id: string, @Body() dto: CreateProjectDto) {
    return this.companyService.createProject(id, dto)
  }

  /** GET /companies/:id/projects/:projectId */
  @Get(':id/projects/:projectId')
  getProject(@Param('id') id: string, @Param('projectId') projectId: string) {
    return this.companyService.getProject(id, projectId)
  }

  /** M4.3: 项目归档详情聚合 (chats + PRs + delivery manifests) */
  @Get(':id/projects/:projectId/archive-detail')
  getProjectArchiveDetail(@Param('id') id: string, @Param('projectId') projectId: string) {
    return this.companyService.getProjectArchiveDetail(id, projectId)
  }

  /** M4.4: 项目档案关键字搜索 (公司维度) */
  @Get(':id/archive-search')
  searchArchive(
    @Param('id') id: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    const n = limit ? parseInt(limit, 10) : 30
    return this.companyService.searchArchive(id, q ?? '', isNaN(n) ? 30 : n)
  }

  // ─── M5.3 Phase 2: CodeRepo CRUD ────────────────────────────────────────

  /** POST /companies/:id/code-repos — 创建公司级 CodeRepo (空仓 / git URL 克隆) */
  @Post(':id/code-repos')
  @HttpCode(201)
  createCodeRepo(
    @Param('id') id: string,
    @Body() dto: import('./dto/code-repo.dto').CreateCodeRepoDto,
  ) {
    return this.companyService.createCodeRepo(id, dto)
  }

  /** GET /companies/:id/code-repos?kind=&status= */
  @Get(':id/code-repos')
  listCodeRepos(
    @Param('id') id: string,
    @Query('kind') kind?: string,
    @Query('status') status?: string,
  ) {
    return this.companyService.listCodeRepos(id, { kind, status })
  }

  /** GET /companies/:id/code-repos/:repoId */
  @Get(':id/code-repos/:repoId')
  getCodeRepo(@Param('id') id: string, @Param('repoId') repoId: string) {
    return this.companyService.getCodeRepo(id, repoId)
  }

  /** PATCH /companies/:id/code-repos/:repoId */
  @Patch(':id/code-repos/:repoId')
  updateCodeRepo(
    @Param('id') id: string,
    @Param('repoId') repoId: string,
    @Body() dto: import('./dto/code-repo.dto').UpdateCodeRepoDto,
  ) {
    return this.companyService.updateCodeRepo(id, repoId, dto)
  }

  /** DELETE /companies/:id/code-repos/:repoId */
  @Delete(':id/code-repos/:repoId')
  @HttpCode(204)
  deleteCodeRepo(@Param('id') id: string, @Param('repoId') repoId: string) {
    return this.companyService.deleteCodeRepo(id, repoId)
  }

  /** GET /companies/:id/projects/:projectId/repos — 项目关联仓列表 (含 archive 仓) */
  @Get(':id/projects/:projectId/repos')
  listProjectRepos(@Param('id') id: string, @Param('projectId') projectId: string) {
    return this.companyService.listProjectRepos(id, projectId)
  }

  /** POST /companies/:id/projects/:projectId/repos — 关联已有 CodeRepo */
  @Post(':id/projects/:projectId/repos')
  @HttpCode(201)
  addProjectRepo(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Body() dto: import('./dto/code-repo.dto').AddProjectRepoDto,
  ) {
    return this.companyService.addProjectRepo(id, projectId, dto)
  }

  /** DELETE /companies/:id/projects/:projectId/repos/:codeRepoId — 解除关联 (archive 仓禁止) */
  @Delete(':id/projects/:projectId/repos/:codeRepoId')
  @HttpCode(204)
  removeProjectRepo(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Param('codeRepoId') codeRepoId: string,
  ) {
    return this.companyService.removeProjectRepo(id, projectId, codeRepoId)
  }

  /**
   * POST /companies/:id/migrate-project-repos
   * M5.3 Phase 2 补漏: 给老项目自动配套主仓 (kind=project) + 归档仓 (kind=archive).
   * 幂等; 已有同 kind 关联的项目跳过.
   */
  @Post(':id/migrate-project-repos')
  migrateProjectRepoLinks(@Param('id') id: string) {
    return this.companyService.migrateProjectRepoLinks(id)
  }

  /** PATCH /companies/:id/projects/:projectId */
  @Patch(':id/projects/:projectId')
  updateProject(@Param('id') id: string, @Param('projectId') projectId: string, @Body() dto: UpdateProjectDto) {
    return this.companyService.updateProject(id, projectId, dto)
  }

  /** DELETE /companies/:id/projects/:projectId */
  @Delete(':id/projects/:projectId')
  @HttpCode(204)
  deleteProject(@Param('id') id: string, @Param('projectId') projectId: string) {
    return this.companyService.deleteProject(id, projectId)
  }

  /**
   * M0.5: 项目文件 API(取代 ProjectDocument / PersonalDocument 双轨制)
   *
   * 全部走 personId 的工作副本(必填 query.personId);写后需通过 workspace-pr
   * 工具提交 + 创建 PR + merge → 共享空间才看到。
   *
   * GET /companies/:id/projects/:pid/files?personId=&path=
   *   列出 path 目录下的文件清单(path 默认空 = 项目根目录)
   */
  @Get(':id/projects/:projectId/files')
  listProjectFiles(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Query('personId') personId: string,
    @Query('path') path?: string,
  ) {
    return this.companyService.listProjectFiles(id, projectId, personId, path ?? '')
  }

  /** GET /companies/:id/projects/:pid/file?personId=&path= → 读取文件内容 */
  @Get(':id/projects/:projectId/file')
  readProjectFile(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Query('personId') personId: string,
    @Query('path') path: string,
  ) {
    return this.companyService.readProjectFile(id, projectId, personId, path)
  }

  /** PUT /companies/:id/projects/:pid/file → 写入文件内容 */
  @Put(':id/projects/:projectId/file')
  writeProjectFile(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Body() body: { personId: string; path: string; content: string },
  ) {
    return this.companyService.writeProjectFile(id, projectId, body.personId, body.path, body.content)
  }

  /** DELETE /companies/:id/projects/:pid/file?personId=&path= → 删除文件 */
  @Delete(':id/projects/:projectId/file')
  deleteProjectFile(
    @Param('id') id: string,
    @Param('projectId') projectId: string,
    @Query('personId') personId: string,
    @Query('path') path: string,
  ) {
    return this.companyService.deleteProjectFile(id, projectId, personId, path)
  }

  /**
   * PR Diff：获取 PR 中文件变更对比（git diff）
   * GET /companies/:id/workspace/push-requests/:pushRequestId/diff
   */
  @Get(':id/workspace/push-requests/:pushRequestId/diff')
  getWorkspacePRDiff(@Param('id') id: string, @Param('pushRequestId') pushRequestId: string) {
    return this.companyService.getWorkspacePRDiff(id, pushRequestId)
  }

  // ─── M2.5: 公司级 Tool 授权 ────────────────────────────────────────────────

  /** GET /companies/:id/tool-authorizations — 列出公司级工具授权 */
  @Get(':id/tool-authorizations')
  listCompanyToolAuths(@Param('id') id: string) {
    return this.companyService.listCompanyToolAuths(id)
  }

  /** PUT /companies/:id/tool-authorizations/:toolId — 授予/更新公司级工具 */
  @Put(':id/tool-authorizations/:toolId')
  grantCompanyTool(
    @Param('id') id: string,
    @Param('toolId') toolId: string,
    @Body() body: { config?: Record<string, unknown> },
  ) {
    return this.companyService.grantCompanyTool(id, toolId, body?.config ?? {})
  }

  /** DELETE /companies/:id/tool-authorizations/:toolId — 撤销 */
  @Delete(':id/tool-authorizations/:toolId')
  @HttpCode(204)
  revokeCompanyTool(@Param('id') id: string, @Param('toolId') toolId: string) {
    return this.companyService.revokeCompanyTool(id, toolId)
  }

  // ─── M2.5: 公司可见的 Skill 索引（read-only） ──────────────────────────────

  /** GET /companies/:id/skills — 当前公司可见的 SKILL 索引（builtin + company） */
  @Get(':id/skills')
  listCompanySkills(@Param('id') id: string) {
    return this.companyService.listCompanySkills(id)
  }

  /** GET /companies/:id/skills/:skillId — 读取 SKILL.md 全文 */
  @Get(':id/skills/:skillId')
  readCompanySkill(@Param('id') id: string, @Param('skillId') skillId: string) {
    return this.companyService.readCompanySkill(id, skillId)
  }

  // ─── M2.5: BehaviorLog 流（看板侧栏用） ───────────────────────────────────

  /** GET /companies/:id/behavior-logs?limit=30 — 公司全员近 N 条行为 */
  @Get(':id/behavior-logs')
  listCompanyBehaviorLogs(@Param('id') id: string, @Query('limit') limit?: string) {
    const n = limit ? parseInt(limit, 10) : 30
    return this.companyService.listCompanyBehaviorLogs(id, isNaN(n) ? 30 : n)
  }
}
