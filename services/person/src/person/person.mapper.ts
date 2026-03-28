import type { Cognition, Person, Skill } from '@claw/data-access'
import type {
  ActivityStatus,
  Cognition as CognitionDto,
  CognitiveType,
  PersonDTO,
  PersonStatus,
  SkillType,
} from '@claw/shared'

type PersonWithRelations = Person & {
  skills: Skill[]
  cognition: Cognition | null
}

export function toSkillDto(s: Skill) {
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

export function toCognitionDto(c: Cognition): CognitionDto {
  if (c.mode === 'LLM') {
    return {
      mode: 'LLM',
      llm: {
        provider: c.llmProvider ?? '',
        model: c.llmModel ?? '',
        hasCredential: !!c.llmToken,
      },
    }
  }
  return {
    mode: 'RULE',
    rule: {
      ruleEngine: c.ruleConfig ?? '',
    },
  }
}

export function toPersonDto(person: PersonWithRelations): PersonDTO {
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
