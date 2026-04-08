import { Injectable, Logger } from '@nestjs/common'
import { ToolRegistryService } from './tool-registry.service'
import type { ToolOutput } from './interfaces/tool-handler.interface'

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
    authConfig?: Record<string, unknown>,   // person's stored config for this tool
  ): Promise<{ output: ToolOutput; executionId: string | null; duration: number }> {
    const toolConfig = this.parseJson(tool.config)
    const timeout = (toolConfig.timeout as number | undefined) ?? 30000

    const handler = this.registry.getHandler(tool.handler, tool.handlerType, tool.handlerUrl ?? undefined)
    if (!handler) {
      const errOutput: ToolOutput = {
        data: { success: false, error: `No handler registered for "${tool.handler}" (type: ${tool.handlerType})` },
      }
      return { output: errOutput, executionId: null, duration: 0 }
    }

    let executionId: string | null = null
    if (this.db) {
      try {
        const rec = await this.db.toolExecution.create({
          data: { toolId: tool.id, personId: personId ?? null, input: JSON.stringify(input), status: 'running' },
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
      output = await Promise.race([
        handler.execute(input, authConfig ?? {}),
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

    if (this.db && executionId) {
      try {
        await this.db.toolExecution.update({
          where: { id: executionId },
          data: { output: JSON.stringify(output), status, error: errorMsg ?? null, duration, endedAt: new Date() },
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
