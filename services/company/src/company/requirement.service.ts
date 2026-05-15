import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import {
  CreateRequirementDto,
  ListRequirementsQueryDto,
  REQUIREMENT_STATUSES,
  RequirementStatus,
  UpdateRequirementDto,
} from './dto/requirement.dto'

const STATUS_SET = new Set<string>(REQUIREMENT_STATUSES as readonly string[])

@Injectable()
export class RequirementService {
  private readonly logger = new Logger(RequirementService.name)

  constructor(@Inject(IStore) private readonly store: IStore) {}

  async create(companyId: string, dto: CreateRequirementDto) {
    await this.assertCompany(companyId)
    await this.assertPerson(dto.createdByPersonId)

    if (dto.projectId) {
      await this.assertProjectInCompany(companyId, dto.projectId)
    }
    if (dto.codeRepoId) {
      await this.assertCodeRepoInCompany(companyId, dto.codeRepoId)
      if (dto.projectId) {
        await this.assertCodeRepoLinkedToProject(dto.projectId, dto.codeRepoId)
      }
    }
    if (dto.assigneePersonId) {
      await this.assertPerson(dto.assigneePersonId)
    }
    if (dto.status && !STATUS_SET.has(dto.status)) {
      throw new ConflictException(`Invalid status: ${dto.status}`)
    }

    const row = await this.store.createRequirement({
      companyId,
      projectId: dto.projectId ?? null,
      codeRepoId: dto.codeRepoId ?? null,
      title: dto.title,
      description: dto.description,
      status: dto.status ?? 'planning',
      assigneePersonId: dto.assigneePersonId,
      createdByPersonId: dto.createdByPersonId,
    })
    this.logger.log(
      `[Requirement] created id=${row.id} title="${row.title}" ` +
      `project=${row.projectId ?? '(standalone)'} repo=${row.codeRepoId ?? '-'}`,
    )
    return this.toDto(row)
  }

  async list(companyId: string, query: ListRequirementsQueryDto) {
    await this.assertCompany(companyId)
    const filter: any = { companyId }
    if (query.status) filter.status = query.status
    if (query.codeRepoId) filter.codeRepoId = query.codeRepoId
    if (query.assigneePersonId) filter.assigneePersonId = query.assigneePersonId
    // projectId 'null' (literal string) → 仅 standalone
    if (query.projectId === 'null' || query.projectId === '') filter.projectId = null
    else if (query.projectId) filter.projectId = query.projectId

    const rows = await this.store.findRequirements(filter)
    return rows.map(r => this.toDto(r))
  }

  async findOne(companyId: string, id: string) {
    const row = await this.assertRequirementInCompany(companyId, id)
    return this.toDto(row)
  }

  async update(companyId: string, id: string, dto: UpdateRequirementDto) {
    const existing = await this.assertRequirementInCompany(companyId, id)
    const patch: any = {}

    if (dto.title !== undefined) patch.title = dto.title
    if (dto.description !== undefined) patch.description = dto.description || null

    if (dto.status !== undefined) {
      if (!STATUS_SET.has(dto.status)) {
        throw new ConflictException(`Invalid status: ${dto.status}`)
      }
      patch.status = dto.status
      // 进入 done 时盖 completedAt; 离开 done 时清空
      if (dto.status === 'done' && existing.status !== 'done') patch.completedAt = new Date()
      else if (dto.status !== 'done' && existing.status === 'done') patch.completedAt = null
    }

    if (dto.assigneePersonId !== undefined) {
      if (dto.assigneePersonId) await this.assertPerson(dto.assigneePersonId)
      patch.assigneePersonId = dto.assigneePersonId || null
    }

    if (dto.projectId !== undefined) {
      if (dto.projectId) await this.assertProjectInCompany(companyId, dto.projectId)
      patch.projectId = dto.projectId || null
    }

    if (dto.codeRepoId !== undefined) {
      if (dto.codeRepoId) {
        await this.assertCodeRepoInCompany(companyId, dto.codeRepoId)
        const effectiveProjectId = dto.projectId !== undefined ? dto.projectId : existing.projectId
        if (effectiveProjectId) {
          await this.assertCodeRepoLinkedToProject(effectiveProjectId, dto.codeRepoId)
        }
      }
      patch.codeRepoId = dto.codeRepoId || null
    }

    if (!Object.keys(patch).length) return this.toDto(existing)

    const updated = await this.store.updateRequirement(id, patch)
    this.logger.log(`[Requirement] updated id=${id} fields=${Object.keys(patch).join(',')}`)
    return this.toDto(updated)
  }

