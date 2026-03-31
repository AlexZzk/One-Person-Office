# 部署方案

> 版本：v0.1
> 日期：2026-03-28

---

## 一、概述

ClawOffice 支持两种部署模式，适用于不同场景：

| 模式 | 适用场景 | 核心工具 |
|------|---------|---------|
| **容器化部署** | 生产环境、团队协作、快速启动 | Docker + Docker Compose |
| **直接部署** | 开发调试、轻量部署、不想安装 Docker | Node.js + PM2 |

两种模式共用同一套代码和 `.env` 配置文件，切换成本极低。

---

## 二、环境要求

### 容器化部署

| 依赖 | 最低版本 | 说明 |
|------|---------|------|
| Docker | 24.0+ | Docker Desktop（Windows/Mac）或 Docker Engine（Linux）|
| Docker Compose | v2.20+ | 通常随 Docker 一起安装 |

### 直接部署

| 依赖 | 最低版本 | 说明 |
|------|---------|------|
| Node.js | 20 LTS | 推荐使用 nvm 管理版本 |
| pnpm | 8.0+ | `npm install -g pnpm` |
| PM2 | 5.0+ | `npm install -g pm2` |
| PostgreSQL | 15+ | 需安装 pgvector 扩展 |
| Redis | 7.0+ | |
| MinIO | RELEASE.2024+ | 可选，用于视觉资产存储 |

---

## 三、目录结构（部署相关）

```
ClawOffice/
├── .env.example              # 环境变量模板
├── .env                      # 实际配置（不提交到 Git）
│
├── infra/
│   ├── docker-compose.yml          # 生产容器化部署
│   ├── docker-compose.dev.yml      # 开发环境（热重载）
│   ├── docker-compose.override.yml # 本地覆盖配置（不提交）
│   │
│   ├── docker/
│   │   ├── gateway.Dockerfile
│   │   ├── company.Dockerfile
│   │   ├── worker-engine.Dockerfile
│   │   ├── employee.Dockerfile
│   │   ├── tool.Dockerfile
│   │   ├── asset.Dockerfile
│   │   └── web.Dockerfile
│   │
│   └── scripts/
│       ├── start.sh            # Linux/Mac 启动脚本
│       ├── start.ps1           # Windows 启动脚本
│       ├── stop.sh / stop.ps1  # 停止脚本
│       └── health-check.sh     # 健康检查脚本
│
└── ecosystem.config.js         # PM2 直接部署配置
```

---

## 四、环境变量配置

所有敏感配置通过 `.env` 文件统一管理：

```bash
# .env.example

# ===== 数据库 =====
DATABASE_URL=postgresql://clawoffice:password@localhost:5432/clawoffice
REDIS_URL=redis://localhost:6379

# ===== MinIO =====
MINIO_ENDPOINT=localhost
MINIO_PORT=9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET_ASSETS=clawoffice-assets

# ===== 服务端口（直接部署用）=====
GATEWAY_PORT=8080
COMPANY_PORT=8081
WORKER_ENGINE_PORT=8082
EMPLOYEE_PORT=8083
TOOL_PORT=8084
ASSET_PORT=8085

# ===== 鉴权 =====
JWT_SECRET=your-secret-key-here
JWT_EXPIRES_IN=7d

# ===== 服务内部通信地址（容器化部署时使用服务名）=====
COMPANY_SERVICE_URL=http://company:8081
EMPLOYEE_SERVICE_URL=http://employee:8083
TOOL_SERVICE_URL=http://tool:8084
ASSET_SERVICE_URL=http://asset:8085
WORKER_ENGINE_URL=http://worker-engine:8082
```

### 4.1 自部署模型（OpenAI 兼容协议）地址填写建议

- 直接部署（Node 本机运行）时，可填写 `http://localhost:11434/v1`（以 Ollama 为例）。
- 容器化部署（person 服务运行在 Docker 内）时，`localhost` 指向容器自身；若模型运行在宿主机，请填写 `http://host.docker.internal:11434/v1`。
- 若误填为完整接口路径（如 `/v1/chat/completions`），系统会自动归一化为 Base URL。

---

## 五、容器化部署

### 5.1 docker-compose.yml 结构

