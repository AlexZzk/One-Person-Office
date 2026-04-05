import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { MemoryModule } from '../memory/memory.module'
import { ReflectionService } from './reflection.service'

@Module({
  imports: [StorageModule, MemoryModule],
  providers: [ReflectionService],
  exports: [ReflectionService],
})
export class ReflectionModule {}
