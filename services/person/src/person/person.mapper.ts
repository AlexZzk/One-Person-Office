import type {
  ActivityStatus,
  Cognition as CognitionDto,
  CognitiveType,
  PersonDTO,
  PersonStatus,
  SkillType,
} from '@claw/shared'

// ─── Inline DB types (mirror Prisma schema) ───────────────────────────────────
// We define these inline rather than importing from @claw/data-access to avoid
// Prisma's pnpm virtual-store path resolution issue with TypeScript.

type DbCognition = {
  id: string
  updatedAt: Date
  mode: string
  modelSource: string
  llmProvider: string | null
  llmModel: string | null
  llmToken: string | null
  llmTokenOwnerId: string | null
  customBaseUrl: string | null
  customModelAlias: string | null
  customSkipSsl: boolean
  customBypassProxy: boolean
  watchProvider: string | null
  watchModel: string | null
  watchToken: string | null
  watchBaseUrl: string | null
  ruleConfig: string | null
  personId: string
}

type DbSkill = {
  id: string
  name: string
  type: string
  proficiency: number
  description: string | null
  acquiredAt: Date
  updatedAt: Date
  personId: string
}

type DbPerson = {
  id: string
  cognitiveType: string
  status: string
  isTransferable: boolean
  name: string
  role: string
  avatarAssetId: string | null
  backstory: string | null
  personality: string
  values: string
  communicationStyle: string | null
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean
  lastSeenAt: Date | null
  locationX: number | null
  locationY: number | null
  locationRoomId: string | null
  episodicMemoryNs: string | null
  semanticMemoryNs: string | null
  createdAt: Date
  updatedAt: Date
}

type DbPersonWithRelations = DbPerson & {
  skills: DbSkill[]
  cognition: DbCognition | null
}

// ─── Mappers ──────────────────────────────────────────────────────────────────

export function toSkillDto(s: DbSkill) {
  return {
    id: s.id,
    name: s.name,
    type: s.type as SkillType,
    proficiency: s.proficiency,
    ...(s.description && { description: s.description }),
    acquiredAt: s.acquiredAt,
    updatedAt: s.updatedAt,
  }
}

export function toCognitionDto(c: DbCognition): CognitionDto {
  const modelSource = (c.modelSource ?? 'personal') as 'company' | 'personal'

  if (c.mode === 'LLM') {
    const result: CognitionDto = {
      mode: 'LLM',
      modelSource,
      llm: {
        provider: c.llmProvider ?? '',
        model: c.llmModel ?? '',
        hasCredential: !!c.llmToken,
        ...(c.customModelAlias && { modelAlias: c.customModelAlias }),
        ...(c.customBaseUrl && { hasCustomUrl: true }),
      },
    }
    if (c.watchProvider) {
      result.watchLLM = {
        provider: c.watchProvider,
        model: c.watchModel ?? '',
        hasCredential: !!c.watchToken,
        ...(c.watchBaseUrl && { hasCustomUrl: true }),
      }
    }
    return result
  }

  return {
    mode: 'RULE',
    modelSource,
    rule: { ruleEngine: c.ruleConfig ?? '' },
  }
}

export function toPersonDto(person: DbPersonWithRelations): PersonDTO {
  return {
    id: person.id,
    cognitiveType: person.cognitiveType as CognitiveType,
    status: person.status as PersonStatus,
    isTransferable: person.isTransferable,

    identity: {
      name: person.name,
      role: person.role,
      ...(person.avatarAssetId && { avatarAssetId: person.avatarAssetId }),
    },

    soul: {
      ...(person.backstory && { backstory: person.backstory }),
      personality: JSON.parse(person.personality) as string[],
      values: JSON.parse(person.values) as string[],
      ...(person.communicationStyle && { communicationStyle: person.communicationStyle }),
    },

    skills: person.skills.map(toSkillDto),

    ...(person.cognition && { cognition: toCognitionDto(person.cognition) }),

    state: {
      activityStatus: person.activityStatus as ActivityStatus,
      ...(person.currentActivity && { currentActivity: person.currentActivity }),
      isOnline: person.isOnline,
      ...(person.lastSeenAt && { lastSeenAt: person.lastSeenAt }),
      ...(person.locationX != null && {
        location: {
          x: person.locationX,
          y: person.locationY!,
          ...(person.locationRoomId && { roomId: person.locationRoomId }),
        },
      }),
    },

    createdAt: person.createdAt,
    updatedAt: person.updatedAt,
  }
}
