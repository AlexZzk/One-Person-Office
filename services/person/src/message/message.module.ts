import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { MessageController } from './message.controller'
import { MessageService } from './message.service'
import { CognitionService } from '../cognition/cognition.service'

@Module({
  imports: [StorageModule],
  controllers: [MessageController],
  providers: [MessageService, CognitionService],
  exports: [MessageService],
})
export class MessageModule {}
