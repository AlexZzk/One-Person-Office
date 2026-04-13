import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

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

  const expressApp = app.getHttpAdapter().getInstance()

  const makeProxy = (target: string, label: string) =>
    createProxyMiddleware({
      target,
      changeOrigin: true,
      on: {
        error: (err: Error, _req: any, res: any) => {
          console.error(`[gateway] ${label} proxy error: ${err.message}`)
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ statusCode: 502, message: `${label} unavailable` }))
          }
        },
      },
    })

  // ── 路由表 ───────────────────────────────────────────────────────────────────
  // person-service:  /persons  /chats  /tools
  // company-service: /companies
  // worker-engine:   /workers
  const personProxy = makeProxy(personUrl, 'person-service')
  const companyProxy = makeProxy(companyUrl, 'company-service')
  const workerProxy = makeProxy(workerUrl, 'worker-engine')

  expressApp.use('/persons', personProxy)
  expressApp.use('/chats', personProxy)
  expressApp.use('/tools', personProxy)
  expressApp.use('/companies', companyProxy)
  expressApp.use('/workers', workerProxy)

  const port = process.env.GATEWAY_PORT ?? 8080
  await app.listen(port)
  console.log(`[gateway-service] running on port ${port}`)
  console.log(`  → person-service:  ${personUrl}`)
  console.log(`  → company-service: ${companyUrl}`)
  console.log(`  → worker-engine:   ${workerUrl}`)
}

bootstrap()
