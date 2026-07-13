# 部署方案

> 版本：v1.0（重写）
> 日期：2026-07-13
>
> 旧版 v0.1 描述的 employee/tool/asset 服务拓扑早已废弃，本文档与当前代码一致，
> 并配套可用的 `infra/docker/*.Dockerfile` 与 `ecosystem.config.js`。

---

## 一、服务拓扑（当前真实状态）

| 服务 | 包名 | 端口 | 说明 |
|------|------|------|------|
| gateway | `@claw/gateway-service` | 8080 | API 唯一入口，代理到下游服务 |
| person | `@claw/person-service` | 8081 | Person / SOUL / Chat / 记忆 / 反思 |
| worker-engine | `@claw/worker-engine` | 8082 | AI 任务执行引擎（IdleLoop / Executor） |
| company | `@claw/company-service` | 8083 | 公司 / 项目 / CodeRepo / PR 审核 / workspace |
| virtual-office | `@claw/virtual-office-service` | 8084 | 可选：2D 虚拟办公室（挂了不影响主应用） |
| web | `@claw/web` | 3000 | Vue3 前端（生产为 nginx 托管静态产物） |

**硬约束（部署时必须满足）**：

1. **company 与 worker-engine 必须共享同一文件系统**——bare repo 由 company 管理，
   worker clone / auto-push / 交付 PR 由 worker-engine 操作，两者读写同一
   `sharedWorkspacePath` 目录树。跨机部署需共享卷（NFS 等），单机部署天然满足。
2. **company / worker-engine 容器或主机上必须有 `git` 可执行文件**。
3. worker-engine **只能单实例**运行——IdleLoop 是内存态调度器，多实例会对同一
   todo 重复派发。

## 二、存储模式

| 模式 | 环境变量 | 适用场景 |
|------|---------|---------|
| 文件 | `STORAGE_ADAPTER=file` | **单服务快速体验 / 本地开发**。⚠️ 多服务共享一个 store.json 时是 last-writer-wins（每个服务各持内存快照、保存时整体覆盖），并发写会互相丢数据。**生产禁用**。 |
| 数据库 | `STORAGE_ADAPTER=prisma` | 生产 / 多服务。需要 PostgreSQL 15+ **且安装 pgvector 扩展**。 |

### 云数据库注意事项

- `DATABASE_URL=postgresql://user:pass@host:5432/dbname` 即可指向任何云 PG
  （RDS / Cloud SQL / Supabase / 阿里云 RDS…）。
- **必须支持 `CREATE EXTENSION vector`（pgvector）**，记忆系统依赖向量检索。
  主流云厂商均已支持，建库后手动执行一次：
  ```sql
  CREATE EXTENSION IF NOT EXISTS vector;
  ```
- 当前用 `pnpm db:push` 同步 schema（尚无 migration 历史）。**升级前务必备份**，
  `db:push` 不保证数据安全的结构变更。
- 连接池：Prisma 默认即可；Serverless PG（如 Neon）建议加 `?pgbouncer=true` 相应配置。

## 三、环境变量

以 `.env.example` 为准（它与代码同步维护）。核心项：

```bash
STORAGE_ADAPTER=prisma
DATABASE_URL=postgresql://clawoffice:password@localhost:5432/clawoffice

# 服务间地址：容器化用服务名，直接部署用 localhost
PERSON_SERVICE_URL=http://localhost:8081
COMPANY_SERVICE_URL=http://localhost:8083
WORKER_ENGINE_URL=http://localhost:8082
VIRTUAL_OFFICE_URL=http://localhost:8084

# Embedding（记忆向量化，可选；Person 级配置优先）
EMBEDDING_PROVIDER=
EMBEDDING_MODEL=
EMBEDDING_TOKEN=
```

LLM Token 不放 .env——在 UI 里按 Person（Cognition）或公司级 LLM 配置填写。
worker-engine / person 需要能出网访问所配置的 LLM API。

## 四、容器化部署（Docker Compose）

```bash
cp .env.example .env      # 编辑 STORAGE_ADAPTER=prisma 等
cd infra
docker compose up -d --build
# 首次建库后同步 schema（任选一个装有代码的容器或本机执行）：
docker compose exec company sh -c "cd /app && pnpm db:push"
```

- 前端 http://localhost:3000（nginx 托管 + `/api/*` 反代 gateway，与 vite dev 行为一致）
- API http://localhost:8080
- `workspace_data` 卷同时挂到 company 与 worker-engine 的 `/workspace`
  （公司 `sharedWorkspacePath` 应填 `/workspace/companies/<自定义>` 形式的容器内路径）
- Dockerfile 全部在 `infra/docker/`，构建上下文是仓库根目录

常用运维：

```bash
docker compose ps
docker compose logs -f worker-engine
docker compose restart company
docker compose down          # 保数据
docker compose down -v       # 清数据（慎用）
```

## 五、直接部署（PM2）

```bash
# 依赖: Node 20+/22, pnpm 8+, pm2, PostgreSQL 15+（含 pgvector）, git
pnpm install
pnpm --filter @claw/shared build
pnpm --filter @claw/tools-runtime build
pnpm db:generate && pnpm db:push          # prisma 模式
pnpm -r --filter './services/*' build      # nest build 全部服务
pnpm --filter @claw/web build

pm2 start ecosystem.config.js
pm2 status && pm2 logs
```

前端由 `vite preview` 在 3000 端口托管；生产建议换 nginx：
静态目录 `apps/web/dist`，并把 `/api/*` 反代到 `http://127.0.0.1:8080/`（去掉 `/api` 前缀），
可直接参考 `infra/docker/web-nginx.conf`。

## 六、健康检查

所有服务实现 `GET /health`。Compose 的 `service_healthy` 依赖顺序：
postgres/redis → person → company → worker-engine → gateway → web。

## 七、已知限制（部署相关）

- 文件模式多服务并发写会丢数据（见"二、存储模式"）——只用于单服务体验。
- 无 migration 体系（只有 db:push），生产升级前备份。
- worker-engine 单实例约束（IdleLoop 内存态）。
- company/worker-engine 跨机需共享文件系统；同容器网络内直接用服务名互访。
- shell-runner 等工具在 worker-engine 容器内执行，镜像默认只带 git/curl，
  项目构建类任务需要的工具链（如 node/python）需自行扩展镜像。
