# 虚拟办公室资产管理与替换

> 本文档说明虚拟办公室的资产（场景、头像、家具）如何**组织、替换、扩展**。
> 同时为后续 Web3 资产交易接入预留接口设计说明（暂不实现，但文件结构和数据模型已准备好）。

---

## 一、核心概念

**AssetPack** 是虚拟办公室所有视觉资源的统一单元。一个 AssetPack = 一个独立目录，含一个 `pack.json` 清单 + 若干图片/精灵图 + 可选预览图。

```
services/virtual-office/assets/
├── scenes/           # 场景包 (kind='scene')
│   └── <pack-id>/
├── avatars/          # 头像包 (kind='avatar')
│   └── <pack-id>/
└── furniture/        # 家具包 (kind='furniture')
    └── <pack-id>/
```

**每一个 pack 都是一个独立可交易单元**——后期 Web3 接入时，一个 pack 对应一个 NFT，整包售卖、整包替换、不切散。

**渲染层只认 AssetPack id**：前端拿到 snapshot 后，按 id 通过 AssetResolver 解析为 URI，再交给 PixiJS 加载。换 pack = 换 id 引用，不动渲染代码。

---

## 二、AssetPack 通用结构

每个 pack 目录里必有 `pack.json`，按 `kind` 不同有不同的扩展字段：

```jsonc
{
  // ── 通用元信息 ──
  "id": "scene-modern-office",          // pack id, 全局唯一 (含 kind 前缀避免撞)
  "kind": "scene",                      // "scene" | "avatar" | "furniture"
  "name": "现代办公室",                  // 人类可读名 (UI 选包用)
  "version": "1.0.0",                   // 语义版本; 替换时通常 bump
  "creator": "claw-internal",           // 创作者 (Web3 阶段=钱包地址 / DID)
  "license": "CC0",                     // 许可证 (CC0 / CC-BY / Proprietary 等)
  "sourceCredit": "https://...",        // 引用素材的来源说明 (CC-BY 必填)
  "preview": "preview.svg",             // 缩略图 (市场列表显示)

  // ── kind 特有字段 (见下方) ──
  "background": "background.svg",       // scene 才有
  "layout": { ... },                    // scene 才有 (房间 + 锚点 + 家具摆放)
  "spriteSheet": { ... },               // avatar 才有 (帧定义)
  "sprite": { ... },                    // furniture 才有 (贴图描述)

  // ── Web3 预留 ──
  "ownership": {
    "owner": null,                      // 拥有者 (当前阶段 null=公共;
                                        // Web3 阶段填钱包地址或 personId)
    "tradable": true,                   // 是否允许交易 (Web3 阶段意义)
    "chain": null,                      // "ethereum" | "polygon" | "base" 等
    "contractAddress": null,            // NFT 合约地址
    "tokenId": null                     // NFT token id
  }
}
```

⚠️ **不要直接编辑 `services/virtual-office/data/<companyId>.json`**——那是各公司的当前选择（用哪个 scene / 哪个 outfit），不是资产本身。

---

## 三、添加 / 替换具体类型

### 3.1 添加一个新场景

复制现有目录改即可：

```bash
cd services/virtual-office/assets/scenes
cp -r scene-modern-office scene-cozy-cafe
```

改 `scene-cozy-cafe/pack.json`：
- `id` 改为 `scene-cozy-cafe`（必须与目录名一致）
- `name` 改为中文显示名
- `background` 路径不动（替换 `background.svg` 文件本身）
- `layout.rooms` / `anchors` / `furniture` 按新布局重写

**关键字段**：

