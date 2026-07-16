import { Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import type { UpsertToolInput } from '../storage/types'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { JobProfileService } from '../job-profile/job-profile.service'
import type { CreateToolDTO, UpdateToolDTO, ToolDTO, ToolExecutionDTO, ExecuteToolDTO, PersonToolDTO } from '@claw/shared'

/**
 * ToolService — 工具模块业务逻辑（worker-engine 版本）
 *
 * 与 person-service 版本相同，但不包含 HTTP 工具管理接口。
 * 通过 IStore 管理工具授权，支持 FileStore / PrismaStore 双模式。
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

    // T1-2: 执行时真正校验授权 — 不再"看不见就以为不能用"那种 prompt-level 障眼法.
    // 拒绝有两类:
    //   1. 来自 JobProfile 的 forbiddenTools (PM 类角色禁止动手写代码) — T1-3 接入
    //   2. 显式黑名单字段 person-level / company-level (未来扩展, 当前数据库无字段, 占位)
    //   3. 普通 grant 缺失 — 但内置工具默认允许, 非内置 webhook 工具必须 grant
    // 默认决策对内置工具放行, 这样开箱即用; JobProfile 会在 T1-3 真正"按角色禁用"特定工具.
    if (dto.personId) {
      const access = await this.checkPersonAccess(dto.personId, tool)
      if (!access.allowed) {
        this.logger.warn(`[ToolService] DENY person=${dto.personId} tool=${tool.handler} reason=${access.reason}`)
        return {
          output: {
            success: false,
            code: 'TOOL_FORBIDDEN',
            error: `You are not allowed to use "${tool.name}" (${tool.handler}). ${access.reason ?? ''} ` +
              `If your task truly needs this tool, use ask_colleague to request a colleague with the right role to do it, ` +
              `or defer with a clear explanation so the assigner can re-route.`,
            tool: tool.handler,
          },
          executionId: null,
          duration: 0,
        }
      }
    }

    // M2.5: auth resolution = company-level grant ∪ person-level grant
    //   person 个人 config 非空时优先(更具体); 否则用公司 config
    let authConfig: Record<string, unknown> = {}
    if (dto.personId) {
      authConfig = await this.resolveAuthConfig(dto.personId, tool.id)
    }

    const { output, executionId, duration } = await this.runner.run(tool as any, dto.input, dto.personId, authConfig)
    return { output, executionId, duration }
  }

  /**
   * T1-2: 执行时授权校验.
   *
   * 决策顺序:
   *   1. JobProfile.forbiddenTools 命中 → 拒绝 (T1-3 接入 JobProfileService)
   *   2. 内置工具 (tool.builtIn === true) → 默认允许 (开箱即用)
   *   3. 非内置 webhook 工具 → 必须有 PersonAuth 或 CompanyAuth grant
   *
   * 未来扩展: cross-company person 可能持有 A 公司禁的工具但在 B 公司被允许; 这里
   * 暂以 "任一 company 授权即可" 的方式判定, 与 resolveAuthConfig 的合并语义一致.
   */
  private async checkPersonAccess(personId: string, tool: any): Promise<{ allowed: boolean; reason?: string }> {
    try {
      // ── 步骤 1: JobProfile forbiddenTools (T1-3 wire in)
      const forbidden = await this.resolveForbiddenToolsFromJobProfile(personId).catch(() => [] as string[])
      if (forbidden.includes(tool.handler)) {
        return {
          allowed: false,
          reason: `Your job role explicitly forbids "${tool.handler}". This is typically the case for management roles (PM/Manager) that should delegate implementation work to specialists.`,
        }
      }

      // ── 步骤 2: 内置工具默认放行
      if (tool.builtIn === true) return { allowed: true }

      // ── 步骤 3: 非内置 (webhook 等) 需要显式 grant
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
      // 出错时倾向于拒绝, 避免在异常路径上把权限校验跳过.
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

  /**
   * M2.5: 解析授权配置 — 公司级 ⊕ Person 级
   *   1. Person 个人 grant 非空 → 用 person config（更具体的覆盖）
   *   2. 否则查 Person 所属公司是否有 grant → 用 company config
   *   3. 都没有 → {}（runner 会按工具默认行为或报错）
   */
  private async resolveAuthConfig(personId: string, toolId: string): Promise<Record<string, unknown>> {
    try {
      const personAuth = await this.store.getPersonToolAuth(personId, toolId)
      if (personAuth?.config) {
        try {
          const cfg = JSON.parse(personAuth.config)
          if (cfg && Object.keys(cfg).length > 0) return cfg
        } catch { /* ignore */ }
      }
      // fallback: 公司级 grant
      const memberships = await this.store.findPersonCompanies(personId).catch(() => [] as Array<{ companyId: string }>)
      for (const m of memberships) {
        const grants = await this.store.findCompanyToolAuths(m.companyId).catch(() => [] as any[])
        const hit = grants.find((g: any) => g.toolId === toolId || g.tool?.handler === toolId)
        if (hit?.config) {
          try { return JSON.parse(hit.config) } catch { /* ignore */ }
        }
      }
      return {}
    } catch {
      return {}
    }
  }

  async getExecutions(_toolId: string, _limit = 20): Promise<ToolExecutionDTO[]> {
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

  /**
   * 获取 Person 授权工具的描述列表，供 Prompt 注入
   *
   * M2.5: 在 Person 个人授权之外,合并 Person 所属公司的公司级授权(去重)。
   *   tool index 只展示 "name [handler]: description" 一行,无 schema。
   */
  async getToolDescriptionsForPerson(personId: string): Promise<string[]> {
    try {
      const tools = new Map<string, { name: string; handler: string; description: string; enabled: boolean }>()

      // BUG-FIX: 内置工具全员默认可用 (与 checkPersonAccess 步骤2 "内置默认放行" 一致)。
      // 此前这里只列显式 grant 的工具, 导致开发/测试等角色看到"空工具箱" → LLM 误以为
      // "shell-runner / file-write 没授权给我" → 明明能写文件却 defer 掉整个任务。
      // 现在把已启用的内置工具全部列出; executor 之后再按 JobProfile.forbiddenTools 过滤,
      // 使 prompt 可见性与执行期授权保持一致 (PM 仍看不到 file-write 等被禁工具)。
      try {
        const allTools = await this.store.findTools()
        for (const t of allTools) {
          if (t.builtIn && t.enabled) {
            tools.set(t.handler, { name: t.name, handler: t.handler, description: t.description, enabled: true })
          }
        }
      } catch (err: any) {
        this.logger.warn(`[ToolService] getToolDescriptionsForPerson: built-in enumeration failed, falling back to grants only: ${err?.message}`)
      }

      // Person 个人授权 (含非内置 webhook 工具)
      const personAuths = await this.store.findPersonToolAuths(personId)
      for (const a of personAuths) {
        tools.set(a.tool.handler, { name: a.tool.name, handler: a.tool.handler, description: a.tool.description, enabled: a.tool.enabled })
      }
      // 合并公司级
      const memberships = await this.store.findPersonCompanies(personId).catch(() => [] as Array<{ companyId: string }>)
      for (const m of memberships) {
        const grants = await this.store.findCompanyToolAuths(m.companyId).catch(() => [] as any[])
        for (const g of grants) {
          const t = g.tool
          if (!t || tools.has(t.handler)) continue
          tools.set(t.handler, { name: t.name, handler: t.handler, description: t.description, enabled: t.enabled })
        }
      }
      return Array.from(tools.values())
        .filter(t => t.enabled)
        .map(t => `${t.name} [${t.handler}]: ${t.description}`)
    } catch {
      return []
    }
  }

  // ── Convention-based seeding ──────────────────────────────────────────────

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
