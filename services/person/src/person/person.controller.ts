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
  AddSkillDto,
  UpdateCognitionDto,
  UpdatePersonDto,
  UpdateSkillDto,
} from './dto/update-person.dto'

@Controller('persons')
export class PersonController {
  constructor(private readonly personService: PersonService) {}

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

  /**
   * 移除 Cognition（将 Person 降级为无认知驱动，效果等同 HUMAN 类型）
   * DELETE /persons/:id/cognition
   */
  @Delete(':id/cognition')
  @HttpCode(204)
  removeCognition(@Param('id') id: string) {
    return this.personService.removeCognition(id)
  }

  // ─── Skills 管理 ──────────────────────────────────────────────────────────

  /**
   * 获取 Person 的技能列表
   * GET /persons/:id/skills
   */
  @Get(':id/skills')
  getSkills(@Param('id') id: string) {
    return this.personService.getSkills(id)
  }

  /**
   * 添加技能
   * POST /persons/:id/skills
   */
  @Post(':id/skills')
  @HttpCode(201)
  addSkill(@Param('id') id: string, @Body() dto: AddSkillDto) {
    return this.personService.addSkill(id, dto)
  }

  /**
   * 更新技能（熟练度 / 描述）
   * PATCH /persons/:id/skills/:skillId
   */
  @Patch(':id/skills/:skillId')
  updateSkill(
    @Param('id') id: string,
    @Param('skillId') skillId: string,
    @Body() dto: UpdateSkillDto,
  ) {
    return this.personService.updateSkill(id, skillId, dto)
  }

  /**
   * 删除技能
   * DELETE /persons/:id/skills/:skillId
   */
  @Delete(':id/skills/:skillId')
  @HttpCode(204)
  removeSkill(@Param('id') id: string, @Param('skillId') skillId: string) {
    return this.personService.removeSkill(id, skillId)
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
}
