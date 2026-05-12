import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { SkillModule } from '../skill/skill.module'
import { CompanyController } from './company.controller'
import { CompanyService } from './company.service'

@Module({
  imports: [StorageModule, SkillModule],
  controllers: [CompanyController],
  providers: [CompanyService],
  exports: [CompanyService],
})
export class CompanyModule {}
