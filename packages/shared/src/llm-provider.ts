/**
 * LLM Provider 抽象层
 *
 * 职责：屏蔽不同大模型 API 的差异，对上层（CognitionService）提供统一接口
 *
 * 支持的 Provider：
 *   anthropic — Claude 系列（claude-sonnet-4-6 等），使用官方 SDK
 *   openai    — GPT 系列（gpt-4o 等），使用官方 SDK
 *   custom    — OpenAI 兼容协议，支持自部署模型（Ollama / vLLM / One-API / LiteLLM 等）
 *               可配置 Base URL、跳过 SSL 验证、绕过系统代理
 *
 * 审视模型（Watch/Heartbeat）使用同一套 Provider，由 CognitionService 负责选择
 * 使用哪套配置（主模型 or 独立审视模型）。
 *
 * 扩展：实现 LLMProvider 接口并在工厂函数中注册即可接入新模型。
 */

export interface LLMMessage {
  role: 'user' | 'assistant'
  content: string
}

/**
 * LLM 请求默认超时: 实际不限时 (24h)。
 * 对话式协作不是实时问答 — 模型"基本都会返回, 只是时间长短问题",
 * 短超时只会把慢响应变成假错误。仍可用 Person cognition.llmTimeoutMs 设定上限;
 * 传 0 或负数同样视为不限时。
 */
const DEFAULT_LLM_TIMEOUT_MS = 24 * 60 * 60 * 1000  // 24h ≈ 无限

/** 归一化超时: undefined/0/负数 → 不限时 (24h) */
function resolveTimeout(timeoutMs?: number): number {
  return timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_LLM_TIMEOUT_MS
}

/**
 * 单次 LLM 回复默认最大 Token 数：8192。
 * 推荐值：4096 / 8192 / 16384 / 32768（根据模型上下文窗口和需求选择）。
 * 可通过 Person Cognition 配置中的 llmMaxTokens 字段覆盖。
 */
export const DEFAULT_MAX_TOKENS = 8192

export interface LLMCallParams {
  model: string
  apiKey: string
  systemPrompt: string
  messages: LLMMessage[]  // 历史对话，不含当前新消息
  userMessage: string     // 当前轮次的用户消息
  maxTokens?: number
  /** LLM 请求超时（毫秒）。未设置时使用 DEFAULT_LLM_TIMEOUT_MS（10 分钟）。 */
  timeoutMs?: number
  /**
   * T1-6: 标记 system prompt 可缓存. Anthropic 会用 cache_control: ephemeral
   * 包裹 system, 让相同前缀的后续请求按 cache 命中价计费 (折扣高达 90%).
   * Task execution 场景下 system prompt 基本稳定 (角色/工具/skill index 跨步不变),
   * MAX_STEPS=15 时单任务 input token 成本可以降到 1/3 - 1/5.
   * 其他 provider (openai/custom) 自身有缓存机制 (OpenAI 自动按 prefix 缓存),
   * 此标记仅 AnthropicProvider 显式读取.
   */
  cacheSystemPrompt?: boolean
}

export interface LLMCallResult {
  content: string
  inputTokens?: number
  outputTokens?: number
  /** T1-6: Anthropic 返回的缓存读取/创建 token (仅 cache hit 时非 0) */
  cacheReadTokens?: number
  cacheCreationTokens?: number
}

export interface CustomProviderOptions {
  baseUrl: string
  authToken?: string
  skipSsl?: boolean
  bypassProxy?: boolean
  noProxy?: string
}

// ─── 抽象接口 ──────────────────────────────────────────────────────────────────

export interface LLMProvider {
  call(params: LLMCallParams): Promise<LLMCallResult>
}

// ─── Anthropic 实现 ────────────────────────────────────────────────────────────

