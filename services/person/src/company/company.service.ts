import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { mkdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { IStore } from '../storage/store.interface'
import { ChatService } from '../chat/chat.service'
import { mapChat } from '../chat/chat.mapper'
import { toCompanyDto, toCompanyWithMembersDto, toMemberDto, deriveSharedPath, deriveMemberPath, joinPath } from './company.mapper'
import type { CreateCompanyDto } from './dto/create-company.dto'
import type { AddMemberDto, UpdateCompanyDto, UpdateMemberDto } from './dto/update-company.dto'
import type {
  CreateWorkspaceCommitDto,
  CreateWorkspacePushRequestDto,
  MergeWorkspacePushRequestDto,
  ReviewWorkspacePushRequestDto,
  SyncWorkspaceDto,
} from './dto/workspace.dto'
import type {
  CreateProjectDto,
  UpdateProjectDto,
} from './dto/project.dto'

@Injectable()
export class CompanyService {
  private readonly logger = new Logger(CompanyService.name)
  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly chatService: ChatService,
  ) {}

  // ─── Company CRUD ──────────────────────────────────────────────────────────

  async create(dto: CreateCompanyDto) {
    const company = await this.store.createCompany({
      name: dto.name,
      description: dto.description,
      industry: dto.industry,
      logoUrl: dto.logoUrl,
      sharedWorkspacePath: dto.sharedWorkspacePath,
    })
    return toCompanyDto(company, 0)
  }

  async findAll() {
    const companies = await this.store.findCompanies()
    return companies.map(c => toCompanyDto(c, 0))
  }

  async findOne(id: string) {
    const company = await this.store.findCompany(id)
    if (!company) throw new NotFoundException(`Company ${id} not found`)
    return toCompanyWithMembersDto(company)
  }

  async update(id: string, dto: UpdateCompanyDto) {
    await this.assertExists(id)
    const company = await this.store.updateCompany(id, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.industry !== undefined && { industry: dto.industry }),
      ...(dto.logoUrl !== undefined && { logoUrl: dto.logoUrl }),
      ...(dto.sharedWorkspacePath !== undefined && { sharedWorkspacePath: dto.sharedWorkspacePath }),
      ...(dto.status !== undefined && { status: dto.status }),
    })
    return toCompanyDto(company)
  }

  async remove(id: string) {
    await this.assertExists(id)
    await this.store.deleteCompany(id)
  }

  // ─── Member management ─────────────────────────────────────────────────────

  async getMembers(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    return company.members.map(m => toMemberDto(m, m.person))
  }

  async addMember(companyId: string, dto: AddMemberDto) {
    await this.assertExists(companyId)
    await this.assertPersonExists(dto.personId)

    const existing = await this.store.findMember(companyId, dto.personId)
    if (existing) throw new ConflictException(`Person ${dto.personId} is already a member of Company ${companyId}`)

    const personCompanies = await this.store.findPersonCompanies(dto.personId)
    const existingMembership = personCompanies.find(m => m.companyId !== companyId)
    if (existingMembership) {
      const existingCompany = await this.store.findCompany(existingMembership.companyId)
      const companyName = existingCompany?.name ?? existingMembership.companyId
      throw new ConflictException(
        `Person ${dto.personId} is already employed by Company ${companyName}. ` +
        `A person can only join one company at a time.`,
      )
    }

    const member = await this.store.addMember({
      companyId,
      personId: dto.personId,
      role: dto.role ?? 'member',
      title: dto.title,
      workspacePath: dto.workspacePath,
    })

    // Need person for DTO — fetch basic info
    const company = await this.store.findCompany(companyId)
    const personData = company!.members.find(m => m.id === member.id)
    if (!personData) throw new NotFoundException(`Member data not found after creation`)
    return toMemberDto(personData, personData.person)
  }

  async updateMember(companyId: string, memberId: string, dto: UpdateMemberDto) {
    await this.assertMemberBelongsToCompany(companyId, memberId)
    const member = await this.store.updateMember(memberId, {
      ...(dto.role !== undefined && { role: dto.role }),
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.workspacePath !== undefined && { workspacePath: dto.workspacePath }),
    })

    // Re-fetch with person data
    const company = await this.store.findCompany(companyId)
    const memberData = company!.members.find(m => m.id === member.id)
    if (!memberData) throw new NotFoundException(`Member data not found`)
    return toMemberDto(memberData, memberData.person)
  }

  async removeMember(companyId: string, memberId: string) {
    await this.assertMemberBelongsToCompany(companyId, memberId)
    await this.store.removeMember(memberId)
  }

  // ─── Group Chat ────────────────────────────────────────────────────────────

  /**
   * 获取或创建公司官方群聊。
   * 若已存在则直接返回；否则以所有成员为参与者新建 group chat，
   * 并将 companyId 写入 Chat 记录。
   * creatorPersonId：群聊的创建者（通常是 HUMAN 或公司管理员）。
   */
  async getOrCreateGroupChat(companyId: string, creatorPersonId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)

    // 已有官方群聊
    const existing = await this.store.findCompanyGroupChat(companyId)
    if (existing) return mapChat(existing)

    // 创建群聊，参与者 = 所有成员
    const memberIds = company.members.map(m => m.personId)
    if (!memberIds.includes(creatorPersonId)) {
      memberIds.push(creatorPersonId)
    }

    const created = await this.store.createChat({
      type: 'group',
      name: company.name,
      participantIds: memberIds,
      createdByPersonId: creatorPersonId,
      companyId,
    })

    return mapChat(created)
  }

  // ─── Workspace ─────────────────────────────────────────────────────────────

  /**
   * 工作区总览：返回公司所有成员的当前状态 + 官方群聊信息。
   */
  async getWorkspace(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)

    const members = company.members.map(m => toMemberDto(m, m.person))
    const groupChat = await this.store.findCompanyGroupChat(companyId)

    return {
      companyId,
      companyName: company.name,
      members,
      groupChat: groupChat ? mapChat(groupChat) : null,
    }
  }

  // ─── Workspace Collaboration ───────────────────────────────────────────────

  async syncWorkspace(companyId: string, dto: SyncWorkspaceDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.personId)

    const refName = dto.fromRef ?? 'shared/main'
    const latest = await this.store.findLatestWorkspaceSnapshot(companyId, refName)
    const snapshot = await this.store.createWorkspaceSnapshot({
      companyId,
      personId: dto.personId,
      refName,
      baseSnapshotId: latest?.id ?? null,
    })

    return {
      companyId,
      personId: dto.personId,
      fromRef: refName,
      workspaceSnapshotId: snapshot.id,
      baseSnapshotId: snapshot.baseSnapshotId ?? snapshot.id,
      syncedAt: snapshot.createdAt,
    }
  }

  async createWorkspaceCommit(companyId: string, dto: CreateWorkspaceCommitDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.personId)

    const commit = await this.store.createWorkspaceCommit({
      companyId,
      personId: dto.personId,
      projectPath: dto.projectPath,
      branch: dto.branch,
      message: dto.message,
      changedFiles: dto.changedFiles,
      taskId: dto.taskId,
    })
    return {
      ...commit,
      changedFiles: this.parseJsonArray(commit.changedFiles),
    }
  }

  async createWorkspacePushRequest(companyId: string, dto: CreateWorkspacePushRequestDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.personId)

    const commits = await this.store.findWorkspaceCommitsByBranch(companyId, dto.personId, dto.sourceBranch)
    if (!commits.length) {
      throw new ConflictException(
        `Branch ${dto.sourceBranch} has no commits for person ${dto.personId}. ` +
        'Please create at least one commit before opening a push request.',
      )
    }

    const pr = await this.store.createWorkspacePushRequest({
      companyId,
      personId: dto.personId,
      projectPath: dto.projectPath,
      sourceBranch: dto.sourceBranch,
      targetRef: dto.targetRef ?? 'shared/main',
      taskId: dto.taskId,
      summary: dto.summary,
    })

    return this.toWorkspacePushRequestDto(pr)
  }

  async listWorkspacePushRequests(companyId: string, status?: 'open' | 'approved' | 'merged' | 'rejected') {
    await this.assertExists(companyId)
    const prs = await this.store.listWorkspacePushRequests(companyId, status)
    return prs.map(pr => this.toWorkspacePushRequestDto(pr))
  }

  async listGlobalWorkspacePushRequests(filter?: {
    companyId?: string
    status?: 'open' | 'approved' | 'merged' | 'rejected'
    projectPath?: string
  }) {
    const prs = await this.store.listAllWorkspacePushRequests(filter)
    const companies = await this.store.findCompanies()
    const companyNameMap = new Map(companies.map(c => [c.id, c.name]))
    return prs.map(pr => ({
      ...this.toWorkspacePushRequestDto(pr),
      companyName: companyNameMap.get(pr.companyId) ?? pr.companyId,
    }))
  }

  async reviewWorkspacePushRequest(companyId: string, pushRequestId: string, dto: ReviewWorkspacePushRequestDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.reviewerPersonId)
    const pr = await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)

    if (pr.status === 'merged') {
      throw new ConflictException(`Push request ${pushRequestId} is already merged`)
    }

    await this.store.createWorkspaceReview({
      companyId,
      pushRequestId,
      reviewerPersonId: dto.reviewerPersonId,
      decision: dto.decision,
      comment: dto.comment,
    })

    const updated = await this.store.updateWorkspacePushRequest(pushRequestId, {
      status: dto.decision === 'approved'
        ? 'approved'
        : dto.decision === 'changes_requested'
          ? 'open'
          : 'rejected',
      reviewComment: dto.comment ?? null,
      reviewedByPersonId: dto.reviewerPersonId,
      reviewedAt: new Date(),
    })
    const reviews = await this.store.listWorkspaceReviews(pushRequestId)
    return {
      ...this.toWorkspacePushRequestDto(updated),
      reviews,
    }
  }

  async listWorkspacePushRequestReviews(companyId: string, pushRequestId: string) {
    await this.assertExists(companyId)
    await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)
    return this.store.listWorkspaceReviews(pushRequestId)
  }

  // ─── Project (Phase P1) ────────────────────────────────────────────────────

  async createProject(companyId: string, dto: CreateProjectDto) {
    await this.assertExists(companyId)
    await this.assertPersonExists(dto.createdByPersonId)
    const project = await this.store.createProject({ companyId, name: dto.name, description: dto.description, createdByPersonId: dto.createdByPersonId })
    // 创建项目时，立即在共享空间中创建对应目录
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (root) {
      const projectDir = joinPath(deriveSharedPath(root), this.sanitizeName(project.name))
      try {
        await mkdir(projectDir, { recursive: true })
        this.logger.log(`[Workspace] created project dir: ${projectDir}`)
      } catch (err: any) {
        this.logger.warn(`[Workspace] failed to create project dir ${projectDir}: ${err.message}`)
      }
    }
    return this.toProjectDto(project, 0)
  }

  async listProjects(companyId: string, status?: string) {
    await this.assertExists(companyId)
    const projects = await this.store.findProjects(companyId, status)
    return projects.map((p) => this.toProjectDto(p, 0))
  }

  async getProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    const project = await this.assertProjectBelongsToCompany(companyId, projectId)
    return this.toProjectDto(project, 0)
  }

  async updateProject(companyId: string, projectId: string, dto: UpdateProjectDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const updated = await this.store.updateProject(projectId, { name: dto.name, description: dto.description, status: dto.status })
    return this.toProjectDto(updated, 0)
  }

  async deleteProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    await this.store.deleteProject(projectId)
  }

  // M0.5: 文档/副本相关方法已删除(走 git 单轨制,以 services/company 为准)。
  // 此处保留 PR 流程的 stub,因为其他代码仍可能引用——controller 层已删除对应路由。
  async getWorkspacePRDiff(_companyId: string, _pushRequestId: string): Promise<unknown> {
    throw new NotFoundException('Workspace PR diff is no longer served by person-service; route via /companies (handled by company-service).')
  }

  async mergeWorkspacePushRequest(_companyId: string, _pushRequestId: string, _dto: import('./dto/workspace.dto').MergeWorkspacePushRequestDto): Promise<unknown> {
    throw new NotFoundException('Workspace PR merge is no longer served by person-service; route via /companies (handled by company-service).')
  }

  // ─── Internal helpers ──────────────────────────────────────────────────────

  private async assertExists(id: string) {
    const c = await this.store.findCompany(id)
    if (!c) throw new NotFoundException(`Company ${id} not found`)
  }

  private async assertPersonExists(personId: string) {
    const p = await this.store.findPersonBasic(personId)
    if (!p) throw new NotFoundException(`Person ${personId} not found`)
  }

  private async assertPersonInCompany(companyId: string, personId: string) {
    const member = await this.store.findMember(companyId, personId)
    if (!member) {
      throw new NotFoundException(`Person ${personId} is not a member of Company ${companyId}`)
    }
  }

  private async assertPushRequestBelongsToCompany(companyId: string, pushRequestId: string) {
    const pr = await this.store.findWorkspacePushRequest(pushRequestId)
    if (!pr || pr.companyId !== companyId) {
      throw new NotFoundException(`Push request ${pushRequestId} not found in Company ${companyId}`)
    }
    return pr
  }

  private parseJsonArray(input: string | null | undefined): string[] {
    if (!input) return []
    try {
      const parsed = JSON.parse(input)
      return Array.isArray(parsed) ? parsed.map(x => String(x)) : []
    } catch {
      return []
    }
  }

  private toWorkspacePushRequestDto(pr: {
    id: string
    companyId: string
    personId: string
    projectPath: string
    sourceBranch: string
    targetRef: string
    taskId: string
    summary: string
    status: string
    reviewComment: string | null
    reviewedByPersonId: string | null
    mergedByPersonId: string | null
    createdAt: Date
    reviewedAt: Date | null
    mergedAt: Date | null
  }) {
    return {
      id: pr.id,
      companyId: pr.companyId,
      personId: pr.personId,
      projectPath: pr.projectPath,
      sourceBranch: pr.sourceBranch,
      targetRef: pr.targetRef,
      taskId: pr.taskId,
      summary: pr.summary,
      status: pr.status,
      reviewComment: pr.reviewComment ?? undefined,
      reviewedByPersonId: pr.reviewedByPersonId ?? undefined,
      mergedByPersonId: pr.mergedByPersonId ?? undefined,
      createdAt: pr.createdAt,
      reviewedAt: pr.reviewedAt ?? undefined,
      mergedAt: pr.mergedAt ?? undefined,
    }
  }

  private async assertMemberBelongsToCompany(companyId: string, memberId: string) {
    const member = await this.store.findMemberById(memberId)
    if (!member || member.companyId !== companyId) {
      throw new NotFoundException(`Member ${memberId} not found in Company ${companyId}`)
    }
    return member
  }

  private async assertProjectBelongsToCompany(companyId: string, projectId: string) {
    const project = await this.store.findProject(projectId)
    if (!project || project.companyId !== companyId) {
      throw new NotFoundException(`Project ${projectId} not found in Company ${companyId}`)
    }
    return project
  }

  /**
   * 获取某 Person 所属的所有公司，含个人工作空间路径（从公司根目录派生）。
   * 用于 Person 详情页「工作区」Tab 显示工作空间目录。
   */
  async getPersonCompanies(personId: string) {
    const memberships = await this.store.findPersonCompanies(personId)
    return Promise.all(memberships.map(async (m) => {
      const company = await this.store.findCompany(m.companyId)
      // sharedWorkspacePath 是根目录，从中派生共享和员工路径
      const workspaceRoot = company?.sharedWorkspacePath ?? null
      const workspacePath = m.workspacePath ?? (workspaceRoot ? deriveMemberPath(workspaceRoot, personId) : undefined)
      return {
        companyId: m.companyId,
        companyName: company?.name ?? m.companyId,
        memberRole: m.role,
        memberTitle: m.title ?? undefined,
        workspacePath,
        sharedWorkspacePath: workspaceRoot ?? undefined,   // 根目录（前端展示 root/share）
        joinedAt: m.joinedAt,
      }
    }))
  }

  // ─── 文件系统助手 ───────────────────────────────────────────────────────────────

  /** 将字符串安全化为文件/目录名（去除特殊字符，空格转下划线） */
  private sanitizeName(name: string): string {
    return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, '_').replace(/\.+$/, '') || 'unnamed'
  }

  /**
   * 获取公司工作空间根目录。
   * 优先使用 DB 中配置的值，否则用默认路径。
   */
  private async getCompanyWorkspaceRoot(companyId: string): Promise<string | null> {
    try {
      const company = await this.store.findCompany(companyId)
      if (!company) return null
      return company.sharedWorkspacePath ?? null
    } catch {
      return null
    }
  }

  /**
   * 初始化公司工作空间目录结构（创建 share 和 worker 目录）。
   */
  async initWorkspaceDirectories(companyId: string): Promise<{ created: string[] }> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) return { created: [] }
    const created: string[] = []
    for (const dir of [root, deriveSharedPath(root)]) {
      try {
        await mkdir(dir, { recursive: true })
        created.push(dir)
      } catch (err: any) {
        this.logger.warn(`[Workspace] mkdir failed for ${dir}: ${err.message}`)
      }
    }
    return { created }
  }

  private toProjectDto(project: import('../storage/types').DbProject, documentCount: number) {
    return {
      id: project.id,
      companyId: project.companyId,
      name: project.name,
      description: project.description ?? undefined,
      status: project.status as 'active' | 'archived',
      createdByPersonId: project.createdByPersonId,
      documentCount,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    }
  }
}