  async remove(companyId: string, id: string) {
    await this.assertRequirementInCompany(companyId, id)
    await this.store.deleteRequirement(id)
    this.logger.log(`[Requirement] deleted id=${id}`)
  }

  /**
   * 派工: 给需求的 assignee 生成一个 todo, 携带 requirementId / codeRepoId / projectId.
   * worker-engine 的 loadWorkspaceContext 会按这些 id 把任务锁到正确的代码仓.
   *
   * 幂等保护: 已有同一 (requirementId, assigneePersonId, status=pending|in_progress)
   *           的 todo 时直接返回该 todo, 不重复派.
   */
  async dispatchTodo(companyId: string, id: string, opts: { dispatchedByPersonId: string }) {
    const req = await this.assertRequirementInCompany(companyId, id)
    if (!req.assigneePersonId) {
      throw new ConflictException(`Requirement ${id} has no assignee; set assigneePersonId first`)
    }
    if (req.status === 'done' || req.status === 'cancelled') {
      throw new ConflictException(`Requirement ${id} is ${req.status}; cannot dispatch new work`)
    }
    await this.assertPerson(opts.dispatchedByPersonId)
    await this.assertPerson(req.assigneePersonId)

    // 幂等: 检查已有 pending/in_progress 同需求 todo
    const existing = await this.store.findTodos(req.assigneePersonId).catch(() => [])
    const dup = existing.find(t =>
      (t as any).requirementId === req.id &&
      (t.status === 'pending' || t.status === 'in_progress' || t.status === 'waiting_for_subtasks'),
    )
    if (dup) {
      this.logger.log(`[Requirement] dispatch: dedup hit todo=${dup.id} for requirement=${req.id}`)
      return { todoId: dup.id, deduplicated: true }
    }

    const todo = await this.store.createTodo({
      personId: req.assigneePersonId,
      title: req.title,
      description: req.description ?? undefined,
      priority: 50,
      status: 'pending',
      sourceType: 'REQUIREMENT',
      sourceId: req.id,
      sourcePersonId: opts.dispatchedByPersonId,
      projectId: req.projectId ?? null,
      requirementId: req.id,
      codeRepoId: req.codeRepoId ?? null,
      interruptable: true,
      dueAt: null,
    })
    this.logger.log(
      `[Requirement] dispatched todo=${todo.id} for requirement=${req.id} ` +
      `assignee=${req.assigneePersonId} project=${req.projectId ?? '(standalone)'} ` +
      `repo=${req.codeRepoId ?? '-'}`,
    )
    return { todoId: todo.id, deduplicated: false }
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  private async assertCompany(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    return company
  }

  private async assertPerson(personId: string) {
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)
    return person
  }

  private async assertProjectInCompany(companyId: string, projectId: string) {
    const project = await this.store.findProject(projectId)
    if (!project) throw new NotFoundException(`Project ${projectId} not found`)
    if (project.companyId !== companyId) {
      throw new ConflictException(`Project ${projectId} does not belong to company ${companyId}`)
    }
    return project
  }

  private async assertCodeRepoInCompany(companyId: string, codeRepoId: string) {
    const repo = await this.store.findCodeRepo(codeRepoId)
    if (!repo) throw new NotFoundException(`CodeRepo ${codeRepoId} not found`)
    if (repo.companyId !== companyId) {
      throw new ConflictException(`CodeRepo ${codeRepoId} does not belong to company ${companyId}`)
    }
    return repo
  }

  private async assertCodeRepoLinkedToProject(projectId: string, codeRepoId: string) {
    const links = await this.store.findProjectRepos(projectId)
    const ok = links.some(l => l.codeRepoId === codeRepoId)
    if (!ok) {
      throw new ConflictException(
        `CodeRepo ${codeRepoId} is not linked to project ${projectId}; ` +
        `attach it under the project first or omit codeRepoId.`,
      )
    }
  }

  private async assertRequirementInCompany(companyId: string, id: string) {
    const row = await this.store.findRequirement(id)
    if (!row) throw new NotFoundException(`Requirement ${id} not found`)
    if (row.companyId !== companyId) {
      throw new ConflictException(`Requirement ${id} does not belong to company ${companyId}`)
    }
    return row
  }

  private toDto(row: any) {
    return {
      id: row.id,
      companyId: row.companyId,
      projectId: row.projectId,
      codeRepoId: row.codeRepoId,
      title: row.title,
      description: row.description,
      status: row.status as RequirementStatus,
      assigneePersonId: row.assigneePersonId,
      createdByPersonId: row.createdByPersonId,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
      completedAt:
        row.completedAt instanceof Date ? row.completedAt.toISOString() : (row.completedAt ?? null),
    }
  }
}
