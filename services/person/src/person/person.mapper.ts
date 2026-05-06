import type {
  ActivityStatus,
  Cognition as CognitionDto,
  CognitiveType,
  PersonDTO,
  PersonStatus,
  SkillType,
} from '@claw/shared'
import type { DbCognition, DbPersonWithRelations, DbSkill } from '../storage/types'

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

  // Phase E2: Embedding config (only if at least provider+model configured)
  const embeddingConfig = c.embeddingProvider && c.embeddingModel
    ? {
        provider: c.embeddingProvider,
        model: c.embeddingModel,
        hasCredential: !!c.embeddingToken,
        ...(c.embeddingBaseUrl && { baseUrl: c.embeddingBaseUrl }),
      }
    : undefined

  if (c.mode === 'LLM') {
    const result: CognitionDto = {
      mode: 'LLM',
      modelSource,
      llm: {
        provider: c.llmProvider ?? '',
        model: c.llmModel ?? '',
        hasCredential: !!c.llmToken,
        ...(c.customModelAlias && { modelAlias: c.customModelAlias }),
        ...(c.customBaseUrl && { customBaseUrl: c.customBaseUrl, hasCustomUrl: true }),
        hasCustomAuthToken: !!c.customAuthToken,
        skipSsl: c.customSkipSsl,
        bypassProxy: c.customBypassProxy,
        ...(c.customNoProxy && { noProxy: c.customNoProxy }),
        ...(c.llmTimeoutMs !== null && c.llmTimeoutMs !== undefined && { llmTimeoutMs: c.llmTimeoutMs }),
        ...(c.llmMaxTokens !== null && c.llmMaxTokens !== undefined && { llmMaxTokens: c.llmMaxTokens }),
      },
      ...(embeddingConfig && { embedding: embeddingConfig }),
    }
    if (c.watchProvider) {
      result.watchLLM = {
        provider: c.watchProvider,
        model: c.watchModel ?? '',
        hasCredential: !!c.watchToken,
        ...(c.watchBaseUrl && { customBaseUrl: c.watchBaseUrl, hasCustomUrl: true }),
      }
    }
    return result
  }

  return {
    mode: 'RULE',
    modelSource,
    rule: { ruleEngine: c.ruleConfig ?? '' },
    ...(embeddingConfig && { embedding: embeddingConfig }),
  }
}

export function toPersonDto(person: DbPersonWithRelations): PersonDTO {
  return {
    id: person.id,
    cognitiveType: person.cognitiveType as CognitiveType,
    status: person.status as PersonStatus,
    isTransferable: person.isTransferable,
    memoryEnabled: person.memoryEnabled ?? false,
    reflectionEnabled: person.reflectionEnabled ?? false,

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
