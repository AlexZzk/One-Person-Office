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
import { PersonService } from './person.service'
import { CreatePersonDto } from './dto/create-person.dto'
import {
  UpdateCognitionDto,
  UpdatePersonDto,
} from './dto/update-person.dto'
import { ToolService } from '../tool/tool.service'
import { CompanyService } from '../company/company.service'
import type { GrantToolDTO } from '@claw/shared'

@Controller('persons')
export class PersonController {
  constructor(
    private readonly personService: PersonService,
    private readonly toolService: ToolService,
    private readonly companyService: CompanyService,
  ) {}

  // ─── Person CRUD ──────────────────────────────────────────────────────────

  /**
   * 创建 Person
   * POST /persons
   */
  @Post()
  @HttpCode(201)
  create(@Body() dto: CreatePersonDto) {
    return this.personService.create(dto)
  }

  /**
   * 列出所有 Person（支持过滤）
   * GET /persons?cognitiveType=AI&status=ACTIVE
   */
  @Get()
  findAll(
    @Query('cognitiveType') cognitiveType?: string,
    @Query('status') status?: string,
  ) {
    return this.personService.findAll({ cognitiveType, status })
  }

  /**
   * 查询单个 Person
   * GET /persons/:id
   */
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.personService.findOne(id)
  }

  /**
   * 更新 Person（Identity / SOUL / Cognition，部分更新）
   * PATCH /persons/:id
   */
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdatePersonDto) {
    return this.personService.update(id, dto)
  }

  /**
   * 删除 Person（级联删除所有关联数据）
   * DELETE /persons/:id
   */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.personService.remove(id)
  }

  /**
   * 批量清除数据（危险操作）
   * POST /persons/clear-data
   * Body: { types: ('persons' | 'chats')[] }
   */
  @Post('clear-data')
  clearData(@Body() body: { types: string[] }) {
    return this.personService.clearData(body.types ?? [])
  }

  // ─── Cognition 管理 ───────────────────────────────────────────────────────

  /**
   * 获取 Cognition 配置（不返回 token 明文）
   * GET /persons/:id/cognition
   */
  @Get(':id/cognition')
  getCognition(@Param('id') id: string) {
    return this.personService.getCognition(id)
  }

  /**
   * 设置或更新 Cognition 配置（upsert）
   * PUT /persons/:id/cognition
   */
  @Patch(':id/cognition')
  setCognition(@Param('id') id: string, @Body() dto: UpdateCognitionDto) {
    return this.personService.setCognition(id, dto)
  }

  /** POST /persons/apply-company-llm — 公司模型一键应用到全员 (AI 成员) */
  @Post('apply-company-llm')
  applyCompanyLlm(@Body() body: { companyId: string; companyLlmConfigId: string }) {
    return this.personService.applyCompanyLlmToAllMembers(body.companyId, body.companyLlmConfigId)
  }

  /**
   * 移除 Cognition（将 Person 降级为无认知驱动，效果等同 HUMAN 类型）
   * DELETE /persons/:id/cognition
   */
  @Delete(':id/cognition')
  @HttpCode(204)
  removeCognition(@Param('id') id: string) {
    return this.personService.removeCognition(id)
  }

  // ─── SOUL Profile 文件（可插拔）──────────────────────────────────────────

  /**
   * 获取 Person 的 SOUL 文件（若存在）
   * GET /persons/:id/soul-profile
   */
  @Get(':id/soul-profile')
  getSoulProfile(@Param('id') id: string) {
    return this.personService.getSoulProfile(id)
  }

  /**
   * 上传/覆盖 SOUL 文件（json / markdown）
   * PUT /persons/:id/soul-profile
   * Body: { content: string, format?: 'json' | 'markdown', sourceName?: string }
   */
  @Patch(':id/soul-profile')
  setSoulProfile(
    @Param('id') id: string,
    @Body() dto: { content: string; format?: 'json' | 'markdown'; sourceName?: string },
  ) {
    return this.personService.putSoulProfile(id, dto)
  }

  /**
   * 从当前 Person 基础 SOUL 生成独立 SOUL 文件
   * POST /persons/:id/soul-profile/generate
   */
  @Post(':id/soul-profile/generate')
  generateSoulProfile(@Param('id') id: string) {
    return this.personService.generateSoulProfile(id)
  }

  /**
   * 删除 SOUL 文件（回退到 Person 基础字段）
   * DELETE /persons/:id/soul-profile
   */
  @Delete(':id/soul-profile')
  @HttpCode(204)
  removeSoulProfile(@Param('id') id: string) {
    return this.personService.removeSoulProfile(id)
  }

  // ─── TodoItems ────────────────────────────────────────────────────────────

  /**
   * 查询 Person 的 TodoItem 列表（Action 层）
   * GET /persons/:id/todos?status=pending
   */
  @Get(':id/todos')
  getTodos(@Param('id') id: string, @Query('status') status?: string) {
    return this.personService.getTodos(id, status)
  }

  /**
   * 更新 Todo 状态（供前端手动调整）
   * PATCH /persons/:id/todos/:todoId
   * Body: { status: 'pending' | 'in_progress' | 'done' | 'deferred' | 'cancelled' }
   */
  @Patch(':id/todos/:todoId')
  updateTodo(
    @Param('id') id: string,
    @Param('todoId') todoId: string,
    @Body() dto: { status: string },
  ) {
    return this.personService.updateTodoStatus(id, todoId, dto.status)
  }

  /**
   * 主管手动回复某个任务 (兜底解卡: 看到阻塞/延期原因后补充信息让任务继续)
   * POST /persons/:id/todos/:todoId/reply
   * Body: { content: string, fromPersonId?: string }
   */
  @Post(':id/todos/:todoId/reply')
  replyTodo(
    @Param('id') id: string,
    @Param('todoId') todoId: string,
    @Body() dto: { content: string; fromPersonId?: string },
  ) {
    return this.personService.replyTodo(id, todoId, dto.content, dto.fromPersonId)
  }

  // ─── Reflections (Phase E3) ───────────────────────────────────────────────

  /**
   * 查询 Person 的反思记录列表（最新优先）
   * GET /persons/:id/reflections?limit=20
   */
  @Get(':id/reflections')
  getReflections(
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.personService.getReflections(id, limit ? parseInt(limit, 10) : 20)
  }

  /**
   * M4.1: 该 Person 视角下与所有同事的关系列表 (trustScore / 协作次数 / 上次互动)
   * GET /persons/:id/relationships
   */
  @Get(':id/relationships')
  getRelationships(@Param('id') id: string) {
    return this.personService.getRelationships(id)
  }

  /**
   * M3.3: 主动触发一次反思（被 company-service 在 project 归档时调用）。
   * POST /persons/:id/reflect
   * Body: { sourceType: 'session'|'todo'|'chat'|'project', sourceId: string, chatId?: string }
   */
  @Post(':id/reflect')
  triggerReflect(
    @Param('id') id: string,
    @Body() dto: { sourceType: 'session' | 'todo' | 'chat' | 'project'; sourceId: string; chatId?: string },
  ) {
    return this.personService.triggerReflect(id, dto.sourceType, dto.sourceId, dto.chatId)
  }

  // ─── Tools (Phase T1) ────────────────────────────────────────────────────

  /**
   * 获取 Person 已授权的工具列表
   * GET /persons/:id/tools
   */
  @Get(':id/tools')
  getTools(@Param('id') id: string) {
    return this.toolService.listPersonTools(id)
  }

  /**
   * 授权工具给 Person（可选：同时保存 Person 的工具配置）
   * POST /persons/:id/tools/:toolId
   * Body: { config?: Record<string, unknown> }
   */
  @Post(':id/tools/:toolId')
  @HttpCode(204)
  grantTool(
    @Param('id') id: string,
    @Param('toolId') toolId: string,
    @Body() dto: GrantToolDTO = {},
  ) {
    return this.toolService.grantTool(id, toolId, dto.config)
  }

  /**
   * 撤销 Person 的工具授权
   * DELETE /persons/:id/tools/:toolId
   */
  @Delete(':id/tools/:toolId')
  @HttpCode(204)
  revokeTool(@Param('id') id: string, @Param('toolId') toolId: string) {
    return this.toolService.revokeTool(id, toolId)
  }

  /**
   * 获取 Person 所属公司列表（含工作空间路径）
   * GET /persons/:id/companies
   *
   * M0.5: 旧 GET /persons/:id/workspace/copies 路由已删除
   * (PersonalProjectCopy 表已废止;前端用 /persons/:id/companies 取工作目录)
   */
  @Get(':id/companies')
  getPersonCompanies(@Param('id') id: string) {
    return this.companyService.getPersonCompanies(id)
  }
}
