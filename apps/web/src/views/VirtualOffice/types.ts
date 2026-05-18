// 与 services/virtual-office/src/office/dto/snapshot.dto.ts 保持一致
// (前端不直接 import 后端类型, 避免跨服务耦合, 本地复制一份)

export type PresenceState = 'at-desk' | 'walking-to' | 'in-meeting' | 'wandering' | 'offline'
export type AnimationKind = 'idle' | 'walk' | 'typing' | 'talking'

export interface PresencePosition {
  x: number
  y: number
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
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean
  meetingRoomId?: string
  walkingToPersonId?: string
}

export interface MeetingDto {
  roomId: string
  roomLabel: string
  chatId: string
  chatName: string
  memberIds: string[]
  lastActiveAt: string
  status: 'active' | 'idle'
}

export interface SceneRoom {
  id: string
  kind: 'work-area' | 'meeting' | 'tea-room' | 'lounge'
  bounds: { x: number; y: number; w: number; h: number }
  label?: string
  capacity?: number
}

export interface SceneLayout {
  width: number
  height: number
  tileSize?: number
  rooms: SceneRoom[]
  anchors: Array<{ id: string; x: number; y: number; kind: string; roomId?: string }>
}

export interface SnapshotDto {
  companyId: string
  companyName: string
  generatedAt: string
  scene: {
    id: string
    name: string
    backgroundUri: string
    layout: SceneLayout
  }
  members: MemberPresenceDto[]
  meetings: MeetingDto[]
  upstream: { company: boolean; person: boolean }
}