export class AnthropicProvider implements LLMProvider {
  async call(params: LLMCallParams): Promise<LLMCallResult> {
    const Anthropic = (await import('@anthropic-ai/sdk')).default
    const client = new Anthropic({ apiKey: params.apiKey, timeout: resolveTimeout(params.timeoutMs) })

    const messages: LLMMessage[] = [
      ...params.messages,
      { role: 'user', content: params.userMessage },
    ]

    // T1-6: prompt caching. system 至少 1024 tokens 才会缓存; 短 prompt 走原路.
    // 不强行包裹 cache_control 在所有调用 — 仅在 cacheSystemPrompt=true 且 prompt
    // 够长 (估算 > 800 字符 ≈ 400 tokens, 留点 safety margin) 时启用.
    const systemPayload: any = (params.cacheSystemPrompt && params.systemPrompt.length > 800)
      ? [{ type: 'text', text: params.systemPrompt, cache_control: { type: 'ephemeral' } }]
      : params.systemPrompt

    const response = await client.messages.create({
      model: params.model,
      max_tokens: params.maxTokens ?? DEFAULT_MAX_TOKENS,
      system: systemPayload,
      messages,
    } as any)

    const block = response.content[0]
    if (block.type !== 'text') throw new Error('Unexpected LLM response type')

    const usage = response.usage as any
    return {
      content: block.text,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? undefined,
      cacheCreationTokens: usage.cache_creation_input_tokens ?? undefined,
    }
  }
}

// ─── OpenAI 实现 ───────────────────────────────────────────────────────────────

export class OpenAIProvider implements LLMProvider {
  async call(params: LLMCallParams): Promise<LLMCallResult> {
    const OpenAI = (await import('openai')).default
    const client = new OpenAI({ apiKey: params.apiKey, timeout: resolveTimeout(params.timeoutMs) })

    const messages = [
      { role: 'system' as const, content: params.systemPrompt },
      ...params.messages,
      { role: 'user' as const, content: params.userMessage },
    ]

    const response = await client.chat.completions.create({
      model: params.model,
      // 未显式配置时不限制输出长度 (max_tokens 对 OpenAI 协议是可选参数)
      ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
      messages,
    })

    const choice = response.choices[0]
    const content = choice.message.content
    if (!content) {
      const finishReason = choice.finish_reason
      if (finishReason === 'length') {
        throw new Error(`LLM response truncated: max_tokens limit reached (finish_reason=length). Consider increasing maxTokens.`)
      }
      throw new Error(`Empty LLM response (finish_reason=${finishReason ?? 'unknown'})`)
    }

    return {
      content,
      inputTokens: response.usage?.prompt_tokens,
      outputTokens: response.usage?.completion_tokens,
    }
  }
}

// ─── Custom（OpenAI 兼容协议）实现 ────────────────────────────────────────────
//
// 适用场景：
//   - Ollama 本地模型（http://localhost:11434/v1）
//   - vLLM 自部署服务
//   - One-API / LiteLLM 代理网关
//   - 任何实现了 OpenAI Chat Completions API 的服务
//
// SSL 跳过：通过 https.request 的 rejectUnauthorized=false 实现（仅 custom provider 生效）
// 代理绕过：通过临时改写进程代理环境变量实现（请求结束后恢复）

export class CustomProvider implements LLMProvider {
  constructor(private readonly options: CustomProviderOptions) {}

