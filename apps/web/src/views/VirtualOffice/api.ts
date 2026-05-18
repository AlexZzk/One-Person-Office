import client from '@/api/client'
import type { SnapshotDto } from './types'

/**
 * 虚拟办公室服务 (端口 8084 via gateway) 的客户端.
 *
 * 所有请求都加 silent=true: 服务不可达 / 5xx 时, ChatView 主流程不弹全局 toast,
 * 由 VirtualOfficeView 自己显示 OfflineBanner.
 */

export async function getOfficeHealth(): Promise<boolean> {
  try {
    const r = await client.get('/office/health', { timeout: 1500, silent: true } as any)
    return r.data?.status === 'ok'
  } catch {
    return false
  }
}

export function getSnapshot(companyId: string): Promise<SnapshotDto> {
  return client.get<SnapshotDto>(
    `/office/companies/${companyId}/snapshot`,
    { silent: true } as any,
  ).then(r => r.data)
}

export interface OfficeConfigDto {
  companyId: string
  activeSceneId: string
  deskAssignments: Record<string, string>
  personAppearance: Record<string, { bodyAssetId: string; outfitAssetIds: string[] }>
  meetingIdleTimeoutMin: number
}

export function getOfficeConfig(companyId: string): Promise<OfficeConfigDto> {
  return client.get<OfficeConfigDto>(
    `/office/companies/${companyId}/config`,
    { silent: true } as any,
  ).then(r => r.data)
}

export function updateOfficeConfig(companyId: string, patch: Partial<OfficeConfigDto>) {
  return client.patch<OfficeConfigDto>(
    `/office/companies/${companyId}/config`,
    patch,
    { silent: true } as any,
  ).then(r => r.data)
}

export interface ScenePackInfo {
  id: string
  name: string
  previewUri: string | null
  license?: string | null
  creator?: string | null
}

export function listScenes(): Promise<ScenePackInfo[]> {
  return client.get<ScenePackInfo[]>('/office/scenes', { silent: true } as any).then(r => r.data)
}

export function listAvatars(): Promise<ScenePackInfo[]> {
  return client.get<ScenePackInfo[]>('/office/avatars', { silent: true } as any).then(r => r.data)
}
