import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

// ── 加载 .env 文件 ────────────────────────────────────────────────────────────
// nest start --watch 不会自动加载 .env，在此手动读取
// 已存在的环境变量（如 cross-env 注入的）优先级更高，不会被覆盖
const repoRoot = resolve(__dirname, '..', '..', '..') // src/ 或 dist/ → monorepo root
const envFile  = resolve(repoRoot, '.env')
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

// ── SQLite URL 绝对路径修正 ───────────────────────────────────────────────────
// Prisma Client 解析相对路径时基于 node_modules/.prisma/client/schema.prisma
// 的位置，而不是进程 CWD，所以必须在 Prisma 初始化前把相对路径转成绝对路径
// .env 中的路径以 monorepo 根目录为基准（services/xxx/dist → ../../../ = root）
if (process.env.DATABASE_URL?.startsWith('file:') && !process.env.DATABASE_URL.startsWith('file:/')) {
  const relativePath = process.env.DATABASE_URL.slice(5)
  process.env.DATABASE_URL = `file:${resolve(repoRoot, relativePath)}`
}

import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))
  app.enableCors()

  const port = process.env.PERSON_PORT || 8081
  // 显式绑定 0.0.0.0（IPv4），避免 Windows 上 Node.js 18+ 默认走 IPv6 dual-stack
  // 导致 gateway 以 localhost→::1 连接时命中其他进程
  await app.listen(port, '0.0.0.0')
  console.log(`[person-service] running on port ${port}`)
}

bootstrap()
