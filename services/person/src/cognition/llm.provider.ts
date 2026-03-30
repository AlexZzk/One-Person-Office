/**
 * LLM Provider 抽象层
 *
 * 职责：屏蔽不同大模型 API 的差异，对上层（CognitionService）提供统一接口
 *
 * 支持：
 *   - anthropic：Claude 系列（claude-sonnet-4-6 等）
 *   - openai：GPT 系列（gpt-4o 等）
 *
 * 扩展：实现 LLMProvider 接口即可接入新模型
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

// ─── Provider 工厂 ─────────────────────────────────────────────────────────────

export function createLLMProvider(provider: string): LLMProvider {
  switch (provider.toLowerCase()) {
    case 'anthropic':
      return new AnthropicProvider()
    case 'openai':
      return new OpenAIProvider()
    default:
      throw new Error(`Unsupported LLM provider: "${provider}". Supported: anthropic, openai`)
  }
}
