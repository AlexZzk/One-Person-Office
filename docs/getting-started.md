# Getting Started — ClawOffice 启动指南

> 持续维护文档：每完成一个模块，对应的启动命令和依赖关系会更新到此处。
> 当前完成模块：**E1 Person 模块** + **UI 可视化层**

---

## 目录

1. [环境要求](#1-环境要求)
2. [首次安装](#2-首次安装)
3. [启动服务（日常开发）](#3-启动服务日常开发)
4. [服务依赖关系](#4-服务依赖关系)
5. [常用命令速查](#5-常用命令速查)
6. [常见问题排查](#6-常见问题排查)
7. [端口一览](#7-端口一览)

---

## 1. 环境要求

| 工具 | 最低版本 | 说明 |
|------|---------|------|
| Node.js | 18.x+ | 必须，建议 20.x LTS |
| pnpm | 8.x+ | 包管理器，`npm i -g pnpm` 安装 |
| Git | 任意 | 拉取代码 |

不需要安装数据库（E1 使用 SQLite，文件形式存储在项目内）。

---

## 2. 首次安装

克隆项目后执行一次性安装流程：

```bash
# 1. 进入项目根目录
cd ClawOffice

# 2. 安装所有依赖（monorepo，自动安装所有 packages + services + apps）
pnpm install

# 3. 编译共享包（必须先于各服务编译）
pnpm --filter @claw/shared build
pnpm --filter @claw/data-access build

# 4a. 【推荐】无数据库模式（无需任何数据库，直接启动）
#     数据保存在 services/person/data/store.json 文件中
#     跳过此步骤，直接用 pnpm dev:person:file 启动

# 4b. 【可选】SQLite 模式（性能更好，需要 prisma 初始化）
pnpm db:push

# 5. 完成！可以启动服务了
```

### 快捷方式（一键安装，SQLite 模式）

```bash
pnpm setup
```

等同于执行上述步骤 2–4b。

---

## 3. 启动服务（日常开发）

### 当前阶段（E1）需要启动 2 个服务

> **UI 页面出现 404 / 接口报错？** → 检查 Person 服务是否启动（步骤 B）

#### A. 启动 Person 服务（后端 API）

两种模式二选一：

**无数据库模式（推荐新手/网络受限环境）**
```bash
pnpm dev:person:file
```
数据保存到 `services/person/data/store.json`，无需任何数据库安装。

**SQLite 模式（需先执行过 `pnpm db:push`）**
```bash
pnpm dev:person
```

Person 服务启动成功后，终端显示：
```
[person-service] running on port 8081
```

#### B. 启动前端 UI

```bash
# 新开一个终端窗口
pnpm dev:web
```

前端启动成功后，终端显示：
```
VITE v5.x.x  ready in xxx ms
➜  Local:   http://localhost:3000/
```

打开浏览器访问 `http://localhost:3000`，即可看到 ClawOffice 界面。

---

### 同时启动所有服务

如果需要同时启动，在两个独立终端窗口分别运行：

```
终端 1：pnpm dev:person:file   # 后端 API，文件存储（端口 8081）
终端 2：pnpm dev:web           # 前端 UI（端口 3000）
```

---

## 4. 服务依赖关系

### 当前（E1 + UI）

```
浏览器（:3000）
    │  HTTP /api/* 请求
    ▼  由 Vite proxy 转发到
Person 服务（:8081）
    │  读写
    ▼
SQLite 数据库
packages/data-access/prisma/clawoffice.db
```

**只需启动 2 个进程**：`dev:person` + `dev:web`

不需要：Docker、Redis、PostgreSQL、任何外部数据库

---

### E2 完成后（规划）

```
浏览器（:3000）
    │
    ▼
Gateway 服务（:8080）    ← 路由层，需要启动
    ├─▶ Person 服务（:8081）
    └─▶ Company 服务（:8083）  ← 新增
         │
         ▼
    PostgreSQL（:5432）  ← 替换 SQLite
```

届时本文档会更新，新增 `pnpm dev:company` 和数据库迁移步骤。

---

### E3 完成后（规划）

额外需要：`pnpm dev:worker`（Worker Engine，端口 8082）+ Redis

---

## 5. 常用命令速查

### 开发启动

```bash
pnpm dev:person          # 启动 Person 服务（:8081）
pnpm dev:web             # 启动前端 UI（:3000）
pnpm dev:gateway         # 启动 Gateway（:8080，E2 后使用）
pnpm dev:worker          # 启动 Worker Engine（:8082，E3 后使用）
```

### 数据库操作

```bash
pnpm db:push             # 同步 Prisma schema 到数据库（修改 schema 后执行）
pnpm db:studio           # 打开 Prisma Studio GUI（可视化查看/编辑数据）
pnpm db:generate         # 重新生成 Prisma Client（更换数据库类型后执行）
pnpm db:migrate          # 执行正式迁移（生产环境用，E2+ 启用）
```

### 编译构建

```bash
pnpm build               # 编译所有包（按依赖顺序：shared → data-access → 其余）
pnpm --filter @claw/shared build        # 单独编译 shared 包
pnpm --filter @claw/data-access build   # 单独编译 data-access 包
pnpm --filter @claw/person build        # 单独编译 Person 服务
```

### 代码质量

```bash
pnpm lint                # 检查所有包的 ESLint 问题
pnpm typecheck           # TypeScript 类型检查（所有包）
```

---

## 6. 常见问题排查

### UI 所有接口返回 404

**原因**：Person 服务未启动。

**解决**：
```bash
pnpm dev:person
```
等待终端出现 `[person-service] running on port 8081` 后刷新页面。

---

### Person 服务启动报错：`Error code 14: unable to open database file`

**原因**：SQLite 文件不存在，或 `prisma generate` 未执行，或网络问题导致 Prisma 引擎下载失败。

**解决方案 A（推荐）— 改用文件存储，完全跳过数据库**：
```bash
pnpm dev:person:file
```

**解决方案 B — 修复 SQLite**：
```bash
pnpm db:push
```
此命令会在正确位置创建数据库文件（需要网络以下载 Prisma 引擎）。

---

### `pnpm dev:person` 报 `Cannot find module '@claw/shared'`

**原因**：共享包未编译，`dist/` 目录不存在。

**解决**：
```bash
pnpm --filter @claw/shared build
pnpm --filter @claw/data-access build
```
然后重新启动 Person 服务。

---

### 修改了 `schema.prisma` 后服务报错

**原因**：数据库结构未同步。

**解决**：
```bash
pnpm db:push
```
此命令会将新字段同步到 SQLite，同时重新生成 Prisma Client。

---

### AI 对话无回复，终端报 422 错误

**原因**：Person 未配置 LLM Token 或配置错误。

**解决**：
1. 进入 Person 详情页 → 左侧「资料」Tab → 大脑配置区域
2. 点击「配置」按钮
3. 选择正确的提供商，输入有效的 API Token

---

### 使用自定义模型（Ollama 等）无法连接

**检查项**：
1. 模型服务已启动（Ollama：`ollama serve`）
2. Base URL 填写正确（Ollama 默认：`http://localhost:11434/v1`）
3. 若使用 HTTPS 且证书为自签名：勾选「跳过 SSL 证书验证」
4. 若模型服务运行在本机：勾选「绕过系统代理直连」

---

### 前端改了代码，刷新后没有生效

Vite 开发模式支持 HMR（热更新），大多数修改不需要刷新。若遇到不更新的情况：
- 强制刷新：`Ctrl + Shift + R`（Windows/Linux）或 `Cmd + Shift + R`（Mac）
- 重启 dev server：`Ctrl + C` 后重新运行 `pnpm dev:web`

---

## 7. 端口一览

| 端口 | 服务 | 状态 | 说明 |
|------|------|------|------|
| **3000** | 前端 UI（Vite Dev Server） | ✅ E1 可用 | 浏览器访问入口 |
| **8081** | Person 服务（NestJS） | ✅ E1 可用 | 所有 /persons/* API |
| **8080** | Gateway（NestJS） | 🔜 E2 启用 | API 路由聚合层 |
| **8082** | Worker Engine（NestJS） | 🔜 E3 启用 | 异步任务执行 |
| **8083** | Company 服务（NestJS） | 🔜 E2 启用 | 公司/部门管理 |
| **5432** | PostgreSQL | 🔜 E2 启用 | 替换 SQLite |
| **6379** | Redis | 🔜 E3 启用 | 任务队列 / 工作记忆 |
| **9000** | MinIO | 🔜 E3 启用 | 文件存储 |

---

## 附：环境变量说明

根目录 `.env` 文件（**不提交到 Git**）：

```env
# 数据库（E1 使用 SQLite，路径相对于项目根目录）
DATABASE_URL=file:packages/data-access/prisma/clawoffice.db

# 各服务端口
PERSON_PORT=8081
GATEWAY_PORT=8080
WORKER_ENGINE_PORT=8082
```

> 首次安装时如果没有 `.env` 文件，复制 `.env.example`：
> ```bash
> cp .env.example .env
> ```
