import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { MemoryModule } from '../memory/memory.module'
import { ReflectionModule } from '../reflection/reflection.module'
import { ChatController } from './chat.controller'
import { ChatService } from './chat.service'
import { CognitionService } from '../cognition/cognition.service'

@Module({
  imports: [StorageModule, MemoryModule, ReflectionModule],
  controllers: [ChatController],
  providers: [ChatService, CognitionService],
  exports: [ChatService],
})
export class ChatModule {}
