import { Logger } from '@nestjs/common'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

/**
 * WebhookHandler — 将工具调用转发给外部 HTTP 服务
 *
 * 用于非 TypeScript 工具（Python / Go / 任意语言）。
 * 外部服务只需实现一个 POST 接口，接受 input JSON，返回 ToolOutput JSON。
 *
 * 外部服务接口约定：
 *   POST <handlerUrl>
 *   Request body: { input: Record<string, unknown> }
 *   Response:     { data: {...}, artifacts?: [...] }
 */
export class WebhookHandler implements IToolHandler {
  private readonly logger = new Logger(WebhookHandler.name)

  constructor(
    private readonly handlerUrl: string,
    private readonly toolName: string,
    private readonly timeout: number = 30000,
  ) {}

  async execute(input: Record<string, unknown>, config: Record<string, unknown> = {}): Promise<ToolOutput> {
    this.logger.log(`[webhook] calling ${this.handlerUrl} for tool "${this.toolName}"`)
    const startedAt = Date.now()

    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.timeout)

      const response = await fetch(this.handlerUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input, config }),
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (!response.ok) {
        const text = await response.text()
        throw new Error(`Webhook returned ${response.status}: ${text}`)
      }

      const result = await response.json() as ToolOutput
      this.logger.log(`[webhook] success in ${Date.now() - startedAt}ms`)
      return result
    } catch (err: any) {
      const isTimeout = err.name === 'AbortError'
      this.logger.warn(`[webhook] failed: ${err.message}`)
      return {
        data: {
          success: false,
          error: isTimeout ? `Webhook timed out after ${this.timeout}ms` : err.message,
        },
      }
    }
  }
}
