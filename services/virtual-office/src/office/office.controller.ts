import { Body, Controller, Get, Param, Patch } from '@nestjs/common'
import { OfficeService } from './office.service'
import { PersonAppearance } from '../storage/file.store'

@Controller('office/companies/:companyId')
export class OfficeController {
  constructor(private readonly office: OfficeService) {}

  @Get('config')
  getConfig(@Param('companyId') companyId: string) {
    return this.office.getConfig(companyId)
  }

  @Patch('config')
  updateConfig(@Param('companyId') companyId: string, @Body() patch: any) {
    return this.office.updateConfig(companyId, patch ?? {})
  }

  @Patch('appearance/:personId')
  setAppearance(
    @Param('companyId') companyId: string,
    @Param('personId') personId: string,
    @Body() appearance: PersonAppearance,
  ) {
    return this.office.setPersonAppearance(companyId, personId, appearance)
  }

  @Get('snapshot')
  snapshot(@Param('companyId') companyId: string) {
    return this.office.snapshot(companyId)
  }
}
