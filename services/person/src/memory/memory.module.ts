import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { EmbeddingService } from './embedding.service'
import { MemoryService } from './memory.service'

@Module({
  imports: [StorageModule],
  providers: [EmbeddingService, MemoryService],
  exports: [EmbeddingService, MemoryService],
})
export class MemoryModule {}