```jsonc
{
  "layout": {
    "width": 1280, "height": 800,
    "tileSize": 32,
    "rooms": [
      { "id": "open-area", "kind": "work-area", "label": "...",
        "bounds": { "x": 32, "y": 32, "w": 1216, "h": 416 } },
      // kind: "work-area" | "meeting" | "tea-room" | "lounge"
      // meeting 房间会被群聊自动占用 (见位置状态机)
    ],
    "anchors": [
      // 工位 — 每个 Person 分配一个; 用尽就分不到
      { "id": "desk-1", "kind": "desk", "x": 200, "y": 220 },
      // 会议室座位 — 群聊触发时按 chatId 哈希到房间, 成员依次坐下
      { "id": "meeting-a-seat-1", "kind": "meeting-seat", "roomId": "meeting-a",
        "x": 158, "y": 580 },
      // 漫步点 — wandering 状态时随机走过去
      { "id": "wander-1", "kind": "walk-point", "x": 640, "y": 280 }
    ],
    "furniture": [
      // 家具摆放: 引用 furniture pack id, 配坐标
      { "assetId": "furniture-desk-standard", "x": 200, "y": 220 },
      // 可选: scale (默认 1) / rotation (度) / flipX (水平翻转) / z (z-order 微调)
      { "assetId": "furniture-meeting-chair", "x": 286, "y": 695, "flipX": true }
    ]
  }
}
```

**坐标系**：原点在左上，y 向下增。furniture 的 anchor 由其 pack 内部定义（通常 anchorY=0.85~1.0 表示底部锚定，"贴地"）。

**测试**：重启 `pnpm dev:office`，scene 自动出现在 `/office/scenes` 列表。需要把公司切到新场景：

```bash
curl -X PATCH http://localhost:8084/office/companies/<cid>/config \
  -H 'Content-Type: application/json' \
  -d '{"activeSceneId":"scene-cozy-cafe"}'
```

（未来会做 UI 切换器，目前用 curl）

---

### 3.2 替换场景的背景图（保留布局）

最常见的"升级美术"场景：把内置的 SVG placeholder 换成真实像素美术。

```bash
cd services/virtual-office/assets/scenes/scene-modern-office
# 用 itch.io 下载的 PNG 替换 SVG
cp ~/Downloads/office-floor-1280x800.png background.png
# 改 pack.json:
#   "background": "background.svg"  →  "background.png"
```

**注意**：
- 文件尺寸应匹配 `layout.width × height`（默认 1280×800），否则会被拉伸
- 推荐 PNG（透明支持）；JPG 也行
- 多场景共用素材：把素材放共享路径（如 `services/virtual-office/assets/_shared/`），各 pack.json 用相对路径引用——但当前我们要求**每个 pack 自包含**（便于将来打包成 NFT），所以**复制一份到 pack 目录内**

**许可证**：替换素材必须填 `license` + `sourceCredit`。CC-BY 素材必须保留作者署名 URL。

---

### 3.3 添加 / 替换头像

```bash
cd services/virtual-office/assets/avatars
mkdir avatar-suit-female && cd avatar-suit-female
```

`pack.json`：
```jsonc
{
  "id": "avatar-suit-female",
  "kind": "avatar",
  "name": "西装女 (经理风)",
  "version": "1.0.0",
  "creator": "...",
  "license": "...",
  "preview": "body.svg",
  "spriteSheet": {
    "frameWidth": 32, "frameHeight": 48,
    "animations": {
      "idle":    { "row": 0, "frames": 1 },
      "walk":    { "row": 0, "frames": 1 },
      "typing":  { "row": 0, "frames": 1 },
      "talking": { "row": 0, "frames": 1 }
    }
  },
  "ownership": { "owner": null, "tradable": true, ... }
}
```

**当前**：所有动画都用同一个静态贴图（`body.svg`，单帧）。后续接 sprite sheet PNG 时：
- `body.png` 大小 = `frameWidth × (frameHeight × 4)` （4 行 × 1 帧）或更多帧
- 各 `animations.<state>.row` 指定该动画在 sprite sheet 的哪一行
- `frames > 1` 时前端会做帧轮播（暂未实现，预留）

**让头像生效**：暂时是随机分配，按 `simpleHash(personId) % 头像池大小` 选。手动指定：

```bash
curl -X PATCH http://localhost:8084/office/companies/<cid>/appearance/<personId> \
  -H 'Content-Type: application/json' \
  -d '{"bodyAssetId":"avatar-suit-female","outfitAssetIds":[]}'
```

---

