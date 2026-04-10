import { Injectable, Logger, NotFoundException } from '@nestjs/common'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { resolve } from 'path'
import { IStore } from '../storage/store.interface'

type SoulFileFormat = 'json' | 'markdown'
type SoulOverride = {
  backstory?: string
  personality?: string[]
  values?: string[]
  communicationStyle?: string
}

export interface SoulProfilePayload {
  content: string
  format?: SoulFileFormat
  sourceName?: string
}

@Injectable()
export class SoulProfileService {
  private readonly logger = new Logger(SoulProfileService.name)
  private readonly rootDir = resolve(process.env.SOUL_PROFILE_DIR ?? './data/souls')

  constructor(private readonly store: IStore) {}

  private profilePath(personId: string, format: SoulFileFormat) {
    const ext = format === 'json' ? 'json' : 'md'
    return resolve(this.rootDir, `${personId}.${ext}`)
  }

  private async ensurePerson(personId: string) {
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)
    return person
  }

  async getProfile(personId: string) {
    await this.ensurePerson(personId)
    const jsonPath = this.profilePath(personId, 'json')
    const mdPath = this.profilePath(personId, 'markdown')

    try {
      const content = await readFile(jsonPath, 'utf8')
      return { exists: true, format: 'json' as const, path: jsonPath, content }
    } catch {}

    try {
      const content = await readFile(mdPath, 'utf8')
      return { exists: true, format: 'markdown' as const, path: mdPath, content }
    } catch {}

    return { exists: false as const, format: null, path: null, content: null }
  }

  async putProfile(personId: string, payload: SoulProfilePayload) {
    await this.ensurePerson(personId)
    const format: SoulFileFormat = payload.format ?? 'markdown'
    const path = this.profilePath(personId, format)
    await mkdir(this.rootDir, { recursive: true })
    await writeFile(path, payload.content, 'utf8')
    // ensure only one active file
    const otherPath = this.profilePath(personId, format === 'json' ? 'markdown' : 'json')
    await rm(otherPath, { force: true })
    this.logger.log(`[SOUL] saved profile person=${personId} format=${format} source=${payload.sourceName ?? 'manual'}`)
    return { exists: true, format, path }
  }

  async deleteProfile(personId: string) {
    await this.ensurePerson(personId)
    await rm(this.profilePath(personId, 'json'), { force: true })
    await rm(this.profilePath(personId, 'markdown'), { force: true })
  }

  async generateFromPerson(personId: string) {
    const person = await this.ensurePerson(personId)
    const personality = this.safeArray(person.personality)
    const values = this.safeArray(person.values)
    const displayName = person.name || `person-${person.id.slice(0, 6)}`
    const profileName = this.toSoulProfileName(displayName)

    const description = person.backstory?.trim() || `${displayName} 的 SOUL 定义（系统自动生成）`
    const lines = [
      '---',
      `name: ${profileName}`,
      'description: |',
      ...description.split('\n').map(line => `  ${line}`),
      '---',
      '',
      `# ${displayName} · SOUL`,
      '',
      '## 身份卡',
      `- 名称：${displayName}`,
      `- 职能：${person.role || '未设置'}`,
      '',
      '## 核心心智模型',
      ...(personality.length ? personality.map(item => `- ${item}`) : ['- 务实', '- 目标导向']),
      '',
      '## 决策启发式',
      ...(values.length ? values.map(item => `- ${item}`) : ['- 先澄清目标，再执行']),
      '',
      '## 表达DNA',
      person.communicationStyle?.trim() || '简洁清晰，先结论后解释。',
      '',
      '## 使用说明',
      `当用户提及与「${displayName}」相关的视角、方法或风格时激活。`,
      '',
    ]

    const content = lines.join('\n')
    return this.putProfile(personId, { content, format: 'markdown', sourceName: 'generated' })
  }

  async resolveSoulOverride(personId: string): Promise<SoulOverride | null> {
    const profile = await this.getProfile(personId)
    if (!profile.exists || !profile.content || !profile.format) return null
    try {
      if (profile.format === 'json') return this.parseJson(profile.content)
      return this.parseMarkdown(profile.content)
    } catch (err: any) {
      this.logger.warn(`[SOUL] parse failed person=${personId}: ${err?.message}`)
      return null
    }
  }

  private safeArray(raw: string): string[] {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.map(v => String(v)) : []
    } catch {
      return []
    }
  }

  private parseJson(content: string) {
    const raw = JSON.parse(content) as any
    const soul = raw?.soul ?? raw
    return {
      backstory: typeof soul.backstory === 'string' ? soul.backstory : undefined,
      personality: Array.isArray(soul.personality) ? soul.personality.map((v: any) => String(v)) : undefined,
      values: Array.isArray(soul.values) ? soul.values.map((v: any) => String(v)) : undefined,
      communicationStyle: typeof soul.communicationStyle === 'string' ? soul.communicationStyle : undefined,
    }
  }

  private parseMarkdown(content: string) {
    const { meta, body } = this.parseFrontMatter(content)
    const backstory = this.readSection(body, 'Backstory|背景|背景故事')
    const communication = this.readSection(body, 'Communication\\s*Style|沟通风格')
    const personality = this.listFrom(this.readSection(body, 'Personality|Traits|性格|性格特质'))
    const values = this.listFrom(this.readSection(body, 'Values|价值观|核心价值观'))

    if (backstory || communication || personality.length || values.length) {
      return {
        ...(backstory ? { backstory } : {}),
        ...(personality.length ? { personality } : {}),
        ...(values.length ? { values } : {}),
        ...(communication ? { communicationStyle: communication } : {}),
      }
    }

    // 兼容 Skill 型 SOUL（如 github 开源 skill 定义）
    return this.parseSkillStyleMarkdown(body, meta)
  }

  private parseFrontMatter(content: string): { meta: Record<string, string>; body: string } {
    const frontMatterMatch = content.match(/^---\n([\s\S]*?)\n---\n?/)
    if (!frontMatterMatch) return { meta: {}, body: content }
    const raw = frontMatterMatch[1]
    const lines = raw.split('\n')
    const meta: Record<string, string> = {}
    let i = 0

    while (i < lines.length) {
      const line = lines[i]
      const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
      if (!match) { i += 1; continue }
      const key = match[1]
      const value = match[2]
      if (value === '|') {
        const block: string[] = []
        i += 1
        while (i < lines.length && (/^\s{2,}/.test(lines[i]) || lines[i] === '')) {
          block.push(lines[i].replace(/^\s{0,2}/, ''))
          i += 1
        }
        meta[key] = block.join('\n').trim()
        continue
      }
      meta[key] = value.trim().replace(/^['"]|['"]$/g, '')
      i += 1
    }

    return { meta, body: content.slice(frontMatterMatch[0].length) }
  }

  private parseSkillStyleMarkdown(body: string, meta: Record<string, string>): SoulOverride {
    const identity = this.readSection(body, '身份卡|Who\\s*I\\s*Am')
    const models = this.readSection(body, '核心心智模型|Core\\s*Mental\\s*Models')
    const expression = this.readSection(body, '表达DNA|Expression\\s*DNA|角色扮演规则|Roleplay\\s*Rules')
    const heuristics = this.readSection(body, '决策启发式|Decision\\s*Heuristics')
    const valuesSection = this.readSection(body, '价值观与反模式|Values|追求|拒绝')
    const usage = this.readSection(body, '使用说明|Usage|回答工作流|Agentic\\s*Protocol')

    const backstoryParts = [meta.description, identity, models].filter(Boolean)
    const communicationParts = [expression, usage].filter(Boolean)
    const personality = this.unique([
      ...(meta.name ? [meta.name] : []),
      ...this.listFrom(expression),
      ...this.listFrom(models),
    ]).slice(0, 24)
    const values = this.unique([
      ...this.listFrom(heuristics),
      ...this.listFrom(valuesSection),
    ]).slice(0, 24)

    return {
      ...(backstoryParts.length ? { backstory: backstoryParts.join('\n\n') } : {}),
      ...(personality.length ? { personality } : {}),
      ...(values.length ? { values } : {}),
      ...(communicationParts.length ? { communicationStyle: communicationParts.join('\n\n') } : {}),
    }
  }

  private readSection(content: string, name: string) {
    const r = new RegExp(`(?:^|\\n)#{1,3}\\s*(${name})\\s*\\n([\\s\\S]*?)(?=\\n#{1,3}\\s|$)`, 'i')
    return content.match(r)?.[2]?.trim() ?? ''
  }

  private listFrom(text: string) {
    return text
      .split('\n')
      .map(line => line.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim())
      .filter(Boolean)
  }

  private unique(items: string[]) {
    return Array.from(new Set(items.map(v => v.trim()).filter(Boolean)))
  }

  private toSoulProfileName(name: string) {
    const normalized = name
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '')
    return normalized || 'person-soul'
  }
}
