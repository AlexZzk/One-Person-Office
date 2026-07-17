# =============================================================================
# ClawOffice 一键部署 (Windows PowerShell)
#
# 用法 (在仓库根目录, PowerShell 中执行):
#   .\deploy.ps1                       自动选择模式 (有 Docker 用 Docker, 否则源码部署)
#   .\deploy.ps1 docker                Docker 部署 (内置 PostgreSQL, 真正零依赖)
#   .\deploy.ps1 docker -DbUrl "postgresql://u:p@cloud-host:5432/db"
#                                      Docker 部署 + 现成云 PostgreSQL
#   .\deploy.ps1 native                源码直接部署 (Node 20+, PM2 守护)
#   .\deploy.ps1 native -DbUrl "postgresql://u:p@cloud-host:5432/db"
#
#   .\deploy.ps1 stop                  停止
#   .\deploy.ps1 status                查看状态
#
# 若提示脚本被禁止运行, 先执行:
#   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
# =============================================================================
param(
  [string]$Mode = "auto",
  [string]$DbUrl = ""
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Info($m)  { Write-Host "[OK] $m" -ForegroundColor Green }
function Step($m)  { Write-Host "[..] $m" -ForegroundColor Cyan }
function Warn($m)  { Write-Host "[!!] $m" -ForegroundColor Yellow }
function Fail($m)  { Write-Host "[XX] $m" -ForegroundColor Red; exit 1 }

$ComposeBase    = @("-f", "infra/docker-compose.yml")
$ComposeLocalDb = @("-f", "infra/docker-compose.yml", "-f", "infra/docker-compose.local-db.yml")

# ── stop / status ────────────────────────────────────────────────────────────
if ($Mode -eq "stop") {
  $prev = if (Test-Path ".clawoffice-deploy-mode") { Get-Content ".clawoffice-deploy-mode" } else { "docker" }
  if ($prev -eq "native") { pm2 stop all }
  else { docker compose @ComposeLocalDb down 2>$null; if ($LASTEXITCODE -ne 0) { docker compose @ComposeBase down } }
  Info "已停止"; exit 0
}
if ($Mode -eq "status") {
  $prev = if (Test-Path ".clawoffice-deploy-mode") { Get-Content ".clawoffice-deploy-mode" } else { "docker" }
  if ($prev -eq "native") { pm2 status } else { docker compose @ComposeBase ps }
  exit 0
}

# ── 模式自动选择 ─────────────────────────────────────────────────────────────
$dockerOk = $false
if (Get-Command docker -ErrorAction SilentlyContinue) {
  docker info 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { $dockerOk = $true }
}
if ($Mode -eq "auto") {
  if ($dockerOk) { $Mode = "docker"; Info "检测到 Docker → 使用 Docker 部署 (可用 '.\deploy.ps1 native' 改为源码部署)" }
  else           { $Mode = "native"; Info "未检测到可用 Docker → 使用源码直接部署" }
}
if ($Mode -ne "docker" -and $Mode -ne "native") { Fail "模式必须是 docker 或 native, 收到: $Mode" }

Write-Host ""
Write-Host "================================================" -ForegroundColor Cyan
Write-Host "  ClawOffice 一键部署 · 模式: $Mode" -ForegroundColor Cyan
Write-Host "================================================" -ForegroundColor Cyan
Write-Host ""

# ── .env 自动生成 ────────────────────────────────────────────────────────────
function Set-EnvLine([string]$key, [string]$value) {
  $content = Get-Content ".env" -Raw
  $pattern = "(?m)^$([regex]::Escape($key))=.*$"
  if ($content -match $pattern) { $content = $content -replace $pattern, "$key=$value" }
  else { $content += "`n$key=$value" }
  Set-Content ".env" $content -NoNewline
}

if (-not (Test-Path ".env")) {
  Step "首次运行, 自动生成 .env"
  Copy-Item ".env.example" ".env"
  $pw = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 20 | ForEach-Object { [char]$_ })
  Set-EnvLine "POSTGRES_PASSWORD" $pw
  Set-EnvLine "DATABASE_URL" "postgresql://clawoffice:$pw@localhost:5432/clawoffice"
  Info ".env 已生成 (内置数据库随机密码)"
}

if ($DbUrl -ne "") {
  Set-EnvLine "DATABASE_URL" $DbUrl
  Info "已写入外部数据库连接串"
}

# 判定数据库形态
$dbLine = (Get-Content ".env" | Where-Object { $_ -match "^DATABASE_URL=" }) -replace "^DATABASE_URL=", ""
$dbHost = if ($dbLine -match "@([^:/]+)") { $Matches[1] } else { "localhost" }
$externalDb = -not ($dbHost -in @("localhost", "127.0.0.1", "postgres"))