### 3.4 添加 / 替换家具

```bash
cd services/virtual-office/assets/furniture
mkdir furniture-sofa-orange && cd furniture-sofa-orange
```

`pack.json`：
```jsonc
{
  "id": "furniture-sofa-orange",
  "kind": "furniture",
  "name": "橙色沙发",
  "version": "1.0.0",
  "preview": "sprite.svg",
  "sprite": {
    "image": "sprite.svg",
    "width": 96,        // 实际贴图宽 (px); 用于排序碰撞
    "height": 48,
    "anchorX": 0.5,     // 锚点比例 (0~1); 0.5,1 = 底部居中
    "anchorY": 1.0      // anchorY=1.0 适合贴地家具 (椅 / 桌 / 沙发)
                        // anchorY=0.5 适合"漂浮"家具 (吊灯 / 圆桌)
  },
  "ownership": { ... }
}
```

**摆放**：编辑场景的 `layout.furniture[]` 加一条：
```jsonc
{ "assetId": "furniture-sofa-orange", "x": 950, "y": 700 }
```

**z-ordering（前后遮挡）**：渲染按 `y + z` 排序，y 大（更靠下/前）的家具盖住靠上的。一般不用手动设 z。需要时（例如吊灯应该在所有家具之上）传负数 z。

---

### 3.5 删除 / 替换 pack

**安全替换**：保留 pack id 不变，更新 `version`，覆盖内部文件。所有引用方（场景里的 furniture[]、Person 的 bodyAssetId）自动用新版本。

**删除**：直接删目录。系统的容错处理：
- 公司用的 scene 不见了 → fallback 到默认场景，清空 deskAssignments 重新分配
- 公司用的 avatar 不见了 → 重置到默认头像池
- 场景引用的 furniture 加载失败 → 该件家具跳过，不阻塞其他家具和头像渲染

---

## 四、AssetResolver 抽象（Web3 准备的关键）

### 4.1 接口

```ts
// services/virtual-office/src/asset/asset-resolver.ts
interface AssetResolver {
  listPacks(kind: AssetKind): Promise<AssetPackInfo[]>
  getPack(packId: string): Promise<AssetPackManifest | null>
  resolveAssetUri(packId: string, relativePath: string): string
  readAssetFile(packId: string, relativePath: string): Promise<{ buffer; contentType } | null>
}
```

`AssetResolver` 是渲染层和资产存储之间的唯一桥梁。渲染层只接触 `assetId` 和 resolver 返回的 URI——不知道资产存在本地文件还是 IPFS 还是 NFT 合约。

### 4.2 当前实现：LocalAssetResolver

`services/virtual-office/src/asset/local-asset.resolver.ts`：从文件系统读 `services/virtual-office/assets/` 目录。`resolveAssetUri` 返回 `/office/asset-file/<packId>/<path>`，由 vo-service 静态托管。

### 4.3 IoC 绑定（可热替换）

```ts
// services/virtual-office/src/asset/asset.module.ts
providers: [
  LocalAssetResolver,
  { provide: ASSET_RESOLVER, useExisting: LocalAssetResolver },
],
```

要换实现，只改这一行：
```ts
{ provide: ASSET_RESOLVER, useExisting: Web3AssetResolver },
```

OfficeService / 渲染层完全不动。

---

## 五、Web3 预留设计（暂不实现）

> 本节描述**接入 Web3 时如何最少改动**。当前不实现任何区块链相关代码，但本节定义的钩子和数据模型已就位。

### 5.1 假设的部署形态

| 组件 | 当前 | Web3 阶段 |
|---|---|---|
| 资产存储 | `services/virtual-office/assets/` 本地文件 | IPFS / Arweave（去中心化文件存储） |
| 资产所有权 | `ownership.owner = null` 公共 | NFT 合约的 `tokenOwner(tokenId)` 链上验证 |
| 资产交易 | （无） | 独立 `services/web3-asset/` 服务，调链上 marketplace 合约 |
| 用户身份 | 无登录 / 系统级 | Wallet Connect（MetaMask / WalletConnect 协议） |
| 资源解析器 | `LocalAssetResolver` | `Web3AssetResolver`（见下） |

