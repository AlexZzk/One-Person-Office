import { IsString, IsEnum, IsOptional, IsBoolean, IsUrl, IsObject } from 'class-validator'
import type { ToolType, HandlerType } from '@claw/shared'

const TOOL_TYPES = ['search', 'execute', 'storage', 'api', 'database', 'communication', 'custom']

export class CreateToolDto {
  @IsString() name!: string
  @IsEnum(TOOL_TYPES) type!: ToolType
  @IsString() description!: string
  @IsOptional() @IsString() version?: string
  @IsString() handler!: string
  @IsOptional() @IsEnum(['builtin', 'webhook']) handlerType?: HandlerType
  @IsOptional() @IsString() handlerUrl?: string
  @IsOptional() @IsObject() inputSchema?: Record<string, unknown>
  @IsOptional() @IsObject() outputSchema?: Record<string, unknown>
  @IsOptional() @IsObject() config?: Record<string, unknown>
  @IsOptional() @IsBoolean() enabled?: boolean
}

export class UpdateToolDto {
  @IsOptional() @IsString() name?: string
  @IsOptional() @IsString() description?: string
  @IsOptional() @IsBoolean() enabled?: boolean
  @IsOptional() @IsString() handlerUrl?: string
  @IsOptional() @IsObject() config?: Record<string, unknown>
}

export class ExecuteToolDto {
  @IsObject() input!: Record<string, unknown>
  @IsOptional() @IsString() personId?: string
}
