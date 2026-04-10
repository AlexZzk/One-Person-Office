import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import type { CreateToolDTO, UpdateToolDTO, ToolDTO, ToolExecutionDTO, ExecuteToolDTO, PersonToolDTO } from '@claw/shared'

/**
 * ToolService — 工具模块业务逻辑
 *
 * 职责：
 *   1. 工具 CRUD（通过 Prisma 直接访问，不依赖 IStore）
 *   2. 工具执行（委托给 ToolRunnerService）
 *   3. Person-Tool 授权管理
 *   4. 启动时将 tools/ 目录中的 manifest 同步到 DB（Convention-based seeding）
 *
 * 低耦合保证：
 *   - DB 不可用时，所有操作会抛出清晰错误，不影响其他模块
 *   - ToolModule 本身在 AppModule 中以 try/catch 隔离（见 tool.module.ts）
 */
@Injectable()
export class ToolService implements OnModuleInit {
  private readonly logger = new Logger(ToolService.name)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly db: any

  constructor(
    private readonly registry: ToolRegistryService,
    private readonly runner: ToolRunnerService,
  ) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const _req: any = typeof require !== 'undefined' ? require : null
      this.db = _req?.('@claw/data-access')?.prisma
    } catch {
      this.logger.warn('[ToolService] Prisma not available — tool CRUD disabled')
    }
  }

  async onModuleInit() {
    await this.seedFromManifests()
  }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async listTools(): Promise<ToolDTO[]> {
    const manifests = this.registry.getDiscoveredManifests()

    // Manifests are the ground truth — tool list always works without DB
    const baseList = manifests.map(m => this.manifestToDTO(m))
    if (!this.db || !baseList.length) return baseList

    // When DB is available, enrich with persistent id + enabled override
    try {
      const dbTools = await this.db.tool.findMany()
      const byHandler = new Map<string, any>(dbTools.map((t: any) => [t.handler, t]))
      return baseList.map(dto => {
        const db = byHandler.get(dto.handler)
        if (!db) return dto
        return { ...dto, id: db.id as string, enabled: db.enabled as boolean }
      })
    } catch (err: any) {
      this.logger.warn(`[ToolService] DB enrichment failed, using manifest data: ${err.message}`)
      return baseList
    }
  }

  async getTool(id: string): Promise<ToolDTO> {
    const tool = await this.findOrFail(id)
    return this.toDTO(tool)
  }

  async createTool(dto: CreateToolDTO): Promise<ToolDTO> {
    this.requireDb()
    const tool = await this.db.tool.create({
      data: {
        name: dto.name,
        type: dto.type,
        description: dto.description,
        version: dto.version ?? '1.0.0',
        handler: dto.handler,
        handlerType: dto.handlerType ?? 'builtin',
        handlerUrl: dto.handlerUrl ?? null,
        inputSchema: JSON.stringify(dto.inputSchema ?? {}),
        outputSchema: JSON.stringify(dto.outputSchema ?? {}),
        config: JSON.stringify(dto.config ?? {}),
        enabled: dto.enabled ?? true,
        builtIn: false,
      },
    })
    return this.toDTO(tool)
  }

  async updateTool(id: string, dto: UpdateToolDTO): Promise<ToolDTO> {
    await this.findOrFail(id)
    const data: Record<string, unknown> = {}
    if (dto.name !== undefined) data.name = dto.name
    if (dto.description !== undefined) data.description = dto.description
    if (dto.enabled !== undefined) data.enabled = dto.enabled
    if (dto.handlerUrl !== undefined) data.handlerUrl = dto.handlerUrl
    if (dto.config !== undefined) data.config = JSON.stringify(dto.config)
    const updated = await this.db.tool.update({ where: { id }, data })
    return this.toDTO(updated)
  }

  async deleteTool(id: string): Promise<void> {
    const tool = await this.findOrFail(id)
    if (tool.builtIn) throw new Error('Built-in tools cannot be deleted')
    await this.db.tool.delete({ where: { id } })
  }

  // ── 执行 ──────────────────────────────────────────────────────────────────

  async executeTool(id: string, dto: ExecuteToolDTO): Promise<{ output: unknown; executionId: string | null; duration: number }> {
    const tool = await this.findOrFail(id)
    if (!tool.enabled) throw new Error(`Tool "${tool.name}" is disabled`)

    // Load person's stored auth config when personId is provided
    let authConfig: Record<string, unknown> = {}
    if (dto.personId && this.db) {
      try {
        const auth = await this.db.personToolAuthorization.findUnique({
          where: { personId_toolId: { personId: dto.personId, toolId: id } },
        })
        if (auth?.config) authConfig = this.parseJson(auth.config)
      } catch {
        // ignore — proceed without auth config
      }
    }

    const { output, executionId, duration } = await this.runner.run(tool, dto.input, dto.personId, authConfig)
    return { output, executionId, duration }
  }

  async getExecutions(toolId: string, limit = 20): Promise<ToolExecutionDTO[]> {
    if (!this.db) return []
    const executions = await this.db.toolExecution.findMany({
      where: { toolId },
      orderBy: { startedAt: 'desc' },
      take: limit,
    })
    return executions.map((e: any) => ({
      id: e.id,
      toolId: e.toolId,
      personId: e.personId ?? undefined,
      input: this.parseJson(e.input),
      output: e.output ? this.parseJson(e.output) : undefined,
      status: e.status,
      error: e.error ?? undefined,
      duration: e.duration ?? undefined,
      startedAt: e.startedAt.toISOString(),
      endedAt: e.endedAt?.toISOString(),
    }))
  }

  // ── Person-Tool 授权 ───────────────────────────────────────────────────────

  async listPersonTools(personId: string): Promise<PersonToolDTO[]> {
    if (!this.db) return []
    const auths = await this.db.personToolAuthorization.findMany({
      where: { personId },
      include: { tool: true },
    })
    return auths.map((a: any) => ({
      ...this.toDTO(a.tool),
      authConfig: this.parseJson(a.config),
    }))
  }

  async grantTool(personId: string, toolId: string, config?: Record<string, unknown>): Promise<void> {
    this.requireDb()
    await this.findOrFail(toolId)
    const configJson = JSON.stringify(config ?? {})
    await this.db.personToolAuthorization.upsert({
      where: { personId_toolId: { personId, toolId } },
      create: { personId, toolId, config: configJson },
      update: { config: configJson },
    })
  }

  async revokeTool(personId: string, toolId: string): Promise<void> {
    this.requireDb()
    await this.db.personToolAuthorization.deleteMany({ where: { personId, toolId } })
  }

  /** 获取 Person 授权工具的描述列表，供 Prompt 注入 */
  async getToolDescriptionsForPerson(personId: string): Promise<string[]> {
    if (!this.db) return []
    try {
      const auths = await this.db.personToolAuthorization.findMany({
        where: { personId },
        include: { tool: { select: { name: true, description: true, handler: true, enabled: true } } },
      })
      return auths
        .filter((a: any) => a.tool.enabled)
        .map((a: any) => `${a.tool.name} [${a.tool.handler}]: ${a.tool.description}`)
    } catch {
      return []
    }
  }

  // ── Convention-based seeding ──────────────────────────────────────────────

  /**
   * 启动时将 tools/ 目录中的 manifest.json 同步到数据库。
   * 已存在的工具（按 handler id 判断）不会被覆盖，只创建缺失的。
   */
  private async seedFromManifests() {
    if (!this.db) return
    const manifests = this.registry.getDiscoveredManifests()
    if (manifests.length === 0) return

    for (const m of manifests) {
      try {
        const exists = await this.db.tool.findFirst({ where: { handler: m.id, builtIn: true } })
        if (exists) continue
        await this.db.tool.create({
          data: {
            name: m.name,
            type: m.type,
            description: m.description,
            version: m.version ?? '1.0.0',
            handler: m.id,
            handlerType: m.handlerType ?? 'builtin',
            handlerUrl: m.handlerUrl ?? null,
            inputSchema: JSON.stringify(m.inputSchema ?? {}),
            outputSchema: JSON.stringify(m.outputSchema ?? {}),
            configSchema: JSON.stringify(m.configSchema ?? {}),
            config: JSON.stringify(m.config ?? {}),
            enabled: true,
            builtIn: true,
          },
        })
        this.logger.log(`[ToolService] seeded tool from manifest: ${m.id}`)
      } catch (err: any) {
        this.logger.warn(`[ToolService] failed to seed tool "${m.id}": ${err.message}`)
      }
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private async findOrFail(id: string) {
    this.requireDb()
    const tool = await this.db.tool.findUnique({ where: { id } })
    if (!tool) throw new NotFoundException(`Tool ${id} not found`)
    return tool
  }

  private requireDb() {
    if (!this.db) throw new Error('Database not available — run pnpm db:push or use STORAGE_ADAPTER=file')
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
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }
  }

  private manifestToDTO(m: any): ToolDTO {
    return {
      id: m.id,              // manifest id doubles as the DTO id in no-DB mode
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
