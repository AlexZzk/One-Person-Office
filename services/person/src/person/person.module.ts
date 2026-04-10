import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ReflectionModule } from '../reflection/reflection.module'
import { ToolModule } from '../tool/tool.module'
import { CompanyModule } from '../company/company.module'
import { PersonController } from './person.controller'
import { PersonService } from './person.service'
import { SoulProfileService } from './soul-profile.service'

@Module({
  imports: [StorageModule, ReflectionModule, ToolModule, CompanyModule],
  controllers: [PersonController],
  providers: [PersonService, SoulProfileService],
  exports: [PersonService, SoulProfileService],
})
export class PersonModule {}
