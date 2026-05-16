import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common'
import { CompanyLLMConfigService } from './llm-config.service'
import { CreateCompanyLLMConfigDto, UpdateCompanyLLMConfigDto } from './dto/llm-config.dto'

@Controller('companies/:companyId/llm-configs')
export class CompanyLLMConfigController {
  constructor(private readonly service: CompanyLLMConfigService) {}

  @Post()
  create(@Param('companyId') companyId: string, @Body() dto: CreateCompanyLLMConfigDto) {
    return this.service.create(companyId, dto)
  }

  @Get()
  list(@Param('companyId') companyId: string) {
    return this.service.list(companyId)
  }

  @Get(':id')
  findOne(@Param('companyId') companyId: string, @Param('id') id: string) {
    return this.service.findOne(companyId, id)
  }

  @Patch(':id')
  update(
    @Param('companyId') companyId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCompanyLLMConfigDto,
  ) {
    return this.service.update(companyId, id, dto)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('companyId') companyId: string, @Param('id') id: string) {
    return this.service.remove(companyId, id)
  }
}
