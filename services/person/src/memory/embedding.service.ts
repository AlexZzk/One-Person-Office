/**
 * EmbeddingService — 文本向量化抽象层
 *
 * 配置优先级（从高到低）：
 *   1. Person 个人配置（Cognition.embeddingProvider/Model/Token/BaseUrl）
 *   2. 系统环境变量（EMBEDDING_PROVIDER/MODEL/TOKEN/BASE_URL）
 *
 * 支持的 Provider：
 *   openai  — 调用 OpenAI 官方 embedding API（或任何 OpenAI 兼容协议）
 *   custom  — 等同 openai，但强制使用自定义 BASE_URL（Ollama / vLLM 等）
 *
 * 当没有配置任何 Embedding 时，抛出明确错误提示用户配置。
 */

import { Injectable, Logger } from '@nestjs/common'
import type { DbCognition } from '../storage/types'

export interface EmbeddingConfig {
  provider: string          // 'openai' | 'custom'
  model: string
  token: string
  baseUrl?: string          // 留空则用官方 API
}

@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name)

  /**
   * 将文本转换为 embedding 向量
   *
   * @param text      待向量化的文本
   * @param cognition 可选：Person 的 Cognition 配置，用于提取个人 embedding 设置
   * @returns         float[] 向量
   */
  async embed(text: string, cognition?: DbCognition | null): Promise<number[]> {
    const cfg = this.resolveConfig(cognition)

    this.logger.debug(
      `[Embedding] provider=${cfg.provider} model=${cfg.model} baseUrl=${cfg.baseUrl ?? 'official'} textLen=${text.length}`,
    )

    return this.callEmbeddingApi(text, cfg)
  }

  /**
   * 检查是否可以生成 Embedding（有配置）
   */
  isConfigured(cognition?: DbCognition | null): boolean {
    try {
      this.resolveConfig(cognition)
      return true
    } catch {
      return false
    }
  }

  // ── 配置解析 ────────────────────────────────────────────────────────────────

  resolveConfig(cognition?: DbCognition | null): EmbeddingConfig {
    // 1. Person 个人配置优先
    if (cognition?.embeddingProvider && cognition?.embeddingModel && cognition?.embeddingToken) {
      return {
        provider: cognition.embeddingProvider,
        model: cognition.embeddingModel,
        token: cognition.embeddingToken,
        baseUrl: cognition.embeddingBaseUrl ?? undefined,
      }
    }

    // 2. 系统环境变量
    const provider = process.env.EMBEDDING_PROVIDER
    const model    = process.env.EMBEDDING_MODEL
    const token    = process.env.EMBEDDING_TOKEN
    const baseUrl  = process.env.EMBEDDING_BASE_URL

    if (provider && model && token) {
      return { provider, model, token, baseUrl: baseUrl || undefined }
    }

    throw new Error(
      '[MemoryService] Embedding 未配置。\n' +
      '请在 .env 中设置 EMBEDDING_PROVIDER / EMBEDDING_MODEL / EMBEDDING_TOKEN，\n' +
      '或在 Person 的 Cognition 中配置个人 Embedding。\n' +
      '如需关闭此功能，请将 Person 的 memoryEnabled 设为 false。',
    )
  }

  // ── API 调用 ────────────────────────────────────────────────────────────────

  private async callEmbeddingApi(text: string, cfg: EmbeddingConfig): Promise<number[]> {
    const baseUrl = cfg.baseUrl?.replace(/\/$/, '') ?? 'https://api.openai.com/v1'
    const url = `${baseUrl}/embeddings`

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.token}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        input: text,
      }),
    })

    if (!response.ok) {
      const body = await response.text()
      throw new Error(`[EmbeddingService] API error ${response.status}: ${body}`)
    }

    const json = await response.json() as { data: Array<{ embedding: number[] }> }
    const embedding = json?.data?.[0]?.embedding

    if (!Array.isArray(embedding)) {
      throw new Error('[EmbeddingService] Unexpected API response: no embedding array')
    }

    return embedding
  }
}
