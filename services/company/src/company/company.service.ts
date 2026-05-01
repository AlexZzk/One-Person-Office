import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)
import { IStore } from '../storage/store.interface'
import { mapChat } from './chat.mapper'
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
  CloneProjectDto,
  CreateProjectDocumentDto,
  CreateProjectDto,
  UpdatePersonalDocumentDto,
  UpdateProjectDocumentDto,
  UpdateProjectDto,
} from './dto/project.dto'

@Injectable()
export class CompanyService {
  private readonly logger = new Logger(CompanyService.name)
  constructor(
    @Inject(IStore) private readonly store: IStore,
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
    // Auto-initialise workspace directory structure on company creation
    const root = company.sharedWorkspacePath
    if (root) {
      for (const dir of [root, joinPath(root, 'share'), joinPath(root, 'worker')]) {
        try { await mkdir(dir, { recursive: true }) } catch { /* ignore */ }
      }
      this.logger.log(`[Workspace] initialised dirs for company ${company.id}: ${root}`)
    }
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

  async clearData(types: string[]): Promise<{ cleared: string[] }> {
    const cleared: string[] = []
    if (types.includes('companies')) {
      await this.store.clearAllCompanies()
      cleared.push('companies')
    }
    return { cleared }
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

    const pr = await this.store.createWorkspacePushRequest({
      companyId,
      personId: dto.personId,
      projectId: dto.projectId ?? null,
      projectPath: dto.projectPath,
      sourceBranch: dto.sourceBranch,
      targetRef: dto.targetRef ?? 'main',
      taskId: dto.taskId ?? null,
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
    // M0.4: 用于 workspace-pr 工具的幂等查重
    personId?: string
    projectId?: string
    sourceBranch?: string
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
    // 创建项目时，在 share/{projectName}/ 下 git init --bare
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (root) {
      const bareRepoPath = this.deriveBareRepoPath(root, project.name)
      try {
        await mkdir(joinPath(root, 'share'), { recursive: true })
        // 若目录已存在且是合法 bare repo 则跳过（幂等）
        const alreadyValid = await this.isValidBareRepo(bareRepoPath)
        if (!alreadyValid) {
          await mkdir(bareRepoPath, { recursive: true })
          await this.execGit(`git init --bare "${bareRepoPath}"`)
          this.logger.log(`[Workspace] git init --bare: ${bareRepoPath}`)
        } else {
          this.logger.log(`[Workspace] bare repo already exists: ${bareRepoPath}`)
        }
      } catch (err: any) {
        this.logger.warn(`[Workspace] failed to init bare repo ${bareRepoPath}: ${err.message}`)
      }
    }
    return this.toProjectDto(project, 0)
  }

  async listProjects(companyId: string, status?: string) {
    await this.assertExists(companyId)
    const projects = await this.store.findProjects(companyId, status)
    const withCounts = await Promise.all(
      projects.map(async (p) => {
        const docs = await this.store.findProjectDocuments(p.id)
        return this.toProjectDto(p, docs.length)
      }),
    )
    return withCounts
  }

  async getProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    const project = await this.assertProjectBelongsToCompany(companyId, projectId)
    const docs = await this.store.findProjectDocuments(projectId)
    return { ...this.toProjectDto(project, docs.length), documents: docs }
  }

  async updateProject(companyId: string, projectId: string, dto: UpdateProjectDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const updated = await this.store.updateProject(projectId, { name: dto.name, description: dto.description, status: dto.status })
    const docs = await this.store.findProjectDocuments(projectId)
    return this.toProjectDto(updated, docs.length)
  }

  async deleteProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    await this.store.deleteProject(projectId)
  }

  async createProjectDocument(companyId: string, projectId: string, dto: CreateProjectDocumentDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const doc = await this.store.createProjectDocument({ projectId, title: dto.title, contentType: dto.contentType ?? 'markdown', content: dto.content ?? '', orderIndex: dto.orderIndex, createdByPersonId: dto.createdByPersonId })
    // 同步写入磁盘
    const filePath = await this.getSharedDocPath(companyId, projectId, doc.title, doc.contentType)
    if (filePath) await this.writeFileSafe(filePath, doc.content)
    return doc
  }

  async listProjectDocuments(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    return this.store.findProjectDocuments(projectId)
  }

  async updateProjectDocument(companyId: string, projectId: string, docId: string, dto: UpdateProjectDocumentDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const doc = await this.store.findProjectDocument(docId)
    if (!doc || doc.projectId !== projectId) throw new NotFoundException(`Document ${docId} not found in Project ${projectId}`)
    // 若标题变化，先删旧文件
    if (dto.title && dto.title !== doc.title) {
      const oldPath = await this.getSharedDocPath(companyId, projectId, doc.title, doc.contentType)
      if (oldPath) await this.deleteFileSafe(oldPath)
    }
    const updated = await this.store.updateProjectDocument(docId, { title: dto.title, content: dto.content, contentType: dto.contentType, orderIndex: dto.orderIndex })
    // 同步写入磁盘
    const filePath = await this.getSharedDocPath(companyId, projectId, updated.title, updated.contentType)
    if (filePath) await this.writeFileSafe(filePath, updated.content)
    return updated
  }

  async deleteProjectDocument(companyId: string, projectId: string, docId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const doc = await this.store.findProjectDocument(docId)
    if (!doc || doc.projectId !== projectId) throw new NotFoundException(`Document ${docId} not found in Project ${projectId}`)
    // 删除磁盘文件
    const filePath = await this.getSharedDocPath(companyId, projectId, doc.title, doc.contentType)
    if (filePath) await this.deleteFileSafe(filePath)
    await this.store.deleteProjectDocument(docId)
  }

  /**
   * Clone 项目到个人工作空间：
   *  1. 记录 WorkspaceSnapshot（clone 基线）
   *  2. 创建 PersonalProjectCopy
   *  3. 复制所有 ProjectDocument 到 PersonalDocument
   */
  async cloneProject(companyId: string, projectId: string, dto: CloneProjectDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.personId)
    const project = await this.assertProjectBelongsToCompany(companyId, projectId)

    // 同一个项目同一个人只允许有一个 active 副本
    const existing = await this.store.findActivePersonalProjectCopy(projectId, dto.personId)
    if (existing) throw new ConflictException(`Person ${dto.personId} already has an active copy of Project ${projectId} (copyId: ${existing.id})`)

    // 1. Workspace Snapshot（clone 基线）
    const snapshot = await this.store.createWorkspaceSnapshot({ companyId, personId: dto.personId, refName: 'shared/main', baseSnapshotId: null })

    // 2. Personal copy 记录
    const branch = `project/${projectId.slice(0, 8)}-${Date.now()}`
    const copy = await this.store.createPersonalProjectCopy({ projectId, companyId, personId: dto.personId, workspaceSnapshotId: snapshot.id, branch })

    // 3. 复制文档内容（DB）并写入员工工作空间磁盘
    const sharedDocs = await this.store.findProjectDocuments(projectId)
    await Promise.all(sharedDocs.map(async (doc) => {
      await this.store.createPersonalDocument({ copyId: copy.id, originalDocId: doc.id, title: doc.title, contentType: doc.contentType, content: doc.content })
      // 写入磁盘：{root}/worker/{personId}/{projectName}/{docTitle}.{ext}
      const filePath = await this.getMemberDocPath(companyId, dto.personId, project.name, doc.title, doc.contentType)
      if (filePath) await this.writeFileSafe(filePath, doc.content)
    }))

    return {
      copyId: copy.id,
      projectId,
      projectName: project.name,
      personId: dto.personId,
      branch: copy.branch,
      workspaceSnapshotId: snapshot.id,
      documentCount: sharedDocs.length,
      clonedAt: copy.clonedAt,
    }
  }

