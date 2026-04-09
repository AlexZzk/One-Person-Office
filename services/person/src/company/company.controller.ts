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
import { CompanyService } from './company.service'
import { CreateCompanyDto } from './dto/create-company.dto'
import { AddMemberDto, UpdateCompanyDto, UpdateMemberDto } from './dto/update-company.dto'

@Controller('companies')
export class CompanyController {
  constructor(private readonly companyService: CompanyService) {}

  // ─── Company CRUD ──────────────────────────────────────────────────────────

  /**
   * 创建公司
   * POST /companies
   */
  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateCompanyDto) {
    return this.companyService.create(dto)
  }

  /**
   * 列出所有公司
   * GET /companies
   */
  @Get()
  findAll() {
    return this.companyService.findAll()
  }

  /**
   * 查询单个公司（含成员列表）
   * GET /companies/:id
   */
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.companyService.findOne(id)
  }

  /**
   * 更新公司信息
   * PATCH /companies/:id
   */
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCompanyDto) {
    return this.companyService.update(id, dto)
  }

  /**
   * 删除公司（级联删除成员关系）
   * DELETE /companies/:id
   */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.companyService.remove(id)
  }

  // ─── Group Chat ────────────────────────────────────────────────────────────

  /**
   * 获取或创建公司官方群聊
   * POST /companies/:id/group-chat
   * Body: { creatorPersonId: string }
   */
  @Post(':id/group-chat')
  @HttpCode(200)
  getOrCreateGroupChat(
    @Param('id') id: string,
    @Body('creatorPersonId') creatorPersonId: string,
  ) {
    return this.companyService.getOrCreateGroupChat(id, creatorPersonId)
  }

  /**
   * 工作区总览（成员活动状态 + 群聊信息）
   * GET /companies/:id/workspace
   */
  @Get(':id/workspace')
  getWorkspace(@Param('id') id: string) {
    return this.companyService.getWorkspace(id)
  }

  // ─── Member management ─────────────────────────────────────────────────────

  /**
   * 获取公司成员列表
   * GET /companies/:id/members
   */
  @Get(':id/members')
  getMembers(@Param('id') id: string) {
    return this.companyService.getMembers(id)
  }

  /**
   * 添加 Person 为公司成员（员工）
   * POST /companies/:id/members
   */
  @Post(':id/members')
  @HttpCode(201)
  addMember(@Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.companyService.addMember(id, dto)
  }

  /**
   * 更新成员角色 / 职位
   * PATCH /companies/:id/members/:memberId
   */
  @Patch(':id/members/:memberId')
  updateMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.companyService.updateMember(id, memberId, dto)
  }

  /**
   * 移除成员（不删除 Person 本身）
   * DELETE /companies/:id/members/:memberId
   */
  @Delete(':id/members/:memberId')
  @HttpCode(204)
  removeMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.companyService.removeMember(id, memberId)
  }
}
