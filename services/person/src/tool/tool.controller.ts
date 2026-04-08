import {
  Body, Controller, Delete, Get, HttpCode, Logger,
  Param, Patch, Post, Query,
} from '@nestjs/common'
import { ToolService } from './tool.service'
import { CreateToolDto, UpdateToolDto, ExecuteToolDto } from './dto/create-tool.dto'

/**
 * Tool REST 端点
 *
 * GET    /tools                       — 列出所有工具
 * POST   /tools                       — 创建工具
 * GET    /tools/handlers              — 列出已注册的内置 handler id 列表
 * GET    /tools/:id                   — 工具详情
 * PATCH  /tools/:id                   — 更新工具
 * DELETE /tools/:id                   — 删除工具（builtIn=true 不可删）
 * POST   /tools/:id/execute           — 直接执行工具
 * GET    /tools/:id/executions        — 执行历史
 *
 * Person-Tool 授权（在 PersonController 中）：
 * GET    /persons/:id/tools           — Person 授权的工具列表
 * POST   /persons/:id/tools/:toolId   — 授权工具给 Person
 * DELETE /persons/:id/tools/:toolId   — 撤销授权
 */
@Controller('tools')
export class ToolController {
  private readonly logger = new Logger(ToolController.name)

  constructor(private readonly toolService: ToolService) {}

  @Get()
  list() {
    return this.toolService.listTools()
  }

  @Get('handlers')
  listHandlers() {
    // Returns registered builtin handler ids so frontend can show options
    return { handlers: ['shell-runner', 'http-request'] }
  }

  @Post()
  create(@Body() dto: CreateToolDto) {
    return this.toolService.createTool(dto)
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.toolService.getTool(id)
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateToolDto) {
    return this.toolService.updateTool(id, dto)
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.toolService.deleteTool(id)
  }

  @Post(':id/execute')
  execute(@Param('id') id: string, @Body() dto: ExecuteToolDto) {
    return this.toolService.executeTool(id, dto)
  }

  @Get(':id/executions')
  executions(@Param('id') id: string, @Query('limit') limit?: string) {
    return this.toolService.getExecutions(id, limit ? parseInt(limit, 10) : 20)
  }
}
