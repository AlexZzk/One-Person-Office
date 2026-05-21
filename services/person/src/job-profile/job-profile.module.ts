import { Module } from '@nestjs/common'
import { JobProfileService } from './job-profile.service'

@Module({
  providers: [JobProfileService],
  exports: [JobProfileService],
})
export class JobProfileModule {}
