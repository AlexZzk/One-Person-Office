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
import {
  CreateWorkspaceCommitDto,
  CreateWorkspacePushRequestDto,
  MergeWorkspacePushRequestDto,
  ReviewWorkspacePushRequestDto,
  SyncWorkspaceDto,
} from './dto/workspace.dto'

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
   * 全局 PR 列表（按公司/项目聚合）
   * GET /companies/workspace/push-requests
   */
  @Get('workspace/push-requests')
  listGlobalWorkspacePushRequests(
    @Query('companyId') companyId?: string,
    @Query('status') status?: 'open' | 'approved' | 'merged' | 'rejected',
    @Query('projectPath') projectPath?: string,
  ) {
    return this.companyService.listGlobalWorkspacePushRequests({ companyId, status, projectPath })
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

  /**
   * 同步公司共享空间到个人工作空间（接口骨架）
   * POST /companies/:id/workspace/sync
   */
  @Post(':id/workspace/sync')
  @HttpCode(200)
  syncWorkspace(@Param('id') id: string, @Body() dto: SyncWorkspaceDto) {
    return this.companyService.syncWorkspace(id, dto)
  }

  /**
   * 提交个人工作空间 commit（接口骨架）
   * POST /companies/:id/workspace/commits
   */
  @Post(':id/workspace/commits')
  @HttpCode(201)
  createWorkspaceCommit(@Param('id') id: string, @Body() dto: CreateWorkspaceCommitDto) {
    return this.companyService.createWorkspaceCommit(id, dto)
  }

  /**
   * 发起 Push Request（接口骨架）
   * POST /companies/:id/workspace/push-requests
   */
  @Post(':id/workspace/push-requests')
  @HttpCode(201)
  createWorkspacePushRequest(@Param('id') id: string, @Body() dto: CreateWorkspacePushRequestDto) {
    return this.companyService.createWorkspacePushRequest(id, dto)
  }

  /**
   * 查询 Push Request 列表（接口骨架）
   * GET /companies/:id/workspace/push-requests?status=open|approved|merged|rejected
   */
  @Get(':id/workspace/push-requests')
  listWorkspacePushRequests(
    @Param('id') id: string,
    @Query('status') status?: 'open' | 'approved' | 'merged' | 'rejected',
  ) {
    return this.companyService.listWorkspacePushRequests(id, status)
  }

  /**
   * 审核 Push Request（接口骨架）
   * POST /companies/:id/workspace/push-requests/:pushRequestId/reviews
   */
  @Post(':id/workspace/push-requests/:pushRequestId/reviews')
  @HttpCode(200)
  reviewWorkspacePushRequest(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
    @Body() dto: ReviewWorkspacePushRequestDto,
  ) {
    return this.companyService.reviewWorkspacePushRequest(id, pushRequestId, dto)
  }

  /**
   * 查询 Push Request 审核记录
   * GET /companies/:id/workspace/push-requests/:pushRequestId/reviews
   */
  @Get(':id/workspace/push-requests/:pushRequestId/reviews')
  listWorkspacePushRequestReviews(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
  ) {
    return this.companyService.listWorkspacePushRequestReviews(id, pushRequestId)
  }

  /**
   * 合并 Push Request 到共享空间（接口骨架）
   * POST /companies/:id/workspace/push-requests/:pushRequestId/merge
   */
  @Post(':id/workspace/push-requests/:pushRequestId/merge')
  @HttpCode(200)
  mergeWorkspacePushRequest(
    @Param('id') id: string,
    @Param('pushRequestId') pushRequestId: string,
    @Body() dto: MergeWorkspacePushRequestDto,
  ) {
    return this.companyService.mergeWorkspacePushRequest(id, pushRequestId, dto)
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