### 5.2 Web3AssetResolver 设计草图

```ts
// 未来文件: services/virtual-office/src/asset/web3-asset.resolver.ts

class Web3AssetResolver implements AssetResolver {
  constructor(
    private readonly ipfs: IPFSGateway,           // ipfs:// 解析到 https 网关
    private readonly chain: ChainClient,           // 调 NFT 合约
    private readonly cache: AssetCache,            // manifest 本地缓存避免每次回链
  ) {}

  async listPacks(kind: AssetKind) {
    // 1. 查链上 marketplace 合约: 当前用户拥有的 + 公共可用的 token list
    // 2. 对每个 tokenId, fetch tokenURI (返回 ipfs://Qm.../pack.json)
    // 3. 解析 manifest 返回
  }

  async getPack(packId: string) {
    // 1. packId 携带 chain + tokenId 信息 (例 "eth:0xabc...:42")
    // 2. 从链查 tokenOwner; 与当前用户钱包对比
    //    - 拥有 → 返回完整 manifest
    //    - 不拥有但 ownership.tradable=true → 返回降级版 (只能预览, 不能 active)
    //    - 不拥有且不允许 → null
    // 3. 文件 URI 解析到 IPFS 网关
  }

  resolveAssetUri(packId: string, relativePath: string) {
    // 'ipfs://Qm.../body.png' → 'https://ipfs.io/ipfs/Qm.../body.png'
    // 或走自己的 IPFS 网关
  }

  async readAssetFile(packId, relativePath) {
    // 仅在链上验证完所有权后, 才返回 buffer
    // 实际生产中通常直接让前端访问 IPFS HTTP 网关, 这里不走 backend
    return null
  }
}
```

### 5.3 链下与链上数据的映射

每个 pack.json 的 `ownership` 字段就是链上数据的"备份":

```jsonc
"ownership": {
  "owner": "0xabc...",                 // 链上 tokenOwner
  "tradable": true,                    // 链上合约的 transfer flag
  "chain": "ethereum",
  "contractAddress": "0xdef...",
  "tokenId": "42"
}
```

**重要：链下 pack.json 是"快照"，链上才是 source of truth**。每次 `getPack` 应该回链验证一次（带缓存）。

### 5.4 IPFS 上的 pack 结构

把整个 pack 目录上传 IPFS，`tokenURI` 指向其中的 `pack.json`：

```
ipfs://QmXyz.../
├── pack.json
├── background.png
├── preview.png
└── ...
```

`pack.json` 内引用兄弟文件用相对路径（与当前本地实现一致）。Web3AssetResolver 解析时拼成完整 IPFS URI。

### 5.5 用户身份与权限

当前所有公司共享所有资产。Web3 后，资产归"钱包"所有，而钱包绑定 Person（或公司）：

```
Wallet 0xabc...
  ↕ (一次性签名验证)
PersonId / CompanyId
  ↕
拥有的 NFT pack 列表 ← Web3AssetResolver 解析时按此过滤可见资产
```

这套绑定关系需要一个**新独立服务 `services/web3-asset/`**（用户已明确不放在 virtual-office 内部），它负责：
- Wallet Connect 协议
- 链上 NFT 持有验证
- 链下与链上身份映射存储
- 暴露 HTTP API 给 virtual-office 查询

`virtual-office-service` 通过 HTTP 调 `web3-asset-service`，**两者解耦**——后者挂掉时 virtual-office 回退到 `LocalAssetResolver`（公共资产兜底）。

### 5.6 接入步骤（未来）

按这个顺序做接入，每一步独立可测试：

1. **新建 `services/web3-asset/` 独立服务**（端口 8085），先实现 mock 模式（wallet=0xtest, 返回固定列表）
2. **新建 `Web3AssetResolver`** 实现 `AssetResolver` 接口，调 web3-asset HTTP
3. **AssetModule IoC 绑定**改成根据环境变量切换：
   ```ts
   { provide: ASSET_RESOLVER, useClass: process.env.WEB3 ? Web3AssetResolver : LocalAssetResolver }
   ```
