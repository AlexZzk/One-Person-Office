import { Module } from '@nestjs/common'
import { MessageController } from './message.controller'
import { MessageService } from './message.service'
import { CognitionService } from '../cognition/cognition.service'

@Module({
  controllers: [MessageController],
  providers: [MessageService, CognitionService],
  exports: [MessageService],
})
export class MessageModule {}
