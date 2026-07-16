import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { mkdir, writeFile, unlink, readFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve as pathResolve, sep, relative } from 'node:path'

const execAsync = promisify(exec)
import { IStore } from '../storage/store.interface'
import { SkillRegistryService } from '../skill/skill-registry.service'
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
  CreateProjectDto,
  UpdateProjectDto,
} from './dto/project.dto'

@Injectable()
export class CompanyService {
  private readonly logger = new Logger(CompanyService.name)
  private static readonly WORKSPACE_REVIEW_POLICY_KEY = '__workspace_review_policy__'
  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly skillRegistry: SkillRegistryService,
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

  // ─── M2 Dashboard 聚合 ─────────────────────────────────────────────────────
  // 一次返回 CEO 看板需要的全部数据,前端 30s 轮询。

  async getDashboard(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)

    const personIds = company.members.map((m) => m.personId)

    const [projects, pushRequests, activeTodos, behaviorLogs] = await Promise.all([
      this.store.findProjects(companyId, 'active'),
      this.store.listWorkspacePushRequests(companyId, 'open'),
      this.store.findTodosByPersonIds(personIds, { excludeTerminal: true }),
      // M2.5: AI 活动流（看板侧栏用）
      this.store.findBehaviorLogsByPersonIds(personIds, 30).catch(() => []),
    ])

    // 委派树补全: active 父任务可能等着 deferred/cancelled 子任务. 把这些子
    // 任务补回 list 让委派树连续可见 — 否则 PM 显示"等子任务"但子任务不见踪影.
    const activeIds = new Set(activeTodos.map(t => t.id))
    const referencedIds = new Set<string>()
    for (const t of activeTodos) {
      if (t.parentTodoId && !activeIds.has(t.parentTodoId)) referencedIds.add(t.parentTodoId)
      const waiting = this.parseJsonArray(t.waitingForTodoIds)
      for (const id of waiting) {
        if (!activeIds.has(id)) referencedIds.add(id)
      }
    }
    let extraTodos: any[] = []
    if (referencedIds.size > 0) {
      const fetched = await Promise.all(
        Array.from(referencedIds).map(id => this.store.findTodoById(id).catch(() => null)),
      )
      // 仅保留属于本公司成员的, 其他公司的子任务不暴露
      const personIdSet = new Set(personIds)
      extraTodos = fetched.filter((t): t is any => !!t && personIdSet.has(t.personId))
    }
    const todos = [...activeTodos, ...extraTodos]

    const members = company.members.map((m) => ({
      personId: m.personId,
      name: m.person?.name ?? m.personId,
      role: m.role,
      title: m.title ?? null,
      // 活动状态(由 worker-engine PersonStateService 维护)
      activityStatus: (m.person as any)?.activityStatus ?? 'offline',
      currentActivity: (m.person as any)?.currentActivity ?? null,
      isOnline: (m.person as any)?.isOnline ?? false,
      lastSeenAt: (m.person as any)?.lastSeenAt ?? null,
      cognitiveType: (m.person as any)?.cognitiveType ?? 'AI',
    }))

    return {
      companyId,
      companyName: company.name,
      generatedAt: new Date(),
      members,
      projects: projects.map((p) => this.toProjectDto(p, 0)),
      pushRequests: await Promise.all(pushRequests.map((pr) => this.toWorkspacePushRequestDto(pr))),
      todos: todos.map((t) => ({
        id: t.id,
        personId: t.personId,
        title: t.title,
        description: t.description,
        priority: t.priority,
        status: t.status,
        sourceType: t.sourceType,
        sourcePersonId: t.sourcePersonId,
        chatId: t.chatId,
        sessionId: t.sessionId,
        projectId: t.projectId,
        // M1 委派树字段
        parentTodoId: t.parentTodoId,
        delegatedByPersonId: t.delegatedByPersonId,
        waitingForTodoIds: this.parseJsonArray(t.waitingForTodoIds),
        blockedReason: t.blockedReason,
        blockedDetail: t.blockedDetail,
        createdAt: t.createdAt,
        startedAt: t.startedAt,
        completedAt: t.completedAt,
      })),
      // M2.5: AI 活动流（最近 30 条 BehaviorLog）
      behaviorLogs: behaviorLogs.map((l: any) => ({
        id: l.id,
        personId: l.personId,
        behaviorType: l.behaviorType,
        triggeredBy: l.triggeredBy,
        result: l.result,
        executedAt: l.executedAt instanceof Date ? l.executedAt.toISOString() : l.executedAt,
      })),
    }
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

