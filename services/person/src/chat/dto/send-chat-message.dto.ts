import { IsArray, IsNumber, IsOptional, IsString } from 'class-validator'

export class SendChatMessageDto {
  @IsString()
  fromPersonId!: string

  @IsString()
  content!: string

  /** 消息意图（默认 CHAT） */
  @IsOptional()
  @IsString()
  intent?: string

  /** 定向接收方（null = 广播） */
  @IsOptional()
  @IsString()
  toPersonId?: string | null

  /** @mention 列表 */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mentionedIds?: string[]

  /** direct 聊天：关联的 Session ID */
  @IsOptional()
  @IsString()
  sessionId?: string | null

  /** 内部 relay 深度，外部调用无需填写 */
  @IsOptional()
  @IsNumber()
  _relayDepth?: number

  /** 可选元数据 (JSON 字符串). 内部使用, 例如 T1-5 错误回退打 {systemError:true} 标记 */
  @IsOptional()
  @IsString()
  metadata?: string
}
