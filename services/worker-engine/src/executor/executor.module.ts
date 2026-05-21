import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ExecutionCognitionModule } from '../cognition/execution-cognition.module'
import { PersonStateModule } from '../person-state/person-state.module'
import { ToolModule } from '../tool/tool.module'
import { SkillModule } from '../skill/skill.module'
import { JobProfileModule } from '../job-profile/job-profile.module'
import { ExecutorService } from './executor.service'

@Module({
  imports: [
    StorageModule,
    ExecutionCognitionModule,
    PersonStateModule,
    ToolModule,
    SkillModule,
    JobProfileModule,
  ],
  providers: [ExecutorService],
  exports: [ExecutorService],
})
export class ExecutorModule {}
