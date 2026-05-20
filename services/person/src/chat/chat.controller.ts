/**
 * ChatController — Chat REST API
 *
 * Direct Chat（两人）：
 *   POST /chats                         → 创建（或查重复用）
 *   GET  /chats                         → 列出全部（管理员视角，无需过滤）
 *   GET  /chats?personId=xxx            → 列出某 Person 参与的 Chat
 *   GET  /chats/:id                     → 获取 Chat 详情
 *   PATCH /chats/:id                    → 更新（群聊改名）
 *
 * Participants（群聊成员管理）：
 *   POST   /chats/:id/participants      → 加入成员
 *   DELETE /chats/:id/participants/:personId → 移除成员
 *
 * Sessions（Direct Chat 话题隔离）：
 *   GET  /chats/:id/sessions            → 列出会话
 *   POST /chats/:id/sessions            → 新建会话
 *
 * Messages：
 *   POST /chats/:id/messages            → 发送消息
 *   GET  /chats/:id/messages            → 获取全部消息
 *   GET  /chats/:id/messages?sessionId=xxx → 获取指定 session 消息
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'
import { ChatService } from './chat.service'
import { CreateChatDto, CreateChatSessionDto, PromoteToGroupDto } from './dto/create-chat.dto'
import { SendChatMessageDto } from './dto/send-chat-message.dto'

@Controller()
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  // ── Chat CRUD ──────────────────────────────────────────────────────────────

  @Post('chats')
  createChat(@Body() dto: CreateChatDto) {
    return this.chatService.createChat(dto)
  }

  @Get('chats')
  listChats(
    @Query('personId') personId?: string,
    @Query('readerPersonId') readerPersonId?: string,
  ) {
    return this.chatService.listChats(personId, readerPersonId)
  }

  @Post('chats/:id/read')
  markAsRead(@Param('id') chatId: string, @Body() body: { personId: string }) {
    return this.chatService.markAsRead(chatId, body.personId)
  }

  @Get('chats/:id')
  getChat(@Param('id') id: string) {
    return this.chatService.getChat(id)
  }

  @Patch('chats/:id')
  updateChat(@Param('id') id: string, @Body() body: { name?: string }) {
    return this.chatService.updateChat(id, body)
  }

  // ── Participants ───────────────────────────────────────────────────────────

  @Post('chats/:id/participants')
  addParticipant(@Param('id') chatId: string, @Body() body: { personId: string }) {
    return this.chatService.addParticipant(chatId, body.personId)
  }

  @Delete('chats/:id/participants/:personId')
  removeParticipant(@Param('id') chatId: string, @Param('personId') personId: string) {
    return this.chatService.removeParticipant(chatId, personId)
  }

  /** 把 1v1 私聊升级为群聊 (或往现有群里新增成员), 自动用 LLM 给新人生成前情提要 */
  @Post('chats/:id/promote-to-group')
  promoteToGroup(@Param('id') chatId: string, @Body() dto: PromoteToGroupDto) {
    return this.chatService.promoteToGroup(chatId, dto)
  }

  // ── Sessions (direct chat only) ────────────────────────────────────────────

  @Get('chats/:id/sessions')
  listSessions(@Param('id') chatId: string) {
    return this.chatService.listSessions(chatId)
  }

  @Post('chats/:id/sessions')
  createSession(@Param('id') chatId: string, @Body() dto: CreateChatSessionDto) {
    return this.chatService.createSession(chatId, dto)
  }

  @Post('chats/:id/sessions/:sessionId/close')
  closeSession(@Param('id') chatId: string, @Param('sessionId') sessionId: string) {
    return this.chatService.closeSession(chatId, sessionId)
  }

  /** M3.3: 归档整条 Chat,触发跨 session 的需求级反思。 */
  @Post('chats/:id/archive')
  archiveChat(@Param('id') chatId: string) {
    return this.chatService.archiveChat(chatId)
  }

  // ── Messages ───────────────────────────────────────────────────────────────

  @Post('chats/:id/messages')
  sendMessage(@Param('id') chatId: string, @Body() dto: SendChatMessageDto) {
    return this.chatService.sendMessage(chatId, dto)
  }

  @Get('chats/:id/messages')
  getMessages(
    @Param('id') chatId: string,
    @Query('sessionId') sessionId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.chatService.getMessages(chatId, {
      sessionId: sessionId ?? undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    })
  }
}
