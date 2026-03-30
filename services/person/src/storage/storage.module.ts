import { Module } from '@nestjs/common'
import { IStore } from './store.interface'
import { PrismaStore } from './prisma.store'
import { FileStore } from './file.store'

/**
 * StorageModule — 存储适配器选择
 *
 * 通过 STORAGE_ADAPTER 环境变量切换后端：
 *
 *   STORAGE_ADAPTER=file    → FileStore（JSON 文件，零依赖，无需数据库）
 *   STORAGE_ADAPTER=prisma  → PrismaStore（SQLite/PostgreSQL，默认）
 *
 * 当 DATABASE_URL 未配置或 prisma generate 未执行时，设置 STORAGE_ADAPTER=file
 * 即可让服务正常启动。
 */
@Module({
  providers: [
    {
      provide: IStore,
      useFactory: () => {
        const adapter = process.env.STORAGE_ADAPTER ?? 'prisma'
        if (adapter === 'file') {
          const path = process.env.FILE_STORE_PATH ?? './data/store.json'
          console.log(`[StorageModule] Using FileStore → ${path}`)
          return new FileStore()
        }
        console.log('[StorageModule] Using PrismaStore')
        return new PrismaStore()
      },
    },
  ],
  exports: [IStore],
})
export class StorageModule {}
