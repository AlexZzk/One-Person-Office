import { Module } from '@nestjs/common'
import { AssetModule } from '../asset/asset.module'
import { CompanyClient } from '../upstream/company.client'
import { PersonClient } from '../upstream/person.client'
import { OfficeConfigStore } from '../storage/file.store'
import { PresenceService } from './presence.service'
import { OfficeService } from './office.service'
import { OfficeController } from './office.controller'

@Module({
  imports: [AssetModule],
  controllers: [OfficeController],
  providers: [
    CompanyClient,
    PersonClient,
    OfficeConfigStore,
    PresenceService,
    OfficeService,
  ],
})
export class OfficeModule {}
