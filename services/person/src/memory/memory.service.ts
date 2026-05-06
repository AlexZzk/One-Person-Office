/**
 * MemoryService — Person 情节记忆系统（Phase E2）
 *
 * 核心职责：
 *   1. isAvailable()        — 检查 pgvector 是否可用（FileStore / 无 pgvector 时返回 false）
 *   2. summarizeAndStore()  — Session 关闭时，用 LLM 生成摘要 → Embedding → 持久化
 *   3. retrieveRelevant()   — 生成查询向量 → 向量相似度检索 → 返回相关摘要字符串列表
 *
 * 优雅降级策略：
 *   - 无 pgvector / FileStore 模式：所有操作静默跳过，不影响正常对话
 *   - 未配置 Embedding：同上，记忆功能无法使用但不报错（会记录 warn 日志）
 *   - Person.memoryEnabled = false：调用方负责判断，MemoryService 不重复检查
 */

import { Inject, Injectable, Logger } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { createLLMProvider } from '@claw/shared'
import { EmbeddingService } from './embedding.service'
import type { DbCognition } from '../storage/types'

@Injectable()
export class MemoryService {
  private readonly logger = new Logger(MemoryService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly embedding: EmbeddingService,
  ) {}

  // ── 可用性检测 ──────────────────────────────────────────────────────────────

  async isAvailable(): Promise<boolean> {
    return this.store.isVectorAvailable()
  }

  // ── 记忆写入：Session 关闭时触发 ─────────────────────────────────────────────

  /**
   * 对指定 Session 的全部消息生成摘要，Embedding 后存入情节记忆
   *
   * @param personId  要存储记忆的 Person ID
   * @param chatId    消息所在 Chat
   * @param sessionId 已关闭的 Session ID
   */
  async summarizeAndStore(personId: string, chatId: string, sessionId: string): Promise<void> {
    try {
      const available = await this.isAvailable()
      if (!available) {
        this.logger.debug(`[Memory] pgvector not available, skip summarize for person=${personId}`)
        return
      }

      // Load the person + cognition
      const person = await this.store.findPerson(personId)
      if (!person) return
      if (!person.memoryEnabled) return

      const cognition = person.cognition
      if (!cognition?.llmProvider || !cognition?.llmModel) {
        this.logger.warn(`[Memory] person=${personId} has no LLM config, cannot summarize`)
        return
      }

      // Check embedding is configured
      if (!this.embedding.isConfigured(cognition)) {
        this.logger.warn(
          `[Memory] person=${personId} has no embedding config — ` +
          '请在 .env 或 Person Cognition 中配置 Embedding 以启用记忆功能',
        )
        return
      }

      // Load session messages
      const messages = await this.store.findChatMessages(chatId, { sessionId, limit: 200 })
      if (messages.length === 0) {
        this.logger.debug(`[Memory] no messages in session=${sessionId}, skip`)
        return
      }

      // Format messages for summarization prompt
      const transcript = messages
        .map(m => `[${m.fromPersonId === personId ? person.name : '对方'}]: ${m.content}`)
        .join('\n')

      // Call LLM to generate summary
      const summary = await this.generateSummary(person, cognition, transcript)
      if (!summary) return

      // Generate embedding
      const vector = await this.embedding.embed(summary, cognition)

      // Store in episodic_memories
      await this.store.createEpisodicMemory({
        personId,
        sourceType: 'chat_session',
        sourceId: sessionId,
        chatId,
        summary,
        embedding: vector,
        importance: 0.5,
      })

      this.logger.log(
        `[Memory] stored episodic memory for person=${personId} session=${sessionId} summaryLen=${summary.length}`,
      )
    } catch (err: any) {
      // Memory errors should never block the main chat flow
      this.logger.warn(`[Memory] summarizeAndStore failed person=${personId}: ${err?.message}`)
    }
  }

  // ── 记忆检索：对话前注入相关历史经历 ──────────────────────────────────────────

  /**
   * 检索与当前对话最相关的情节记忆
   *
   * @param personId   Person ID
   * @param queryText  当前消息文本（用于向量相似度搜索）
   * @param cognition  Person 的 Cognition（用于选择 Embedding 配置）
   * @param topK       返回条数上限（默认 3）
   * @returns          摘要字符串列表（空数组 = 无相关记忆或功能不可用）
   */
  async retrieveRelevant(
    personId: string,
    queryText: string,
    cognition?: DbCognition | null,
    topK = 3,
  ): Promise<string[]> {
    try {
      const available = await this.isAvailable()
      if (!available) return []

      if (!this.embedding.isConfigured(cognition)) return []

      const queryVec = await this.embedding.embed(queryText, cognition)
      const memories = await this.store.searchEpisodicMemoriesByVector(personId, queryVec, topK)

      return memories.map(m => m.summary)
    } catch (err: any) {
      this.logger.warn(`[Memory] retrieveRelevant failed person=${personId}: ${err?.message}`)
      return []
    }
  }

  // ── Private: LLM 摘要生成 ──────────────────────────────────────────────────

  private async generateSummary(
    person: { name: string; role: string },
    cognition: DbCognition,
    transcript: string,
  ): Promise<string | null> {
    try {
      const customOptions =
        cognition.llmProvider === 'custom' && cognition.customBaseUrl
          ? {
              baseUrl: cognition.customBaseUrl,
              skipSsl: cognition.customSkipSsl ?? false,
              bypassProxy: cognition.customBypassProxy ?? false,
              noProxy: cognition.customNoProxy || undefined,
              authToken: cognition.customAuthToken || undefined,
            }
          : undefined

      const llmProvider = createLLMProvider(cognition.llmProvider!, customOptions)

      const systemPrompt =
        `You are ${person.name}, a ${person.role}. ` +
        `You are summarizing a conversation you participated in for your long-term memory. ` +
        `Write a concise summary (2-5 sentences) in first person capturing: ` +
        `who you talked with, key topics discussed, decisions made, and anything important to remember. ` +
        `Focus on facts and outcomes, not pleasantries.`

      const result = await llmProvider.call({
        model: cognition.llmModel!,
        apiKey: cognition.llmToken ?? '',
        systemPrompt,
        messages: [],
        userMessage:
          `Here is the conversation transcript:\n\n${transcript}\n\n` +
          `Please write a memory summary from your (${person.name}'s) perspective.`,
        maxTokens: 300,
        timeoutMs: cognition.llmTimeoutMs ?? undefined,
      })

      return result.content?.trim() || null
    } catch (err: any) {
      this.logger.warn(`[Memory] LLM summary generation failed: ${err?.message}`)
      return null
    }
  }
}
