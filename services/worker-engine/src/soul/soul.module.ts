import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { SoulProfileService } from './soul-profile.service'

@Module({
  imports: [StorageModule],
  providers: [SoulProfileService],
  exports: [SoulProfileService],
})
export class SoulModule {}
