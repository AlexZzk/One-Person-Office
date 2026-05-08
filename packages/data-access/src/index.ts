import { PrismaClient } from '@prisma/client'

// 全局单例，防止开发环境热重载时创建过多连接
const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    // 默认仅输出错误日志，避免会话页高频 SQL 刷屏。
    // 如需临时诊断 SQL，请使用 Prisma 中间件/外部 profiler，而非常驻 query log。
    log: ['error'],
  })

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

export * from '@prisma/client'
