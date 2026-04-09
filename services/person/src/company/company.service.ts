import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { ChatService } from '../chat/chat.service'
import { mapChat } from '../chat/chat.mapper'
import { toCompanyDto, toCompanyWithMembersDto, toMemberDto } from './company.mapper'
import type { CreateCompanyDto } from './dto/create-company.dto'
import type { AddMemberDto, UpdateCompanyDto, UpdateMemberDto } from './dto/update-company.dto'
import type {
  CreateWorkspaceCommitDto,
  CreateWorkspacePushRequestDto,
  MergeWorkspacePushRequestDto,
  ReviewWorkspacePushRequestDto,
  SyncWorkspaceDto,
} from './dto/workspace.dto'

@Injectable()
export class CompanyService {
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

  async mergeWorkspacePushRequest(companyId: string, pushRequestId: string, dto: MergeWorkspacePushRequestDto) {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, dto.mergedByPersonId)
    const pr = await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)

    if (pr.status !== 'approved') {
      throw new ConflictException(`Push request ${pushRequestId} must be approved before merge`)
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
}