  async call(params: LLMCallParams): Promise<LLMCallResult> {
    const messages = [
      { role: 'system' as const, content: params.systemPrompt },
      ...params.messages,
      { role: 'user' as const, content: params.userMessage },
    ]

    const send = () => this.callOpenAICompatible(params, messages)

    let response: {
      choices: Array<{ message: { content: string | null }; finish_reason?: string | null }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    try {
      response = await this.withProxyEnv(send)
    } catch (error) {
      if (!this.options.bypassProxy && this.isLocalhostBaseUrl(this.options.baseUrl)) {
        // local models are commonly blocked by system proxy; fallback to direct
        response = await this.withProxyEnv(send, true)
      } else {
        throw error
      }
    }

    const choice = response.choices[0]
    const content = choice.message.content
    if (!content) {
      const finishReason = choice.finish_reason
      if (finishReason === 'length') {
        throw new Error(`LLM response truncated: max_tokens limit reached (finish_reason=length). Consider increasing maxTokens.`)
      }
      if (finishReason === 'content_filter') {
        throw new Error(`LLM response blocked by content filter (finish_reason=content_filter)`)
      }
      throw new Error(`Empty LLM response from custom provider (finish_reason=${finishReason ?? 'unknown'})`)
    }

    return {
      content,
      inputTokens: response.usage?.prompt_tokens,
      outputTokens: response.usage?.completion_tokens,
    }
  }

  /**
   * 瞬时错误自动重试:
   *   - 上游 429 (限流/并发上限) 与 5xx (如华为网关 '网络繁忙, 请稍后重试')
   *     属可恢复错误, 按指数退避重试 (默认 3 次: 1.5s / 4.5s / 13.5s)。
   *   - 4xx 鉴权/参数错误不重试 (重试也不会好)。
   *   - 次数用 LLM_RETRY_ATTEMPTS 环境变量调整 (0=关闭重试)。
   */
  private async callOpenAICompatible(
    params: LLMCallParams,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ) {
    const maxRetries = Number(process.env.LLM_RETRY_ATTEMPTS ?? '3')
    let lastErr: unknown
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.tryAllEndpoints(params, messages)
      } catch (err: any) {
        lastErr = err
        const msg = String(err?.message ?? err)
        // 只重试瞬时错误: 429 / 5xx / 网络层失败 (ECONNRESET 等)
        const transient = /HTTP (429|5\d\d) /.test(msg)
          || /ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|network/i.test(msg)
        if (!transient || attempt === maxRetries) throw err
        const delay = 1500 * Math.pow(3, attempt)
        console.warn(`[CustomProvider] transient error (attempt ${attempt + 1}/${maxRetries + 1}), retry in ${delay}ms: ${msg.slice(0, 200)}`)
        await new Promise(r => setTimeout(r, delay))
      }
    }
    throw lastErr
  }

  private async tryAllEndpoints(
    params: LLMCallParams,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ) {
    const candidateUrls = this.buildCandidateUrls(this.options.baseUrl.replace(/\/+$/, ''))

    let lastError: unknown = new Error('Unknown custom provider error')
    for (const baseURL of candidateUrls) {
      const endpoint = `${baseURL.replace(/\/+$/, '')}/chat/completions`
      try {
        const payload = {
          model: params.model,
          // 未显式配置时不下发 max_tokens, 由网关/模型自行决定输出上限
          ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
          messages,
          // 显式关闭流式，避免部分网关返回 SSE 导致 JSON 解析失败
          stream: false,
        }
        // 仅打印“是否启用 x-auth-token”，不打印明文 token，便于排查鉴权配置
        console.info(`[CustomProvider] request ${endpoint} | x-auth-token=${this.options.authToken ? 'configured' : 'absent'}`)
        const raw = await this.postJson(endpoint, payload, {
          'Content-Type': 'application/json',
          ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
          ...(this.options.authToken ? { 'x-auth-token': this.options.authToken } : {}),
        }, this.options.skipSsl ?? false, resolveTimeout(params.timeoutMs))

        if (raw.status < 200 || raw.status >= 300) {
          throw new Error(
            `HTTP ${raw.status} from ${endpoint}: ${raw.body.slice(0, 500) || '(empty body)'}`,
          )
        }

        const data = this.parseOpenAICompatibleResponse(raw.body, endpoint) as {
          choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>
          usage?: { prompt_tokens?: number; completion_tokens?: number }
        }
        if (!data.choices?.length) {
          throw new Error(`No choices returned from ${endpoint}`)
        }
        return {
          choices: data.choices.map((c) => ({
            message: { content: c.message?.content ?? null },
            finish_reason: c.finish_reason ?? null,
          })),
          usage: {
            prompt_tokens: data.usage?.prompt_tokens,
            completion_tokens: data.usage?.completion_tokens,
          },
        }
      } catch (error) {
        lastError = this.withEndpointError(error, endpoint)
      }
    }

    const message = lastError instanceof Error ? `${lastError.message}` : String(lastError)
    throw new Error(`Custom provider request failed (${candidateUrls.length} endpoint(s) tried): ${message}`)
  }


  private parseOpenAICompatibleResponse(rawBody: string, endpoint: string): {
    choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  } {
    const body = rawBody.trim()

    // 标准 JSON 响应
    if (!body.startsWith('data:')) {
      return JSON.parse(body)
    }

    // SSE 响应兼容：拼接每个 data: 行中的 JSON 片段（忽略 [DONE]）
    let mergedContent = ''
    let finishReason: string | null = null
    let promptTokens: number | undefined
    let completionTokens: number | undefined

    const lines = body.split(/\r?\n/)
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const dataPart = trimmed.slice(5).trim()
      if (!dataPart || dataPart === '[DONE]') continue

      const chunk = JSON.parse(dataPart) as any
      const choice = chunk?.choices?.[0]
      if (choice?.delta?.content) mergedContent += String(choice.delta.content)
      if (choice?.message?.content && !mergedContent) mergedContent = String(choice.message.content)
      if (choice?.finish_reason !== undefined && choice?.finish_reason !== null) finishReason = String(choice.finish_reason)

      if (chunk?.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens
        completionTokens = chunk.usage.completion_tokens ?? completionTokens
      }
    }

    if (!mergedContent && finishReason == null) {
      throw new Error(`Invalid SSE response from ${endpoint}: no content chunks`)
    }

    return {
      choices: [{ message: { content: mergedContent || null }, finish_reason: finishReason }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
    }
  }
  private async postJson(
    endpoint: string,
    payload: unknown,
    headers: Record<string, string>,
    skipSsl: boolean,
    timeoutMs: number = DEFAULT_LLM_TIMEOUT_MS,
  ): Promise<{ status: number; body: string }> {
    const url = new URL(endpoint)
    const body = JSON.stringify(payload)
    const requestHeaders = {
      ...headers,
      'Content-Length': Buffer.byteLength(body).toString(),
    }

    return new Promise((resolve, reject) => {
      const onResponse = (res: import('http').IncomingMessage) => {
        let chunks = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          chunks += chunk
        })
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: chunks })
        })
      }

      const onError = (err: Error) => reject(err)

      if (url.protocol === 'https:') {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const https = require('https') as typeof import('https')
        const req = https.request({
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port ? Number(url.port) : 443,
          method: 'POST',
          path: `${url.pathname}${url.search}`,
          headers: requestHeaders,
          rejectUnauthorized: !skipSsl,
        }, onResponse)
        req.setTimeout(timeoutMs, () => req.destroy(new Error(`Request timeout after ${timeoutMs}ms`)))
        req.on('error', onError)
        req.write(body)
        req.end()
        return
      }

      if (url.protocol === 'http:') {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const http = require('http') as typeof import('http')
        const req = http.request({
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port ? Number(url.port) : 80,
          method: 'POST',
          path: `${url.pathname}${url.search}`,
          headers: requestHeaders,
        }, onResponse)
        req.setTimeout(timeoutMs, () => req.destroy(new Error(`Request timeout after ${timeoutMs}ms`)))
        req.on('error', onError)
        req.write(body)
        req.end()
        return
      }

      reject(new Error(`Unsupported protocol: ${url.protocol}`))
    })
  }

  private async withProxyEnv<T>(fn: () => Promise<T>, forceBypassProxy = false): Promise<T> {
    const keys = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'] as const
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]])) as Record<string, string | undefined>

    try {
      if (this.options.bypassProxy || forceBypassProxy) {
        process.env.NO_PROXY = '*'
        process.env.no_proxy = '*'
        process.env.HTTP_PROXY = ''
        process.env.HTTPS_PROXY = ''
        process.env.ALL_PROXY = ''
        process.env.http_proxy = ''
        process.env.https_proxy = ''
        process.env.all_proxy = ''
      } else if (this.options.noProxy?.trim()) {
        const noProxy = this.options.noProxy.trim()
        process.env.NO_PROXY = prev.NO_PROXY ? `${prev.NO_PROXY},${noProxy}` : noProxy
        process.env.no_proxy = prev.no_proxy ? `${prev.no_proxy},${noProxy}` : noProxy
      } else if (this.options.skipSsl) {
        // 自签名证书通常来自内网网关，默认加到 NO_PROXY，避免企业代理劫持 TLS 握手
        const host = this.baseUrlHostname(this.options.baseUrl)
        if (host) {
          process.env.NO_PROXY = prev.NO_PROXY ? `${prev.NO_PROXY},${host}` : host
          process.env.no_proxy = prev.no_proxy ? `${prev.no_proxy},${host}` : host
        }
      }
      return await fn()
    } finally {
      for (const key of keys) {
        if (prev[key] === undefined) {
          delete process.env[key]
        } else {
          process.env[key] = prev[key]
        }
      }
    }
  }

  private isLocalhostBaseUrl(baseUrl: string): boolean {
    try {
      const host = new URL(baseUrl).hostname.toLowerCase()
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === 'host.docker.internal'
      )
    } catch {
      return false
    }
  }

  private buildCandidateUrls(baseUrl: string): string[] {
    try {
      const parsed = new URL(baseUrl)
      const path = parsed.pathname.replace(/\/+$/, '')
      const endpointPath = this.normalizeBasePath(path)
      const build = (host: string) => `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ''}${endpointPath}`
      const host = parsed.hostname.toLowerCase()

      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return this.uniq([
          build('localhost'),
          build('127.0.0.1'),
          build('host.docker.internal'),
        ])
      }
      return [build(parsed.hostname)]
    } catch {
      return [baseUrl]
    }
  }

  private normalizeBasePath(path: string): string {
    if (!path) return '/v1'
    if (path.endsWith('/chat/completions')) {
      return path.slice(0, -'/chat/completions'.length) || '/v1'
    }
    return path
  }

  private uniq(values: string[]): string[] {
    return Array.from(new Set(values))
  }

  private baseUrlHostname(baseUrl: string): string | undefined {
    try {
      return new URL(baseUrl).hostname
    } catch {
      return undefined
    }
  }

  private withEndpointError(error: unknown, endpoint: string): Error {
    if (error instanceof Error) {
      const cause = this.extractCauseMessage((error as Error & { cause?: unknown }).cause)
      const details = cause
        ? `${error.message} (endpoint: ${endpoint}; cause: ${cause})`
        : `${error.message} (endpoint: ${endpoint})`
      return new Error(details)
    }
    return new Error(`Unknown error at ${endpoint}: ${String(error)}`)
  }

  private extractCauseMessage(cause: unknown): string | undefined {
    if (!cause) return undefined
    if (cause instanceof Error) return cause.message
    if (typeof cause === 'object' && cause && 'message' in cause) {
      const message = (cause as { message?: unknown }).message
      if (typeof message === 'string') return message
    }
    return String(cause)
  }
}

