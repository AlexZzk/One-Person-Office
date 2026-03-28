#!/bin/bash
# ClawOffice 启动脚本（Linux / macOS）
# 用法：
#   ./infra/scripts/start.sh           直接部署模式（PM2）
#   ./infra/scripts/start.sh --docker  容器化部署模式

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

info()    { echo -e "${GREEN}✅ $1${NC}"; }
warn()    { echo -e "${YELLOW}⚠️  $1${NC}"; }
error()   { echo -e "${RED}❌ $1${NC}"; exit 1; }

echo ""
echo "================================================"
echo "  ClawOffice 启动"
echo "================================================"
echo ""

# ===========================================================================
# 容器化模式
# ===========================================================================
if [ "$1" == "--docker" ]; then
  echo "模式：Docker Compose"
  echo ""

  command -v docker &> /dev/null || error "未找到 Docker，请先安装 Docker Desktop 或 Docker Engine"
  docker info &> /dev/null || error "Docker 未运行，请先启动 Docker"

  [ -f ".env" ] || { cp .env.example .env; warn "已创建 .env，请编辑配置后重新运行"; exit 0; }

  info "环境检查通过，启动服务..."
  docker compose -f infra/docker-compose.yml up -d --build

  echo ""
  info "等待所有服务就绪..."
  docker compose -f infra/docker-compose.yml wait gateway web 2>/dev/null || true

  echo ""
  info "ClawOffice 启动成功！"
  echo "  前端：  http://localhost:3000"
  echo "  API：   http://localhost:8080"
  echo ""
  exit 0
fi

# ===========================================================================
# 直接部署模式（PM2）
# ===========================================================================
echo "模式：直接部署（PM2）"
echo ""

# 检查 Node.js
NODE_VER=$(node -v 2>/dev/null | sed 's/v//' | cut -d'.' -f1)
[ -z "$NODE_VER" ] && error "未找到 Node.js，请安装 Node.js 20+"
[ "$NODE_VER" -lt 20 ] && error "Node.js 版本需要 >= 20，当前：$(node -v)"
info "Node.js $(node -v)"

# 检查 pnpm
command -v pnpm &> /dev/null || { npm install -g pnpm; info "已安装 pnpm"; }

# 检查 PM2
command -v pm2 &> /dev/null || { npm install -g pm2; info "已安装 PM2"; }

# 检查 .env
[ -f ".env" ] || { cp .env.example .env; warn "已创建 .env，请编辑配置后重新运行"; exit 0; }

# 检查 PostgreSQL
pg_isready -h localhost -p 5432 &> /dev/null || error "PostgreSQL 未运行，请先启动 PostgreSQL（或运行 ./infra/scripts/start.sh --docker 仅启动基础设施）"
info "PostgreSQL 连接正常"

# 检查 Redis
redis-cli ping &> /dev/null || error "Redis 未运行，请先启动 Redis"
info "Redis 连接正常"

echo ""
echo "⏳ 安装依赖..."
pnpm install

echo ""
echo "⏳ 执行数据库迁移..."
pnpm db:migrate

echo ""
echo "⏳ 构建所有服务..."
pnpm build

echo ""
echo "⏳ 启动服务..."
pm2 start ecosystem.config.js

echo ""
info "ClawOffice 启动成功！"
echo "  前端：  http://localhost:3000"
echo "  API：   http://localhost:8080"
echo ""
echo "  查看状态：pm2 status"
echo "  查看日志：pm2 logs"
echo "  停止服务：pm2 stop all"
