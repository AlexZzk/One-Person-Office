import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { ASSET_RESOLVER } from '../asset/asset.controller'
import { AssetResolver } from '../asset/asset-resolver'
import { CompanyClient } from '../upstream/company.client'
import { PersonClient } from '../upstream/person.client'
import { OfficeConfigStore, OfficeConfig, PersonAppearance } from '../storage/file.store'
import { PresenceService } from './presence.service'
import { SnapshotDto } from './dto/snapshot.dto'

@Injectable()
export class OfficeService {
  private readonly logger = new Logger(OfficeService.name)

  constructor(
    @Inject(ASSET_RESOLVER) private readonly assets: AssetResolver,
    private readonly companyClient: CompanyClient,
    private readonly personClient: PersonClient,
    private readonly configStore: OfficeConfigStore,
    private readonly presence: PresenceService,
  ) {}

  async getConfig(companyId: string): Promise<OfficeConfig> {
    return (await this.configStore.load(companyId)) ?? this.configStore.defaults(companyId)
  }

  async updateConfig(companyId: string, patch: Partial<OfficeConfig>): Promise<OfficeConfig> {
    const cur = await this.getConfig(companyId)
    const next: OfficeConfig = {
      ...cur,
      ...patch,
      companyId,
      // 嵌套 map 必须显式合并, 不能让 patch 整片覆盖
      deskAssignments: { ...cur.deskAssignments, ...(patch.deskAssignments ?? {}) },
      personAppearance: { ...cur.personAppearance, ...(patch.personAppearance ?? {}) },
      updatedAt: new Date().toISOString(),
    }
    await this.configStore.save(next)
    return next
  }

  async setPersonAppearance(companyId: string, personId: string, appearance: PersonAppearance): Promise<OfficeConfig> {
    const cur = await this.getConfig(companyId)
    cur.personAppearance[personId] = appearance
    await this.configStore.save(cur)
    return cur
  }

  /**
   * 主入口: 合成实时 snapshot.
   *
   * - 上游任一服务失败 → 不抛, 给出空成员列表 + upstream 标记降级
   * - 第一次访问 → 自动建 OfficeConfig 默认值并持久化
   */
  async snapshot(companyId: string): Promise<SnapshotDto> {
    let cfg = await this.configStore.load(companyId)
    if (!cfg) {
      cfg = this.configStore.defaults(companyId)
      await this.configStore.save(cfg)
    }

    let scenePack = await this.assets.getPack(cfg.activeSceneId)
    if (!scenePack || scenePack.kind !== 'scene' || !scenePack.layout) {
      // 老 OfficeConfig 指向已删除的 scene (例: scene-default-office) → 自动回落到默认
      const defaults = this.configStore.defaults(companyId)
      this.logger.warn(`[Snapshot] activeSceneId="${cfg.activeSceneId}" not found; falling back to "${defaults.activeSceneId}"`)
      cfg.activeSceneId = defaults.activeSceneId
      // 老 desk 编号 (desk-7..18) 在新 scene (desk-1..12) 中无效, 一并清空让重新分配
      cfg.deskAssignments = {}
      await this.configStore.save(cfg)
      scenePack = await this.assets.getPack(cfg.activeSceneId)
      if (!scenePack || scenePack.kind !== 'scene' || !scenePack.layout) {
        throw new NotFoundException(`Default scene "${cfg.activeSceneId}" missing — virtual-office assets corrupted`)
      }
    }

    const dashboard = await this.companyClient.getDashboard(companyId)
    const upstreamCompany = !!dashboard
    const members = dashboard?.members ?? []

    const chats = await this.personClient.listChatsForPersons(members.map(m => m.personId))
    const upstreamPerson = chats.length > 0 || members.length === 0

    const result = this.presence.compute({
      members,
      chats,
      layout: scenePack.layout,
      config: cfg,
      resolveAvatarUri: (bodyAssetId) => this.assets.resolveAssetUri(bodyAssetId, 'body.svg'),
    })

    // 持久化 config (有新成员被分配工位时)
    if (result.configChanged) {
      await this.configStore.save(cfg)
    }

    return {
      companyId,
      companyName: dashboard?.companyName ?? '',
      generatedAt: new Date().toISOString(),
      scene: {
        id: scenePack.id,
        name: scenePack.name,
        backgroundUri: scenePack.background ?? '',
        layout: scenePack.layout,
      },
      members: result.members,
      meetings: result.meetings,
      upstream: {
        company: upstreamCompany,
        person: upstreamPerson,
      },
    }
  }
}
