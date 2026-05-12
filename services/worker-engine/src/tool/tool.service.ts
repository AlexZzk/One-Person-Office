import { Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import type { UpsertToolInput } from '../storage/types'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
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
      const personAuths = await this.store.findPersonToolAuths(personId)
      const tools = new Map<string, { name: string; handler: string; description: string; enabled: boolean }>()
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
