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
    const OpenAI = (await import('openai')).default

    // 构建 fetch options（SSL / 代理控制）
    // 仅在需要时创建自定义 Agent，避免影响全局网络设置
    let fetchOptions: Record<string, unknown> | undefined

    if (this.options.skipSsl || this.options.bypassProxy) {
      try {
        // undici 是 Node 18+ 的内置 HTTP 客户端（openai SDK 底层依赖）
        const { Agent } = await import('undici')
        fetchOptions = {
          dispatcher: new Agent({
            connect: {
              ...(this.options.skipSsl && { rejectUnauthorized: false }),
            },
            ...(this.options.bypassProxy && {
              // 空 proxy 配置 = 绕过系统代理直连
              proxyUri: undefined,
            }),
          }),
        }
      } catch {
        // undici 不可用时降级：设置进程级环境变量（不推荐，但保证功能可用）
        if (this.options.skipSsl) {
          process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
        }
      }
    }

    const client = new OpenAI({
      apiKey: params.apiKey || 'dummy-key', // 部分本地服务不校验 key
      baseURL: this.options.baseUrl,
      ...(fetchOptions && { fetchOptions }),
    })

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
    if (!choice.message.content) throw new Error('Empty LLM response from custom provider')

    return {
      content: choice.message.content,
      inputTokens: response.usage?.prompt_tokens,
      outputTokens: response.usage?.completion_tokens,
    }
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
