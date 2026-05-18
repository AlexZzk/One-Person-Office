import { Injectable, Logger } from '@nestjs/common'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve as pathResolve, join } from 'node:path'

export interface PersonAppearance {
  bodyAssetId: string
  outfitAssetIds: string[]
}

export interface OfficeConfig {
  companyId: string
  activeSceneId: string
  /** personId → anchorId */
  deskAssignments: Record<string, string>
  /** personId → 装扮 */
  personAppearance: Record<string, PersonAppearance>
  /** 会议室 idle 多久算"会议结束" (会员归位); 默认 10 分钟 */
  meetingIdleTimeoutMin: number
  updatedAt: string
}

/**
 * 简易 JSON 文件存储, 每公司一个文件. 写入做原子 rename, 读取做缓存.
 *
 * 这个服务不接 Prisma — 故意保持与主库零耦合, 哪天彻底删除也不影响数据迁移.
 */
@Injectable()
export class OfficeConfigStore {
  private readonly logger = new Logger(OfficeConfigStore.name)
  private readonly dataDir: string
  private cache = new Map<string, OfficeConfig>()

  constructor() {
    this.dataDir = pathResolve(__dirname, '..', '..', 'data')
    if (!existsSync(this.dataDir)) {
      mkdir(this.dataDir, { recursive: true }).catch(err =>
        this.logger.warn(`[OfficeConfigStore] mkdir failed: ${err?.message}`),
      )
    }
  }

  async load(companyId: string): Promise<OfficeConfig | null> {
    if (this.cache.has(companyId)) return this.cache.get(companyId)!
    const file = this.filePath(companyId)
    try {
      const text = await readFile(file, 'utf-8')
      const cfg = JSON.parse(text) as OfficeConfig
      this.cache.set(companyId, cfg)
      return cfg
    } catch {
      return null
    }
  }

  async save(cfg: OfficeConfig): Promise<void> {
    const file = this.filePath(cfg.companyId)
    const tmp = `${file}.tmp`
    cfg.updatedAt = new Date().toISOString()
    await writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf-8')
    // 原子覆盖
    const { rename } = await import('node:fs/promises')
    await rename(tmp, file)
    this.cache.set(cfg.companyId, cfg)
  }

  defaults(companyId: string): OfficeConfig {
    return {
      companyId,
      activeSceneId: 'scene-default-office',
      deskAssignments: {},
      personAppearance: {},
      meetingIdleTimeoutMin: 10,
      updatedAt: new Date().toISOString(),
    }
  }

  private filePath(companyId: string) {
    // 防御性: companyId 必须是 cuid / 字母数字, 拒绝路径穿越
    if (!/^[A-Za-z0-9_-]+$/.test(companyId)) {
      throw new Error(`Invalid companyId: ${companyId}`)
    }
    return join(this.dataDir, `${companyId}.json`)
  }
}
