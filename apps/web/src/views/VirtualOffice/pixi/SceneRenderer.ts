import {
  Application,
  Container,
  Sprite,
  Texture,
  Assets,
  Graphics,
  Text,
  TextStyle,
} from 'pixi.js'
import type { SnapshotDto, MemberPresenceDto, SceneFurniturePlacement } from '../types'
import { apiUrl } from '../types'
import { getFurniturePack } from '../composables/useFurnitureCache'

interface RendererCallbacks {
  onMemberClick?: (member: MemberPresenceDto) => void
}

/**
 * PixiJS 渲染层. 与 Vue 解耦, 通过 setSnapshot(snap) 接收新状态.
 *
 * 关键 invariant:
 *   - destroy() 后 PIXI Application 完全释放, ResizeObserver 取消, 主应用安全
 *   - 资源加载失败 (e.g. SVG 解析错误) 不会抛到 Vue 层, 仅 console.warn
 *   - 头像位置变化时插值移动, 不瞬移
 */
export class SceneRenderer {
  private app: Application | null = null
  private bgSprite: Sprite | null = null
  private roomLayer = new Container()
  private furnitureLayer = new Container()
  private avatarLayer = new Container()
  private overlayLayer = new Container()
  private avatars = new Map<string, AvatarSprite>()
  private destroyed = false
  private currentSceneId = ''
  private callbacks: RendererCallbacks = {}

  async init(parent: HTMLElement, callbacks?: RendererCallbacks): Promise<void> {
    this.callbacks = callbacks ?? {}
    this.app = new Application()
    await this.app.init({
      width: 1280,
      height: 800,
      background: 0x1a1d24,
      antialias: false, // 像素风
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    })
    // PIXI v8 把 canvas 暴露为 .canvas
    const canvas = (this.app as any).canvas as HTMLCanvasElement
    canvas.style.imageRendering = 'pixelated'
    canvas.style.maxWidth = '100%'
    canvas.style.height = 'auto'
    canvas.style.display = 'block'
    parent.appendChild(canvas)

    // 渲染顺序: bg < furniture < room overlay < avatar < text overlay
    this.app.stage.addChild(this.furnitureLayer)
    this.app.stage.addChild(this.roomLayer)
    this.app.stage.addChild(this.avatarLayer)
    this.app.stage.addChild(this.overlayLayer)
  }

  destroy() {
    this.destroyed = true
    if (this.app) {
      try { this.app.destroy({ removeView: true }, { children: true }) } catch { /* swallow */ }
      this.app = null
    }
    this.avatars.clear()
    this.furnitureLayer.removeChildren()
  }

  async setSnapshot(snap: SnapshotDto) {
    if (!this.app || this.destroyed) return

    // 场景变了 → 重新加载背景 + 重摆家具
    if (snap.scene.id !== this.currentSceneId) {
      this.currentSceneId = snap.scene.id
      await this.loadBackground(apiUrl(snap.scene.backgroundUri))
      await this.loadFurniture(snap.scene.layout.furniture ?? [])
      this.drawRoomOverlays(snap)
    } else {
      // 仅刷新房间高亮 (活跃会议室)
      this.drawRoomOverlays(snap)
    }

    // 头像增量更新
    const seen = new Set<string>()
    for (const m of snap.members) {
      seen.add(m.personId)
      let avatar = this.avatars.get(m.personId)
      if (!avatar) {
        avatar = await AvatarSprite.create(m, () => this.callbacks.onMemberClick?.(m))
        this.avatarLayer.addChild(avatar.container)
        this.avatars.set(m.personId, avatar)
      } else {
        avatar.callback = () => this.callbacks.onMemberClick?.(m)
      }
      avatar.update(m)
    }
    // 离开的成员 → 移除
    for (const [pid, av] of this.avatars) {
      if (!seen.has(pid)) {
        this.avatarLayer.removeChild(av.container)
        av.destroy()
        this.avatars.delete(pid)
      }
    }
  }

  /**
   * 把场景里所有 furniture 摆放渲染到 furnitureLayer.
   * 每件家具是一个独立 AssetPack (kind='furniture'), 通过 manifest.sprite 拿到
   * 实际贴图 + 锚点; 失败的家具仅 console.warn, 不阻塞场景渲染.
   */
  private async loadFurniture(placements: SceneFurniturePlacement[]) {
    this.furnitureLayer.removeChildren()
    if (!placements.length) return

    // 并行加载所有 manifest + 贴图
    const items = await Promise.all(placements.map(async (p) => {
      const pack = await getFurniturePack(p.assetId).catch(() => null)
      if (!pack?.sprite) return null
      const url = apiUrl(pack.sprite.image)
      const tex = await Assets.load(url).catch((err) => {
        console.warn(`[SceneRenderer] furniture texture failed: ${url}`, err)
        return null
      }) as Texture | null
      if (!tex) return null
      return { placement: p, pack, texture: tex }
    }))

    // 按 (y, z) 排序: y 大的更靠下, 视觉上更前; z 微调用
    items
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => (a.placement.y + (a.placement.z ?? 0)) - (b.placement.y + (b.placement.z ?? 0)))
      .forEach(({ placement, pack, texture }) => {
        const sprite = new Sprite(texture)
        const ax = pack.sprite!.anchorX
        const ay = pack.sprite!.anchorY
        sprite.anchor.set(ax, ay)
        sprite.x = placement.x
        sprite.y = placement.y
        if (placement.scale) sprite.scale.set(placement.scale)
        if (placement.rotation) sprite.angle = placement.rotation
        if (placement.flipX) sprite.scale.x = -(sprite.scale.x || 1)
        this.furnitureLayer.addChild(sprite)
      })
  }

  private async loadBackground(uri: string) {
    if (!this.app || !uri) return
    try {
      // Texture.from 失败时返回空贴图; Assets.load 会缓存
      const texture: Texture = await Assets.load(uri)
      if (this.bgSprite) {
        this.app.stage.removeChild(this.bgSprite)
        this.bgSprite.destroy()
      }
      this.bgSprite = new Sprite(texture)
      this.bgSprite.zIndex = -10
      this.app.stage.addChildAt(this.bgSprite, 0)
    } catch (err) {
      console.warn('[SceneRenderer] background load failed:', err)
    }
  }

  private drawRoomOverlays(snap: SnapshotDto) {
    this.roomLayer.removeChildren()
    const activeRoomIds = new Set(snap.meetings.filter(m => m.status === 'active').map(m => m.roomId))
    for (const room of snap.scene.layout.rooms) {
      const g = new Graphics()
      if (activeRoomIds.has(room.id)) {
        // 高亮: 黄色描边 + 半透明填充, 提示有进行中会议
        g.rect(room.bounds.x, room.bounds.y, room.bounds.w, room.bounds.h)
          .stroke({ width: 3, color: 0xffd54a, alignment: 0 })
          .fill({ color: 0xffd54a, alpha: 0.06 })

        const meeting = snap.meetings.find(m => m.roomId === room.id)
        if (meeting) {
          const style = new TextStyle({
            fill: 0xffd54a, fontFamily: 'monospace', fontSize: 12, fontWeight: 'bold',
          })
          const t = new Text({ text: `● 进行中: ${meeting.chatName}`, style })
          t.x = room.bounds.x + 8
          t.y = room.bounds.y + room.bounds.h - 22
          g.addChild(t)
        }
      }
      this.roomLayer.addChild(g)
    }
  }
}