```yaml
services:
  # ===== 基础设施层 =====
  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_DB: clawoffice
      POSTGRES_USER: clawoffice
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U clawoffice"]
      interval: 5s
      timeout: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 5s
      retries: 10

  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${MINIO_ACCESS_KEY}
      MINIO_ROOT_PASSWORD: ${MINIO_SECRET_KEY}
    volumes:
      - minio_data:/data
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:9000/minio/health/live"]
      interval: 10s
      timeout: 5s
      retries: 5

  # ===== 业务服务层（依赖基础设施就绪）=====
  employee:
    build:
      context: .
      dockerfile: infra/docker/employee.Dockerfile
    env_file: .env
    depends_on:
      postgres: { condition: service_healthy }
      redis:    { condition: service_healthy }
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8083/health"]
      interval: 10s
      timeout: 5s
      retries: 5

  tool:
    # 同上，略

  asset:
    # 同上，略

  company:
    build:
      context: .
      dockerfile: infra/docker/company.Dockerfile
    env_file: .env
    depends_on:
      postgres:  { condition: service_healthy }
      redis:     { condition: service_healthy }
      employee:  { condition: service_healthy }
      tool:      { condition: service_healthy }
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8081/health"]

  worker-engine:
    build:
      context: .
      dockerfile: infra/docker/worker-engine.Dockerfile
    env_file: .env
    depends_on:
      postgres:  { condition: service_healthy }
      redis:     { condition: service_healthy }
      employee:  { condition: service_healthy }
      tool:      { condition: service_healthy }
      company:   { condition: service_healthy }
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8082/health"]

  # ===== 接入层（依赖所有业务服务就绪）=====
  gateway:
    build:
      context: .
      dockerfile: infra/docker/gateway.Dockerfile
    env_file: .env
    ports:
      - "8080:8080"
    depends_on:
      company:       { condition: service_healthy }
      worker-engine: { condition: service_healthy }
      employee:      { condition: service_healthy }
      tool:          { condition: service_healthy }
      asset:         { condition: service_healthy }

  web:
    build:
      context: .
      dockerfile: infra/docker/web.Dockerfile
    ports:
      - "3000:80"
    depends_on:
      - gateway

volumes:
  postgres_data:
  redis_data:
  minio_data:
```

### 5.2 容器化一键启动脚本（start.sh）

```bash
#!/bin/bash
set -e

echo "=== ClawOffice 启动检查 ==="

# 检查 Docker 是否安装且运行
if ! command -v docker &> /dev/null; then
    echo "❌ 错误：未找到 Docker，请先安装 Docker"
    exit 1
fi

if ! docker info &> /dev/null; then
    echo "❌ 错误：Docker 未运行，请启动 Docker"
    exit 1
fi

# 检查 .env 文件
if [ ! -f ".env" ]; then
    echo "⚠️  未找到 .env 文件，从模板创建..."
    cp .env.example .env
    echo "✅ 已创建 .env，请编辑配置后重新运行"
    exit 0
fi

echo "✅ 环境检查通过，启动服务..."
docker compose up -d --build

echo ""
echo "⏳ 等待所有服务就绪..."
docker compose wait gateway web

echo ""
echo "✅ ClawOffice 启动成功！"
echo "   前端地址：http://localhost:3000"
echo "   API 地址：http://localhost:8080"
echo "   MinIO 控制台：http://localhost:9001"
```

---

## 六、直接部署（PM2）

### 6.1 PM2 ecosystem.config.js

```javascript
module.exports = {
  apps: [
    {
      name: 'claw-employee',
      script: 'dist/main.js',
      cwd: './services/employee',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
    },
    {
      name: 'claw-tool',
      script: 'dist/main.js',
      cwd: './services/tool',
      env_file: '../../.env',
    },
    {
      name: 'claw-asset',
      script: 'dist/main.js',
      cwd: './services/asset',
      env_file: '../../.env',
    },
    {
      name: 'claw-company',
      script: 'dist/main.js',
      cwd: './services/company',
      env_file: '../../.env',
    },
    {
      name: 'claw-worker-engine',
      script: 'dist/main.js',
      cwd: './services/worker-engine',
      env_file: '../../.env',
      instances: 2,             // Worker 引擎可多实例运行
      exec_mode: 'cluster',
    },
    {
      name: 'claw-gateway',
      script: 'dist/main.js',
      cwd: './services/gateway',
      env_file: '../../.env',
    },
    {
      name: 'claw-web',
      script: 'serve',          // 使用 serve 托管 Vue 构建产物
      args: 'dist -p 3000',
      cwd: './apps/web',
    },
  ],
}
```

