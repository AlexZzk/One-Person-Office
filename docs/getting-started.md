# Getting Started — ClawOffice 启动指南

> 持续维护文档：每完成一个模块，对应的启动命令和依赖关系会更新到此处。
> 当前完成模块：**E1 Person** · **E2 Memory** · **E3 Reflection** · **T1 Tools**

---

## 目录

1. [环境要求](#1-环境要求)
2. [首次安装](#2-首次安装)
3. [启动服务（日常开发）](#3-启动服务日常开发)
4. [工具模块（T1）启动与维护](#4-工具模块t1启动与维护)
5. [服务依赖关系](#5-服务依赖关系)
6. [常用命令速查](#6-常用命令速查)
7. [常见问题排查](#7-常见问题排查)
8. [端口一览](#8-端口一览)

---

## 1. 环境要求

| 工具 | 最低版本 | 说明 |
|------|---------|------|
| Node.js | 20.x LTS | 必须 |
| pnpm | 8.x+ | 包管理器，`npm i -g pnpm` 安装 |
| PostgreSQL | 14.x+ | 可选，使用 DB 模式时需要 |
| Git | 任意 | 拉取代码 |

**无数据库模式**（`STORAGE_ADAPTER=file`）下，Person 服务使用 JSON 文件存储，不需要 PostgreSQL。工具列表通过扫描 `tools/` 目录获取，也不依赖数据库。

---

## 2. 首次安装

```bash
# 1. 进入项目根目录
cd ClawOffice

# 2. 安装所有依赖（monorepo，自动安装所有 packages + services + apps）
pnpm install
pnpm install prisma --save-dev -w

# 3. 编译共享包（必须先于各服务）
pnpm --filter @claw/shared build
pnpm --filter @claw/data-access build
```

**无数据库模式（推荐）**：安装完成，直接跳到「启动服务」。

**数据库模式（PostgreSQL）**：还需执行：
```bash
# 确保 .env 中设置了正确的 DATABASE_URL
pnpm db:push
```

### 一键安装（数据库模式）

```bash
pnpm setup
```

---

## 3. 启动服务（日常开发）

### 最小启动（Person 服务 + 前端）

开两个终端窗口：

```bash
# 终端 1 — 后端 Person 服务
pnpm dev:person:file    # 无数据库模式（推荐，数据存文件）
# 或
pnpm dev:person         # 数据库模式（需 PostgreSQL 已运行）

# 终端 2 — 前端 UI
pnpm dev:web
```

- 后端启动成功：终端显示 `[person-service] running on port 8081`
- 前端启动成功：终端显示 `➜  Local:   http://localhost:3000/`

浏览器打开 `http://localhost:3000`。

---

## 4. 工具模块（T1）启动与维护

> **工具模块不是独立服务**。它以 NestJS Module 的形式内嵌在 Person 服务中，随 Person 服务一同启动，**无需单独启动命令**。

### 4.1 工具模块启动

```bash
# 工具模块跟随 Person 服务启动，无需额外操作
pnpm dev:person:file    # 文件存储模式（工具库从 tools/ 目录加载）
pnpm dev:person         # 数据库模式（工具同步到 PostgreSQL）
```

Person 服务启动时，会自动扫描 `tools/` 目录并注册所有 `manifest.json` 中的工具。终端日志示例：

```
[ToolRegistry] discovered 6 tool manifests
[ToolRegistry] registered built-in handlers: shell-runner, http-request, email, browser-automation, pdf, office
[ToolService]  seeded tool from manifest: email
[ToolService]  seeded tool from manifest: browser-automation
...
```

### 4.2 工具库与数据库的关系

| 能力 | 是否依赖数据库 |
|------|--------------|
| **浏览工具列表**（工具库页面） | ❌ 不依赖，直接读 `tools/*/manifest.json` |
| **启用/禁用工具** | ✅ 需要数据库（持久化 enabled 状态） |
| **授权工具给 Person** | ✅ 需要数据库（存储 Person 的授权关系）|
| **执行工具** | ❌ 不依赖（handler 直接运行） |
| **执行历史记录** | ✅ 需要数据库 |

**无数据库时**：工具库页面正常显示所有工具（来自 manifest），但无法为 Person 配置工具授权。

### 4.3 预置工具一览

启动后可在「工具库」页面看到以下 6 个预置工具：

| 工具 | Handler ID | 类型 | 依赖 |
|------|-----------|------|------|
| Shell 执行器 | `shell-runner` | execute | 无（内置） |
| HTTP 请求 | `http-request` | api | 无（内置） |
| 邮件收发 | `email` | communication | nodemailer / imapflow（已安装） |
| 浏览器自动化 | `browser-automation` | execute | playwright（需单独安装） |
| PDF 处理 | `pdf` | storage | pdf-lib / pdf-parse（已安装） |
| Office 文档 | `office` | storage | docx / xlsx / mammoth（已安装） |

### 4.4 安装可选依赖（浏览器自动化）

`browser-automation` 工具需要 Playwright 和浏览器二进制文件：

```bash
# 安装 Playwright（需要网络，浏览器约 100MB）
pnpm --filter @claw/person-service add playwright
npx playwright install chromium

# 验证安装
node -e "const { chromium } = require('playwright'); chromium.launch().then(b => { console.log('OK'); b.close() })"
```

安装后无需重启服务，下次执行 `browser-automation` 工具时自动使用。

### 4.5 开发新工具（Convention-Based）

添加新工具**不需要修改现有代码**，只需：

**步骤 1** — 创建 manifest 文件（声明工具元信息）：

```bash
mkdir -p tools/my-tool
```

```jsonc
// tools/my-tool/manifest.json
{
  "id": "my-tool",
  "name": "我的工具",
  "type": "execute",
  "description": "工具的用途描述（会注入 AI 的 System Prompt）",
  "version": "1.0.0",
  "handler": "my-tool",
  "handlerType": "builtin",
  "inputSchema": {
    "type": "object",
    "required": ["query"],
    "properties": {
      "query": { "type": "string", "description": "查询内容" }
    }
  },
  "outputSchema": {
    "type": "object",
    "properties": {
      "success": { "type": "boolean" },
      "result": { "type": "string" }
    }
  },
  // 可选：需要 Person 配置的凭据（如 API Key）
  "configSchema": {
    "type": "object",
    "properties": {
      "api_key": {
        "type": "string",
        "label": "API Key",
        "description": "服务的 API Key",
        "secret": true
      }
    }
  }
}
```

**步骤 2** — 实现 Handler（执行逻辑）：

```typescript
// services/person/src/tool/handlers/my-tool.handler.ts
import { Injectable } from '@nestjs/common'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

@Injectable()
export class MyToolHandler implements IToolHandler {
  async execute(
    input: Record<string, unknown>,
    config: Record<string, unknown>,   // Person 填写的 configSchema 值
  ): Promise<ToolOutput> {
    const { query } = input
    const { api_key } = config        // 如有 configSchema，从这里取凭据

    // ... 实现逻辑 ...

    return { data: { success: true, result: '...' } }
  }
}
```

**步骤 3** — 注册 Handler（两处修改，各一行）：

```typescript
// services/person/src/tool/tool-registry.service.ts
import { MyToolHandler } from './handlers/my-tool.handler'

// constructor 注入：
constructor(
  // ... 现有 handlers ...
  private readonly myToolHandler: MyToolHandler,
) {}

// onModuleInit 注册：
this.register('my-tool', this.myToolHandler)
```

```typescript
// services/person/src/tool/tool.module.ts
providers: [
  // ... 现有 providers ...
  MyToolHandler,
],
```

**步骤 4** — 重启服务：

```bash
# 重启 Person 服务（Ctrl+C 后重新运行）
pnpm dev:person:file
```

重启后，`my-tool` 工具自动出现在工具库页面，可以立即授权给 Person 使用。

### 4.6 邮件工具配置示例

邮件工具需要在授权 Person 时填写配置。进入 Persons → 选择 Person → 工具 Tab → 授权工具 → 选择「邮件收发」→ 填写配置：

| 配置项 | 说明 | 示例（Gmail） |
|--------|------|--------------|
| SMTP 服务器 | SMTP 地址 | `smtp.gmail.com` |
| SMTP 端口 | 465（SSL）或 587（STARTTLS） | `587` |
| 邮箱地址 | 发件人地址 | `user@gmail.com` |
| 邮箱密码/授权码 | Gmail 需使用「应用专用密码」 | `xxxx xxxx xxxx xxxx` |
| IMAP 服务器（收件） | 不填则使用 SMTP 地址 | `imap.gmail.com` |
| 代理地址 | 可选，网络受限时使用 | `http://127.0.0.1:7890` |

---

## 5. 服务依赖关系

### 当前（E1+E2+E3+T1）

```
浏览器（:3000）
    │  HTTP /api/* 请求（Vite proxy 转发）
    ▼
Person 服务（:8081）
    ├── E1: Person / Cognition / Skills / Chat
    ├── E2: 情节记忆（Episodic Memory，需 PostgreSQL + pgvector）
    ├── E3: 反思系统（Reflection，依赖 LLM）
    └── T1: 工具模块（Tools，从 tools/ 目录加载，DB 可选）
    │
    ▼  (可选)
PostgreSQL（:5432）+ pgvector
```

**日常开发只需启动 2 个进程**：`dev:person:file` + `dev:web`

不需要：Docker（可选）、Redis（E4+）、PostgreSQL（文件模式下）

---

## 6. 常用命令速查

### 启动

```bash
pnpm dev:person          # 启动 Person 服务（数据库模式，:8081）
pnpm dev:person:file     # 启动 Person 服务（文件存储模式，:8081）
pnpm dev:web             # 启动前端 UI（:3000）
pnpm dev:gateway         # 启动 Gateway（:8080，规划中）
pnpm dev:worker          # 启动 Worker Engine（:8082，规划中）
```

### 数据库

```bash
pnpm db:push             # 同步 schema → 数据库（修改 schema 后执行）
pnpm db:studio           # 打开 Prisma Studio 可视化界面
pnpm db:generate         # 重新生成 Prisma Client
pnpm db:migrate          # 执行正式迁移（生产环境）
```

### 构建

```bash
pnpm build               # 编译所有包
pnpm --filter @claw/shared build          # 单独编译 shared
pnpm --filter @claw/data-access build     # 单独编译 data-access
pnpm --filter @claw/person-service build  # 单独编译 Person 服务
pnpm --filter @claw/web build             # 单独编译前端
```

---

## 7. 常见问题排查

### 工具库页面没有工具

**原因**：Person 服务未启动，或 `tools/` 目录不在扫描路径内。

**解决**：
```bash
pnpm dev:person:file    # 重启服务
```

工具库无需数据库，服务启动后会自动扫描 `tools/` 目录，工具立即出现在页面。

---

### 工具库有工具，但无法授权给 Person

**原因**：无数据库模式下，Person 授权关系无法持久化。

**解决**：
```bash
# 启动 PostgreSQL 后：
pnpm db:push
pnpm dev:person          # 改用数据库模式
```

---

### 浏览器自动化工具执行失败

**原因**：playwright 或浏览器二进制未安装。

**解决**：
```bash
pnpm --filter @claw/person-service add playwright
npx playwright install chromium
```

---

### 邮件工具发送失败

常见原因：
1. **Gmail**：需使用「应用专用密码」（Account → Security → App passwords），普通密码不可用
2. **端口错误**：465 端口用 SSL，587 端口用 STARTTLS
3. **代理**：网络受限环境需配置代理地址
4. **授权码**：163/QQ 邮箱需在邮箱设置中开启 SMTP 并生成授权码

---

### UI 所有接口返回 404

**原因**：Person 服务未启动。

**解决**：
```bash
pnpm dev:person:file
```

---

### Person 服务启动报错：`Cannot find module '@claw/shared'`

**原因**：共享包未编译。

**解决**：
```bash
pnpm --filter @claw/shared build
pnpm --filter @claw/data-access build
```

---

### 修改了 `schema.prisma` 后服务报错

**解决**：
```bash
pnpm db:push
```

---

### AI 对话无回复，终端报 422

**原因**：Person 未配置 LLM Token。

**解决**：Persons → 选择 Person → 资料 Tab → 大脑配置 → 配置按钮 → 填写 API Token。

---

## 8. 端口一览

| 端口 | 服务 | 状态 | 说明 |
|------|------|------|------|
| **3000** | 前端 UI（Vite Dev Server） | ✅ 可用 | 浏览器访问入口 |
| **8081** | Person 服务（NestJS） | ✅ 可用 | /persons/* /tools/* /chats/* API |
| **8080** | Gateway（NestJS） | 🔜 规划中 | API 路由聚合层 |
| **8082** | Worker Engine（NestJS） | 🔜 规划中 | 异步任务执行 |
| **8083** | Company 服务（NestJS） | 🔜 规划中 | 公司/部门管理 |
| **5432** | PostgreSQL | 🔜 可选 | 启用数据库时需要 |
| **6379** | Redis | 🔜 E4+ | 任务队列 |

---

## 附：.env 配置说明

根目录 `.env` 文件（**不提交到 Git**）：

```env
# 存储模式（不设置则使用数据库模式）
STORAGE_ADAPTER=file        # 文件存储模式（无需数据库）

# 数据库（数据库模式时需要 PostgreSQL）
DATABASE_URL=postgresql://clawoffice:password@localhost:5432/clawoffice

# 各服务端口（可选，有默认值）
PERSON_PORT=8081
GATEWAY_PORT=8080
WORKER_ENGINE_PORT=8082
```

首次安装复制模板：
```bash
cp .env.example .env
```
