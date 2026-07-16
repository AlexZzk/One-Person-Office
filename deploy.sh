#!/usr/bin/env bash
# =============================================================================
# ClawOffice 一键部署 (Linux / macOS)
#
# 用法:
#   ./deploy.sh                     自动选择模式 (有 Docker 用 Docker, 否则源码部署)
#   ./deploy.sh docker              Docker 部署 (内置 PostgreSQL, 真正零依赖)
#   ./deploy.sh docker --db-url "postgresql://u:p@cloud-host:5432/db"
#                                   Docker 部署 + 现成云 PostgreSQL
#   ./deploy.sh native              源码直接部署 (Node 20+, PM2 守护)
#   ./deploy.sh native --db-url "postgresql://u:p@cloud-host:5432/db"
#
#   ./deploy.sh stop                停止 (自动识别当前模式)
#   ./deploy.sh status              查看状态
#
# 设计原则: 首次运行零手工编辑 —— .env 自动生成 (内置库随机密码),
#           AI 模型的 API Key 部署后在 Web 界面配置, 不进环境变量。
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; CYAN='\033[0;36m'; NC='\033[0m'
info()  { echo -e "${GREEN}✅ $1${NC}"; }
step()  { echo -e "${CYAN}⏳ $1${NC}"; }
warn()  { echo -e "${YELLOW}⚠️  $1${NC}"; }
fail()  { echo -e "${RED}❌ $1${NC}"; exit 1; }

COMPOSE_BASE="-f infra/docker-compose.yml"
COMPOSE_LOCALDB="-f infra/docker-compose.yml -f infra/docker-compose.local-db.yml"

# ── 参数解析 ─────────────────────────────────────────────────────────────────
MODE="${1:-auto}"
DB_URL=""
shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --db-url) DB_URL="${2:?--db-url 需要一个连接串}"; shift 2 ;;
    *) fail "未知参数: $1" ;;
  esac
done

# ── stop / status ────────────────────────────────────────────────────────────
if [ "$MODE" == "stop" ]; then
  if [ -f .clawoffice-deploy-mode ] && [ "$(cat .clawoffice-deploy-mode)" == "native" ]; then
    pm2 stop all || true
  else
    docker compose $COMPOSE_LOCALDB down 2>/dev/null || docker compose $COMPOSE_BASE down
  fi
  info "已停止"; exit 0
fi
if [ "$MODE" == "status" ]; then
  if [ -f .clawoffice-deploy-mode ] && [ "$(cat .clawoffice-deploy-mode)" == "native" ]; then
    pm2 status
  else
    docker compose $COMPOSE_BASE ps
  fi
  exit 0
fi

# ── 模式自动选择 ─────────────────────────────────────────────────────────────
if [ "$MODE" == "auto" ]; then
  if command -v docker &>/dev/null && docker info &>/dev/null; then
    MODE="docker"; info "检测到 Docker → 使用 Docker 部署 (指定 './deploy.sh native' 可改为源码部署)"
  else
    MODE="native"; info "未检测到可用 Docker → 使用源码直接部署"
  fi
fi
[ "$MODE" == "docker" ] || [ "$MODE" == "native" ] || fail "模式必须是 docker 或 native, 收到: $MODE"

echo ""
echo "================================================"
echo "  ClawOffice 一键部署 · 模式: $MODE"
echo "================================================"
echo ""

# ── .env 自动生成 (首次运行零手工编辑) ────────────────────────────────────────
gen_password() { LC_ALL=C tr -dc 'a-zA-Z0-9' </dev/urandom | head -c 20; }

if [ ! -f .env ]; then
  step "首次运行, 自动生成 .env"
  cp .env.example .env
  PW="$(gen_password)"
  sed -i.bak "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${PW}|" .env
  sed -i.bak "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://clawoffice:${PW}@localhost:5432/clawoffice|" .env
  rm -f .env.bak
  info ".env 已生成 (内置数据库随机密码)"
fi

# --db-url: 写入现成云 PostgreSQL 连接串
if [ -n "$DB_URL" ]; then
  sed -i.bak "s|^DATABASE_URL=.*|DATABASE_URL=${DB_URL}|" .env && rm -f .env.bak
  info "已写入外部数据库连接串"
fi

# 判定数据库形态: 连接串指向 localhost/postgres(容器名) → 内置库; 其它 → 外部库
CURRENT_DB_URL="$(grep '^DATABASE_URL=' .env | cut -d'=' -f2-)"
DB_HOST="$(echo "$CURRENT_DB_URL" | sed -E 's|.*@([^:/]+).*|\1|')"
EXTERNAL_DB=true
case "$DB_HOST" in
  localhost|127.0.0.1|postgres) EXTERNAL_DB=false ;;
esac

