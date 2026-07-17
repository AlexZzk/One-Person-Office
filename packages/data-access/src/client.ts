/**
 * Prisma 客户端惰性单例。
 *
 * R6: 不在模块加载时实例化 —— STORAGE_ADAPTER=file 模式下服务不需要
 * (也可能没有 generate 过) @prisma/client, index.ts 的静态导入链必须保持
 * 与 @prisma/client 解耦。只有 PrismaStore 构造时才会真正 require。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _prisma: any = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getPrismaClient(): any {
  if (_prisma) return _prisma
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PrismaClient } = require('@prisma/client')
  // 全局单例，防止开发环境热重载时创建过多连接
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const globalForPrisma = globalThis as unknown as { prisma?: any }
  _prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
      // 默认仅输出错误日志，避免会话页高频 SQL 刷屏。
      log: ['error'],
    })
  if (process.env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = _prisma
  }
  return _prisma
}
