# 部署指南

> 版本：v2.0（一键部署改造）
> 日期：2026-07-16

## 一分钟版本

```bash
# Linux / macOS
git clone <repo-url> && cd ClawOffice
./deploy.sh
```

```powershell
# Windows (PowerShell)
git clone <repo-url>; cd ClawOffice
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass   # 仅首次需要
.\deploy.ps1
```

脚本自动完成：生成 `.env`（内置数据库随机密码）→ 选择部署模式（有 Docker 用 Docker，
否则源码部署）→ 初始化数据库 schema → 构建 → 启动全部服务。
**首次运行不需要编辑任何配置文件**——AI 模型的 API Key 是部署完成后在
Web 界面里按员工/公司配置的，不进环境变量。

完成后访问：前端 `http://localhost:3000`，API `http://localhost:8080`。

---

## 部署矩阵（四种组合）

| | Docker 部署 | 源码直接部署 |
|---|---|---|
| **Linux / macOS** | `./deploy.sh docker` | `./deploy.sh native` |
| **Windows** | `.\deploy.ps1 docker` | `.\deploy.ps1 native` |
| 前置依赖 | Docker Engine / Docker Desktop | Node.js 20+、git（pnpm/PM2 缺失时脚本自动装） |
| 数据库 | 内置 PostgreSQL 容器（默认）或云数据库 | 云数据库 / 本机 PG / 有 Docker 时脚本代起 |
| 适合 | 服务器、不想装 Node 环境 | 开发机、需要改代码、无 Docker 环境 |

不带模式参数时自动选择：检测到可用 Docker → docker，否则 → native。

---

## 使用现成的云 PostgreSQL

有阿里云 RDS / 腾讯云 / AWS RDS / Supabase / Neon 等现成实例时，**一个参数接入**，
不再启动内置数据库：

```bash
./deploy.sh docker --db-url "postgresql://user:pass@your-host:5432/dbname?sslmode=require"
./deploy.sh native --db-url "postgresql://user:pass@your-host:5432/dbname?sslmode=require"
```

```powershell
.\deploy.ps1 docker -DbUrl "postgresql://user:pass@your-host:5432/dbname?sslmode=require"
```

也可以直接编辑 `.env` 的 `DATABASE_URL` 后重新运行部署脚本（脚本按连接串主机
自动判定内置/外部数据库）。

注意事项：

- **pgvector 扩展可选**。缺失只影响"情节记忆的向量检索"（自动退化为最近记录），
  其余功能不受影响。云库支持时可手动启用：
  ```sql
  CREATE EXTENSION IF NOT EXISTS vector;
  ALTER TABLE episodic_memories ADD COLUMN IF NOT EXISTS embedding vector(1536);
  CREATE INDEX ON episodic_memories USING ivfflat (embedding vector_cosine_ops);
  ```
- **Docker 模式连宿主机上的 PG**：容器里 `localhost` 指向容器自身，连接串主机写
  `host.docker.internal`（compose 已配置 host-gateway 映射，Linux 也可用）。
- 云库通常要求 `?sslmode=require`，拼在连接串末尾即可。
- schema 同步用 `prisma db push`（幂等、加列安全）。**升级前建议备份**。

---

## 服务拓扑

| 服务 | 包名 | 端口 | 说明 |
|------|------|------|------|
| gateway | `@claw/gateway-service` | 8080 | API 唯一入口，代理到下游服务 |
| person | `@claw/person-service` | 8081 | Person / SOUL / Chat / 记忆 / 反思 |
| worker-engine | `@claw/worker-engine` | 8082 | AI 任务执行引擎（IdleLoop / Executor） |
| company | `@claw/company-service` | 8083 | 公司 / 项目 / CodeRepo / PR 审核 / workspace |
| virtual-office | `@claw/virtual-office-service` | 8084 | 可选：2D 虚拟办公室（挂了不影响主应用） |
| web | `@claw/web` | 3000 | Vue3 前端（Docker 为 nginx；源码模式为 vite preview） |

**硬约束（部署时必须满足）**：

1. **company 与 worker-engine 必须共享同一文件系统**——bare repo 由 company 管理，
   worker clone / auto-push / 交付 PR 由 worker-engine 操作。Docker 用共享卷
   `workspace_data` 已处理；源码模式天然共享本机磁盘；跨机部署需共享卷（NFS 等）。
2. **company / worker-engine 容器或主机上必须有 `git` 可执行文件**（镜像已内置）。
3. worker-engine **只能单实例**运行——IdleLoop 是内存态调度器，多实例会重复派发。

---

## 各模式细节

### Docker 部署

- 内置数据库时叠加 `infra/docker-compose.local-db.yml`（pgvector/pg16 + 数据卷）；
  外部数据库时只用 `infra/docker-compose.yml`
- schema 初始化由一次性容器 `db-init` 完成（`--profile init`，幂等，deploy 脚本每次执行）
- 常用命令：
  ```bash
  ./deploy.sh status
  ./deploy.sh stop
  docker compose -f infra/docker-compose.yml logs -f
  ```

### 源码直接部署

- 数据库解析顺序：`.env` 外部 `DATABASE_URL` → 本机已运行的 PG →
  有 Docker 时自动 `docker compose -f infra/docker-compose.dev.yml up -d postgres` 代起
- 服务由 PM2 守护（`pm2 status / logs / restart all`）；开机自启：`pm2 startup` 按提示执行
- 前端 `vite preview` 托管 :3000；生产建议换 nginx（配置参考
  `infra/docker/web-nginx.conf`：静态产物 + `/api/ → gateway:8080` 反代）

### 升级已有部署

```bash
git pull
./deploy.sh        # 重跑即可: schema 同步幂等, 镜像/产物增量构建
```

---

## 环境变量

`.env` 核心只有一条 `DATABASE_URL`，其余均有合理默认，完整说明见 `.env.example`。

| 变量 | 说明 |
|------|------|
| `DATABASE_URL` | PostgreSQL 连接串（唯一关键项，deploy 脚本可代管） |
| `STORAGE_ADAPTER` | `prisma`（完整部署必须）；`file` 仅供单服务体验——多服务共享 store.json 是 last-writer-wins 并发互相覆盖，deploy 脚本会强制纠正为 prisma |
| `EMBEDDING_*` | 可选，情节记忆向量化（Person 级配置优先） |
| `*_PORT` / `*_SERVICE_URL` | 源码模式端口与服务互访地址；Docker 模式由 compose 注入 |

---

## 排障

| 现象 | 处理 |
|------|------|
| `db-init` 失败 / `pnpm db:push` 连接错误 | 检查 `DATABASE_URL` 可达；云库确认白名单放行本机/容器出口 IP |
| Docker 模式连不上宿主机 PG | 连接串主机改 `host.docker.internal` |
| 前端能开但接口 502 | `./deploy.sh status` 看哪个服务不健康；gateway 日志会标出 ECONNREFUSED 的下游 |
| Windows 提示脚本被禁止运行 | `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` 后重试 |
| 员工不干活 / LLM 401 | 与部署无关——Web 界面『员工 → 大脑配置』检查模型与 API Key |
| 端口被占用 | Docker 改 compose 的 ports 映射；源码模式改 `.env` 的 `*_PORT` |
