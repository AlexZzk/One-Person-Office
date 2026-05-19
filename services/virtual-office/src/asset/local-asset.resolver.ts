import { Injectable, Logger } from '@nestjs/common'
import { readdir, readFile, stat } from 'node:fs/promises'
import { resolve as pathResolve, join, relative, sep, normalize } from 'node:path'
import {
  AssetResolver,
  AssetKind,
  AssetPackInfo,
  AssetPackManifest,
} from './asset-resolver'

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}

/**
 * 从 services/virtual-office/assets/ 文件系统加载资产包.
 *
 * 目录约定:
 *   assets/scenes/<packId>/pack.json + background.svg + ...
 *   assets/avatars/<packId>/pack.json + body.svg + ...
 *
 * 路径安全: readAssetFile 拒绝任何路径穿越 (..) — 仅允许包目录内文件.
 */
@Injectable()
export class LocalAssetResolver implements AssetResolver {
  private readonly logger = new Logger(LocalAssetResolver.name)
  private readonly assetsRoot: string

  constructor() {
    // services/virtual-office/dist/asset/ → ../../assets
    // services/virtual-office/src/asset/  → ../../assets
    this.assetsRoot = pathResolve(__dirname, '..', '..', 'assets')
    this.logger.log(`[AssetResolver] assetsRoot=${this.assetsRoot}`)
  }

  async listPacks(kind: AssetKind): Promise<AssetPackInfo[]> {
    const subDir = ({
      scene: 'scenes',
      avatar: 'avatars',
      furniture: 'furniture',
    } as Record<AssetKind, string>)[kind]
    const dir = join(this.assetsRoot, subDir)
    let entries: string[] = []
    try {
      entries = await readdir(dir)
    } catch (err: any) {
      this.logger.warn(`[AssetResolver] listPacks ${kind} failed: ${err?.message}`)
      return []
    }
    const packs: AssetPackInfo[] = []
    for (const entry of entries) {
      const packPath = join(dir, entry)
      const s = await stat(packPath).catch(() => null)
      if (!s?.isDirectory()) continue
      const manifest = await this.readManifest(packPath)
      if (manifest && manifest.kind === kind) {
        packs.push({
          id: manifest.id,
          kind: manifest.kind,
          name: manifest.name,
          version: manifest.version,
          creator: manifest.creator,
          license: manifest.license,
          sourceCredit: manifest.sourceCredit,
          previewUri: manifest.previewUri,
        })
      }
    }
    return packs
  }

  async getPack(packId: string): Promise<AssetPackManifest | null> {
    // packId 在 scenes / avatars / furniture 三个子目录里查
    for (const sub of ['scenes', 'avatars', 'furniture']) {
      const packPath = join(this.assetsRoot, sub, packId)
      const s = await stat(packPath).catch(() => null)
      if (!s?.isDirectory()) continue
      const manifest = await this.readManifest(packPath)
      if (manifest && manifest.id === packId) return manifest
    }
    return null
  }

  resolveAssetUri(packId: string, relativePath: string): string {
    // 返回前端可访问的 URL; 经过 gateway 时是 /api/office/asset-file/<packId>/<path>
    // 直连本服务时是 /office/asset-file/<packId>/<path>
    return `/office/asset-file/${encodeURIComponent(packId)}/${relativePath.split('/').map(encodeURIComponent).join('/')}`
  }

  async readAssetFile(packId: string, relativePath: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    // 1. 路径白名单 + 防穿越
    if (!/^[A-Za-z0-9_.-]+$/.test(packId)) return null
    const safeRel = normalize(relativePath).replace(/^[/\\]+/, '')
    if (safeRel.split(sep).some(seg => seg === '..' || seg.startsWith('.'))) return null
    if (safeRel === 'pack.json') {
      // pack.json 直接走 GET /office/scenes/:id, 不通过文件端点暴露
      return null
    }

    for (const sub of ['scenes', 'avatars', 'furniture']) {
      const packPath = join(this.assetsRoot, sub, packId)
      const filePath = join(packPath, safeRel)
      // 二次确认: 文件路径必须仍在包目录内
      const rel = relative(packPath, filePath)
      if (rel.startsWith('..') || rel === '') continue
      const s = await stat(filePath).catch(() => null)
      if (!s?.isFile()) continue
      const buffer = await readFile(filePath)
      const ext = safeRel.slice(safeRel.lastIndexOf('.')).toLowerCase()
      return { buffer, contentType: CONTENT_TYPES[ext] ?? 'application/octet-stream' }
    }
    return null
  }

  private async readManifest(packPath: string): Promise<AssetPackManifest | null> {
    try {
      const text = await readFile(join(packPath, 'pack.json'), 'utf-8')
      const json = JSON.parse(text)
      const packId = json.id
      if (!packId) return null

      // 计算 pack 内所有可访问相对路径 (浅扫一层 + 一层子目录)
      const files = await this.listPackFiles(packPath)

      const manifest: AssetPackManifest = {
        id: packId,
        kind: json.kind,
        name: json.name ?? packId,
        version: json.version ?? '0.0.0',
        creator: json.creator ?? null,
        license: json.license ?? null,
        sourceCredit: json.sourceCredit ?? null,
        previewUri: json.preview ? this.resolveAssetUri(packId, json.preview) : null,
        ...(json.background && { background: this.resolveAssetUri(packId, json.background) }),
        ...(json.layout && { layout: this.expandSceneLayout(json.layout) }),
        ...(json.spriteSheet && { spriteSheet: json.spriteSheet }),
        ...(json.sprite && {
          sprite: {
            ...json.sprite,
            // 单图 furniture: image 路径转成完整 uri
            image: this.resolveAssetUri(packId, json.sprite.image),
          },
        }),
        ownership: json.ownership ?? { owner: null, tradable: false },
        files: files.map(f => this.resolveAssetUri(packId, f)),
      }
      return manifest
    } catch (err: any) {
      this.logger.warn(`[AssetResolver] readManifest ${packPath} failed: ${err?.message}`)
      return null
    }
  }

  /**
   * Scene 的 layout.furniture[] 用 assetId 引用家具包. 这里保持原样透传 —
   * 真正去解析家具贴图由前端按需 fetch /office/furniture/:id (节省首屏体积).
   * 这里只是把 layout 原结构返回, 顺手做基本字段防御.
   */
  private expandSceneLayout(layout: any) {
    return {
      width: Number(layout?.width) || 1280,
      height: Number(layout?.height) || 800,
      tileSize: Number(layout?.tileSize) || 32,
      rooms: Array.isArray(layout?.rooms) ? layout.rooms : [],
      anchors: Array.isArray(layout?.anchors) ? layout.anchors : [],
      furniture: Array.isArray(layout?.furniture) ? layout.furniture : [],
    }
  }

  private async listPackFiles(packPath: string, prefix = '', depth = 0): Promise<string[]> {
    if (depth > 2) return [] // 防御性, 不递归过深
    const out: string[] = []
    const entries = await readdir(packPath, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const childPath = join(packPath, e.name)
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isFile()) {
        if (e.name !== 'pack.json') out.push(rel)
      } else if (e.isDirectory()) {
        const sub = await this.listPackFiles(childPath, rel, depth + 1)
        out.push(...sub)
      }
    }
    return out
  }
}
