import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ReflectionModule } from '../reflection/reflection.module'
import { ToolModule } from '../tool/tool.module'
import { PersonController } from './person.controller'
import { PersonService } from './person.service'

@Module({
  imports: [StorageModule, ReflectionModule, ToolModule],
  controllers: [PersonController],
  providers: [PersonService],
  exports: [PersonService],
})
export class PersonModule {}
