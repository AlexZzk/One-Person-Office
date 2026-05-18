import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { CreateCompanyLLMConfigDto, UpdateCompanyLLMConfigDto } from './dto/llm-config.dto'

/**
 * CompanyLLMConfig CRUD.
 *
 * 一个 company 可挂多条 LLM 配置 (例: 主用 Claude + 备用 GPT + 内部网关).
 * AI Person 的 Cognition.modelSource='company' 时, 通过 companyLlmConfigId 引用其一条.
 *
 * 注: token / authToken 写入 DB 后, 在向客户端返回时 mask 处理, 避免明文回显.
 */
@Injectable()
export class CompanyLLMConfigService {
  private readonly logger = new Logger(CompanyLLMConfigService.name)

  constructor(@Inject(IStore) private readonly store: IStore) {}

  async create(companyId: string, dto: CreateCompanyLLMConfigDto) {
    await this.assertCompany(companyId)
    await this.assertLabelUnique(companyId, dto.label, null)

    const row = await this.store.createCompanyLLMConfig({
      companyId,
      label: dto.label.trim(),
      provider: dto.provider,
      model: dto.model.trim(),
      token: dto.token ?? null,
      baseUrl: dto.baseUrl ?? null,
      authToken: dto.authToken ?? null,
      skipSsl: dto.skipSsl ?? false,
      bypassProxy: dto.bypassProxy ?? false,
      noProxy: dto.noProxy ?? null,
      timeoutMs: dto.timeoutMs ?? null,
      maxTokens: dto.maxTokens ?? null,
      notes: dto.notes ?? null,
    })
    this.logger.log(`[CompanyLLMConfig] created id=${row.id} company=${companyId} label="${dto.label}"`)
    return this.toDto(row, { maskSecrets: true })
  }

  async list(companyId: string) {
    await this.assertCompany(companyId)
    const rows = await this.store.findCompanyLLMConfigsByCompany(companyId)
    return rows.map(r => this.toDto(r, { maskSecrets: true }))
  }

  async findOne(companyId: string, id: string) {
    const row = await this.assertConfigInCompany(companyId, id)
    return this.toDto(row, { maskSecrets: true })
  }

  async update(companyId: string, id: string, dto: UpdateCompanyLLMConfigDto) {
    const existing = await this.assertConfigInCompany(companyId, id)
    if (dto.label !== undefined) {
      await this.assertLabelUnique(companyId, dto.label, id)
    }

    const patch: any = {}
    if (dto.label !== undefined) patch.label = dto.label.trim()
    if (dto.provider !== undefined) patch.provider = dto.provider
    if (dto.model !== undefined) patch.model = dto.model.trim()
    if (dto.token !== undefined) patch.token = dto.token || null
    if (dto.baseUrl !== undefined) patch.baseUrl = dto.baseUrl || null
    if (dto.authToken !== undefined) patch.authToken = dto.authToken || null
    if (dto.skipSsl !== undefined) patch.skipSsl = dto.skipSsl
    if (dto.bypassProxy !== undefined) patch.bypassProxy = dto.bypassProxy
    if (dto.noProxy !== undefined) patch.noProxy = dto.noProxy || null
    if (dto.timeoutMs !== undefined) patch.timeoutMs = dto.timeoutMs
    if (dto.maxTokens !== undefined) patch.maxTokens = dto.maxTokens
    if (dto.notes !== undefined) patch.notes = dto.notes || null

    if (!Object.keys(patch).length) return this.toDto(existing, { maskSecrets: true })

    const updated = await this.store.updateCompanyLLMConfig(id, patch)
    this.logger.log(`[CompanyLLMConfig] updated id=${id} fields=${Object.keys(patch).join(',')}`)
    return this.toDto(updated, { maskSecrets: true })
  }

  async remove(companyId: string, id: string, opts: { force?: boolean } = {}) {
    await this.assertConfigInCompany(companyId, id)
    const refs = await this.store.findPersonsReferencingLLMConfig(id)
    if (refs.length && !opts.force) {
      throw new ConflictException(
        `该模型配置正被 ${refs.length} 个 Person 引用: ${refs.map(r => r.personName).join(', ')}. ` +
        `请先把它们改回 personal 模型 / 换其它公司配置, 或带 ?force=1 强制删除 (强删后这些 Person 的 LLM 调用会立刻失败).`,
      )
    }
    await this.store.deleteCompanyLLMConfig(id)
    this.logger.log(`[CompanyLLMConfig] deleted id=${id}${opts.force ? ' (forced)' : ''} priorRefs=${refs.length}`)
  }

  async listReferences(companyId: string, id: string) {
    await this.assertConfigInCompany(companyId, id)
    return this.store.findPersonsReferencingLLMConfig(id)
  }

  // ── helpers ──────────────────────────────────────────────────────────

  private async assertCompany(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    return company
  }

  private async assertConfigInCompany(companyId: string, id: string) {
    const row = await this.store.findCompanyLLMConfig(id)
    if (!row) throw new NotFoundException(`CompanyLLMConfig ${id} not found`)
    if (row.companyId !== companyId) {
      throw new ConflictException(`CompanyLLMConfig ${id} does not belong to company ${companyId}`)
    }
    return row
  }

  private async assertLabelUnique(companyId: string, label: string, excludeId: string | null) {
    const trimmed = label.trim()
    if (!trimmed) throw new ConflictException('Label cannot be empty')
    const rows = await this.store.findCompanyLLMConfigsByCompany(companyId)
    const dup = rows.find(r => r.label === trimmed && r.id !== excludeId)
    if (dup) throw new ConflictException(`Label "${trimmed}" 在该公司下已存在`)
  }

  private toDto(row: any, opts: { maskSecrets: boolean }) {
    return {
      id: row.id,
      companyId: row.companyId,
      label: row.label,
      provider: row.provider,
      model: row.model,
      // mask: 仅暴露是否已配置, 不回显明文
      hasToken: !!row.token,
      hasAuthToken: !!row.authToken,
      // 非敏感字段直接回传
      baseUrl: row.baseUrl,
      skipSsl: row.skipSsl,
      bypassProxy: row.bypassProxy,
      noProxy: row.noProxy,
      timeoutMs: row.timeoutMs,
      maxTokens: row.maxTokens,
      notes: row.notes,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
      // 内部场景需要时通过专用方法访问明文; 不放在常规 DTO
      ...(opts.maskSecrets ? {} : { token: row.token, authToken: row.authToken }),
    }
  }

  /**
   * Worker-engine 在调 LLM 前用此方法解出公司配置的明文 token / baseUrl 等.
   * 这条路径仅供后端内部消费, 不走 HTTP 暴露.
   */
  async resolveInternal(id: string) {
    const row = await this.store.findCompanyLLMConfig(id)
    if (!row) return null
    return {
      id: row.id,
      companyId: row.companyId,
      label: row.label,
      provider: row.provider,
      model: row.model,
      token: row.token,
      baseUrl: row.baseUrl,
      authToken: row.authToken,
      skipSsl: row.skipSsl,
      bypassProxy: row.bypassProxy,
      noProxy: row.noProxy,
      timeoutMs: row.timeoutMs,
      maxTokens: row.maxTokens,
    }
  }
}