  /**
   * 获取某 Person 在所有公司（或指定公司）的工作空间副本列表。
   * 用于 Person 详情页「工作区」Tab。
   */
  async getPersonWorkspaceCopies(personId: string, companyId?: string) {
    const copies = await this.store.findPersonalProjectCopies(personId, companyId)
    return Promise.all(copies.map(async (copy) => {
      const project = await this.store.findProject(copy.projectId)
      const company = project ? await this.store.findCompany(copy.companyId) : null
      const docs = await this.store.findPersonalDocuments(copy.id)
      const changedCount = docs.filter((d) => d.hasChanges).length
      return {
        id: copy.id,
        projectId: copy.projectId,
        projectName: project?.name ?? copy.projectId,
        companyId: copy.companyId,
        companyName: (company as any)?.name ?? copy.companyId,
        personId: copy.personId,
        workspaceSnapshotId: copy.workspaceSnapshotId ?? undefined,
        branch: copy.branch,
        status: copy.status as 'active' | 'pr_submitted' | 'merged' | 'closed',
        documentCount: docs.length,
        changedDocumentCount: changedCount,
        clonedAt: copy.clonedAt,
        updatedAt: copy.updatedAt,
      }
    }))
  }

  async getPersonalCopyDocuments(copyId: string) {
    const copy = await this.store.findPersonalProjectCopy(copyId)
    if (!copy) throw new NotFoundException(`PersonalProjectCopy ${copyId} not found`)
    return this.store.findPersonalDocuments(copyId)
  }

