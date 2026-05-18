import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

// ── 加载 .env 文件 (与其他服务一致) ─────────────────────────────────────────
const repoRoot = resolve(__dirname, '..', '..', '..')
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

import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'] })
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))
  app.enableCors()

  const port = parseInt(process.env.VIRTUAL_OFFICE_PORT ?? '8084', 10)
  await app.listen(port)
  console.log(`[virtual-office-service] Running on :${port}`)
}

bootstrap()
