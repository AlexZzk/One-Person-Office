import { Injectable, Logger, NotFoundException } from '@nestjs/common'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { resolve } from 'path'
import { IStore } from '../storage/store.interface'

type SoulFileFormat = 'json' | 'markdown'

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
    const payload = {
      version: '1.0',
      source: 'generated-from-person',
      person: { id: person.id, name: person.name, role: person.role },
      soul: {
        backstory: person.backstory ?? '',
        personality: this.safeArray(person.personality),
        values: this.safeArray(person.values),
        communicationStyle: person.communicationStyle ?? '',
      },
    }
    const content = JSON.stringify(payload, null, 2)
    return this.putProfile(personId, { content, format: 'json', sourceName: 'generated' })
  }

  async resolveSoulOverride(personId: string): Promise<{
    backstory?: string
    personality?: string[]
    values?: string[]
    communicationStyle?: string
  } | null> {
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
    const section = (name: string) => {
      const r = new RegExp(`(?:^|\\n)#{1,3}\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n#{1,3}\\s|$)`, 'i')
      return content.match(r)?.[1]?.trim() ?? ''
    }
    const listFrom = (text: string) =>
      text
        .split('\n')
        .map(line => line.replace(/^\s*[-*]\s*/, '').trim())
        .filter(Boolean)

    const backstory = section('Backstory|背景|背景故事')
    const communication = section('Communication\\s*Style|沟通风格')
    const personality = listFrom(section('Personality|Traits|性格|性格特质'))
    const values = listFrom(section('Values|价值观|核心价值观'))
    return {
      ...(backstory ? { backstory } : {}),
      ...(personality.length ? { personality } : {}),
      ...(values.length ? { values } : {}),
      ...(communication ? { communicationStyle: communication } : {}),
    }
  }
}