  async updatePersonalDocument(copyId: string, docId: string, dto: UpdatePersonalDocumentDto) {
    const doc = await this.store.findPersonalDocument(docId)
    if (!doc || doc.copyId !== copyId) throw new NotFoundException(`PersonalDocument ${docId} not found in copy ${copyId}`)
    // 若标题变化，先删旧文件
    const copy = await this.store.findPersonalProjectCopy(copyId)
    const updated = await this.store.updatePersonalDocument(docId, { title: dto.title, content: dto.content, hasChanges: true })
    // 写入员工工作空间磁盘
    if (copy) {
      const project = await this.store.findProject(copy.projectId)
      if (project) {
        if (dto.title && dto.title !== doc.title) {
          const oldPath = await this.getMemberDocPath(copy.companyId, copy.personId, project.name, doc.title, doc.contentType)
          if (oldPath) await this.deleteFileSafe(oldPath)
        }
        const filePath = await this.getMemberDocPath(copy.companyId, copy.personId, project.name, updated.title, updated.contentType)
        if (filePath) await this.writeFileSafe(filePath, updated.content)
      }
    }
    return updated
  }

  /**
   * PR Diff：
   * - git 工作流（projectId 存在）：从 bare repo 获取 git diff
   * - 旧文档工作流（projectId 为空）：比对 PersonalDocument vs ProjectDocument
   */
  async getWorkspacePRDiff(companyId: string, pushRequestId: string) {
    await this.assertExists(companyId)
    const pr = await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)

    // ── Git-based diff ────────────────────────────────────────────────────────
    if (pr.projectId) {
      const root = await this.getCompanyWorkspaceRoot(companyId)
      const project = await this.store.findProject(pr.projectId)
      if (root && project) {
        const bareRepo = this.deriveBareRepoPath(root, project.name)
        try {
          const mergeBase = await this.execGit(
            `git -C "${bareRepo}" merge-base "${pr.targetRef}" "${pr.sourceBranch}"`,
          ).catch(() => null)
          const baseRef = mergeBase?.trim() || pr.targetRef
          const { stdout: diff } = await execAsync(
            `git -C "${bareRepo}" diff "${baseRef}" "${pr.sourceBranch}"`,
          )
          const { stdout: log } = await execAsync(
            `git -C "${bareRepo}" log --oneline "${baseRef}..${pr.sourceBranch}"`,
          ).catch(() => ({ stdout: '' }))
          return {
            pushRequestId,
            projectId: pr.projectId,
            projectName: project?.name ?? pr.projectId,
            mode: 'git',
            gitDiff: diff,
            commitLog: log.trim(),
            sourceBranch: pr.sourceBranch,
            targetRef: pr.targetRef,
          }
        } catch (err: any) {
          this.logger.warn(`[Workspace] git diff failed for PR ${pushRequestId}: ${err.message}`)
          return {
            pushRequestId,
            projectId: pr.projectId,
            projectName: project?.name ?? pr.projectId,
            mode: 'git',
            gitDiff: '',
            commitLog: '',
            sourceBranch: pr.sourceBranch,
            targetRef: pr.targetRef,
            error: err.message,
          }
        }
      }
    }

