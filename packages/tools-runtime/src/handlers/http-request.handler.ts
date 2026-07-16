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
 * HttpRequestHandler — 发起 HTTP 请求 (connector 类工具)
 *
 * 可用于调用外部 API、抓取网页内容、触发 Webhook 等场景。
 *
 * 平台 API 防火墙 (工具三分类原则): connector 工具只面向"外部世界"。
 * 平台自身服务 (gateway/person/worker/company) 的能力一律通过执行动作
 * (setup_project / submit_review / ...) 或 executor 注入提供, 不允许 AI
 * 用 http-request 直连内部 API — 那会绕过权限模型且让行为不可审计。
 * 用户自己的本地应用 (如 AI 团队开发中的 localhost:3000 站点) 不受影响。
 *
 * inputSchema 示例：
 *   { "url": "https://api.example.com/data", "method": "GET" }
 *   { "url": "https://api.example.com/create", "method": "POST", "body": {"key":"val"} }
 */
@Injectable()
export class HttpRequestHandler implements IToolHandler {
  private readonly logger = new Logger(HttpRequestHandler.name)

  /** 平台自身服务的 URL (host:port 归一化后比对) */
  private platformOrigins(): Set<string> {
    const urls = [
      process.env.GATEWAY_URL ?? 'http://localhost:8080',
      process.env.PERSON_SERVICE_URL ?? 'http://localhost:8081',
      process.env.WORKER_SERVICE_URL ?? 'http://localhost:8082',
      process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083',
    ]
    const origins = new Set<string>()
    for (const u of urls) {
      try {
        const parsed = new URL(u)
        origins.add(`${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`)
        // localhost 与 127.0.0.1 等价互记
        if (parsed.hostname === 'localhost') origins.add(`127.0.0.1:${parsed.port}`)
        if (parsed.hostname === '127.0.0.1') origins.add(`localhost:${parsed.port}`)
      } catch { /* 配置异常时跳过该条 */ }
    }
    return origins
  }

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { url, method = 'GET', headers = {}, body, timeout = 15000 } = input as unknown as HttpInput

    if (!url || typeof url !== 'string') {
      return { data: { success: false, error: 'url is required' } }
    }

    // 平台 API 防火墙
    try {
      const target = new URL(url)
      const targetKey = `${target.hostname}:${target.port || (target.protocol === 'https:' ? '443' : '80')}`
      if (this.platformOrigins().has(targetKey)) {
        this.logger.warn(`[http] BLOCKED platform-internal request: ${method} ${url}`)
        return {
          data: {
            success: false,
            code: 'PLATFORM_API_FORBIDDEN',
            error: `http-request cannot call ClawOffice platform services (${targetKey}). ` +
              `Platform capabilities are exposed as executor actions instead: ` +
              `use setup_project to create/bind projects & requirements, submit_review for PR reviews, ` +
              `file-read/file-list/file-search for reading project files. ` +
              `If you believe a needed platform capability has no action, block with reason=NEED_TOOL and explain.`,
            url,
            method,
          },
        }
      }
    } catch { /* URL 解析失败让后面的 fetch 报错, 保持原有错误语义 */ }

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