# 强制 prisma 模式 (file 模式多服务并发写会互相覆盖, 不能用于完整部署)
if grep -q '^STORAGE_ADAPTER=file' .env; then
  sed -i.bak 's|^STORAGE_ADAPTER=.*|STORAGE_ADAPTER=prisma|' .env && rm -f .env.bak
  warn "STORAGE_ADAPTER=file 不支持多服务部署, 已改为 prisma"
fi

# =============================================================================
# Docker 部署
# =============================================================================
if [ "$MODE" == "docker" ]; then
  command -v docker &>/dev/null || fail "未找到 Docker: https://docs.docker.com/engine/install/"
  docker info &>/dev/null || fail "Docker 未运行, 请先启动 Docker"

  if $EXTERNAL_DB; then
    COMPOSE="$COMPOSE_BASE"
    info "数据库: 外部 PostgreSQL ($DB_HOST)"
    case "$DB_HOST" in
      *.local|host.docker.internal) : ;;
    esac
  else
    COMPOSE="$COMPOSE_LOCALDB"
    info "数据库: 内置 PostgreSQL 容器 (pgvector/pg16)"
    # 容器内连接串指向服务名 postgres, overlay 已注入; .env 的 localhost 值仅供源码模式
  fi

  step "构建镜像 (首次约 5-10 分钟)..."
  docker compose $COMPOSE build

  step "初始化数据库 schema (幂等)..."
  docker compose $COMPOSE --profile init run --rm db-init

  step "启动全部服务..."
  docker compose $COMPOSE up -d

  echo docker > .clawoffice-deploy-mode
  echo ""
  info "部署完成!"
  echo "  前端:   http://localhost:3000"
  echo "  API:    http://localhost:8080"
  echo ""
  echo "  下一步: 打开前端 → 创建员工 → 在员工的『大脑配置』里填 AI 模型 Key"
  echo "  常用:   ./deploy.sh status | ./deploy.sh stop | docker compose $COMPOSE logs -f"
  exit 0
fi

# =============================================================================
# 源码直接部署 (PM2)
# =============================================================================
NODE_VER="$(node -v 2>/dev/null | sed 's/v//' | cut -d'.' -f1 || true)"
[ -n "$NODE_VER" ] || fail "未找到 Node.js, 请安装 Node.js 20+: https://nodejs.org"
[ "$NODE_VER" -ge 20 ] || fail "Node.js 需要 >= 20, 当前: $(node -v)"
info "Node.js $(node -v)"
command -v git &>/dev/null || fail "未找到 git (协作工作空间依赖 git)"
command -v pnpm &>/dev/null || { step "安装 pnpm..."; npm install -g pnpm; }
command -v pm2  &>/dev/null || { step "安装 PM2...";  npm install -g pm2; }

if $EXTERNAL_DB; then
  info "数据库: 外部 PostgreSQL ($DB_HOST)"
else
  # 内置库场景: 源码模式没有自带 PG, 优先用 Docker 起一个, 否则要求本机已有
  if command -v docker &>/dev/null && docker info &>/dev/null; then
    step "本机无外部数据库配置 → 用 Docker 起内置 PostgreSQL..."
    docker compose -f infra/docker-compose.dev.yml up -d postgres
    # dev compose 凭据固定 clawoffice/clawoffice; 同步 .env
    sed -i.bak "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://clawoffice:clawoffice@localhost:5432/clawoffice|" .env && rm -f .env.bak
    for i in $(seq 1 30); do
      docker compose -f infra/docker-compose.dev.yml exec -T postgres pg_isready -U clawoffice &>/dev/null && break
      sleep 1
    done
    info "内置 PostgreSQL 就绪 (localhost:5432)"
  else
    command -v pg_isready &>/dev/null && pg_isready -h "$DB_HOST" -p 5432 &>/dev/null \
      || fail "需要 PostgreSQL: 本机启动一个, 或用 --db-url 指向现成云数据库, 或安装 Docker 让脚本代劳"
    info "使用本机 PostgreSQL"
  fi
fi

step "安装依赖..."
pnpm install

step "初始化数据库 schema (幂等)..."
pnpm db:push

step "构建全部服务 + 前端..."
pnpm build

step "启动 (PM2 守护)..."
pm2 start ecosystem.config.js
pm2 save 2>/dev/null || true

echo native > .clawoffice-deploy-mode
echo ""
info "部署完成!"
echo "  前端:   http://localhost:3000"
echo "  API:    http://localhost:8080"
echo ""
echo "  下一步: 打开前端 → 创建员工 → 在员工的『大脑配置』里填 AI 模型 Key"
echo "  常用:   pm2 status | pm2 logs | ./deploy.sh stop"
echo "  开机自启: pm2 startup (按提示执行)"