### 6.2 直接部署一键启动脚本（start.sh）

```bash
#!/bin/bash
set -e

echo "=== ClawOffice 直接部署启动检查 ==="

# 检查 Node.js 版本
NODE_VERSION=$(node -v 2>/dev/null | cut -d'v' -f2 | cut -d'.' -f1)
if [ -z "$NODE_VERSION" ] || [ "$NODE_VERSION" -lt 20 ]; then
    echo "❌ 需要 Node.js 20+，当前版本：$(node -v 2>/dev/null || echo '未安装')"
    exit 1
fi

# 检查 pnpm
if ! command -v pnpm &> /dev/null; then
    echo "❌ 未找到 pnpm，正在安装..."
    npm install -g pnpm
fi

# 检查 PM2
if ! command -v pm2 &> /dev/null; then
    echo "❌ 未找到 PM2，正在安装..."
    npm install -g pm2
fi

# 检查数据库连接
echo "⏳ 检查 PostgreSQL 连接..."
if ! pg_isready -h localhost -p 5432 &> /dev/null; then
    echo "❌ PostgreSQL 未运行，请先启动 PostgreSQL"
    exit 1
fi

echo "⏳ 检查 Redis 连接..."
if ! redis-cli ping &> /dev/null; then
    echo "❌ Redis 未运行，请先启动 Redis"
    exit 1
fi

# 检查 .env
if [ ! -f ".env" ]; then
    cp .env.example .env
    echo "✅ 已创建 .env，请编辑配置后重新运行"
    exit 0
fi

echo "✅ 环境检查通过"

# 安装依赖
echo "⏳ 安装依赖..."
pnpm install

# 数据库迁移
echo "⏳ 执行数据库迁移..."
pnpm --filter @clawoffice/data-access db:migrate

# 构建所有服务
echo "⏳ 构建服务..."
pnpm build

# 启动 PM2
echo "⏳ 启动服务..."
pm2 start ecosystem.config.js

# 设置开机自启（可选）
# pm2 startup && pm2 save

echo ""
echo "✅ ClawOffice 启动成功！"
echo "   前端地址：http://localhost:3000"
echo "   API 地址：http://localhost:8080"
echo ""
echo "   查看服务状态：pm2 status"
echo "   查看日志：    pm2 logs"
echo "   停止服务：    pm2 stop all"
```

---

## 七、Windows 支持（PowerShell）

`start.ps1` 与 `start.sh` 逻辑相同，适配 Windows 命令：

```powershell
# start.ps1
$ErrorActionPreference = "Stop"

Write-Host "=== ClawOffice 启动检查 ===" -ForegroundColor Cyan

# 检查 Docker（容器化模式）
if ($args[0] -eq "--docker") {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Write-Host "❌ 未找到 Docker" -ForegroundColor Red
        exit 1
    }
    docker compose up -d --build
    Write-Host "✅ 启动成功！访问 http://localhost:3000" -ForegroundColor Green
    exit 0
}

# 直接部署模式
# 检查 Node.js、pnpm、PM2...（逻辑同 start.sh）
```

---

## 八、健康检查规范

所有 NestJS 服务必须实现 `/health` 端点：

```typescript
// 每个服务的 health controller
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { status: 'ok', service: 'employee-service', timestamp: new Date() }
  }
}
```

Docker Compose 和启动脚本均依赖此端点判断服务就绪状态。

---

## 九、常用运维命令

### 容器化模式

```bash
# 启动
docker compose up -d

# 查看状态
docker compose ps

# 查看日志（指定服务）
docker compose logs -f company

# 重启某个服务
docker compose restart worker-engine

# 停止
docker compose down

# 停止并清除数据（慎用）
docker compose down -v
```

### 直接部署模式（PM2）

```bash
# 查看所有服务状态
pm2 status

# 查看日志
pm2 logs
pm2 logs claw-company

# 重启某个服务
pm2 restart claw-worker-engine

# 停止所有服务
pm2 stop all

# 删除所有服务（进程从 PM2 列表移除）
pm2 delete all
```