# 强制 prisma 模式
if ((Get-Content ".env" -Raw) -match "(?m)^STORAGE_ADAPTER=file") {
  Set-EnvLine "STORAGE_ADAPTER" "prisma"
  Warn "STORAGE_ADAPTER=file 不支持多服务部署, 已改为 prisma"
}

# =============================================================================
# Docker 部署
# =============================================================================
if ($Mode -eq "docker") {
  if (-not $dockerOk) { Fail "未找到可用 Docker, 请安装并启动 Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/" }

  $compose = if ($externalDb) { $ComposeBase } else { $ComposeLocalDb }
  if ($externalDb) { Info "数据库: 外部 PostgreSQL ($dbHost)" }
  else             { Info "数据库: 内置 PostgreSQL 容器 (pgvector/pg16)" }
  if ($externalDb -and ($dbHost -in @("localhost", "127.0.0.1"))) {
    Warn "容器内无法通过 localhost 访问宿主机数据库, 请把 DATABASE_URL 的主机改成 host.docker.internal"
  }

  Step "构建镜像 (首次约 5-10 分钟)..."
  docker compose @compose build
  if ($LASTEXITCODE -ne 0) { Fail "镜像构建失败" }

  Step "初始化数据库 schema (幂等)..."
  docker compose @compose --profile init run --rm db-init
  if ($LASTEXITCODE -ne 0) { Fail "数据库初始化失败, 检查 DATABASE_URL 是否可达" }

  Step "启动全部服务..."
  docker compose @compose up -d
  if ($LASTEXITCODE -ne 0) { Fail "启动失败" }

  Set-Content ".clawoffice-deploy-mode" "docker"
  Write-Host ""
  Info "部署完成!"
  Write-Host "  前端:   http://localhost:3000"
  Write-Host "  API:    http://localhost:8080"
  Write-Host ""
  Write-Host "  下一步: 打开前端 → 创建员工 → 在员工的『大脑配置』里填 AI 模型 Key"
  Write-Host "  常用:   .\deploy.ps1 status | .\deploy.ps1 stop"
  exit 0
}

# =============================================================================
# 源码直接部署 (PM2)
# =============================================================================
$nodeVer = (node -v 2>$null)
if (-not $nodeVer) { Fail "未找到 Node.js, 请安装 Node.js 20+: https://nodejs.org" }
$nodeMajor = [int]($nodeVer -replace "v(\d+).*", '$1')
if ($nodeMajor -lt 20) { Fail "Node.js 需要 >= 20, 当前: $nodeVer" }
Info "Node.js $nodeVer"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail "未找到 git (协作工作空间依赖 git): https://git-scm.com" }
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { Step "安装 pnpm..."; npm install -g pnpm }
if (-not (Get-Command pm2 -ErrorAction SilentlyContinue))  { Step "安装 PM2...";  npm install -g pm2 }

if ($externalDb) {
  Info "数据库: 外部 PostgreSQL ($dbHost)"
} elseif ($dockerOk) {
  Step "本机无外部数据库配置 → 用 Docker 起内置 PostgreSQL..."
  docker compose -f infra/docker-compose.dev.yml up -d postgres
  Set-EnvLine "DATABASE_URL" "postgresql://clawoffice:clawoffice@localhost:5432/clawoffice"
  Start-Sleep -Seconds 5
  Info "内置 PostgreSQL 就绪 (localhost:5432)"
} else {
  Warn "未检测到 Docker; 请确认本机 PostgreSQL 已在 $dbHost:5432 运行, 或用 -DbUrl 指向现成云数据库"
}

Step "安装依赖..."
pnpm install
if ($LASTEXITCODE -ne 0) { Fail "依赖安装失败" }

Step "初始化数据库 schema (幂等)..."
pnpm db:push
if ($LASTEXITCODE -ne 0) { Fail "数据库初始化失败, 检查 DATABASE_URL" }

Step "构建全部服务 + 前端..."
pnpm build
if ($LASTEXITCODE -ne 0) { Fail "构建失败" }

Step "启动 (PM2 守护)..."
pm2 start ecosystem.config.js
pm2 save 2>$null

Set-Content ".clawoffice-deploy-mode" "native"
Write-Host ""
Info "部署完成!"
Write-Host "  前端:   http://localhost:3000"
Write-Host "  API:    http://localhost:8080"
Write-Host ""
Write-Host "  下一步: 打开前端 → 创建员工 → 在员工的『大脑配置』里填 AI 模型 Key"
Write-Host "  常用:   pm2 status | pm2 logs | .\deploy.ps1 stop"
