/**
 * SkillRegistryService — Claude-Code 风格 Skill 包发现与读取
 *
 * Skill = 一份按需注入的领域指南/操作清单（SKILL.md + manifest.json）。
 * 不同于 Tool（外部能力），Skill 是"AI 看完会按指南执行的文本"，
 * 仅在 AI 主动 load_skill 时才载入 prompt，节省日常 token。
 *
 * 包来源（优先级从高到低，重名时高优先级覆盖）：
 *   1. {root}/companies/{companyId}/skills/<name>/SKILL.md  公司专属（M2.5 阶段先不实现，留接口）
 *   2. {repo}/tools/skills/<name>/SKILL.md                  内置（随仓库分发）
 *
 * 发现流程与 ToolRegistryService 类似：onModuleInit 扫描磁盘，缓存 manifest；
 * load() 时按 id 取 manifest + 读 SKILL.md 原文。
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

export interface SkillManifest {
  id: string
  name: string
  version?: string
  description: string
  /** 一句话告诉 AI 什么任务该 load 这个 skill。M2.5 用于 prompt skill-index 提示。 */
  trigger?: string
  tags?: string[]
  /** 标识来源：'builtin'（仓内） | 'company'（公司专属）。 */
  source?: 'builtin' | 'company'
  /** 公司 ID（source=company 时有值）。 */
  companyId?: string
}

export interface SkillLoadResult {
  manifest: SkillManifest
  /** SKILL.md 原文（utf8）。 */
  content: string
}

@Injectable()
export class SkillRegistryService implements OnModuleInit {
  private readonly logger = new Logger(SkillRegistryService.name)
  private readonly builtinManifests = new Map<string, { manifest: SkillManifest; dir: string }>()

  onModuleInit() {
    this.discoverBuiltinSkills()
  }

  /** 仅返回 builtin skill manifests（不读 SKILL.md 内容，省 IO）。 */
  listBuiltin(): SkillManifest[] {
    return Array.from(this.builtinManifests.values()).map(v => v.manifest)
  }

  /**
   * 返回 person 在当前 company 上下文中可见的 skills（manifest 列表）。
   * M2.5 v1：所有 builtin skill + 该公司专属 skill。后续 M3+ 可加 Person 级订阅过滤。
   */
  listForPerson(companyId?: string): SkillManifest[] {
    const builtin = this.listBuiltin()
    const companySkills = companyId ? this.discoverCompanySkills(companyId) : []
    // company 同名覆盖 builtin
    const map = new Map<string, SkillManifest>()
    for (const m of builtin) map.set(m.id, m)
    for (const m of companySkills) map.set(m.id, m)
    return Array.from(map.values())
  }

  /**
   * 加载某个 skill 的完整内容（SKILL.md 原文 + manifest）。
   * 优先用 companyId 解析公司专属包，回退到 builtin。
   */
  load(skillId: string, companyId?: string): SkillLoadResult | null {
    if (companyId) {
      const dir = this.companySkillDir(companyId, skillId)
      if (dir && existsSync(dir)) {
        const loaded = this.readFromDir(dir, 'company', companyId)
        if (loaded && loaded.manifest.id === skillId) return loaded
      }
    }
    const built = this.builtinManifests.get(skillId)
    if (!built) return null
    return this.readFromDir(built.dir, 'builtin')
  }

  // ── 内部 ─────────────────────────────────────────────────────────────────

  private discoverBuiltinSkills() {
    const dir = this.resolveBuiltinSkillsDir()
    if (!dir) {
      this.logger.debug('[SkillRegistry] tools/skills/ not found, skipping built-in discovery')
      return
    }
    try {
      const entries = readdirSync(dir, { withFileTypes: true })
      for (const e of entries) {
        if (!e.isDirectory()) continue
        const packDir = join(dir, e.name)
        const manifest = this.parseManifest(packDir, 'builtin')
        if (!manifest) continue
        this.builtinManifests.set(manifest.id, { manifest, dir: packDir })
        this.logger.debug(`[SkillRegistry] discovered built-in skill: ${manifest.id}`)
      }
      this.logger.log(`[SkillRegistry] discovered ${this.builtinManifests.size} built-in skill(s)`)
    } catch (err: any) {
      this.logger.warn(`[SkillRegistry] discovery error: ${err.message}`)
    }
  }

  private discoverCompanySkills(companyId: string): SkillManifest[] {
    const dir = this.companySkillsRoot(companyId)
    if (!dir || !existsSync(dir)) return []
    try {
      const entries = readdirSync(dir, { withFileTypes: true })
      const list: SkillManifest[] = []
      for (const e of entries) {
        if (!e.isDirectory()) continue
        const m = this.parseManifest(join(dir, e.name), 'company', companyId)
        if (m) list.push(m)
      }
      return list
    } catch (err: any) {
      this.logger.warn(`[SkillRegistry] company skill discovery error (companyId=${companyId}): ${err.message}`)
      return []
    }
  }

  private parseManifest(packDir: string, source: 'builtin' | 'company', companyId?: string): SkillManifest | null {
    const manifestPath = join(packDir, 'manifest.json')
    if (!existsSync(manifestPath)) return null
    try {
      const raw = JSON.parse(readFileSync(manifestPath, 'utf-8')) as SkillManifest
      if (!raw.id || !raw.name || !raw.description) {
        this.logger.warn(`[SkillRegistry] invalid manifest at ${manifestPath} (missing id/name/description)`)
        return null
      }
      return { ...raw, source, companyId }
    } catch (err: any) {
      this.logger.warn(`[SkillRegistry] failed to parse ${manifestPath}: ${err.message}`)
      return null
    }
  }

  private readFromDir(packDir: string, source: 'builtin' | 'company', companyId?: string): SkillLoadResult | null {
    const manifest = this.parseManifest(packDir, source, companyId)
    if (!manifest) return null
    const skillMd = join(packDir, 'SKILL.md')
    if (!existsSync(skillMd) || !statSync(skillMd).isFile()) {
      this.logger.warn(`[SkillRegistry] skill ${manifest.id} missing SKILL.md`)
      return null
    }
    const content = readFileSync(skillMd, 'utf-8')
    return { manifest, content }
  }

  /** 从服务根往上找 tools/skills/。与 ToolRegistry 走相同路径策略。 */
  private resolveBuiltinSkillsDir(): string | null {
    const candidates = [
      join(process.cwd(), 'tools', 'skills'),
      join(__dirname, '../../../../../../tools/skills'),
      join(__dirname, '../../../../../tools/skills'),
      join(__dirname, '../../../../tools/skills'),
      join(__dirname, '../../../tools/skills'),
      join(__dirname, '../../tools/skills'),
    ]
    return candidates.find(p => existsSync(p)) ?? null
  }

  /** 公司专属 skill 包根：{workspaceRoot|cwd}/companies/{companyId}/skills/ */
  private companySkillsRoot(companyId: string): string | null {
    const root = process.env.WORKSPACE_ROOT?.replace(/\/+$/, '') ?? join(process.cwd(), 'data', 'workspace')
    const dir = join(root, 'companies', companyId, 'skills')
    return dir
  }

  private companySkillDir(companyId: string, skillId: string): string | null {
    const root = this.companySkillsRoot(companyId)
    return root ? join(root, skillId) : null
  }
}
