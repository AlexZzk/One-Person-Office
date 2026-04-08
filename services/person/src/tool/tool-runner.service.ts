import { Injectable, Logger } from '@nestjs/common'
import { ToolRegistryService } from './tool-registry.service'
import type { ToolOutput } from './interfaces/tool-handler.interface'

/**
 * ToolRunnerService — 执行工具并记录执行日志
 *
 * 职责：
 *   1. 根据工具配置找到对应 Handler
 *   2. 执行 handler，计时
 *   3. 将执行记录写入 ToolExecution（DB 可用时）
 *   4. 任何 DB 错误不影响工具执行结果返回
 */
@Injectable()
export class ToolRunnerService {
  private readonly logger = new Logger(ToolRunnerService.name)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly db: any

  constructor(private readonly registry: ToolRegistryService) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const _req: any = typeof require !== 'undefined' ? require : null
      this.db = _req?.('@claw/data-access')?.prisma
    } catch {
      // DB not available — execution still works, just no persistence
    }
  }

  async run(
    tool: { id: string; handler: string; handlerType: string; handlerUrl?: string | null; config: string },
    input: Record<string, unknown>,
    personId?: string,
  ): Promise<{ output: ToolOutput; executionId: string | null; duration: number }> {
    const config = this.parseJson(tool.config)
    const timeout = (config.timeout as number | undefined) ?? 30000

    const handler = this.registry.getHandler(tool.handler, tool.handlerType, tool.handlerUrl ?? undefined)
    if (!handler) {
      const errOutput: ToolOutput = {
        data: { success: false, error: `No handler registered for "${tool.handler}" (type: ${tool.handlerType})` },
      }
      return { output: errOutput, executionId: null, duration: 0 }
    }

    // Create pending execution record
    let executionId: string | null = null
    if (this.db) {
      try {
        const rec = await this.db.toolExecution.create({
          data: {
            toolId: tool.id,
            personId: personId ?? null,
            input: JSON.stringify(input),
            status: 'running',
          },
        })
        executionId = rec.id
      } catch (err: any) {
        this.logger.warn(`[ToolRunner] failed to create execution record: ${err.message}`)
      }
    }

    const startedAt = Date.now()
    let output: ToolOutput
    let status: 'success' | 'error' = 'success'
    let errorMsg: string | undefined

    try {
      // Apply per-tool timeout if different from handler default
      output = await Promise.race([
        handler.execute(input),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Tool timed out after ${timeout}ms`)), timeout),
        ),
      ])
    } catch (err: any) {
      status = 'error'
      errorMsg = err.message
      output = { data: { success: false, error: err.message } }
    }

    const duration = Date.now() - startedAt

    // Update execution record
    if (this.db && executionId) {
      try {
        await this.db.toolExecution.update({
          where: { id: executionId },
          data: {
            output: JSON.stringify(output),
            status,
            error: errorMsg ?? null,
            duration,
            endedAt: new Date(),
          },
        })
      } catch (err: any) {
        this.logger.warn(`[ToolRunner] failed to update execution record: ${err.message}`)
      }
    }

    this.logger.log(`[ToolRunner] tool=${tool.handler} status=${status} duration=${duration}ms`)
    return { output, executionId, duration }
  }

  private parseJson(s: string): Record<string, unknown> {
    try { return JSON.parse(s) } catch { return {} }
  }
}