    // 公司归属规则:
    //   - AI Person: 只能从属一个公司 (公司是它的"雇主", 它的工作上下文绑定该公司)
    //   - HUMAN Person: 可在多家公司任职 (人本身可以兼职 / 一人多东家)
    //   - ROBOT (已下架): 视为旧 AI, 也按单公司处理
    const person = await this.store.findPerson(dto.personId)
    const isAi = !person || (person as any).cognitiveType !== 'HUMAN'
    if (isAi) {
      const personCompanies = await this.store.findPersonCompanies(dto.personId)
      const existingMembership = personCompanies.find(m => m.companyId !== companyId)
      if (existingMembership) {
        const existingCompany = await this.store.findCompany(existingMembership.companyId)
        const companyName = existingCompany?.name ?? existingMembership.companyId
        throw new ConflictException(
          `AI Person ${dto.personId} 已属于公司 "${companyName}". AI Person 只能从属一个公司; ` +
          `若要换公司, 先从原公司移除.`,
        )
      }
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
      codeRepoId: dto.codeRepoId ?? null,
      projectPath: dto.projectPath,
      sourceBranch: dto.sourceBranch,
      targetRef: dto.targetRef ?? 'main',
      taskId: dto.taskId ?? null,
      summary: dto.summary,
    })

    // M3.1: 按 review policy 给 AI 审核员自动派一条 PR_REVIEW Todo。
    //   PR 作者本人即使在 reviewer 名单里也跳过(避免自审)。
    //   人类 reviewer 不派 todo——他们走 Web UI 手动审阅。
    //   失败静默,主流程已经成功创建 PR,不能因为派任务失败回滚 PR。
    void this.fanoutPrReviewTodos(companyId, pr.id, dto.personId, dto.summary)
      .catch(err => this.logger.warn(`[M3.1] fanoutPrReviewTodos failed pr=${pr.id}: ${err?.message ?? err}`))

    return this.toWorkspacePushRequestDto(pr)
  }

  /**
   * M3.1: AI Reviewer 触发器
   *
   * 读取公司 review policy → 找出 cognitiveType=AI 的 reviewer Person(排除作者) →
   * 给每位 AI reviewer 创建一条 PR_REVIEW Todo,sourceId=pushRequestId,projectId
   * 继承自 PR(便于 Executor 在评审时也能定位项目工作副本拿 diff)。
   *
   * 设计选择:
   *   - sourceType='PR_REVIEW' (新枚举值,见 @claw/shared/person.ts)
   *   - sourcePersonId=PR 作者 (评审完成后通知作者复用现有 notifyCompletion 路径)
   *   - priority=70 (高于一般任务,因为 PR 卡在 review 时其他人在等)
   *   - 不绑定 chatId/sessionId:评审不属于聊天上下文,完成结果走 review API
   */
  private async fanoutPrReviewTodos(
    companyId: string,
    pushRequestId: string,
    prAuthorPersonId: string,
    summary: string,
  ): Promise<void> {
    const policy = await this.getWorkspaceReviewPolicyConfig(companyId).catch(() => null)
    if (!policy) return
    if (!Array.isArray(policy.reviewerPersonIds) || policy.reviewerPersonIds.length === 0) return

    const pr = await this.store.findWorkspacePushRequest(pushRequestId).catch(() => null)
    const projectId = (pr as any)?.projectId ?? null

    const created: string[] = []
    for (const reviewerId of policy.reviewerPersonIds) {
      if (!reviewerId || reviewerId === prAuthorPersonId) continue
      const reviewer = await this.store.findPerson(reviewerId).catch(() => null)
      if (!reviewer) continue
      if ((reviewer as any).cognitiveType !== 'AI') continue   // 人类 reviewer 走 Web UI
      if ((reviewer as any).status !== 'ACTIVE') continue

      try {
        const t = await this.store.createTodo({
          personId: reviewerId,
          title: `Review PR: ${summary.slice(0, 80)}`,
          description: `审核工作空间 PR (pushRequestId=${pushRequestId})。读 diff,按公司 review policy 判定 approved / changes_requested,然后调用 submit_review action 提交评审。`,
          priority: 70,
          status: 'pending',
          sourceType: 'PR_REVIEW',
          sourceId: pushRequestId,
          sourcePersonId: prAuthorPersonId,
          projectId,
          interruptable: true,
          dueAt: null,
        } as any)
        created.push(t.id)
      } catch (err: any) {
        this.logger.warn(`[M3.1] failed to create PR_REVIEW todo for reviewer=${reviewerId}: ${err?.message ?? err}`)
      }
    }
    if (created.length > 0) {
      this.logger.log(`[M3.1] fanned out ${created.length} PR_REVIEW todo(s) for pr=${pushRequestId}`)
    }
  }

  async listWorkspacePushRequests(companyId: string, status?: 'open' | 'approved' | 'merged' | 'rejected') {
    await this.assertExists(companyId)
    const prs = await this.store.listWorkspacePushRequests(companyId, status)
    return Promise.all(prs.map(pr => this.toWorkspacePushRequestDto(pr)))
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
    const personIds = [...new Set(prs.flatMap(pr => [pr.personId, pr.reviewedByPersonId, pr.mergedByPersonId].filter(Boolean) as string[]))]
    const personNameMap = new Map<string, string>()
    await Promise.all(personIds.map(async (id) => {
      const person = await this.store.findPersonBasic(id)
      if (person?.name) personNameMap.set(id, person.name)
    }))
    return await Promise.all(prs.map(async (pr) => ({
      ...(await this.toWorkspacePushRequestDto(pr)),
      companyName: companyNameMap.get(pr.companyId) ?? pr.companyId,
      personName: personNameMap.get(pr.personId),
      reviewedByPersonName: pr.reviewedByPersonId ? personNameMap.get(pr.reviewedByPersonId) : undefined,
      mergedByPersonName: pr.mergedByPersonId ? personNameMap.get(pr.mergedByPersonId) : undefined,
    })))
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

    // M3.1: 按 reviewPolicy.minReviewers 聚合判定 — 不再首条 approved 就直接 approve。
    //   规则:
    //     rejected           → 立即 rejected (terminal)
    //     changes_requested  → 回到 open,等作者继续改 / 重新提交
    //     approved           → 统计 distinct reviewer 的"最新"决定;
    //                          approvedCount >= minReviewers 才升 approved,否则 open
    let nextStatus: 'open' | 'approved' | 'rejected' = 'open'
    if (dto.decision === 'rejected') {
      nextStatus = 'rejected'
    } else if (dto.decision === 'changes_requested') {
      nextStatus = 'open'
    } else if (dto.decision === 'approved') {
      const policy = await this.getWorkspaceReviewPolicyConfig(companyId).catch(() => ({ minReviewers: 1 }))
      const allReviews = await this.store.listWorkspaceReviews(pushRequestId)
      // 每个 reviewer 只保留最新一条决定
      const latestByReviewer = new Map<string, string>()
      for (const r of allReviews) {
        latestByReviewer.set(r.reviewerPersonId, r.decision)
      }
      const approvedCount = Array.from(latestByReviewer.values()).filter(d => d === 'approved').length
      nextStatus = approvedCount >= Math.max(1, policy.minReviewers) ? 'approved' : 'open'
    }

    const updated = await this.store.updateWorkspacePushRequest(pushRequestId, {
      status: nextStatus,
      reviewComment: dto.comment ?? null,
      reviewedByPersonId: dto.reviewerPersonId,
      reviewedAt: new Date(),
    })
    const reviews = await this.enrichReviews(await this.store.listWorkspaceReviews(pushRequestId))
    return {
      ...(await this.toWorkspacePushRequestDto(updated)),
      reviews,
    }
  }

  async listWorkspacePushRequestReviews(companyId: string, pushRequestId: string) {
    await this.assertExists(companyId)
    await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)
    return this.enrichReviews(await this.store.listWorkspaceReviews(pushRequestId))
  }

  // ─── Project (Phase P1) ────────────────────────────────────────────────────

  async createProject(companyId: string, dto: CreateProjectDto) {
    await this.assertExists(companyId)
    await this.assertPersonExists(dto.createdByPersonId)

    // M5.2: AI 自主创建项目需 canCreateProject=true;人类无限制
    const creator = await this.store.findPerson(dto.createdByPersonId)
    if (creator && creator.cognitiveType !== 'HUMAN' && !(creator as any).canCreateProject) {
      throw new ConflictException(
        `Person "${creator.name}" is not authorized to create projects. ` +
        `Ask CEO to enable canCreateProject for this person.`,
      )
    }

    const project = await this.store.createProject({ companyId, name: dto.name, description: dto.description, createdByPersonId: dto.createdByPersonId })
    // R4 codeRepo 单轨: 不再创建老路径 share/{projectName} 的 bare 仓 —
    // 该仓没有任何执行路径会使用 (worker clone / PR / 文件 API 全部走主代码仓),
    // 只会在磁盘上留一个死仓。老路径仅在读取遗留数据时兜底 (deriveBareRepoPath)。

    // 单一事实源修复: 自动为 Project 配套主代码仓 (kind='project')。
    // 此前只自动建 archive 仓, 不建主仓 → 全员任务解析不到 codeRepo,
    // file-write 全部落进私有 _local 沙箱, 队友/用户永远看不到产出。
    // 注意: 必须 await — worker 的任务可能在项目创建后立刻开跑, 主仓必须先就位。
    await this.autoCreateProjectMainRepo(project.id, companyId, project.name, dto.createdByPersonId)
      .catch(err => this.logger.warn(`[Workspace] autoCreateProjectMainRepo failed for project=${project.id}: ${err?.message ?? err}`))

    // M5.3 Phase 2: 自动为 Project 配套一个 archive 类型的 CodeRepo,
    // 用来存非代码归档物 (需求文档 / 合同 / 验收报告等)。
    // 失败静默,主流程已建好 Project,不能因为 archive 仓挂掉就回滚。
    void this.autoCreateProjectArchiveRepo(project.id, companyId, project.name, dto.createdByPersonId)
      .catch(err => this.logger.warn(`[M5.3] autoCreateProjectArchiveRepo failed for project=${project.id}: ${err?.message ?? err}`))

    return this.toProjectDto(project, 0)
  }

  /**
   * 自动为新项目创建主代码仓 (kind='project', role='main')。
   *
   * 命名: `{projectSlug}` — 与项目同名
   * 路径: `{workspaceRoot}/share/repos/{repoName}/`
   * 关联: ProjectRepo role='main'
   *
   * worker-engine loadWorkspaceContext 解析 todo.projectId 时挑 kind='project'
   * 的仓作为工作目录; 没有这一步, 全新项目所有成员的文件产出都无处安放。
   * 幂等: 同名 bare repo 已存在则复用; DB 记录冲突则跳过。
   */
  private async autoCreateProjectMainRepo(
    projectId: string,
    companyId: string,
    projectName: string,
    createdByPersonId: string,
  ): Promise<void> {
    const slug = this.sanitizeName(projectName)
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) {
      this.logger.warn(`[Workspace] no workspace root for company=${companyId}; skip main repo`)
      return
    }
    const reposDir = joinPath(root, 'share', 'repos')
    const bareRepoPath = joinPath(reposDir, slug)

    await mkdir(reposDir, { recursive: true })
    const exists = await this.isValidBareRepo(bareRepoPath)
    if (!exists) {
      await mkdir(bareRepoPath, { recursive: true })
      await this.execGit(`git init --bare "${bareRepoPath}"`)
    }
    const repo = await this.store.createCodeRepo({
      companyId, name: slug,
      description: `Auto-created main code repo for project "${projectName}".`,
      kind: 'project', bareRepoPath, defaultBranch: 'main',
      createdByPersonId,
    })
    await this.store.addProjectRepo(projectId, repo.id, 'main')
    this.logger.log(`[Workspace] auto-created main repo "${slug}" for project=${projectId}`)
  }

  /**
   * M5.3 Phase 2: 给新项目自动创建归档仓 (kind='archive')。
   *
   * 命名: `{projectSlug}-archive` (slug = sanitizeName(project.name))
   * 路径: `{workspaceRoot}/share/repos/{repoName}/`
   * 关联: ProjectRepo 自动创建,role='archive'
   *
   * 失败容忍: 重复 name / git init 失败 / 关联失败都 warn 后跳过。
   */
  private async autoCreateProjectArchiveRepo(
    projectId: string,
    companyId: string,
    projectName: string,
    createdByPersonId: string,
  ): Promise<void> {
    const slug = this.sanitizeName(projectName)
    const archiveRepoName = `${slug}-archive`
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) {
      this.logger.warn(`[M5.3] no workspace root for company=${companyId}; skip archive repo`)
      return
    }
    const reposDir = joinPath(root, 'share', 'repos')
    const bareRepoPath = joinPath(reposDir, archiveRepoName)

    try {
      await mkdir(reposDir, { recursive: true })
      const exists = await this.isValidBareRepo(bareRepoPath)
      if (!exists) {
        await mkdir(bareRepoPath, { recursive: true })
        await this.execGit(`git init --bare "${bareRepoPath}"`)
      }
      const repo = await this.store.createCodeRepo({
        companyId, name: archiveRepoName,
        description: `Auto-created archive repo for project "${projectName}". Stores requirement docs, contracts, design files, test reports, etc.`,
        kind: 'archive', bareRepoPath, defaultBranch: 'main',
        createdByPersonId,
      })
      await this.store.addProjectRepo(projectId, repo.id, 'archive')
      this.logger.log(`[M5.3] auto-created archive repo "${archiveRepoName}" for project=${projectId}`)
    } catch (err: any) {
      // 重名 / unique 冲突也走这里,不影响主流程
      this.logger.warn(`[M5.3] failed to auto-create archive repo "${archiveRepoName}": ${err?.message ?? err}`)
    }
  }

  // ─── M5.3: CodeRepo CRUD ────────────────────────────────────────────────

  async createCodeRepo(companyId: string, dto: import('./dto/code-repo.dto').CreateCodeRepoDto) {
    await this.assertExists(companyId)
    await this.assertPersonExists(dto.createdByPersonId)

    // M5.2 与 createProject 一致: AI 创建仓也需 canCreateProject 权限 (复用同一权限位,因为仓和项目是同维度的创建动作)
    const creator = await this.store.findPerson(dto.createdByPersonId)
    if (creator && creator.cognitiveType !== 'HUMAN' && !(creator as any).canCreateProject) {
      throw new ConflictException(
        `Person "${creator.name}" is not authorized to create code repos. ` +
        `Ask CEO to enable canCreateProject for this person.`,
      )
    }

    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) {
      throw new ConflictException(`Company ${companyId} has no workspace root configured; cannot create code repo`)
    }
    const reposDir = joinPath(root, 'share', 'repos')
    const safeName = this.sanitizeName(dto.name)
    if (safeName !== dto.name) {
      throw new ConflictException(`Repo name "${dto.name}" contains illegal chars after sanitize: ${safeName}`)
    }
    const bareRepoPath = joinPath(reposDir, safeName)

    // 物理初始化 bare repo
    await mkdir(reposDir, { recursive: true })
    const source = dto.source ?? { type: 'empty' as const }

    try {
      const alreadyValid = await this.isValidBareRepo(bareRepoPath)
      if (alreadyValid) {
        // 目录已存在且是合法 bare → 仅幂等创建 DB 记录 (例如:迁移老数据后再调 createCodeRepo 不冲突)
        this.logger.log(`[CodeRepo] bare repo already exists at ${bareRepoPath}, reuse`)
      } else if (source.type === 'empty') {
        await mkdir(bareRepoPath, { recursive: true })
        await this.execGit(`git init --bare "${bareRepoPath}"`)
        this.logger.log(`[CodeRepo] git init --bare: ${bareRepoPath}`)
      } else if (source.type === 'git-url') {
        const url = (source as any).url as string
        if (!url || typeof url !== 'string') {
          throw new ConflictException(`source.url is required for source.type='git-url'`)
        }
        // git clone --mirror 把远程仓 mirror 到 bare 形态;支持 https+token / ssh
        // 注意: URL 已含凭据时不要落日志
        const safeLogUrl = url.replace(/(:\/\/)[^@]+@/, '$1<redacted>@')
        this.logger.log(`[CodeRepo] git clone --mirror ${safeLogUrl} → ${bareRepoPath}`)
        await this.execGit(`git clone --mirror "${url}" "${bareRepoPath}"`)
      } else {
        throw new ConflictException(`Unsupported source.type: ${(source as any)?.type}`)
      }
    } catch (err: any) {
      // 物理初始化失败 → 清理可能残留的空目录,抛出原因
      this.logger.warn(`[CodeRepo] init failed for ${bareRepoPath}: ${err?.message}`)
      throw new ConflictException(`Failed to initialize repo: ${err?.message}`)
    }

    const repo = await this.store.createCodeRepo({
      companyId,
      name: dto.name,
      description: dto.description,
      kind: dto.kind ?? 'project',
      bareRepoPath,
      defaultBranch: dto.defaultBranch ?? 'main',
      createdByPersonId: dto.createdByPersonId,
    })
    return this.toCodeRepoDto(repo)
  }

  async listCodeRepos(companyId: string, filter?: { kind?: string; status?: string }) {
    await this.assertExists(companyId)
    const rows = await this.store.findCodeReposByCompany(companyId, filter)
    return rows.map(r => this.toCodeRepoDto(r))
  }

  async getCodeRepo(companyId: string, repoId: string) {
    await this.assertExists(companyId)
    const repo = await this.assertCodeRepoBelongsToCompany(companyId, repoId)
    return this.toCodeRepoDto(repo)
  }

  async updateCodeRepo(companyId: string, repoId: string, dto: import('./dto/code-repo.dto').UpdateCodeRepoDto) {
    await this.assertExists(companyId)
    await this.assertCodeRepoBelongsToCompany(companyId, repoId)
    const updated = await this.store.updateCodeRepo(repoId, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.kind !== undefined && { kind: dto.kind }),
      ...(dto.defaultBranch !== undefined && { defaultBranch: dto.defaultBranch }),
      ...(dto.status !== undefined && { status: dto.status }),
    })
    return this.toCodeRepoDto(updated)
  }

  async deleteCodeRepo(companyId: string, repoId: string) {
    await this.assertExists(companyId)
    await this.assertCodeRepoBelongsToCompany(companyId, repoId)
    // 删除前确保不再有 active 的 ProjectRepo 关联
    const links = await this.store.findProjectsByCodeRepo(repoId)
    if (links.length > 0) {
      throw new ConflictException(
        `CodeRepo ${repoId} is still linked to ${links.length} project(s). Unlink first.`,
      )
    }
    await this.store.deleteCodeRepo(repoId)
  }

  // ─── M5.3: ProjectRepo (Project ↔ CodeRepo M:N 关联) ────────────────────

  async addProjectRepo(companyId: string, projectId: string, dto: import('./dto/code-repo.dto').AddProjectRepoDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const repo = await this.assertCodeRepoBelongsToCompany(companyId, dto.codeRepoId)
    if (repo.kind === 'archive') {
      throw new ConflictException(
        `Archive repos are project-private and managed by the system; cannot manually attach`,
      )
    }
    const link = await this.store.addProjectRepo(projectId, dto.codeRepoId, dto.role ?? null)
    return {
      projectId: link.projectId,
      codeRepoId: link.codeRepoId,
      role: link.role,
      addedAt: link.addedAt instanceof Date ? link.addedAt.toISOString() : link.addedAt,
    }
  }

  async removeProjectRepo(companyId: string, projectId: string, codeRepoId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const repo = await this.assertCodeRepoBelongsToCompany(companyId, codeRepoId)
    if (repo.kind === 'archive') {
      throw new ConflictException(`Archive repos cannot be unlinked from their owning project`)
    }
    await this.store.removeProjectRepo(projectId, codeRepoId)
  }

  async listProjectRepos(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const links = await this.store.findProjectRepos(projectId)
    // 联表 CodeRepo 信息,UI 显示用
    const out: any[] = []
    for (const l of links) {
      const repo = await this.store.findCodeRepo(l.codeRepoId).catch(() => null)
      if (!repo) continue
      out.push({
        projectId: l.projectId,
        codeRepoId: l.codeRepoId,
        role: l.role,
        addedAt: l.addedAt instanceof Date ? l.addedAt.toISOString() : l.addedAt,
        repo: this.toCodeRepoDto(repo),
      })
    }
    return out
  }

  // ─── M5.3 helpers ───────────────────────────────────────────────────────

  private async assertCodeRepoBelongsToCompany(companyId: string, codeRepoId: string) {
    const repo = await this.store.findCodeRepo(codeRepoId)
    if (!repo) throw new NotFoundException(`CodeRepo ${codeRepoId} not found`)
    if (repo.companyId !== companyId) {
      throw new ConflictException(`CodeRepo ${codeRepoId} does not belong to company ${companyId}`)
    }
    return repo
  }

  private toCodeRepoDto(r: any) {
    return {
      id: r.id,
      companyId: r.companyId,
      name: r.name,
      description: r.description,
      kind: r.kind,
      bareRepoPath: r.bareRepoPath,
      defaultBranch: r.defaultBranch,
      status: r.status,
      createdByPersonId: r.createdByPersonId,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
    }
  }

  async listProjects(companyId: string, status?: string) {
    await this.assertExists(companyId)
    const projects = await this.store.findProjects(companyId, status)
    // M0.5: documentCount 不再立即统计(原 ProjectDocument 表已废止);
    //       UI 需要时通过 listProjectFiles API 获取实际文件清单
    return projects.map((p) => this.toProjectDto(p, 0))
  }

  async getProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    const project = await this.assertProjectBelongsToCompany(companyId, projectId)
    return this.toProjectDto(project, 0)
  }

  /**
   * M4.3: 项目归档详情聚合 — 给历史项目查看页一次取齐:
   *   - 项目元信息
   *   - 该项目下所有 chat (id/name/type/lastUpdated/messageCount)
   *   - 该项目下所有 PR (含 merged 历史)
   *   - merged PR 对应的 delivery manifest 文件路径
   * 不强制 status=archived,active 项目也能用此聚合,只是命名上偏向归档场景。
   */
  async getProjectArchiveDetail(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    const project = await this.assertProjectBelongsToCompany(companyId, projectId)

    const [chats, allPrs] = await Promise.all([
      this.store.findChatsByProjectId(projectId).catch(() => [] as any[]),
      this.store.listAllWorkspacePushRequests({ companyId, projectId }).catch(() => [] as any[]),
    ])

    // 给每个 chat 附带消息数 + 上次活跃时间(已在 updatedAt)
    const chatsEnriched = await Promise.all(
      chats.map(async (c: any) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        updatedAt: c.updatedAt,
        messageCount: await this.store.countChatMessages(c.id).catch(() => 0),
      })),
    )

    const pushRequests = await Promise.all(allPrs.map((pr: any) => this.toWorkspacePushRequestDto(pr)))

    // delivery manifest 路径推导 (M3.4 写到 {root}/deliveries/{companyId}/pr-{id}.json)
    const root = await this.getCompanyWorkspaceRoot(companyId)
    const deliveryManifests: Array<{ pushRequestId: string; path: string; exists: boolean }> = []
    for (const pr of pushRequests) {
      if (pr.status !== 'merged') continue
      if (!root) continue
      const path = joinPath(root, 'deliveries', companyId, `pr-${pr.id}.json`)
      deliveryManifests.push({ pushRequestId: pr.id, path, exists: existsSync(path) })
    }

    return {
      project: this.toProjectDto(project, 0),
      chats: chatsEnriched,
      pushRequests,
      deliveryManifests,
    }
  }

  /**
   * M4.4: 项目档案关键字搜索 (粗粒度 LIKE)。
   *
   * 范围: 公司下的 project 名/描述、project 下的 chat 名 / 最近消息文本片段。
   * 不返回完整文本,只返高亮片段 + 类型 + 跳转目标 ID。
   *
   * 不接入: ReflectionRecord / EpisodicMemory (跨服务,留给 M5)。
   */
  async searchArchive(companyId: string, q: string, limit = 30) {
    await this.assertExists(companyId)
    const keyword = (q ?? '').trim()
    if (!keyword) return { matches: [] }
    const lc = keyword.toLowerCase()

    const matches: Array<{ kind: 'project' | 'chat' | 'message'; id: string; projectId?: string; chatId?: string; title: string; snippet: string }> = []

    // ── 项目 (name + description) ────────────────────────────────────────
    const projects = await this.store.findProjects(companyId).catch(() => [] as any[])
    for (const p of projects) {
      const hayName = (p.name ?? '').toLowerCase()
      const hayDesc = (p.description ?? '').toLowerCase()
      if (hayName.includes(lc) || hayDesc.includes(lc)) {
        matches.push({
          kind: 'project',
          id: p.id,
          projectId: p.id,
          title: p.name,
          snippet: this.snippet(p.description ?? p.name, lc),
        })
      }
      if (matches.length >= limit) break
    }

    // ── 项目下的 chat (chat name + 最近 100 条消息) ────────────────────────
    if (matches.length < limit) {
      for (const p of projects) {
        const chats = await this.store.findChatsByProjectId(p.id).catch(() => [] as any[])
        for (const c of chats) {
          if ((c.name ?? '').toLowerCase().includes(lc)) {
            matches.push({
              kind: 'chat', id: c.id, projectId: p.id, chatId: c.id,
              title: c.name ?? `(${c.type})`,
              snippet: `Chat in project ${p.name}`,
            })
          }
          if (matches.length >= limit) break
          // 消息片段
          const msgs = await this.store.findChatMessages(c.id, { limit: 100 }).catch(() => [])
          for (const m of msgs) {
            if ((m.content ?? '').toLowerCase().includes(lc)) {
              matches.push({
                kind: 'message', id: m.id, projectId: p.id, chatId: c.id,
                title: `Message in ${c.name ?? c.type}`,
                snippet: this.snippet(m.content, lc),
              })
              if (matches.length >= limit) break
            }
          }
          if (matches.length >= limit) break
        }
        if (matches.length >= limit) break
      }
    }

    return { matches: matches.slice(0, limit), keyword, totalSearched: projects.length }
  }

  /** 在文本中提取关键字附近的 80 字符片段 */
  private snippet(text: string | null | undefined, lcKeyword: string): string {
    if (!text) return ''
    const idx = text.toLowerCase().indexOf(lcKeyword)
    if (idx < 0) return text.slice(0, 80)
    const start = Math.max(0, idx - 30)
    const end = Math.min(text.length, idx + lcKeyword.length + 30)
    return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
  }

  async updateProject(companyId: string, projectId: string, dto: UpdateProjectDto) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    const before = await this.store.findProject(projectId).catch(() => null)
    let updated = await this.store.updateProject(projectId, { name: dto.name, description: dto.description, status: dto.status })

    // M5.3 Phase 5: 项目首次归档 → 自动打 git tag + 写 cross-repo manifest
    //   - 给每个关联 CodeRepo 在其 defaultBranch HEAD 打标签 'project/<slug>/<YYYY-MM-DD>'
    //   - 生成 project-level manifest 列出所有 repo 的 taggedSha / 需求清单 / merged PR 清单
    //   - 把 archiveTagName 回写到 Project.archiveTagName
    //   失败容忍: tag 失败仅记 warn (例如重复打标签), manifest 失败仅记 warn, 归档主路径不回滚.
    let archiveTagName: string | null = null
    if (dto.status === 'archived' && before?.status !== 'archived') {
      try {
        const { tagName, manifestPath } = await this.archiveProjectAssets(companyId, updated)
        archiveTagName = tagName
        if (tagName) {
          updated = await this.store.updateProject(projectId, { archiveTagName: tagName } as any).catch(() => updated)
        }
        this.logger.log(`[M5.3 Phase 5] project ${projectId} archived: tag=${tagName} manifest=${manifestPath}`)
      } catch (err: any) {
        this.logger.warn(`[M5.3 Phase 5] archiveProjectAssets failed pid=${projectId}: ${err?.message ?? err}`)
      }
    }

    // M3.3: 项目首次归档时触发跨需求反思. 失败静默, 不回滚业务变更.
    if (dto.status === 'archived' && before?.status !== 'archived') {
      void this.triggerProjectArchiveReflection(companyId, projectId)
        .catch(err => this.logger.warn(`[M3.3] project archive reflect failed pid=${projectId}: ${err?.message ?? err}`))
    }

    const dto2: any = this.toProjectDto(updated, 0)
    if (archiveTagName) dto2.archiveTagName = archiveTagName
    return dto2
  }

  /**
   * M5.3 Phase 5: 项目归档 — 给所有关联 CodeRepo 打 tag, 写跨仓 manifest.
   *
   * Tag 格式: 'project/<sanitizedSlug>/<YYYY-MM-DD>' (UTC). 同一天多次归档同名会失败,
   * 这里 try-catch 跳过, 第一次成功的 tag 为准.
   *
   * Manifest 路径: {workspaceRoot}/deliveries/{companyId}/project-{projectId}-archive.json
   * 内容: project 元信息 + 各 codeRepo 的 (bareRepoPath / taggedSha / branch) +
   *       requirement 摘要 + merged PR 摘要 + 生成时间.
   *
   * 返回: { tagName, manifestPath } — 任一可能为 null (失败 / 无 workspaceRoot).
   */
  private async archiveProjectAssets(
    companyId: string,
    project: import('../storage/types').DbProject,
  ): Promise<{ tagName: string | null; manifestPath: string | null }> {
    const root = await this.getCompanyWorkspaceRoot(companyId).catch(() => null)
    if (!root) return { tagName: null, manifestPath: null }

    const slug = this.toSlug(project.name)
    const day = new Date().toISOString().slice(0, 10)  // YYYY-MM-DD UTC
    const tagName = `project/${slug}/${day}`

    // 1. 收集本项目所有 ProjectRepo + CodeRepo (含 kind='archive')
    const projectRepos = await this.store.findProjectRepos(project.id).catch(() => [])
    const repoDetails: Array<{
      codeRepoId: string
      codeRepoName: string
      kind: string
      bareRepoPath: string
      defaultBranch: string
      taggedSha: string | null
      tagError?: string
    }> = []
    for (const pr of projectRepos) {
      const repo = await this.store.findCodeRepo(pr.codeRepoId).catch(() => null)
      if (!repo) continue
      // 打 tag (defaultBranch HEAD); 重复 / 失败仅记 warn
      let taggedSha: string | null = null
      let tagError: string | undefined
      try {
        const sha = (await execAsync(`git -C "${repo.bareRepoPath}" rev-parse "${repo.defaultBranch}"`)).stdout.trim()
        taggedSha = sha || null
        if (taggedSha) {
          await execAsync(`git -C "${repo.bareRepoPath}" tag "${tagName}" "${taggedSha}"`)
            .catch(err => { tagError = err?.message?.slice(0, 160) })
        }
      } catch (err: any) {
        tagError = err?.message?.slice(0, 160)
      }
      repoDetails.push({
        codeRepoId: repo.id,
        codeRepoName: repo.name,
        kind: repo.kind,
        bareRepoPath: repo.bareRepoPath,
        defaultBranch: repo.defaultBranch,
        taggedSha,
        ...(tagError ? { tagError } : {}),
      })
    }

    // 2. 收集需求摘要
    const requirements = await (this.store as any).findRequirements?.({
      companyId, projectId: project.id,
    }).catch(() => []) ?? []
    const requirementSummary = requirements.map((r: any) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      assigneePersonId: r.assigneePersonId ?? null,
      codeRepoId: r.codeRepoId ?? null,
      completedAt: r.completedAt instanceof Date ? r.completedAt.toISOString() : r.completedAt ?? null,
    }))

    // 3. 收集 merged PR 摘要 (项目级, 不限单仓; listWorkspacePushRequests 按 companyId 过 status)
    //    这里取 merged + 关联到此 project 的 PR.
    const mergedPRs = await this.store.listAllWorkspacePushRequests({
      companyId, status: 'merged', projectId: project.id,
    }).catch(() => [])
    const prSummary = mergedPRs.map((pr: any) => ({
      id: pr.id,
      summary: pr.summary,
      sourceBranch: pr.sourceBranch,
      targetRef: pr.targetRef,
      mergedAt: pr.mergedAt instanceof Date ? pr.mergedAt.toISOString() : pr.mergedAt ?? null,
      mergedByPersonId: pr.mergedByPersonId ?? null,
      personId: pr.personId,
    }))

    // 4. 写 manifest
    const manifest = {
      kind: 'project-archive',
      projectId: project.id,
      projectName: project.name,
      companyId,
      archiveTagName: tagName,
      archivedAt: new Date().toISOString(),
      pmPersonId: (project as any).pmPersonId ?? null,
      repos: repoDetails,
      requirements: requirementSummary,
      mergedPushRequests: prSummary,
      counts: {
        repos: repoDetails.length,
        requirements: requirementSummary.length,
        mergedPRs: prSummary.length,
      },
    }
    let manifestPath: string | null = null
    try {
      const outDir = joinPath(root, 'deliveries', companyId)
      await mkdir(outDir, { recursive: true })
      manifestPath = joinPath(outDir, `project-${project.id}-archive.json`)
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8')
    } catch (err: any) {
      this.logger.warn(`[M5.3 Phase 5] write manifest failed: ${err?.message ?? err}`)
      manifestPath = null
    }

    return { tagName: repoDetails.some(r => r.taggedSha) ? tagName : null, manifestPath }
  }

  private toSlug(s: string): string {
    return (s ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/(^-+|-+$)/g, '') || 'project'
  }

  /**
   * M3.3: project archived 后,给该公司里所有 reflectionEnabled 的 AI 成员
   *       发一条 'project' 级反思请求 (POST 到 person-service)。
   *
   * person-service 那边的 reflectionService 会收 sourceType='project',
   * 自动汇总 project 下所有 chat 的对话作为材料,写 ReflectionRecord +
   * EpisodicMemory (若 memoryEnabled)。
   */
  private async triggerProjectArchiveReflection(companyId: string, projectId: string): Promise<void> {
    const personServiceUrl = (process.env.PERSON_SERVICE_URL ?? 'http://localhost:8082').replace(/\/+$/, '')
    const company = await this.store.findCompany(companyId)
    if (!company) return
    const memberIds = (company.members ?? []).map((m: any) => m.personId)
    if (!memberIds.length) return

    for (const personId of memberIds) {
      const person = await this.store.findPerson(personId).catch(() => null)
      if (!person) continue
      if ((person as any).cognitiveType !== 'AI') continue
      if (!(person as any).reflectionEnabled) continue
      try {
        // 复用 person-service 的反思入口;为避免引入跨服务直接调用 reflectionService,
        // 这里通过 HTTP 触发 (内部 API,不需要鉴权)
        await fetch(`${personServiceUrl}/persons/${personId}/reflect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceType: 'project', sourceId: projectId }),
        })
      } catch (err: any) {
        this.logger.warn(`[M3.3] project reflect request failed person=${personId}: ${err?.message ?? err}`)
      }
    }
    this.logger.log(`[M3.3] dispatched project-archive reflection for project=${projectId}, AI members=${memberIds.length}`)
  }

  async deleteProject(companyId: string, projectId: string) {
    await this.assertExists(companyId)
    await this.assertProjectBelongsToCompany(companyId, projectId)
    await this.store.deleteProject(projectId)
  }

  /**
   * M0.5: PR Diff — git 单轨制,直接从 bare repo 获取 git diff
   */
  async getWorkspacePRDiff(companyId: string, pushRequestId: string) {
    await this.assertExists(companyId)
    const pr = await this.assertPushRequestBelongsToCompany(companyId, pushRequestId)
    if (!pr.projectId) {
      return { pushRequestId, projectId: null, projectName: null, mode: 'git', gitDiff: '', commitLog: '', sourceBranch: pr.sourceBranch, targetRef: pr.targetRef, error: 'PR has no projectId; cannot compute diff' }
    }

    const root = await this.getCompanyWorkspaceRoot(companyId)
    const project = await this.store.findProject(pr.projectId)
    if (!root || !project) {
      return { pushRequestId, projectId: pr.projectId, projectName: project?.name ?? pr.projectId, mode: 'git', gitDiff: '', commitLog: '', sourceBranch: pr.sourceBranch, targetRef: pr.targetRef, error: 'Workspace root or project not found' }
    }

    // R4: 按 PR 的 codeRepo 解析真实 bare repo (老路径仅兜底)
    const bareRepo = await this.resolveDeliveryBareRepo(root, pr, project.name)
    // git 的"空 tree" 哈希; 当目标分支还不存在时, 拿它当 base 可以让 diff 显示
    // sourceBranch 的所有文件作为新增, 而不是因 main 不存在直接报 unknown revision.
    const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
    try {
      // 先确认 source / target 是否真的存在 (新建项目首次 PR 时, main 还没建过)
      const sourceExists = await execAsync(`git -C "${bareRepo}" rev-parse --verify "${pr.sourceBranch}"`)
        .then(() => true).catch(() => false)
      if (!sourceExists) {
        return {
          pushRequestId,
          projectId: pr.projectId,
          projectName: project.name,
          mode: 'git', gitDiff: '', commitLog: '',
          sourceBranch: pr.sourceBranch, targetRef: pr.targetRef,
          error: `Source branch "${pr.sourceBranch}" not found in bare repo. push 是否成功?`,
        }
      }
      const targetExists = await execAsync(`git -C "${bareRepo}" rev-parse --verify "${pr.targetRef}"`)
        .then(() => true).catch(() => false)

      let baseRef: string
      if (targetExists) {
        const mergeBase = await this.execGit(
          `git -C "${bareRepo}" merge-base "${pr.targetRef}" "${pr.sourceBranch}"`,
        ).catch(() => null)
        baseRef = mergeBase?.trim() || pr.targetRef
      } else {
        // target (通常是 main) 还没人 push 过 → 把整个 source 视为新增
        baseRef = EMPTY_TREE_SHA
        this.logger.log(`[Workspace] target ref "${pr.targetRef}" missing in bare repo; diffing against empty tree`)
      }

      const { stdout: diff } = await execAsync(
        `git -C "${bareRepo}" diff "${baseRef}" "${pr.sourceBranch}"`,
      )
      const { stdout: log } = await execAsync(
        `git -C "${bareRepo}" log --oneline "${baseRef}..${pr.sourceBranch}"`,
      ).catch(() => ({ stdout: '' }))
      return {
        pushRequestId,
        projectId: pr.projectId,
        projectName: project.name,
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
        projectName: project.name,
        mode: 'git',
        gitDiff: '',
        commitLog: '',
        sourceBranch: pr.sourceBranch,
        targetRef: pr.targetRef,
        error: err.message,
      }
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
      // R4: 按 PR 的 codeRepo 解析真实 bare repo (老路径仅兜底)
      const bareRepo = await this.resolveDeliveryBareRepo(root, pr, mergeProject.name)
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

      // F1 需求状态流转: 交付 PR 合并 → 关联需求置为 done。
      // 链路: pr.taskId → todo.requirementId → Requirement。失败静默 (merge 已成功)。
      void this.markRequirementDoneForPr(pr).catch(err =>
        this.logger.warn(`[F1] requirement done-flip failed pr=${pushRequestId}: ${err?.message ?? err}`))

      // M3.4: 交付物清单 — 列出 sourceBranch 相对 targetRef 涉及的所有文件,
      //   每个 path 记录 lastCommitSha / author / time / contentSha256;
      //   写到 {root}/deliveries/{companyId}/pr-{id}.json,失败静默不影响 merge。
      const deliveryManifestPath = await this.generateDeliveryManifest(
        await this.getCompanyWorkspaceRoot(companyId),
        companyId,
        mergeProject.name,
        pr,
      ).catch(err => {
        this.logger.warn(`[M3.4] delivery manifest gen failed pr=${pushRequestId}: ${err?.message ?? err}`)
        return null
      })

      return {
        ...(await this.toWorkspacePushRequestDto(merged)),
        mergedRef: merged.targetRef,
        deliveryManifestPath: deliveryManifestPath ?? undefined,
      }
    }

    // M0.5: 没有 projectId 的 PR 在 git 单轨制下不应该存在;直接拒绝
    throw new ConflictException(`Push request ${pushRequestId} has no projectId; legacy document-based merge is no longer supported`)
  }

  // ─── M0.5: 项目文件 API（取代 ProjectDocument / PersonalDocument 双轨制）─────
  //
  // 模型:
  //   - 所有项目内容存在 git 中(单一事实源)
  //   - 读/写 都走 personId 的工作副本({root}/worker/{personId}/{projectName}/)
  //   - 写后需要通过 workspace-pr 工具提交 + 创建 PR + merge → 才会进入共享空间
  //   - 路径沙箱:相对 path 必须落在 worker 副本范围内,越界一律拒绝

  /** 列出 person 工作副本下某目录的文件清单。path 是相对项目根的相对路径(默认 "")。 */
  async listProjectFiles(companyId: string, projectId: string, personId: string, relPath: string = '') {
    const { workspacePath, target } = await this.resolveProjectFile(companyId, projectId, personId, relPath, { ensureClone: true, allowDir: true })
    if (!existsSync(target)) return { path: relPath, entries: [] }
    const entries = await readdir(target, { withFileTypes: true })
    const filtered = entries.filter(e => e.name !== '.git')  // 不暴露 git 元数据
    const items = await Promise.all(filtered.map(async (e) => {
      const full = pathResolve(target, e.name)
      let size = 0
      let mtime: Date | null = null
      try {
        const st = await stat(full)
        size = e.isFile() ? st.size : 0
        mtime = st.mtime
      } catch { /* ignore stat errors */ }
      return {
        name: e.name,
        type: e.isDirectory() ? 'dir' : 'file',
        path: relPath ? `${relPath}/${e.name}` : e.name,
        size,
        modifiedAt: mtime,
      }
    }))
    return { path: relPath, workspacePath, entries: items.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
      return a.name.localeCompare(b.name)
    }) }
  }

  /** 读取 person 工作副本下某文件内容。 */
  async readProjectFile(companyId: string, projectId: string, personId: string, relPath: string) {
    const { target } = await this.resolveProjectFile(companyId, projectId, personId, relPath, { ensureClone: true, requireFile: true })
    const content = await readFile(target, 'utf8')
    return { path: relPath, content }
  }

  /** 写入 person 工作副本的某文件(目录会自动创建)。 */
  async writeProjectFile(companyId: string, projectId: string, personId: string, relPath: string, content: string) {
    const { target, workspacePath } = await this.resolveProjectFile(companyId, projectId, personId, relPath, { ensureClone: true, mustNotBeDir: true })
    const { dirname } = await import('node:path')
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
    return { path: relPath, workspacePath, bytesWritten: Buffer.byteLength(content, 'utf8') }
  }

  /** 删除 person 工作副本下的文件。 */
  async deleteProjectFile(companyId: string, projectId: string, personId: string, relPath: string) {
    const { target } = await this.resolveProjectFile(companyId, projectId, personId, relPath, { ensureClone: false, requireFile: true })
    await unlink(target)
    return { path: relPath, deleted: true }
  }

  /**
   * M0.5 路径解析 + 沙箱校验。集中处理:
   *   1. 公司 / 项目存在性校验
   *   2. person 是该公司成员
   *   3. 必要时 ensure clone(读/写自动 clone;删可选)
   *   4. 路径必须在 worker 副本目录内 (path.resolve 后做前缀比对)
   *   5. requireFile / mustNotBeDir / allowDir 开关让调用者控制目标类型
   */
  private async resolveProjectFile(
    companyId: string,
    projectId: string,
    personId: string,
    relPath: string,
    opts: { ensureClone?: boolean; requireFile?: boolean; mustNotBeDir?: boolean; allowDir?: boolean } = {},
  ): Promise<{ workspacePath: string; target: string }> {
    await this.assertExists(companyId)
    await this.assertPersonInCompany(companyId, personId)
    await this.assertProjectBelongsToCompany(companyId, projectId)

    const workspacePath = opts.ensureClone
      ? await this.ensurePersonWorkspaceClone(companyId, projectId, personId)
      : await this.derivePersonWorkspacePath(companyId, projectId, personId)

    // 拒绝绝对路径,避免与 _workspaceRoot 拼接出无意义路径
    if (relPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(relPath)) {
      throw new ConflictException(`Path must be relative to project workspace, got: ${relPath}`)
    }

    const allowedRoot = pathResolve(workspacePath)
    const target = relPath ? pathResolve(allowedRoot, relPath) : allowedRoot
    const insideRoot = target === allowedRoot || target.startsWith(allowedRoot + sep)
    if (!insideRoot) {
      throw new ConflictException(`Path outside project workspace: ${relPath} (resolved="${target}")`)
    }

    // 拒绝写入 .git/ 元数据目录
    const rel = relative(allowedRoot, target).replace(/\\/g, '/')
    if (rel === '.git' || rel.startsWith('.git/')) {
      throw new ConflictException(`Path inside .git/ metadata is not allowed: ${relPath}`)
    }

    if (opts.requireFile && existsSync(target)) {
      const st = await stat(target)
      if (!st.isFile()) throw new ConflictException(`Target is not a file: ${relPath}`)
    }
    if (opts.mustNotBeDir && existsSync(target)) {
      const st = await stat(target)
      if (st.isDirectory()) throw new ConflictException(`Target is an existing directory: ${relPath}`)
    }

    return { workspacePath, target }
  }

  /** M0.5: 不做 clone,只派生 person 工作副本预期路径(目录可能尚未存在) */
  private async derivePersonWorkspacePath(companyId: string, projectId: string, personId: string): Promise<string> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) throw new NotFoundException('Company workspace root is not configured')
    const project = await this.store.findProject(projectId)
    if (!project) throw new NotFoundException(`Project ${projectId} not found`)
    // R4: 与 ensurePersonWorkspaceClone 一致 — 有主仓时工作副本目录按主仓名派生
    const mainRepo = await this.resolveProjectMainRepo(projectId)
    const dirName = mainRepo?.name ?? this.sanitizeName(project.name)
    return joinPath(deriveMemberPath(root, personId), dirName)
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
   * M3.4: 生成交付物清单 (delivery manifest)。
   *
   * 内容: 列出 sourceBranch ↔ targetRef 之间变更的所有文件,
   *       为每个文件采集 path / contentSha256 / lastCommitSha / lastAuthor / lastAuthorTime,
   *       便于交付后核对 (谁交付了什么 / 是否被篡改)。
   *
   * 持久化: {workspaceRoot}/deliveries/{companyId}/pr-{prId}.json
   * 失败容忍: 返回 null,merge 主流程不回滚。
   */
  private async generateDeliveryManifest(
    workspaceRoot: string | null,
    companyId: string,
    projectName: string,
    pr: import('../storage/types').DbWorkspacePushRequest,
  ): Promise<string | null> {
    if (!workspaceRoot) return null
    // R4: 按 PR 的 codeRepo 解析真实 bare repo (老路径仅兜底)
    const bareRepo = await this.resolveDeliveryBareRepo(workspaceRoot, pr, projectName)
    if (!existsSync(bareRepo)) return null

    // 1) 取 base SHA (targetRef 在 fast-forward 之前的位置;merge 后 targetRef === sourceBranch,
    //    所以以 targetRef@{1} 作为旧位置;不存在时用 git rev-list --max-parents=0 取根
    let baseSha = ''
    try {
      baseSha = (await execAsync(`git -C "${bareRepo}" rev-parse "${pr.targetRef}@{1}"`)).stdout.trim()
    } catch {
      try {
        const root = (await execAsync(`git -C "${bareRepo}" rev-list --max-parents=0 HEAD`)).stdout.trim().split('\n')[0]
        baseSha = root ?? ''
      } catch { /* leave empty */ }
    }
    const headSha = (await execAsync(`git -C "${bareRepo}" rev-parse "${pr.targetRef}"`).then(r => r.stdout.trim()).catch(() => ''))
    if (!headSha) return null

    // 2) 取变更文件列表
    const range = baseSha ? `${baseSha}..${headSha}` : headSha
    const diffCmd = baseSha
      ? `git -C "${bareRepo}" diff --name-only ${baseSha} ${headSha}`
      : `git -C "${bareRepo}" ls-tree -r --name-only ${headSha}`
    const fileList = (await execAsync(diffCmd).then(r => r.stdout.trim()).catch(() => ''))
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)

    // 3) 为每个 path 采集元数据
    const crypto = await import('node:crypto')
    const files: Array<{ path: string; contentSha256: string; lastCommitSha?: string; lastAuthor?: string; lastAuthorTime?: string }> = []
    for (const path of fileList) {
      try {
        const blob = (await execAsync(`git -C "${bareRepo}" cat-file blob "${headSha}:${path}"`, { maxBuffer: 32 * 1024 * 1024 })).stdout
        const sha256 = crypto.createHash('sha256').update(blob).digest('hex')
        const log = await execAsync(`git -C "${bareRepo}" log -1 --pretty=format:%H%n%an <%ae>%n%aI -- "${path}"`).then(r => r.stdout.trim()).catch(() => '')
        const [lastCommitSha, lastAuthor, lastAuthorTime] = log.split('\n')
        files.push({
          path,
          contentSha256: sha256,
          lastCommitSha: lastCommitSha || undefined,
          lastAuthor: lastAuthor || undefined,
          lastAuthorTime: lastAuthorTime || undefined,
        })
      } catch (err: any) {
        // 二进制太大 / 已删除文件等情况:仍记录 path,sha 标记为 N/A
        files.push({ path, contentSha256: `error:${err?.message?.slice(0, 80) ?? 'unknown'}` })
      }
    }

    const manifest = {
      pushRequestId: pr.id,
      companyId,
      projectId: pr.projectId,
      projectName,
      sourceBranch: pr.sourceBranch,
      targetRef: pr.targetRef,
      baseSha: baseSha || null,
      headSha,
      mergedByPersonId: pr.mergedByPersonId,
      mergedAt: pr.mergedAt instanceof Date ? pr.mergedAt.toISOString() : pr.mergedAt,
      generatedAt: new Date().toISOString(),
      fileCount: files.length,
      files,
    }

    // 4) 写盘
    const outDir = joinPath(workspaceRoot, 'deliveries', companyId)
    await mkdir(outDir, { recursive: true })
    const outPath = joinPath(outDir, `pr-${pr.id}.json`)
    await writeFile(outPath, JSON.stringify(manifest, null, 2), 'utf-8')
    this.logger.log(`[M3.4] delivery manifest written: ${outPath} (${files.length} files)`)
    return outPath
  }

  /**
   * F1 需求状态流转: 交付 PR 合并后, 把 PR 关联任务所属的需求置为 done。
   *
   * 需求生命周期: planning → developing (setup_project 登记时)
   *              → reviewing (根任务完成、交付 PR 创建时, worker-engine 触发)
   *              → done (交付 PR 合并, 本方法)
   * 让"需求列表"成为用户视角的真实验收进度视图。
   */
  private async markRequirementDoneForPr(pr: { taskId?: string | null }): Promise<void> {
    if (!pr.taskId) return
    const todo = await this.store.findTodoById(pr.taskId).catch(() => null)
    const requirementId = (todo as any)?.requirementId as string | null | undefined
    if (!requirementId) return
    const req = await this.store.findRequirement(requirementId).catch(() => null)
    if (!req || req.status === 'done' || req.status === 'cancelled') return
    await this.store.updateRequirement(requirementId, { status: 'done', completedAt: new Date() })
    this.logger.log(`[F1] requirement ${requirementId} → done (delivery PR merged)`)
  }

  /**
   * (遗留) Bare repo 老路径：{workspaceRoot}/share/{projectName}
   *
   * R4 codeRepo 单轨: 新数据一律走 CodeRepo.bareRepoPath (share/repos/{slug})。
   * 此函数仅作为无 codeRepo 的历史项目的最后兜底, 不再有新的创建路径。
   */
  private deriveBareRepoPath(workspaceRoot: string, projectName: string): string {
    return joinPath(deriveSharedPath(workspaceRoot), this.sanitizeName(projectName))
  }

  /**
   * R4: 解析项目的主代码仓 (ProjectRepo role='main' 优先, 其次 repo.kind='project')。
   */
  private async resolveProjectMainRepo(projectId: string): Promise<import('../storage/types').DbCodeRepo | null> {
    const links = await this.store.findProjectRepos(projectId).catch(() => [])
    for (const l of links) {
      if (l.role !== 'main') continue
      const repo = await this.store.findCodeRepo(l.codeRepoId).catch(() => null)
      if (repo) return repo
    }
    for (const l of links) {
      const repo = await this.store.findCodeRepo(l.codeRepoId).catch(() => null)
      if (repo?.kind === 'project') return repo
    }
    return null
  }

  /**
   * R4 codeRepo 单轨 (关键修复): 解析一个 PR 的 bare repo 路径。
   *
   * 此前 PR 的 diff / merge / 交付清单一律按老路径 share/{projectName} 找仓,
   * 而 worker 的分支实际推送在 CodeRepo.bareRepoPath (share/repos/{slug}) —
   * 两边不是同一个仓, 新流程的交付 PR 无法 diff / merge。
   *
   * 解析优先级: pr.codeRepoId → 项目主仓 → 老路径 (遗留数据兜底)。
   */
  private async resolveDeliveryBareRepo(
    root: string,
    pr: { codeRepoId?: string | null; projectId?: string | null },
    projectName: string,
  ): Promise<string> {
    if (pr.codeRepoId) {
      const repo = await this.store.findCodeRepo(pr.codeRepoId).catch(() => null)
      if (repo?.bareRepoPath && await this.isValidBareRepo(repo.bareRepoPath)) return repo.bareRepoPath
    }
    if (pr.projectId) {
      const main = await this.resolveProjectMainRepo(pr.projectId)
      if (main?.bareRepoPath && await this.isValidBareRepo(main.bareRepoPath)) return main.bareRepoPath
    }
    return this.deriveBareRepoPath(root, projectName)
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

    // R4 codeRepo 单轨: 项目维度的 clone / 文件 API 统一指向项目主仓。
    // 此前这里走老路径 share/{projectName} — 与 worker 实际干活的
    // share/repos/{slug} 是两个不同的仓, UI 里看到的"项目文件"因此永远是空的。
    const mainRepo = await this.resolveProjectMainRepo(projectId)
    if (mainRepo) {
      return this.ensurePersonCodeRepoClone(companyId, mainRepo.id, personId)
    }

    // 遗留兜底: 无主仓的历史项目仍走老路径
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
   * M5.3 Phase 4: 按 CodeRepo 维度 clone 工作副本.
   *   bareRepo = CodeRepo.bareRepoPath (绝对路径, 由 createCodeRepo 写入)
   *   cloneTarget = worker/{personId}/{codeRepoName}/
   */
  async ensurePersonCodeRepoClone(companyId: string, codeRepoId: string, personId: string): Promise<string> {
    const root = await this.getCompanyWorkspaceRoot(companyId)
    if (!root) throw new NotFoundException('Company workspace root is not configured')

    const repo = await this.store.findCodeRepo(codeRepoId)
    if (!repo) throw new NotFoundException(`CodeRepo ${codeRepoId} not found`)
    if (repo.companyId !== companyId) {
      throw new NotFoundException(`CodeRepo ${codeRepoId} does not belong to company ${companyId}`)
    }

    const cloneTarget = joinPath(deriveMemberPath(root, personId), repo.name)
    if (existsSync(cloneTarget)) return cloneTarget

    const validBare = await this.isValidBareRepo(repo.bareRepoPath)
    if (!validBare) {
      this.logger.warn(`[Workspace] bare repo missing or invalid for codeRepo ${codeRepoId}, (re)initialising: ${repo.bareRepoPath}`)
      await mkdir(repo.bareRepoPath, { recursive: true })
      await this.execGit(`git init --bare "${repo.bareRepoPath}"`)
    }

    await mkdir(deriveMemberPath(root, personId), { recursive: true })
    await this.execGit(`git clone "${repo.bareRepoPath}" "${cloneTarget}"`)
    this.logger.log(`[Workspace] cloned codeRepo "${repo.name}" → ${cloneTarget}`)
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

  private async toWorkspacePushRequestDto(pr: {
    id: string
    companyId: string
    personId: string
    projectId?: string | null
    codeRepoId?: string | null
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
    const [person, reviewer, merger, task, reviewPolicy] = await Promise.all([
      this.store.findPersonBasic(pr.personId),
      pr.reviewedByPersonId ? this.store.findPersonBasic(pr.reviewedByPersonId) : Promise.resolve(null),
      pr.mergedByPersonId ? this.store.findPersonBasic(pr.mergedByPersonId) : Promise.resolve(null),
      pr.taskId ? this.store.findTodoById(pr.taskId) : Promise.resolve(null),
      // 公司可能已被删除 (PR 是 orphan), getWorkspaceReviewPolicyConfig 内部 assertExists
      // 会抛 NotFoundException → 整个 global list 跟着 500. catch 一下回落默认 policy.
      this.getWorkspaceReviewPolicyConfig(pr.companyId).catch(() => ({
        minReviewers: 1,
        reviewerPersonIds: [] as string[],
        mergerPersonIds: [] as string[],
      })),
    ])
    return {
      id: pr.id,
      companyId: pr.companyId,
      personId: pr.personId,
      projectId: pr.projectId ?? undefined,
      codeRepoId: pr.codeRepoId ?? undefined,
      projectPath: pr.projectPath,
      sourceBranch: pr.sourceBranch,
      targetRef: pr.targetRef,
      taskId: pr.taskId ?? undefined,
      summary: pr.summary,
      status: pr.status,
      reviewComment: pr.reviewComment ?? undefined,
      reviewedByPersonId: pr.reviewedByPersonId ?? undefined,
      mergedByPersonId: pr.mergedByPersonId ?? undefined,
      taskName: task?.title ?? undefined,
      personName: person?.name ?? undefined,
      reviewedByPersonName: reviewer?.name ?? undefined,
      mergedByPersonName: merger?.name ?? undefined,
      reviewPolicy,
      createdAt: pr.createdAt,
      reviewedAt: pr.reviewedAt ?? undefined,
      mergedAt: pr.mergedAt ?? undefined,
    }
  }

  private async enrichReviews(reviews: Array<{ reviewerPersonId: string } & Record<string, any>>) {
    const nameMap = new Map<string, string>()
    const ids = [...new Set(reviews.map(r => r.reviewerPersonId))]
    await Promise.all(ids.map(async (id) => {
      const person = await this.store.findPersonBasic(id)
      if (person?.name) nameMap.set(id, person.name)
    }))
    return reviews.map(r => ({ ...r, reviewerPersonName: nameMap.get(r.reviewerPersonId) }))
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
      // sharedWorkspacePath 存储的是根目录（见 company.mapper.ts 注释）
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
      // M5.3 Phase 5: archived 项目带回 tag 名 (web 用于在档案页给出 git tag 提示)
      ...((project as any).archiveTagName ? { archiveTagName: (project as any).archiveTagName } : {}),
      ...((project as any).pmPersonId ? { pmPersonId: (project as any).pmPersonId } : {}),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    }
  }

  // ─── M2.5: 公司级 Tool 授权 ──────────────────────────────────────────────

  async listCompanyToolAuths(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    const auths = await this.store.findCompanyToolAuths(companyId)
    return auths.map(a => ({
      toolId: a.toolId,
      tool: {
        id: a.tool.id,
        name: a.tool.name,
        handler: a.tool.handler,
        type: a.tool.type,
        description: a.tool.description,
        configSchema: this.parseJsonSafe(a.tool.configSchema ?? '{}'),
      },
      config: this.parseJsonSafe(a.config),
      grantedAt: a.grantedAt instanceof Date ? a.grantedAt.toISOString() : a.grantedAt,
    }))
  }

  async grantCompanyTool(companyId: string, toolId: string, config: Record<string, unknown>) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    await this.store.upsertCompanyToolAuth(companyId, toolId, config ?? {})
    return { ok: true }
  }

  async revokeCompanyTool(companyId: string, toolId: string) {
    await this.store.deleteCompanyToolAuth(companyId, toolId)
  }

  async getWorkspaceReviewPolicyConfig(companyId: string) {
    await this.assertExists(companyId)
    const auths = await this.store.findCompanyToolAuths(companyId)
    const policyAuth = auths.find((a: any) => a.toolId === CompanyService.WORKSPACE_REVIEW_POLICY_KEY)
    const cfg = this.parseJsonSafe((policyAuth as any)?.config ?? '{}')
    return {
      minReviewers: Math.max(1, Number(cfg.minReviewers ?? 1)),
      reviewerPersonIds: Array.isArray(cfg.reviewerPersonIds) ? cfg.reviewerPersonIds.map((x: any) => String(x)) : [],
      mergerPersonIds: Array.isArray(cfg.mergerPersonIds) ? cfg.mergerPersonIds.map((x: any) => String(x)) : [],
    }
  }

  async updateWorkspaceReviewPolicyConfig(companyId: string, config: { minReviewers?: number; reviewerPersonIds?: string[]; mergerPersonIds?: string[] }) {
    await this.assertExists(companyId)
    const normalized = {
      minReviewers: Math.max(1, Number(config.minReviewers ?? 1)),
      reviewerPersonIds: (config.reviewerPersonIds ?? []).map(String),
      mergerPersonIds: (config.mergerPersonIds ?? []).map(String),
    }
    await this.store.upsertCompanyToolAuth(companyId, CompanyService.WORKSPACE_REVIEW_POLICY_KEY, normalized)
    return normalized
  }

  // ─── M2.5: 公司可见的 Skill 索引 ─────────────────────────────────────────

  listCompanySkills(companyId: string) {
    return this.skillRegistry.listForPerson(companyId).map(m => ({
      id: m.id,
      name: m.name,
      version: m.version ?? '1.0.0',
      description: m.description,
      trigger: m.trigger,
      tags: m.tags ?? [],
      source: m.source ?? 'builtin',
    }))
  }

  readCompanySkill(companyId: string, skillId: string) {
    const loaded = this.skillRegistry.load(skillId, companyId)
    if (!loaded) throw new NotFoundException(`Skill ${skillId} not found`)
    return {
      id: loaded.manifest.id,
      name: loaded.manifest.name,
      version: loaded.manifest.version ?? '1.0.0',
      description: loaded.manifest.description,
      trigger: loaded.manifest.trigger,
      tags: loaded.manifest.tags ?? [],
      source: loaded.manifest.source ?? 'builtin',
      content: loaded.content,
    }
  }

  // ─── M2.5: BehaviorLog 公司流 ────────────────────────────────────────────

  async listCompanyBehaviorLogs(companyId: string, limit = 30) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    const memberIds = (company.members ?? []).map((m: any) => m.personId)
    if (!memberIds.length) return []
    const logs = await this.store.findBehaviorLogsByPersonIds(memberIds, limit)
    return logs.map(l => ({
      id: l.id,
      personId: l.personId,
      behaviorType: l.behaviorType,
      triggeredBy: l.triggeredBy,
      result: l.result,
      executedAt: l.executedAt instanceof Date ? l.executedAt.toISOString() : l.executedAt,
    }))
  }

  private parseJsonSafe(s: string | null | undefined): Record<string, unknown> {
    if (!s) return {}
    try { return JSON.parse(s) } catch { return {} }
  }
}
