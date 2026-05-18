import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import * as https from 'https'

// ── 加载 .env 文件 ────────────────────────────────────────────────────────────
const repoRoot = resolve(__dirname, '..', '..', '..') // src/ 或 dist/ → monorepo root
const envFile = resolve(repoRoot, '.env')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
    if (key && process.env[key] === undefined) process.env[key] = val
  }
}

import { NestFactory } from '@nestjs/core'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { AppModule } from './app.module'

async function bootstrap() {
  // bodyParser 禁用：proxy 需要以流的方式转发原始请求体，
  // 若 body 被 NestJS 提前解析会导致下游服务收到空 body。
  // /health 仅需 GET，无需 body parsing。
  const app = await NestFactory.create(AppModule, { bodyParser: false })

  app.enableCors({ origin: true, credentials: true })

  // ── 下游服务地址 ─────────────────────────────────────────────────────────────
  // 本地开发使用 localhost；Docker 部署时由 docker-compose 注入容器内服务名
  // 兼容旧变量名 EMPLOYEE_SERVICE_URL（.env.example 历史命名）
  const personUrl =
    process.env.PERSON_SERVICE_URL ??
    process.env.EMPLOYEE_SERVICE_URL ??
    'http://localhost:8081'
  const companyUrl = process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083'
  const workerUrl = process.env.WORKER_ENGINE_URL ?? 'http://localhost:8082'
  const virtualOfficeUrl = process.env.VIRTUAL_OFFICE_URL ?? 'http://localhost:8084'

  const expressApp = app.getHttpAdapter().getInstance()

  /**
   * 创建反向代理中间件
   *
   * ⚠️ 重要：使用 pathFilter 而非 app.use(path, proxy) 的原因：
   *   Express 在 app.use('/persons', proxy) 时会从 req.url 中裁掉 '/persons'，
   *   导致 person-service 收到 '/123' 而非 '/persons/123'，产生 404。
   *   改用 app.use(proxy) + pathFilter，Express 不裁路径，下游服务收到完整路径。
   *
   * 同时支持 HTTP / HTTPS 下游：
   *   - HTTP 目标：直接转发
   *   - HTTPS 目标：附加 https.Agent，关闭证书验证（支持自签证书，适合开发/内网）
   */
  const makeProxy = (
    target: string,
    label: string,
    matchPrefixes: string[],
  ) => {
    const isHttps = target.startsWith('https://')

    return createProxyMiddleware({
      target,
      changeOrigin: true,

      // pathFilter 决定哪些请求交由此代理处理
      // 使用函数形式精确控制：精确匹配 或 前缀+斜杠，避免误匹配
      pathFilter: (pathname: string) =>
        matchPrefixes.some(p => pathname === p || pathname.startsWith(p + '/')),

      // HTTPS 下游支持：关闭证书验证（开发环境自签证书 / 内网服务）
      ...(isHttps && {
        secure: false,
        agent: new https.Agent({ rejectUnauthorized: false }),
      }),

      on: {
        error: (err: Error, _req: any, res: any) => {
          const code = (err as NodeJS.ErrnoException).code
          // 区分常见错误类型，方便排查
          if (code === 'ECONNREFUSED') {
            console.error(`[gateway] ${label} ✗ ECONNREFUSED — 服务未启动或端口错误: ${target}`)
          } else if (err.message.includes('Parse Error')) {
            console.error(`[gateway] ${label} ✗ Parse Error — 协议不匹配（目标可能需要 https://）: ${target}`)
          } else {
            console.error(`[gateway] ${label} ✗ ${code ?? 'ERROR'}: ${err.message}`)
          }
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ statusCode: 502, message: `${label} unavailable` }))
          }
        },
      },
    })
  }

  // ── 路由表 ───────────────────────────────────────────────────────────────────
  // 注意：不在 app.use 上写路径前缀，所有路径识别交由 pathFilter 处理
  //
  // person-service:  /persons  /chats  /tools
  // company-service: /companies
  // worker-engine:   /workers
  // 剩余 (/health)：由 NestJS HealthModule 直接响应
  expressApp.use(makeProxy(personUrl, 'person-service', ['/persons', '/chats', '/tools']))
  expressApp.use(makeProxy(companyUrl, 'company-service', ['/companies']))
  expressApp.use(makeProxy(workerUrl, 'worker-engine', ['/workers']))
  // virtual-office 独立服务; 不可达时 http-proxy 自己返回 502, 不影响主应用
  expressApp.use(makeProxy(virtualOfficeUrl, 'virtual-office-service', ['/office']))

  const port = process.env.GATEWAY_PORT ?? 8080
  await app.listen(port)
  console.log(`[gateway-service] running on port ${port}`)
  console.log(`  → person-service:        ${personUrl}`)
  console.log(`  → company-service:       ${companyUrl}`)
  console.log(`  → worker-engine:         ${workerUrl}`)
  console.log(`  → virtual-office-service:${virtualOfficeUrl}`)
}

bootstrap()
