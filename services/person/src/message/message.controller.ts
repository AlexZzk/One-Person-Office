import { Body, Controller, Get, Logger, Param, Post, Query } from '@nestjs/common'
import { MessageService } from './message.service'
import { SendMessageDto } from './dto/send-message.dto'

@Controller()
export class MessageController {
  private readonly logger = new Logger(MessageController.name)

  constructor(private readonly messageService: MessageService) {}

  /**
   * 发送消息给 Person（统一入口）
   *
   * POST /persons/:id/messages
   */
  @Post('persons/:id/messages')
  send(@Param('id') id: string, @Body() dto: SendMessageDto) {
    this.logger.log(
      `[REQ] POST /persons/${id}/messages session=${dto.sessionId ?? 'new'} mode=${dto.deliveryMode ?? 'sync'} intent=${dto.intent ?? 'CHAT'}`,
    )
    return this.messageService.send(id, dto)
  }

  /**
   * 分页获取会话消息
   *
   * GET /persons/:id/conversations/:sessionId/messages?offset=0&limit=50
   */
  @Get('persons/:id/conversations/:sessionId/messages')
  getPagedMessages(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @Query('offset') offset = '0',
    @Query('limit') limit = '50',
  ) {
    return this.messageService.getPagedMessages(id, sessionId, +offset, +limit)
  }

  /**
   * 获取会话历史（全量，兼容旧接口）
   *
   * GET /persons/:id/conversations/:sessionId
   */
  @Get('persons/:id/conversations/:sessionId')
  getHistory(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
  ) {
    return this.messageService.getHistory(id, sessionId)
  }

  /**
   * 列出 Person 的所有会话
   *
   * GET /persons/:id/conversations
   */
  @Get('persons/:id/conversations')
  listConversations(@Param('id') id: string) {
    return this.messageService.listConversations(id)
  }

  /**
   * 列出全部 Person 的最近会话（ConversationsView 侧边栏用）
   *
   * GET /conversations
   */
  @Get('conversations')
  listAllConversations() {
    return this.messageService.listAllConversations()
  }
}
