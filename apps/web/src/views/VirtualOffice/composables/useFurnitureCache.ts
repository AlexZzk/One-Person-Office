import client from '@/api/client'
import type { FurniturePackManifest } from '../types'

/**
 * 家具 pack manifest 简易缓存. 一次会话只 fetch 同一 furniture pack 一次.
 *
 * 失败回 null, 调用方负责跳过该件家具 (不阻塞场景渲染).
 */
const cache = new Map<string, FurniturePackManifest | null>()
const inflight = new Map<string, Promise<FurniturePackManifest | null>>()

export async function getFurniturePack(assetId: string): Promise<FurniturePackManifest | null> {
  if (cache.has(assetId)) return cache.get(assetId)!
  if (inflight.has(assetId)) return inflight.get(assetId)!

  const p = client.get(`/office/furniture/${assetId}`, { silent: true } as any)
    .then(r => {
      const pack = r.data as FurniturePackManifest
      cache.set(assetId, pack)
      return pack
    })
    .catch(() => {
      cache.set(assetId, null)
      return null
    })
    .finally(() => {
      inflight.delete(assetId)
    })

  inflight.set(assetId, p)
  return p
}

export function clearFurnitureCache() {
  cache.clear()
  inflight.clear()
}
