/**
 * 资产解析层 — Web3 准备的关键抽象
 *
 * 当前阶段: LocalAssetResolver 从 services/virtual-office/assets/ 读取 pack.
 * 未来阶段: Web3AssetResolver 从链上 / IPFS 解析, 不动渲染端代码.
 *
 * 一个 AssetPack 是一个目录, 含:
 *   pack.json     — 清单 (id / kind / layout / 文件列表 / ownership)
 *   *.png / *.svg — 实际资源文件
 *   preview.png   — 缩略图 (可选, 市场列表用)
 *
 * 解析后, 渲染端通过 resolveAssetUri(packId, relativePath) 拿到一个 URL,
 * 该 URL 由本服务的 /office/asset-file/:packId/* 端点静态托管.
 */

export type AssetKind = 'scene' | 'avatar' | 'furniture'

export interface AssetPackInfo {
  id: string
  kind: AssetKind
  name: string
  version: string
  creator: string | null
  license: string | null
  sourceCredit: string | null
  previewUri: string | null
}

export interface AssetPackManifest extends AssetPackInfo {
  background?: string                 // scene: 主背景图相对路径
  layout?: SceneLayout                // scene: 房间布局
  spriteSheet?: AvatarSpriteSheet     // avatar: sprite 切帧定义
  sprite?: FurnitureSprite            // furniture: 单件家具贴图描述
  ownership: AssetOwnership
  files: string[]                     // pack 内所有可访问相对路径 (供前端 prefetch)
}

export interface SceneLayout {
  width: number
  height: number
  tileSize?: number
  rooms: SceneRoom[]
  /** 命名锚点; deskAssignments 引用这里的 id */
  anchors: SceneAnchor[]
  /** Gather Town 风家具摆放 — 每件家具是独立 AssetPack (kind='furniture'). */
  furniture?: SceneFurniturePlacement[]
}

/** 在场景中摆一件家具 (引用 AssetPack id, 可缩放 / 旋转 / 翻转). */
export interface SceneFurniturePlacement {
  /** kind='furniture' 的 AssetPack id, 例 'furniture-desk-standard' */
  assetId: string
  /** 摆放坐标 (像素, 左上角原点) */
  x: number
  y: number
  /** 渲染缩放, 默认 1 */
  scale?: number
  /** 旋转角度 (度), 默认 0 */
  rotation?: number
  /** 水平翻转, 默认 false */
  flipX?: boolean
  /** 渲染 z-index 微调 (-100 ~ 100), 默认 0; 默认家具均在 avatar 下方 */
  z?: number
}

export interface SceneRoom {
  id: string
  kind: 'work-area' | 'meeting' | 'tea-room' | 'lounge'
  bounds: { x: number; y: number; w: number; h: number }
  label?: string
  capacity?: number
}

export interface SceneAnchor {
  id: string
  x: number
  y: number
  /** 'desk' = 工位; 'walk-point' = 漫步点; 'meeting-seat' = 会议室座位 */
  kind: 'desk' | 'walk-point' | 'meeting-seat'
  /** meeting-seat 时绑定到哪个 room */
  roomId?: string
}

export interface AvatarSpriteSheet {
  frameWidth: number
  frameHeight: number
  /**
   * 4 种动画状态, 各占一行;
   * 每行 4 帧, 用于循环播放.
   */
  animations: {
    idle: { row: number; frames: number }
    walk: { row: number; frames: number }
    typing: { row: number; frames: number }
    talking: { row: number; frames: number }
  }
}

/** 家具单件贴图描述. 当前只支持单帧静态贴图; 后续可扩 sprite sheet (e.g. 旋转风扇). */
export interface FurnitureSprite {
  /** 主图相对路径 */
  image: string
  /** 实际宽高 (像素), 用于场景摆放定位 */
  width: number
  height: number
  /** 锚点 (0~1 的比例; 0.5,1 = 底部居中, 适合"贴地"家具) */
  anchorX: number
  anchorY: number
}

export interface AssetOwnership {
  /** Web3 阶段: 钱包地址 / personId; 当前阶段填 null = 公共 */
  owner: string | null
  /** 是否允许交易 (Web3 阶段意义) */
  tradable: boolean
  chain?: string
  contractAddress?: string
  tokenId?: string
}

// ─── Resolver Interface ──────────────────────────────────────────────────────

export interface AssetResolver {
  listPacks(kind: AssetKind): Promise<AssetPackInfo[]>
  getPack(packId: string): Promise<AssetPackManifest | null>
  /** 返回一个能直接被前端 <img>/PixiJS 访问的 URI */
  resolveAssetUri(packId: string, relativePath: string): string
  /** 取实际文件 buffer + content-type (controller 静态托管用) */
  readAssetFile(packId: string, relativePath: string): Promise<{ buffer: Buffer; contentType: string } | null>
}
