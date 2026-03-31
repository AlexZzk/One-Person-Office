import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator'

export class SendMessageDto {
  @IsOptional()
  @IsEnum(['COMMAND', 'DELEGATION', 'CHAT', 'NOTIFY', 'RESULT_REPORT', 'OPINION_REQUEST', 'FEEDBACK', 'SYSTEM_NOTICE'])
  intent?: string

  @IsString()
  content!: string

  /** CHAT 会话 ID；不传则自动创建新会话 */
  @IsOptional()
  @IsString()
  sessionId?: string

  /** Person 互发时填写发送方 ID；用户直接发则不填 */
  @IsOptional()
  @IsString()
  senderPersonId?: string

  /** sync（默认）= 等待结果；async = 立即返回 jobId */
  @IsOptional()
  @IsEnum(['sync', 'async'])
  deliveryMode?: string

  /** COMMAND / DELEGATION 的 TodoItem 优先级，0-100，默认 50 */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  priority?: number

  /** COMMAND / DELEGATION 专属：结构化任务标题（不填则用 content 作为标题）*/
  @IsOptional()
  @IsString()
  taskTitle?: string

  /** COMMAND / DELEGATION 专属：任务详细描述 */
  @IsOptional()
  @IsString()
  taskDescription?: string

  /** COMMAND / DELEGATION 专属：截止时间（ISO 8601） */
  @IsOptional()
  @IsISO8601()
  taskDueAt?: string
}
