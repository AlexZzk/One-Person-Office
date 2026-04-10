import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { PersonStateService } from './person-state.service'

@Module({
  imports: [StorageModule],
  providers: [PersonStateService],
  exports: [PersonStateService],
})
export class PersonStateModule {}
