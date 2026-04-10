import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ExecutorModule } from '../executor/executor.module'
import { PersonStateModule } from '../person-state/person-state.module'
import { IdleLoopService } from './idle-loop.service'

@Module({
  imports: [StorageModule, ExecutorModule, PersonStateModule],
  providers: [IdleLoopService],
})
export class IdleLoopModule {}
