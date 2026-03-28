# ClawOffice 启动脚本（Windows PowerShell）
# 用法：
#   .\infra\scripts\start.ps1           直接部署模式（PM2）
#   .\infra\scripts\start.ps1 --docker  容器化部署模式

param([string]$Mode = "")

$ErrorActionPreference = "Stop"

function Info($msg)  { Write-Host "✅ $msg" -ForegroundColor Green }
function Warn($msg)  { Write-Host "⚠️  $msg" -ForegroundColor Yellow }
function Err($msg)   { Write-Host "❌ $msg" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "================================================" -ForegroundColor Cyan
Write-Host "  ClawOffice 启动" -ForegroundColor Cyan
Write-Host "================================================" -ForegroundColor Cyan
Write-Host ""

# ===========================================================================
# 容器化模式
# ===========================================================================
if ($Mode -eq "--docker") {
  Write-Host "模式：Docker Compose"

  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Err "未找到 Docker，请先安装 Docker Desktop" }

  if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Warn "已创建 .env，请编辑配置后重新运行"
    exit 0
  }

  Info "环境检查通过，启动服务..."
  docker compose -f infra/docker-compose.yml up -d --build

  Info "ClawOffice 启动成功！"
  Write-Host "  前端：  http://localhost:3000"
  Write-Host "  API：   http://localhost:8080"
  exit 0
}

# ===========================================================================
# 直接部署模式（PM2）
# ===========================================================================
Write-Host "模式：直接部署（PM2）"

# 检查 Node.js
$nodeVer = (node -v 2>$null)
if (-not $nodeVer) { Err "未找到 Node.js，请安装 Node.js 20+" }
$nodeMajor = [int]($nodeVer -replace 'v(\d+).*', '$1')
if ($nodeMajor -lt 20) { Err "Node.js 版本需要 >= 20，当前：$nodeVer" }
Info "Node.js $nodeVer"

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  npm install -g pnpm
  Info "已安装 pnpm"
}

if (-not (Get-Command pm2 -ErrorAction SilentlyContinue)) {
  npm install -g pm2
  Info "已安装 PM2"
}

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Warn "已创建 .env，请编辑配置后重新运行"
  exit 0
}

Write-Host ""
Write-Host "⏳ 安装依赖..."
pnpm install

Write-Host "⏳ 执行数据库迁移..."
pnpm db:migrate

Write-Host "⏳ 构建所有服务..."
pnpm build

Write-Host "⏳ 启动服务..."
pm2 start ecosystem.config.js

Write-Host ""
Info "ClawOffice 启动成功！"
Write-Host "  前端：  http://localhost:3000"
Write-Host "  API：   http://localhost:8080"
Write-Host ""
Write-Host "  查看状态：pm2 status"
Write-Host "  查看日志：pm2 logs"
Write-Host "  停止服务：pm2 stop all"