    // ── Legacy document-based diff ────────────────────────────────────────────
    const copy = await this.store.findPersonalProjectCopy(pr.projectPath)
    if (!copy) {
      return { pushRequestId, projectId: null, projectName: null, copyId: pr.projectPath, changedDocuments: [], newDocuments: [], totalChanges: 0 }
    }

    const project = await this.store.findProject(copy.projectId)
    const personalDocs = await this.store.findPersonalDocuments(copy.id)
    const changedDocuments = []
    const newDocuments = []

    for (const pd of personalDocs) {
      if (pd.originalDocId) {
        const original = await this.store.findProjectDocument(pd.originalDocId)
        const originalContent = original?.content ?? ''
        if (pd.hasChanges || pd.content !== originalContent) {
          changedDocuments.push({
            personalDocId: pd.id,
            originalDocId: pd.originalDocId,
            title: pd.title,
            contentType: pd.contentType,
            originalContent,
            personalContent: pd.content,
            isNew: false,
            isModified: true,
          })
        }
      } else {
        newDocuments.push({
          personalDocId: pd.id,
          originalDocId: undefined,
          title: pd.title,
          contentType: pd.contentType,
          originalContent: '',
          personalContent: pd.content,
          isNew: true,
          isModified: true,
        })
      }
    }

