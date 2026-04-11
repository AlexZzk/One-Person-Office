import { Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import type { UpsertToolInput } from '../storage/types'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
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

    let authConfig: Record<string, unknown> = {}
    if (dto.personId) {
      try {
        const auth = await this.store.getPersonToolAuth(dto.personId, tool.id)
        if (auth?.config) {
          try { authConfig = JSON.parse(auth.config) } catch { /* ignore */ }
        }
      } catch {
        // ignore — proceed without auth config
      }
    }

    const { output, executionId, duration } = await this.runner.run(tool as any, dto.input, dto.personId, authConfig)
    return { output, executionId, duration }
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
      const auths = await this.store.findPersonToolAuths(personId)
      return auths
        .filter(a => a.tool.enabled)
        .map(a => {
          const schema = this.parseJson(a.tool.inputSchema)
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
          return `${a.tool.name} (toolId: "${a.tool.id}"): ${a.tool.description}${schemaPart}`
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
