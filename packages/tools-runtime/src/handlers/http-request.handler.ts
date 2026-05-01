import { Injectable, Logger } from '@nestjs/common'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface HttpInput {
  url: string
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'
  headers?: Record<string, string>
  body?: unknown
  timeout?: number  // ms, default 15000
}

/**
 * HttpRequestHandler — 发起 HTTP 请求
 *
 * 可用于调用外部 API、抓取网页内容、触发 Webhook 等场景。
 *
 * inputSchema 示例：
 *   { "url": "https://api.example.com/data", "method": "GET" }
 *   { "url": "https://api.example.com/create", "method": "POST", "body": {"key":"val"} }
 */
@Injectable()
export class HttpRequestHandler implements IToolHandler {
  private readonly logger = new Logger(HttpRequestHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { url, method = 'GET', headers = {}, body, timeout = 15000 } = input as unknown as HttpInput

    if (!url || typeof url !== 'string') {
      return { data: { success: false, error: 'url is required' } }
    }

    this.logger.log(`[http] ${method} ${url}`)
    const startedAt = Date.now()

    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeout)

      const requestInit: RequestInit = {
        method,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ClawOffice-Tool/1.0',
          ...headers,
        },
        signal: controller.signal,
      }

      if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
        requestInit.body = typeof body === 'string' ? body : JSON.stringify(body)
      }

      const response = await fetch(url, requestInit)
      clearTimeout(timer)

      const duration = Date.now() - startedAt
      const contentType = response.headers.get('content-type') ?? ''
      let responseBody: unknown

      if (contentType.includes('application/json')) {
        responseBody = await response.json()
      } else {
        responseBody = await response.text()
      }

      this.logger.log(`[http] ${response.status} in ${duration}ms`)

      return {
        data: {
          success: response.ok,
          status: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body: responseBody,
          duration,
          url,
          method,
        },
      }
    } catch (err: any) {
      const duration = Date.now() - startedAt
      const isTimeout = err.name === 'AbortError'
      this.logger.warn(`[http] ${isTimeout ? 'timeout' : 'error'} after ${duration}ms: ${err.message}`)
      return {
        data: {
          success: false,
          error: isTimeout ? `Request timed out after ${timeout}ms` : err.message,
          duration,
          url,
          method,
        },
      }
    }
  }
}
