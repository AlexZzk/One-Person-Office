import { Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import type { UpsertToolInput } from '../storage/types'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { JobProfileService } from '../job-profile/job-profile.service'
import type { CreateToolDTO, UpdateToolDTO, ToolDTO, ToolExecutionDTO, ExecuteToolDTO, PersonToolDTO } from '@claw/shared'

/**
 * ToolService — 工具模块业务逻辑
 *
 * 职责：
 *   1. 工具 CRUD（通过 IStore，支持 FileStore / PrismaStore 双模式）
 *   2. 工具执行（委托给 ToolRunnerService）
 *   3. Person-Tool 授权管理
 *   4. 启动时将 tools/ 目录中的 manifest 同步到存储（Convention-based seeding）
 *
 * 低耦合保证：
 *   - DB 不可用时，切换 STORAGE_ADAPTER=file 即可继续工作，工具授权保存到 JSON
 *   - 不再直接依赖 @claw/data-access / Prisma
 */
@Injectable()
export class ToolService implements OnModuleInit {
  private readonly logger = new Logger(ToolService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly registry: ToolRegistryService,
    private readonly runner: ToolRunnerService,
    private readonly jobProfile: JobProfileService,
  ) {}

  async onModuleInit() {
    await this.seedFromManifests()
  }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async listTools(): Promise<ToolDTO[]> {
    const manifests = this.registry.getDiscoveredManifests()
    const baseList = manifests.map(m => this.manifestToDTO(m))
    if (!baseList.length) return baseList

    try {
      const dbTools = await this.store.findTools()
      const byHandler = new Map<string, any>(dbTools.map(t => [t.handler, t]))
      return baseList.map(dto => {
        const db = byHandler.get(dto.handler)
        if (!db) return dto
        return { ...dto, id: db.id as string, enabled: db.enabled as boolean }
      })
    } catch (err: any) {
      this.logger.warn(`[ToolService] store enrichment failed, using manifest data: ${err.message}`)
      return baseList
    }
  }

  async getTool(id: string): Promise<ToolDTO> {
    const tool = await this.findOrFail(id)
    return this.toDTO(tool)
  }

  async createTool(dto: CreateToolDTO): Promise<ToolDTO> {
    const tool = await this.store.createTool({
      name: dto.name, type: dto.type, description: dto.description,
      version: dto.version ?? '1.0.0', handler: dto.handler,
      handlerType: dto.handlerType ?? 'builtin',
      handlerUrl: dto.handlerUrl ?? null,
      inputSchema: dto.inputSchema ?? {},
      outputSchema: dto.outputSchema ?? {},
      config: dto.config ?? {},
      enabled: dto.enabled ?? true,
      builtIn: false,
    })
    return this.toDTO(tool)
  }

  async updateTool(id: string, dto: UpdateToolDTO): Promise<ToolDTO> {
    await this.findOrFail(id)
    const updated = await this.store.updateToolById(id, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.enabled !== undefined && { enabled: dto.enabled }),
      ...(dto.handlerUrl !== undefined && { handlerUrl: dto.handlerUrl }),
      ...(dto.config !== undefined && { config: dto.config }),
    })
    return this.toDTO(updated)
  }

  async deleteTool(id: string): Promise<void> {
    const tool = await this.findOrFail(id)
    if (tool.builtIn) throw new Error('Built-in tools cannot be deleted')
    await this.store.deleteToolById(id)
  }

  // ── 执行 ──────────────────────────────────────────────────────────────────

  async executeTool(id: string, dto: ExecuteToolDTO): Promise<{ output: unknown; executionId: string | null; duration: number }> {
    const tool = await this.findOrFail(id)
    if (!tool.enabled) throw new Error(`Tool "${tool.name}" is disabled`)

    // T1-2: 执行时真正校验授权 (与 worker-engine 一致); 关键作用是 T1-3 落地后
    // 让 JobProfile.forbiddenTools 真正能拦住 "PM 直接调 file-write" 这种情况.
    if (dto.personId) {
      const access = await this.checkPersonAccess(dto.personId, tool)
      if (!access.allowed) {
        this.logger.warn(`[ToolService] DENY person=${dto.personId} tool=${tool.handler} reason=${access.reason}`)
        return {
          output: {
            success: false,
            code: 'TOOL_FORBIDDEN',
            error: `You are not allowed to use "${tool.name}" (${tool.handler}). ${access.reason ?? ''} ` +
              `If your task truly needs this tool, use ask_colleague to request a colleague with the right role to do it.`,
            tool: tool.handler,
          },
          executionId: null,
          duration: 0,
        }
      }
    }

    // 凭证配置解析 (与 worker-engine resolveAuthConfig 语义对齐):
    //   Person 个人配置非空 → 覆盖; 否则回退公司级配置。
    // 修复前 person-service 只读个人配置 — 导致公司级配置在 HTTP 直调路径不生效,
    // 用户被迫为每个 Person 重复配置一遍 (工具授权'过于繁琐'的来源之一)。
    let authConfig: Record<string, unknown> = {}
    if (dto.personId) {
      try {
        const auth = await this.store.getPersonToolAuth(dto.personId, tool.id)
        if (auth?.config) {
          try { authConfig = JSON.parse(auth.config) } catch { /* ignore */ }
        }
        if (Object.keys(authConfig).length === 0) {
          const memberships = await this.store.findPersonCompanies(dto.personId).catch(() => [] as Array<{ companyId: string }>)
          for (const m of memberships) {
            const grants = await this.store.findCompanyToolAuths(m.companyId).catch(() => [] as any[])
            const hit = grants.find((g: any) => g.toolId === tool.id || g.tool?.handler === tool.handler)
            if (hit?.config) {
              try {
                const companyConfig = typeof hit.config === 'string' ? JSON.parse(hit.config) : hit.config
                if (companyConfig && Object.keys(companyConfig).length > 0) { authConfig = companyConfig; break }
              } catch { /* ignore */ }
            }
          }
        }
      } catch {
        // ignore — proceed without auth config
      }
    }

    const { output, executionId, duration } = await this.runner.run(tool as any, dto.input, dto.personId, authConfig)
    return { output, executionId, duration }
  }

  /**
   * T1-2: 执行时授权校验. 与 worker-engine 中同名方法语义一致, 但只是 person-service
   * 自己的副本, 因为两个服务各自有 ToolService 实例.
   *
   * 决策顺序:
   *   1. JobProfile.forbiddenTools (T1-3 落地后从 JobProfileService 解析)
   *   2. 内置工具 (tool.builtIn === true) → 默认允许
   *   3. 非内置工具 → 必须有 PersonAuth 或 CompanyAuth grant
   */
  private async checkPersonAccess(personId: string, tool: any): Promise<{ allowed: boolean; reason?: string }> {
    try {
      const forbidden = await this.resolveForbiddenToolsFromJobProfile(personId).catch(() => [] as string[])
      if (forbidden.includes(tool.handler)) {
        return {
          allowed: false,
          reason: `Your job role explicitly forbids "${tool.handler}". This is typically the case for management roles (PM/Manager) that should delegate implementation work to specialists.`,
        }
      }
      if (tool.builtIn === true) return { allowed: true }
      const personAuth = await this.store.getPersonToolAuth(personId, tool.id).catch(() => null)
      if (personAuth) return { allowed: true }
      const memberships = await this.store.findPersonCompanies(personId).catch(() => [] as Array<{ companyId: string }>)
      for (const m of memberships) {
        const grants = await this.store.findCompanyToolAuths(m.companyId).catch(() => [] as any[])
        const hit = grants.find((g: any) => g.toolId === tool.id || g.tool?.handler === tool.handler)
        if (hit) return { allowed: true }
      }
      return {
        allowed: false,
        reason: `Tool "${tool.handler}" is not built-in and has not been granted to you (no PersonToolAuth) or your company (no CompanyToolAuth).`,
      }
    } catch (err: any) {
      return { allowed: false, reason: `Authorization check failed: ${err?.message ?? 'unknown error'}` }
    }
  }

  /** T1-3 落地: 通过 JobProfileService 解析当前 person 角色的 forbiddenTools. */
  protected async resolveForbiddenToolsFromJobProfile(personId: string): Promise<string[]> {
    try {
      const person = await this.store.findPerson(personId).catch(() => null)
      if (!person) return []
      const profile = this.jobProfile.resolveByRole(person.role)
      return profile.forbiddenTools
    } catch {
      return []
    }
  }

  async getExecutions(_toolId: string, _limit = 20): Promise<ToolExecutionDTO[]> {
    // Execution history is DB-only; gracefully return empty in file mode
    return []
  }

  // ── Person-Tool 授权 ───────────────────────────────────────────────────────

  async listPersonTools(personId: string): Promise<PersonToolDTO[]> {
    try {
      const auths = await this.store.findPersonToolAuths(personId)
      return auths.map(a => ({
        ...this.toDTO(a.tool),
        authConfig: this.parseJson(a.config),
      }))
    } catch {
      return []
    }
  }

  async grantTool(personId: string, toolId: string, config?: Record<string, unknown>): Promise<void> {
    await this.findOrFail(toolId)
    await this.store.upsertPersonToolAuth(personId, toolId, config ?? {})
  }

  async revokeTool(personId: string, toolId: string): Promise<void> {
    await this.store.deletePersonToolAuth(personId, toolId)
  }

  /** 获取 Person 授权工具的描述列表，供 Prompt 注入（含 toolId + inputSchema） */
  async getToolDescriptionsForPerson(personId: string): Promise<string[]> {
    try {
      // BUG-FIX: 内置工具全员默认可用 (与 checkPersonAccess 的"内置默认放行"一致)。
      // 只列显式 grant 会让 AI 在对话里也误判"我没有工具" → 直接 defer。这里把已启用的
      // 内置工具并入个人授权工具, 按 handler 去重 (个人授权优先, 保留其覆盖配置)。
      const byTool = new Map<string, any>()
      try {
        const allTools = await this.store.findTools()
        for (const t of allTools) {
          if (t.builtIn && t.enabled) byTool.set(t.handler, t)
        }
      } catch (err: any) {
        this.logger.warn(`[ToolService] getToolDescriptionsForPerson: built-in enumeration failed: ${err?.message}`)
      }
      const auths = await this.store.findPersonToolAuths(personId)
      for (const a of auths) {
        if (a.tool.enabled) byTool.set(a.tool.handler, a.tool)
      }
      return Array.from(byTool.values())
        .filter(tool => tool.enabled)
        .map(tool => {
          const schema = this.parseJson(tool.inputSchema)
          const schemaLines: string[] = []
          if (Object.keys(schema).length > 0) {
            const props = (schema as any).properties ?? schema
            for (const [key, def] of Object.entries(props)) {
              const d = def as any
              const typeStr = d.type ?? 'any'
              const required = ((schema as any).required ?? []).includes(key)
              const desc = d.description ? ` — ${d.description}` : ''
              schemaLines.push(`    - ${key} (${typeStr}${required ? ', required' : ''})${desc}`)
            }
          }
          const schemaPart = schemaLines.length > 0
            ? `\n  Input parameters:\n${schemaLines.join('\n')}`
            : ''
          return `${tool.name} (toolId: "${tool.id}"): ${tool.description}${schemaPart}`
        })
    } catch {
      return []
    }
  }

  // ── Convention-based seeding ──────────────────────────────────────────────

  /**
   * 启动时将 tools/ 目录中的 manifest.json 同步到存储。
   * 已存在的工具（按 handler 判断）不会被覆盖，只创建缺失的。
   */
  private async seedFromManifests() {
    const manifests = this.registry.getDiscoveredManifests()
    if (manifests.length === 0) return

    for (const m of manifests) {
      try {
        await this.store.upsertToolByHandler({
          name: m.name, type: m.type, description: m.description,
          version: m.version ?? '1.0.0', handler: m.id,
          handlerType: m.handlerType ?? 'builtin',
          handlerUrl: m.handlerUrl ?? null,
          inputSchema: m.inputSchema ?? {},
          outputSchema: m.outputSchema ?? {},
          configSchema: m.configSchema ?? {},
          config: m.config ?? {},
          enabled: true, builtIn: true,
        } as UpsertToolInput)
        // 工具三分类迁移: manifest 的 type (workspace/system/connector) 变更时
        // 刷新存量行, 让 DB 与 manifest 分类保持一致 (upsert 本身不覆盖已存在的行)
        const seeded = await this.store.findToolByHandler(m.id)
        if (seeded && seeded.type !== m.type) {
          await this.store.updateToolById(seeded.id, { type: m.type } as Partial<UpsertToolInput>)
          this.logger.log(`[ToolService] refreshed tool category: ${m.id} ${seeded.type} → ${m.type}`)
        }
        this.logger.log(`[ToolService] seeded tool from manifest: ${m.id}`)
      } catch (err: any) {
        this.logger.warn(`[ToolService] failed to seed tool "${m.id}": ${err.message}`)
      }
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private async findOrFail(id: string) {
    const tool = await this.store.findToolById(id)
    if (!tool) throw new NotFoundException(`Tool ${id} not found`)
    return tool
  }

  private toDTO(t: any): ToolDTO {
    return {
      id: t.id,
      name: t.name,
      type: t.type,
      description: t.description,
      version: t.version,
      handler: t.handler,
      handlerType: t.handlerType,
      handlerUrl: t.handlerUrl ?? undefined,
      inputSchema: this.parseJson(t.inputSchema),
      outputSchema: this.parseJson(t.outputSchema),
      configSchema: this.parseJson(t.configSchema ?? '{}'),
      config: this.parseJson(t.config),
      enabled: t.enabled,
      builtIn: t.builtIn,
      createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : t.createdAt,
      updatedAt: t.updatedAt instanceof Date ? t.updatedAt.toISOString() : t.updatedAt,
    }
  }

  private manifestToDTO(m: any): ToolDTO {
    return {
      id: m.id,
      name: m.name,
      type: m.type as any,
      description: m.description,
      version: m.version ?? '1.0.0',
      handler: m.handler ?? m.id,
      handlerType: (m.handlerType ?? 'builtin') as any,
      handlerUrl: m.handlerUrl,
      inputSchema: m.inputSchema ?? {},
      outputSchema: m.outputSchema ?? {},
      configSchema: m.configSchema ?? {},
      config: m.config ?? {},
      enabled: true,
      builtIn: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    }
  }

  private parseJson(s: string): Record<string, unknown> {
    try { return JSON.parse(s) } catch { return {} }
  }
}
