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

export interface LLMCallParams {
  model: string
  apiKey: string
  systemPrompt: string
  messages: LLMMessage[]  // 历史对话，不含当前新消息
  userMessage: string     // 当前轮次的用户消息
  maxTokens?: number
}

export interface LLMCallResult {
  content: string
  inputTokens?: number
  outputTokens?: number
}

export interface CustomProviderOptions {
  baseUrl: string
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
    const client = new Anthropic({ apiKey: params.apiKey })

    const messages: LLMMessage[] = [
      ...params.messages,
      { role: 'user', content: params.userMessage },
    ]

    const response = await client.messages.create({
      model: params.model,
      max_tokens: params.maxTokens ?? 1024,
      system: params.systemPrompt,
      messages,
    })

    const block = response.content[0]
    if (block.type !== 'text') throw new Error('Unexpected LLM response type')

    return {
      content: block.text,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    }
  }
}

// ─── OpenAI 实现 ───────────────────────────────────────────────────────────────

export class OpenAIProvider implements LLMProvider {
  async call(params: LLMCallParams): Promise<LLMCallResult> {
    const OpenAI = (await import('openai')).default
    const client = new OpenAI({ apiKey: params.apiKey })

    const messages = [
      { role: 'system' as const, content: params.systemPrompt },
      ...params.messages,
      { role: 'user' as const, content: params.userMessage },
    ]

    const response = await client.chat.completions.create({
      model: params.model,
      max_tokens: params.maxTokens ?? 1024,
      messages,
    })

    const choice = response.choices[0]
    if (!choice.message.content) throw new Error('Empty LLM response')

    return {
      content: choice.message.content,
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
// SSL 跳过：通过 undici Agent 实现（Node 18+ 内置），不影响其他请求
// 代理绕过：通过 undici Agent 设置空 proxy，仅对此连接生效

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
      choices: Array<{ message: { content: string | null } }>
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
    if (!choice.message.content) throw new Error('Empty LLM response from custom provider')

    return {
      content: choice.message.content,
      inputTokens: response.usage?.prompt_tokens,
      outputTokens: response.usage?.completion_tokens,
    }
  }

  private async callOpenAICompatible(
    params: LLMCallParams,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ) {
    const OpenAI = (await import('openai')).default
    const candidateUrls = this.buildCandidateUrls(this.options.baseUrl.replace(/\/+$/, ''))

    let httpsAgent: import('https').Agent | undefined
    if (this.options.skipSsl) {
      const https = await import('https')
      httpsAgent = new https.Agent({
        rejectUnauthorized: false,
      })
    }

    let lastError: unknown = new Error('Unknown custom provider error')
    for (const baseURL of candidateUrls) {
      try {
        const client = new OpenAI({
          apiKey: params.apiKey || 'dummy-key',
          baseURL,
          timeout: 30_000,
          ...(httpsAgent && { httpAgent: httpsAgent }),
        } as ConstructorParameters<typeof OpenAI>[0])

        const response = await client.chat.completions.create({
          model: params.model,
          max_tokens: params.maxTokens ?? 1024,
          messages,
        })
        return {
          choices: response.choices.map((c) => ({ message: { content: c.message.content } })),
          usage: {
            prompt_tokens: response.usage?.prompt_tokens,
            completion_tokens: response.usage?.completion_tokens,
          },
        }
      } catch (error) {
        lastError = error
      }
    }

    const message = lastError instanceof Error ? `${lastError.message}` : String(lastError)
    throw new Error(`Custom provider request failed after ${candidateUrls.length} attempt(s): ${message}`)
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
}

// ─── Provider 工厂 ─────────────────────────────────────────────────────────────

export function createLLMProvider(
  provider: string,
  customOptions?: CustomProviderOptions,
): LLMProvider {
  switch (provider.toLowerCase()) {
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
      throw new Error(
        `Unsupported LLM provider: "${provider}". Supported: anthropic, openai, custom`,
      )
  }
}
