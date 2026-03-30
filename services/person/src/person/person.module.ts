import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { PersonController } from './person.controller'
import { PersonService } from './person.service'

@Module({
  imports: [StorageModule],
  controllers: [PersonController],
  providers: [PersonService],
  exports: [PersonService],
})
export class PersonModule {}
