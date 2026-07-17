/**
 * @claw/data-access — 数据访问统一入口
 *
 * R6 存储层合并: 此前 person / company / worker-engine 各自维护一套
 * IStore + FileStore + PrismaStore (~9800 行高度重复且已出现漂移),
 * 现合并为本包的单一实现, 三服务通过各自 src/storage/ 下的 shim 复用。
 *
 * 注意: 本入口不得静态依赖 @prisma/client —— STORAGE_ADAPTER=file 模式
 * 下客户端可能尚未 generate。Prisma 客户端经 getPrismaClient() 惰性加载。
 */
export * from './store/types'
export { IStore } from './store/store.interface'
export { FileStore } from './store/file.store'
export { PrismaStore } from './store/prisma.store'
export { getPrismaClient } from './client'
