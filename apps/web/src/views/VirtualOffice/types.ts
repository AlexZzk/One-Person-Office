// 与 services/virtual-office/src/office/dto/snapshot.dto.ts 保持一致
// (前端不直接 import 后端类型, 避免跨服务耦合, 本地复制一份)

/**
 * 后端 resolveAssetUri 返回的是 '/office/asset-file/...' (不带 /api 前缀);
 * 前端 PixiJS 直接 fetch 时需要走 Vite proxy 的 /api 前缀, 此函数统一拼前缀.
 * Production 部署如果 gateway 暴露在不同前缀, 改这一处就够.
 */
export function apiUrl(officePath: string): string {
  if (!officePath) return officePath
  if (officePath.startsWith('http')) return officePath
  if (officePath.startsWith('/api/')) return officePath
  return `/api${officePath.startsWith('/') ? '' : '/'}${officePath}`
}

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

export interface SceneFurniturePlacement {
  assetId: string
  x: number
  y: number
  scale?: number
  rotation?: number
  flipX?: boolean
  z?: number
}

export interface SceneLayout {
  width: number
  height: number
  tileSize?: number
  rooms: SceneRoom[]
  anchors: Array<{ id: string; x: number; y: number; kind: string; roomId?: string }>
  furniture?: SceneFurniturePlacement[]
}

export interface FurniturePackManifest {
  id: string
  kind: 'furniture'
  name: string
  sprite?: {
    image: string       // 完整 URI (后端已 resolveAssetUri 过); 仍需 apiUrl 包前缀
    width: number
    height: number
    anchorX: number
    anchorY: number
  }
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