    return {
      pushRequestId,
      projectId: copy.projectId,
      projectName: project?.name ?? copy.projectId,
      copyId: copy.id,
      mode: 'document',
      changedDocuments,
      newDocuments,
      totalChanges: changedDocuments.length + newDocuments.length,
    }
  }

  /**
   * 合并 PR：
   * - git 工作流（projectId 存在）：将 sourceBranch 快进合并到 targetRef（bare repo）
   * - 旧文档工作流（projectId 为空）：将 PersonalDocument 同步回 ProjectDocument
   */
  async mergeWorkspacePushRequest(companyId: string, pushRequestId: string, dto: import('./dto/workspace.dto').MergeWorkspacePushRequestDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.mergedByPersonId)
    const pr = await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)

    if (pr.status !== 'approved') {
      throw new ConflictException(`Push request ${pushRequestId} must be approved before merge`)
    }

    // ── Git-based merge ───────────────────────────────────────────────────────
    if (pr.projectId) {
      const root = await this.getCompanyWorkspaceRoot(companyId)
      if (!root) throw new ConflictException('Company workspace root is not configured')
      const mergeProject = await this.store.findProject(pr.projectId)
      if (!mergeProject) throw new ConflictException(`Project ${pr.projectId} not found`)
      const bareRepo = this.deriveBareRepoPath(root, mergeProject.name)
      try {
        // Get SHA of sourceBranch tip
        const { stdout: sha } = await execAsync(
          `git -C "${bareRepo}" rev-parse "${pr.sourceBranch}"`,
        )

        // M0.4: 检测是否真正可以 fast-forward(避免盲目快进覆盖目标分支)
        // targetRef 已存在时,sourceBranch 必须是 targetRef 的祖先(或并列)才能快进
        // 否则两个 PR 在 main 上分叉,后者会丢前者的 commit → 必须拒绝
        let targetExists = true
        try {
          await execAsync(`git -C "${bareRepo}" rev-parse --verify "refs/heads/${pr.targetRef}"`)
        } catch {
          targetExists = false  // 第一次 PR 进空 repo,允许直接创建 ref
        }

        if (targetExists) {
          // M0.4: 用 git merge-tree 检测是否有内容冲突
          // (即使 sourceBranch 不是 targetRef 后代,只要内容不冲突也允许 — 但我们先严格只允许 fast-forward)
          //
          // 严格策略:必须 sourceBranch 包含 targetRef(即 sourceBranch 是后代或等于 targetRef)
          // git merge-base --is-ancestor <ancestor> <descendant>: 退出码 0 表示是祖先
          const ffCheck = await execAsync(
            `git -C "${bareRepo}" merge-base --is-ancestor "${pr.targetRef}" "${pr.sourceBranch}"`,
          ).then(() => true).catch(() => false)

          if (!ffCheck) {
            // 不是 fast-forward → 检测内容冲突来给出有意义的错误信息
            const conflicts = await this.detectMergeConflicts(bareRepo, pr.targetRef, pr.sourceBranch)
            const reason = conflicts.length > 0
              ? `Merge conflict in: ${conflicts.slice(0, 5).join(', ')}${conflicts.length > 5 ? `, +${conflicts.length - 5} more` : ''}`
              : `Branch "${pr.sourceBranch}" is not a fast-forward of "${pr.targetRef}". Sync your worker copy to latest ${pr.targetRef} and resolve any conflicts before re-submitting.`

            // 自动把 PR 状态改回 changes_requested,并写一条 review 记录留痕
            await this.store.updateWorkspacePushRequest(pushRequestId, {
              status: 'changes_requested',
              reviewComment: reason,
            }).catch(() => {})
            await this.store.createWorkspaceReview({
              companyId,
              pushRequestId,
              reviewerPersonId: dto.mergedByPersonId,
              decision: 'changes_requested',
              comment: `[auto] ${reason}`,
            }).catch(() => {})

            this.logger.warn(`[Workspace] merge BLOCKED ${pr.sourceBranch} → ${pr.targetRef}: ${reason}`)
            throw new ConflictException(reason)
          }
        }

        // Fast-forward targetRef to sourceBranch SHA
        // update-ref creates the branch if it doesn't exist (works for first PR into empty repo)
        await this.execGit(
          `git -C "${bareRepo}" update-ref "refs/heads/${pr.targetRef}" ${sha.trim()}`,
        )
        this.logger.log(`[Workspace] merged ${pr.sourceBranch} → ${pr.targetRef} in ${bareRepo}`)
      } catch (err: any) {
        if (err instanceof ConflictException) throw err
        throw new ConflictException(`Git merge failed: ${err.message}`)
      }

      const merged = await this.store.updateWorkspacePushRequest(pushRequestId, {
        status: 'merged',
        mergedByPersonId: dto.mergedByPersonId,
        mergedAt: new Date(),
      })
      return {
        ...this.toWorkspacePushRequestDto(merged),
        mergedRef: merged.targetRef,
      }
    }

    // ── Legacy document-based merge ───────────────────────────────────────────
    const copy = await this.store.findPersonalProjectCopy(pr.projectPath)
    if (copy) {
      const personalDocs = await this.store.findPersonalDocuments(copy.id)
      await Promise.all(personalDocs.map(async (pd) => {
        if (pd.originalDocId && pd.hasChanges) {
          await this.store.updateProjectDocument(pd.originalDocId, { content: pd.content, title: pd.title })
        } else if (!pd.originalDocId) {
          await this.store.createProjectDocument({ projectId: copy.projectId, title: pd.title, contentType: pd.contentType, content: pd.content, createdByPersonId: pr.personId })
        }
      }))
      await this.store.updatePersonalProjectCopy(copy.id, { status: 'merged' })
    }

    const merged = await this.store.updateWorkspacePushRequest(pushRequestId, {
      status: 'merged',
      mergedByPersonId: dto.mergedByPersonId,
      mergedAt: new Date(),
    })
    const snapshot = await this.store.createWorkspaceSnapshot({
      companyId,
      personId: dto.mergedByPersonId,
      refName: pr.targetRef,
      baseSnapshotId: pr.id,
    })

    return {
      ...this.toWorkspacePushRequestDto(merged),
      sharedSnapshotId: snapshot.id,
      mergedRef: merged.targetRef,
    }
  }

  // ─── Git helpers ───────────────────────────────────────────────────────────

  /**
   * 执行 git 命令，返回 stdout。
   */
  private async execGit(cmd: string): Promise<string> {
    const { stdout } = await execAsync(cmd)
    return stdout
  }

  /**
   * Bare repo 路径：{workspaceRoot}/share/{projectName}
   * 使用项目名称（已 sanitize）作为目录名，与文档工作空间保持一致。
   */
  private deriveBareRepoPath(workspaceRoot: string, projectName: string): string {
    return joinPath(deriveSharedPath(workspaceRoot), this.sanitizeName(projectName))
  }

  /**
   * 确保 Person 的工作空间已 clone。
   * 路径：{workspaceRoot}/worker/{personId}/{projectName}/
   *
   * 校验流程：
   *   1. clone 目标已存在 → 直接返回（幂等）
   *   2. bare repo 目录不存在或不是有效 git 仓库 → 重新 git init --bare
   *   3. git clone bare repo → worker 目录
   *
   * git 操作均由服务端进程执行，不涉及 Person 的 OS 权限。
   * 业务层权限（成员资格）由调用方（controller）校验。
   */
  async ensurePersonWorkspaceClone(companyId: string, projectId: string, personId: string): Promise<string> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) throw new NotFoundException('Company workspace root is not configured')

    const project = await this.store.findProject(projectId)
    if (!project) throw new NotFoundException(`Project ${projectId} not found`)

    const bareRepo = this.deriveBareRepoPath(root, project.name)
    const cloneTarget = joinPath(deriveMemberPath(root, personId), this.sanitizeName(project.name))

    // Already cloned — nothing to do
    if (existsSync(cloneTarget)) return cloneTarget

    // 检查 bare repo 是否为合法 git 仓库（目录存在但不一定已初始化）
    const validBare = await this.isValidBareRepo(bareRepo)
    if (!validBare) {
      this.logger.warn(`[Workspace] bare repo missing or invalid, (re)initialising: ${bareRepo}`)
      await mkdir(bareRepo, { recursive: true })
      await this.execGit(`git init --bare "${bareRepo}"`)
      this.logger.log(`[Workspace] (re)initialised bare repo: ${bareRepo}`)
    }

    await mkdir(deriveMemberPath(root, personId), { recursive: true })
    await this.execGit(`git clone "${bareRepo}" "${cloneTarget}"`)
    this.logger.log(`[Workspace] cloned ${bareRepo} → ${cloneTarget}`)
    return cloneTarget
  }

  /**
   * M0.4: 通过 `git merge-tree` 检测两条分支合并时是否有内容冲突,返回冲突文件列表。
   *
   * - 走 `git merge-tree --write-tree --merge-base=<base> <a> <b>`(git 2.38+ 三参数模式)
   *   stdout 第一行是合并 tree id,后续行是 "1\t<path>" 之类冲突描述
   * - 失败或无冲突 → 返回空数组
   * - 仅用于在 fast-forward 不成立时给出"是哪些文件冲突"的有意义错误
   */
  private async detectMergeConflicts(bareRepo: string, targetRef: string, sourceBranch: string): Promise<string[]> {
    try {
      const { stdout: baseSha } = await execAsync(
        `git -C "${bareRepo}" merge-base "${targetRef}" "${sourceBranch}"`,
      )
      const base = baseSha.trim()
      if (!base) return []

      // git merge-tree 三参数模式:第一个 stdout 行是合并 tree,之后跟冲突文件信息
      const { stdout } = await execAsync(
        `git -C "${bareRepo}" merge-tree --write-tree --merge-base="${base}" "${targetRef}" "${sourceBranch}"`,
      ).catch((err: any) => ({ stdout: String(err?.stdout ?? '') }))

      // 第一行通常是合并 tree id;后续以 \0 或 \n 分隔的冲突描述
      const lines = stdout.split(/\r?\n/).filter(Boolean)
      const conflicts: string[] = []
      // 跳过第一行(tree id),从第 2 行开始解析
      for (const line of lines.slice(1)) {
        // 行格式:<mode> <oid> <stage>\t<path>  或纯 <path>
        const match = line.match(/\t(.+)$/)
        if (match) conflicts.push(match[1])
        else if (line.trim()) conflicts.push(line.trim())
      }
      // 去重
      return Array.from(new Set(conflicts))
    } catch {
      return []
    }
  }

  /**
   * 检查路径是否为合法的 bare git 仓库。
   * 使用 git rev-parse --is-bare-repository，返回 "true" 则有效。
   * 目录不存在或不是 git 仓库时返回 false（不抛异常）。
   */
  private async isValidBareRepo(repoPath: string): Promise<boolean> {
    if (!existsSync(repoPath)) return false
    try {
      const result = await this.execGit(`git -C "${repoPath}" rev-parse --is-bare-repository`)
      return result.trim() === 'true'
    } catch {
      return false
    }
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
    projectId?: string | null
    projectPath: string
    sourceBranch: string
    targetRef: string
    taskId?: string | null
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
      projectId: pr.projectId ?? undefined,
      projectPath: pr.projectPath,
      sourceBranch: pr.sourceBranch,
      targetRef: pr.targetRef,
      taskId: pr.taskId ?? undefined,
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

  /** 根据文档内容类型返回文件扩展名 */
  private docExtension(contentType: string): string {
    return contentType === 'markdown' ? '.md' : '.txt'
  }

  /**
   * 获取公司工作空间根目录。
   * 优先使用 DB 中配置的值，否则用默认路径。
   */
  private async getCompanyWorkspaceRoot(companyId: string): Promise<string | null> {
    try {
      const company = await this.store.findCompany(companyId)
      if (!company) return null
      // sharedWorkspacePath 存储的是根目录（见 company.mapper.ts 注释）
      return company.sharedWorkspacePath ?? null
    } catch {
      return null
    }
  }

  /**
   * 安全写入文件：自动创建父目录，写入失败只记录日志不抛出。
   */
  private async writeFileSafe(filePath: string, content: string): Promise<void> {
    try {
      const dir = filePath.includes('/') ? filePath.substring(0, filePath.lastIndexOf('/')) :
                  filePath.includes('\\') ? filePath.substring(0, filePath.lastIndexOf('\\')) : '.'
      await mkdir(dir, { recursive: true })
      await writeFile(filePath, content, 'utf-8')
      this.logger.log(`[Workspace] wrote file: ${filePath}`)
    } catch (err: any) {
      this.logger.warn(`[Workspace] failed to write ${filePath}: ${err.message}`)
    }
  }

  /**
   * 安全删除文件：文件不存在时静默跳过。
   */
  private async deleteFileSafe(filePath: string): Promise<void> {
    try {
      await unlink(filePath)
      this.logger.log(`[Workspace] deleted file: ${filePath}`)
    } catch (err: any) {
      if (err.code !== 'ENOENT') this.logger.warn(`[Workspace] failed to delete ${filePath}: ${err.message}`)
    }
  }

  /**
   * 获取共享文档的磁盘路径：
   * {workspaceRoot}/share/{projectName}/{docTitle}.{ext}
   */
  private async getSharedDocPath(companyId: string, projectId: string, docTitle: string, contentType: string): Promise<string | null> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) return null
    const project = await this.store.findProject(projectId)
    if (!project) return null
    const sharedDir = deriveSharedPath(root)
    const projectDir = joinPath(sharedDir, this.sanitizeName(project.name))
    return joinPath(projectDir, this.sanitizeName(docTitle) + this.docExtension(contentType))
  }

  /**
   * 获取员工个人文档的磁盘路径：
   * {workspaceRoot}/worker/{personId}/{projectName}/{docTitle}.{ext}
   */
  private async getMemberDocPath(companyId: string, personId: string, projectName: string, docTitle: string, contentType: string): Promise<string | null> {
    if (!personId || !projectName || !docTitle) return null
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) return null
    const memberDir = deriveMemberPath(root, personId)
    const projectDir = joinPath(memberDir, this.sanitizeName(projectName))
    return joinPath(projectDir, this.sanitizeName(docTitle) + this.docExtension(contentType))
  }

  /**
   * 初始化公司工作空间目录结构（创建 share 和 worker 目录）。
   */
  async initWorkspaceDirectories(companyId: string): Promise<{ created: string[] }> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) return { created: [] }
    const created: string[] = []
    for (const dir of [root, deriveSharedPath(root), joinPath(root, 'worker')]) {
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
