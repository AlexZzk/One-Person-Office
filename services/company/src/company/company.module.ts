import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { SkillModule } from '../skill/skill.module'
import { CompanyController } from './company.controller'
import { CompanyService } from './company.service'
import { RequirementController } from './requirement.controller'
import { RequirementService } from './requirement.service'

@Module({
  imports: [StorageModule, SkillModule],
  controllers: [CompanyController, RequirementController],
  providers: [CompanyService, RequirementService],
  exports: [CompanyService, RequirementService],
})
export class CompanyModule {}