// ─── 单个头像 ─────────────────────────────────────────────────────────────────

class AvatarSprite {
  container = new Container()
  private sprite: Sprite | null = null
  private nameTag!: Text  // create() 里赋值; definitely-assigned
  private bubble: Text | null = null
  private outline = new Graphics()
  callback: () => void = () => { /* noop */ }
  /** 目标位置 (插值用) */
  private targetX = 0
  private targetY = 0
  private currentX = 0
  private currentY = 0

  static async create(m: any, callback: () => void): Promise<AvatarSprite> {
    const s = new AvatarSprite()
    s.callback = callback
    s.container.eventMode = 'static'
    s.container.cursor = 'pointer'
    s.container.on('pointerdown', () => s.callback())

    // 名牌
    s.nameTag = new Text({
      text: m.name,
      style: new TextStyle({
        fill: 0xffffff,
        fontFamily: 'monospace',
        fontSize: 11,
        stroke: { color: 0x000000, width: 3 },
      }),
    })
    s.nameTag.anchor.set(0.5, 1)
    s.container.addChild(s.outline)
    s.container.addChild(s.nameTag)

    // 头像贴图
    const bodyUrl = apiUrl(m.appearance.bodyUri)
    try {
      const tex: Texture = await Assets.load(bodyUrl)
      s.sprite = new Sprite(tex)
      s.sprite.anchor.set(0.5, 1) // 锚点在脚底
      s.container.addChild(s.sprite)
    } catch (err) {
      console.warn('[AvatarSprite] body load failed:', bodyUrl, err)
      // 兜底: 画一个方块
      const fallback = new Graphics()
      fallback.rect(-12, -36, 24, 36).fill({ color: 0x888888 })
      s.container.addChild(fallback)
    }

    return s
  }

  update(m: any) {
    // 目标位置
    this.targetX = m.position.x
    this.targetY = m.position.y
    // 初始位置: 第一次直接吸附
    if (this.currentX === 0 && this.currentY === 0) {
      this.currentX = this.targetX
      this.currentY = this.targetY
    }
    // 简易插值 (在轮询间用 PIXI ticker 更细可后续优化)
    this.currentX += (this.targetX - this.currentX) * 0.2
    this.currentY += (this.targetY - this.currentY) * 0.2
    this.container.x = this.currentX
    this.container.y = this.currentY

    // 名牌
    this.nameTag.text = m.name
    this.nameTag.y = -52

    // 状态描边: 不同 state 给不同颜色
    const color = stateColor(m.state)
    this.outline.clear()
    this.outline.circle(0, -42, 22).stroke({ width: 2, color, alpha: 0.85 })

    // offline 灰化
    if (this.sprite) {
      this.sprite.alpha = m.state === 'offline' ? 0.35 : 1
    }

    // 气泡 (currentActivity)
    if (m.currentActivity && m.state !== 'offline') {
      const text = m.currentActivity.length > 20 ? m.currentActivity.slice(0, 20) + '…' : m.currentActivity
      if (!this.bubble) {
        this.bubble = new Text({
          text,
          style: new TextStyle({
            fill: 0xffffff,
            fontFamily: 'system-ui, sans-serif',
            fontSize: 10,
            stroke: { color: 0x000000, width: 2 },
            wordWrap: true,
            wordWrapWidth: 100,
            align: 'center',
          }),
        })
        this.bubble.anchor.set(0.5, 1)
        this.bubble.y = -68
        this.container.addChild(this.bubble)
      } else {
        this.bubble.text = text
      }
    } else if (this.bubble) {
      this.container.removeChild(this.bubble)
      this.bubble.destroy()
      this.bubble = null
    }
  }

  destroy() {
    this.container.destroy({ children: true })
  }
}

function stateColor(state: string): number {
  switch (state) {
    case 'at-desk':    return 0x5fcc7e
    case 'in-meeting': return 0xffd54a
    case 'walking-to': return 0x6ab0ff
    case 'wandering':  return 0xb084ff
    case 'offline':    return 0x555555
    default:           return 0xaaaaaa
  }
}