// ─── Provider 工厂 ─────────────────────────────────────────────────────────────

/**
 * 统一 LLM 调用日志包装 — 所有 provider 共享一处观测点。
 *
 * 解决的问题 (用户实跑反馈):
 *   - 后台完全看不到模型调用过程 (何时调/调了多久/返回了什么)
 *   - 失败时真实上游错误 (如 429 并发上限) 被上层吞成 500, 无从排查
 *
 * 日志格式 (stdout, 各服务日志直接可见):
 *   [LLM>] provider=x model=y prompt=1234ch msgs=5      — 请求发出
 *   [LLM<] ok 2345ms in=1200 out=340 cacheR=800 | <内容前 500 字符>
 *   [LLM!] fail 2345ms provider=x model=y | <完整错误, 含上游 HTTP 状态与响应体>
 *
 * 内容截断长度可用 LLM_LOG_CONTENT_CHARS 环境变量调整 (0=不打印内容)。
 */
class LoggingProvider implements LLMProvider {
  constructor(private readonly inner: LLMProvider, private readonly label: string) {}

  async call(params: LLMCallParams): Promise<LLMCallResult> {
    const maxChars = Number(process.env.LLM_LOG_CONTENT_CHARS ?? '500')
    const started = Date.now()
    console.info(
      `[LLM>] provider=${this.label} model=${params.model} prompt=${params.systemPrompt.length}ch msgs=${params.messages.length} user=${params.userMessage.length}ch`,
    )
    try {
      const result = await this.inner.call(params)
      const dur = Date.now() - started
      const preview = maxChars > 0
        ? ` | ${result.content.slice(0, maxChars).replace(/\s+/g, ' ')}${result.content.length > maxChars ? '…' : ''}`
        : ''
      console.info(
        `[LLM<] ok ${dur}ms provider=${this.label} model=${params.model} in=${result.inputTokens ?? '?'} out=${result.outputTokens ?? '?'} cacheR=${result.cacheReadTokens ?? 0}${preview}`,
      )
      return result
    } catch (err: any) {
      const dur = Date.now() - started
      // err.message 已含上游真实信息 (custom: HTTP 状态+响应体; SDK: status+error type)
      const status = err?.status ?? err?.response?.status
      console.error(
        `[LLM!] fail ${dur}ms provider=${this.label} model=${params.model}${status ? ` status=${status}` : ''} | ${err?.message ?? err}`,
      )
      throw err
    }
  }
}

export function createLLMProvider(
  provider: string,
  customOptions?: CustomProviderOptions,
): LLMProvider {
  const key = provider.toLowerCase()
  const make = (): LLMProvider => {
    switch (key) {
      case 'anthropic':
        return new AnthropicProvider()
      case 'openai':
        return new OpenAIProvider()
      case 'custom':
        if (!customOptions?.baseUrl) {
          throw new Error('Custom provider requires baseUrl. Set it via PATCH /persons/{id}/cognition')
        }
        return new CustomProvider(customOptions)
      default:
        throw new Error(unknownProviderMessage(provider))
    }
  }
  return new LoggingProvider(make(), key)
}

function unknownProviderMessage(provider: string): string {
  return `Unsupported LLM provider: "${provider}". Supported: anthropic, openai, custom`
}
