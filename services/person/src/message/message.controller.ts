import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { MessageService } from './message.service'
import { SendMessageDto } from './dto/send-message.dto'

@Controller('persons')
export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  /**
   * 发送消息给 Person（统一入口）
   *
   * POST /persons/:id/messages
   *
   * 根据 intent 自动路由：
   *   COMMAND / DELEGATION → 创建 TodoItem，返回 todoItemId
   *   CHAT / OPINION_REQUEST → 调用 Cognition(LLM)，返回 reply
   *   NOTIFY / FEEDBACK / ... → 存储，返回 delivered
   */
  @Post(':id/messages')
  send(@Param('id') id: string, @Body() dto: SendMessageDto) {
    return this.messageService.send(id, dto)
  }

  /**
   * 获取会话历史
   *
   * GET /persons/:id/conversations/:sessionId
   */
  @Get(':id/conversations/:sessionId')
  getHistory(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
  ) {
    return this.messageService.getHistory(id, sessionId)
  }

  /**
   * 列出 Person 的所有会话（含最新一条消息预览）
   *
   * GET /persons/:id/conversations
   */
  @Get(':id/conversations')
  listConversations(@Param('id') id: string) {
    return this.messageService.listConversations(id)
  }
}
