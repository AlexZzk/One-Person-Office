import { resolve } from 'path'

// ── SQLite URL 绝对路径修正 ───────────────────────────────────────────────────
// Prisma Client 解析相对路径时基于 node_modules/.prisma/client/schema.prisma
// 的位置，而不是进程 CWD，所以必须在 Prisma 初始化前把相对路径转成绝对路径
// .env 中的路径以 monorepo 根目录为基准（services/xxx/dist → ../../../ = root）
if (process.env.DATABASE_URL?.startsWith('file:') && !process.env.DATABASE_URL.startsWith('file:/')) {
  const relativePath = process.env.DATABASE_URL.slice(5)
  const repoRoot = resolve(__dirname, '..', '..', '..') // services/person/dist → root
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
  await app.listen(port)
  console.log(`[person-service] running on port ${port}`)
}

bootstrap()
