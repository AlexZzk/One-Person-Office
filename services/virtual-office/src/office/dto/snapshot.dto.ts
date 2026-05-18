export type PresenceState =
  | 'at-desk'
  | 'walking-to'
  | 'in-meeting'
  | 'wandering'
  | 'offline'

export type AnimationKind = 'idle' | 'walk' | 'typing' | 'talking'

export interface PresencePosition {
  x: number
  y: number
  /** 'desk' / 'walk-point' / 'meeting-seat' 任一, 描述位置来源 */
  anchorKind?: string
  anchorId?: string
}

export interface MemberPresenceDto {
  personId: string
  name: string
  cognitiveType: string
  role: string
  title: string | null

  appearance: {
    bodyAssetId: string
    bodyUri: string
    outfitAssetIds: string[]
  }

  position: PresencePosition
  state: PresenceState
  animation: AnimationKind

  /** 'idle' / 'busy' / 'reflecting' / 'wandering' / 'offline' (上游原值, 调试用) */
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean

  /** in-meeting 时所在会议室 id */
  meetingRoomId?: string
  /** walking-to 时目标 person id */
  walkingToPersonId?: string
}

export interface MeetingDto {
  roomId: string
  roomLabel: string
  chatId: string
  chatName: string
  memberIds: string[]
  lastActiveAt: string
  /** 'active' = 还在讨论; 'idle' = 已超时, 成员即将归位 */
  status: 'active' | 'idle'
}

export interface SnapshotDto {
  companyId: string
  companyName: string
  generatedAt: string

  scene: {
    id: string
    name: string
    backgroundUri: string
    layout: any   // SceneLayout - 由 asset pack 提供
  }

  members: MemberPresenceDto[]
  meetings: MeetingDto[]

  /** 服务版本 / 上游可用性 (调试用) */
  upstream: {
    company: boolean
    person: boolean
  }
}
