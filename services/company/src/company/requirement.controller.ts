import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'
import { RequirementService } from './requirement.service'
import {
  CreateRequirementDto,
  DispatchRequirementDto,
  ListRequirementsQueryDto,
  UpdateRequirementDto,
} from './dto/requirement.dto'

@Controller('companies/:companyId/requirements')
export class RequirementController {
  constructor(private readonly requirementService: RequirementService) {}

  @Post()
  create(@Param('companyId') companyId: string, @Body() dto: CreateRequirementDto) {
    return this.requirementService.create(companyId, dto)
  }

  @Get()
  list(@Param('companyId') companyId: string, @Query() query: ListRequirementsQueryDto) {
    return this.requirementService.list(companyId, query)
  }

  @Get(':id')
  findOne(@Param('companyId') companyId: string, @Param('id') id: string) {
    return this.requirementService.findOne(companyId, id)
  }

  @Patch(':id')
  update(
    @Param('companyId') companyId: string,
    @Param('id') id: string,
    @Body() dto: UpdateRequirementDto,
  ) {
    return this.requirementService.update(companyId, id, dto)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('companyId') companyId: string, @Param('id') id: string) {
    return this.requirementService.remove(companyId, id)
  }

  /** POST /companies/:companyId/requirements/:id/dispatch — 派工到 assignee */
  @Post(':id/dispatch')
  dispatch(
    @Param('companyId') companyId: string,
    @Param('id') id: string,
    @Body() dto: DispatchRequirementDto,
  ) {
    return this.requirementService.dispatchTodo(companyId, id, {
      dispatchedByPersonId: dto.dispatchedByPersonId,
    })
  }
}