4. **前端**加 Wallet Connect 按钮（只在 `WEB3=true` 环境出现）
5. **真接链**：把 `services/web3-asset/` 的 mock 换成真合约调用（ethers.js / viem）
6. **资产铸造工具**：管理员把本地 pack 目录上传 IPFS + mint NFT 的脚本

每一步都不影响主应用、不影响 virtual-office 现有功能。

---

## 六、命名规范

| 资产类型 | id 前缀 | 例 |
|---|---|---|
| 场景 | `scene-` | `scene-modern-office`, `scene-cozy-cafe` |
| 头像 | `avatar-` | `avatar-suit-female`, `avatar-cyberpunk-1` |
| 家具 | `furniture-` | `furniture-desk-l-shape`, `furniture-lamp-floor` |
| 装扮（未来） | `outfit-` | `outfit-hoodie-red`, `outfit-glasses-vr` |

id 用小写字母 + 数字 + `-` 分隔，全局唯一。**避免随意改 id**——已部署的公司 OfficeConfig 引用了旧 id，改名意味着所有引用方都要迁移。

---

## 七、常见问题

**Q: 场景里的家具看不到 / 加载失败？**
A: 看浏览器 console。SceneRenderer 会 `console.warn` 出 `[SceneRenderer] furniture texture failed: <uri>`。常见原因：
- pack.json 里 `sprite.image` 字段拼错文件名
- SVG / PNG 文件本身坏了（直接 curl 那个 URI 看返回）
- 没重启 vo-service（pack 列表是启动时扫的，加新 pack 必须重启）

**Q: 替换 SVG 后浏览器还是显示旧图？**
A: PixiJS 的 `Assets.load()` 会缓存 URL。两种解决：
1. 强制刷新（Ctrl+Shift+R）
2. pack.json 的 `version` bump，将来可在 URI 里加 `?v=1.0.1` 参数破缓存（暂未做，将来加）

**Q: 一个家具放在了头像下面 / 上面，遮挡顺序错了？**
A: 默认按 `y + z` 排序。要让墙挂家具（白板）始终在头像后面，给它一个 `z=-100`；要让吊灯始终在头像前面，给它 `z=+100`。

**Q: 公司只有 3 个 Person，但我看到桌位很多？**
A: 是的，桌位是 Scene 的属性，固定 12 个；分配是 lazy（只给在职 Person 分桌位）。空桌位会保留显示家具。

**Q: 怎么让某个 Person 总坐第一排第一个？**
A: 直接 PATCH OfficeConfig：
```bash
curl -X PATCH .../office/companies/<cid>/config \
  -d '{"deskAssignments":{"<personId>":"desk-1"}}'
```

---

## 八、相关代码位置

| 内容 | 路径 |
|---|---|
| 资产解析接口 | `services/virtual-office/src/asset/asset-resolver.ts` |
| 当前本地实现 | `services/virtual-office/src/asset/local-asset.resolver.ts` |
| IoC 绑定 | `services/virtual-office/src/asset/asset.module.ts` |
| HTTP 端点 | `services/virtual-office/src/asset/asset.controller.ts` |
| 位置状态机 | `services/virtual-office/src/office/presence.service.ts` |
| 前端 PixiJS 渲染 | `apps/web/src/views/VirtualOffice/pixi/SceneRenderer.ts` |
| 内置资产目录 | `services/virtual-office/assets/` |

---

## 九、未来扩展待办（已有占位，不阻塞）

- [ ] Sprite sheet 多帧动画（头像 walk / typing 等帧）
- [ ] Outfit 分层渲染（body → bottom → top → accessory）
- [ ] 家具拖动编辑器 UI（管理员可视化排桌）
- [ ] 资产版本号 URL cache-busting（替换素材立即生效）
- [ ] `Web3AssetResolver` 实现（独立 `services/web3-asset/` 服务）
- [ ] Wallet Connect 前端按钮
- [ ] 资产市场页（浏览 / 购买其他公司开放的 pack）
