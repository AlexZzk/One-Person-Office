import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { SoulModule } from '../soul/soul.module'
import { ExecutionCognitionService } from './execution-cognition.service'

@Module({
  imports: [StorageModule, SoulModule],
  providers: [ExecutionCognitionService],
  exports: [ExecutionCognitionService],
})
export class ExecutionCognitionModule {}
