import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { SkillModule } from '../skill/skill.module'
import { CompanyController } from './company.controller'
import { CompanyService } from './company.service'
import { RequirementController } from './requirement.controller'
import { RequirementService } from './requirement.service'
import { CompanyLLMConfigController } from './llm-config.controller'
import { CompanyLLMConfigService } from './llm-config.service'

@Module({
  imports: [StorageModule, SkillModule],
  controllers: [CompanyController, RequirementController, CompanyLLMConfigController],
  providers: [CompanyService, RequirementService, CompanyLLMConfigService],
  exports: [CompanyService, RequirementService, CompanyLLMConfigService],
})
export class CompanyModule {}
