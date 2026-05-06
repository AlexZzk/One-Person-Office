/**
 * ReflectionService — Person 反思系统（Phase E3）
 *
 * 职责：
 *   Session 关闭（或 Todo 完成）后，让 AI Person 对刚发生的事情进行反思，
 *   提炼出有价值的经验与洞察，并推动技能成长。
 *
 * 输出三样东西：
 *   1. ReflectionRecord — 反思记录（可查询、可审计）
 *   2. 技能熟练度更新   — 锻炼到的技能自然成长（慢速 EMA，符合现实）
 *   3. 情节记忆写入     — insights 以"reflection"类型存入 episodic_memories
 *                         （仅在 memoryEnabled=true 且 pgvector 可用时）
 *
 * 设计原则：
 *   - 记忆存的是"学到了什么"，不是"发生了什么"
 *   - 技能成长慢而真实：每次锻炼只增长 10% 的熟练度差距
 *   - 所有操作异步、不阻塞主流程；任何失败仅记录日志
 *   - 与 memoryEnabled 独立：reflectionEnabled=true 触发反思+技能更新；
 *     memoryEnabled=true 决定反思产出的 insights 是否写入向量记忆
 */

import { Inject, Injectable, Logger } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { EmbeddingService } from '../memory/embedding.service'
import { createLLMProvider } from '@claw/shared'
import type { DbCognition, SkillDelta } from '../storage/types'

// LLM 输出的反思结构
interface ReflectionOutput {
  summary: string
  insights: string[]
  skillAssessments: Array<{
    skillName: string
    exercisedLevel: number  // 0-100，LLM 对本次发挥质量的评估
    reason: string
  }>
}

@Injectable()
export class ReflectionService {
  private readonly logger = new Logger(ReflectionService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly embedding: EmbeddingService,
  ) {}

  // ── 核心入口 ────────────────────────────────────────────────────────────────

  /**
   * 对指定来源（session / todo）生成反思
   *
   * @param personId   执行反思的 Person
   * @param sourceType "session" | "todo"
   * @param sourceId   ChatSession.id 或 TodoItem.id
   * @param chatId     Session 所在的 Chat（方便加载消息）
   */
  async reflect(
    personId: string,
    sourceType: 'session' | 'todo',
    sourceId: string,
    chatId?: string,
  ): Promise<void> {
    try {
      const person = await this.store.findPerson(personId)
      if (!person) return
      if (!person.reflectionEnabled) return

      const cognition = person.cognition
      if (!cognition?.llmProvider || !cognition?.llmModel) {
        this.logger.warn(`[Reflection] person=${personId} has no LLM config, skip`)
        return
      }

      // 加载上下文材料
      const transcript = await this.loadTranscript(sourceType, sourceId, chatId, personId, person.name)
      if (!transcript) {
        this.logger.debug(`[Reflection] no content found for ${sourceType}=${sourceId}, skip`)
        return
      }

      // LLM 生成结构化反思
      const output = await this.generateReflection(person, cognition, transcript)
      if (!output) return

      // 应用技能成长
      const skillDeltas = await this.applySkillDeltas(personId, output.skillAssessments)

      // 持久化反思记录
      const record = await this.store.createReflectionRecord({
        personId,
        sourceType,
        sourceId,
        chatId: chatId ?? null,
        summary:     output.summary,
        insights:    output.insights,
        skillDeltas,
        rawOutput:   JSON.stringify(output),
      })

      this.logger.log(
        `[Reflection] done person=${personId} source=${sourceType}:${sourceId} ` +
        `insights=${output.insights.length} skillDeltas=${skillDeltas.filter(d => d.delta > 0).length} ` +
        `recordId=${record.id}`,
      )

      // 将 insights 写入情节记忆（需要 memoryEnabled + pgvector）
      if (person.memoryEnabled && output.insights.length > 0) {
        await this.storeInsightsAsMemory(personId, record.id, output.insights, chatId, cognition)
      }
    } catch (err: any) {
      this.logger.warn(`[Reflection] failed person=${personId}: ${err?.message}`)
    }
  }

  // ── 查询 ────────────────────────────────────────────────────────────────────

  async listReflections(personId: string, limit = 20) {
    const records = await this.store.findReflectionRecords(personId, limit)
    return records.map(r => ({
      id:          r.id,
      personId:    r.personId,
      sourceType:  r.sourceType,
      sourceId:    r.sourceId,
      chatId:      r.chatId,
      summary:     r.summary,
      insights:    this.parseJson<string[]>(r.insights, []),
      skillDeltas: this.parseJson<SkillDelta[]>(r.skillDeltas, []),
      createdAt:   r.createdAt,
    }))
  }

  // ── 上下文加载 ──────────────────────────────────────────────────────────────

  private async loadTranscript(
    sourceType: 'session' | 'todo',
    sourceId: string,
    chatId: string | undefined,
    personId: string,
    personName: string,
  ): Promise<string | null> {
    if (sourceType === 'session' && chatId) {
      const messages = await this.store.findChatMessages(chatId, { sessionId: sourceId, limit: 200 })
      if (!messages.length) return null

      // 从 AI Person 视角格式化消息
      return messages
        .map(m => `[${m.fromPersonId === personId ? personName : '对方'}]: ${m.content}`)
        .join('\n')
    }

    // TODO: sourceType === 'todo' — load todo + completion context (Phase E3.5+)
    return null
  }

  // ── LLM 反思生成 ──────────────────────────────────────────────────────────

  private async generateReflection(
    person: { name: string; role: string },
    cognition: DbCognition,
    transcript: string,
  ): Promise<ReflectionOutput | null> {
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
      `You just completed a conversation and are now reflecting on it to grow as a professional. ` +
      `Respond ONLY with a valid JSON object — no markdown, no explanation, no code blocks.`

    const userMessage =
      `Here is the conversation transcript:\n\n${transcript}\n\n` +
      `Please reflect on this conversation and respond with a JSON object in this exact format:\n` +
      `{\n` +
      `  "summary": "1-2 sentence factual description of what happened",\n` +
      `  "insights": ["key learning or experience worth remembering", "..."],\n` +
      `  "skillAssessments": [\n` +
      `    {"skillName": "exact skill name from your profile", "exercisedLevel": 0-100, "reason": "why"}\n` +
      `  ]\n` +
      `}\n\n` +
      `Guidelines:\n` +
      `- insights should be actionable lessons, not just summaries (2-4 items)\n` +
      `- skillAssessments: only include skills you actually exercised; exercisedLevel reflects your performance quality this time\n` +
      `- Be honest and specific in your self-assessment`

    try {
      const result = await llmProvider.call({
        model: cognition.llmModel!,
        apiKey: cognition.llmToken ?? '',
        systemPrompt,
        messages: [],
        userMessage,
        maxTokens: 600,
        timeoutMs: cognition.llmTimeoutMs ?? undefined,
      })

      const raw = result.content?.trim()
      if (!raw) return null

      // 提取 JSON（处理 LLM 可能包裹 markdown 的情况）
      const jsonMatch = raw.match(/\{[\s\S]*\}/)
      if (!jsonMatch) {
        this.logger.warn(`[Reflection] LLM did not return valid JSON: ${raw.slice(0, 200)}`)
        return null
      }

      const parsed = JSON.parse(jsonMatch[0]) as ReflectionOutput

      // 基础校验
      if (typeof parsed.summary !== 'string') return null
      if (!Array.isArray(parsed.insights)) parsed.insights = []
      if (!Array.isArray(parsed.skillAssessments)) parsed.skillAssessments = []

      return parsed
    } catch (err: any) {
      this.logger.warn(`[Reflection] LLM call failed: ${err?.message}`)
      return null
    }
  }

  // ── 技能成长应用 ──────────────────────────────────────────────────────────

  private async applySkillDeltas(
    personId: string,
    assessments: ReflectionOutput['skillAssessments'],
  ): Promise<SkillDelta[]> {
    if (!assessments.length) return []

    const skills = await this.store.findSkills(personId)
    const deltas: SkillDelta[] = []

    for (const assessment of assessments) {
      // 模糊匹配技能名称（不区分大小写，支持部分匹配）
      const skill = skills.find(s =>
        s.name.toLowerCase() === assessment.skillName.toLowerCase() ||
        s.name.toLowerCase().includes(assessment.skillName.toLowerCase()) ||
        assessment.skillName.toLowerCase().includes(s.name.toLowerCase()),
      )

      if (!skill) {
        this.logger.debug(`[Reflection] skill not found: "${assessment.skillName}", skip`)
        continue
      }

      const exercisedLevel = Math.max(0, Math.min(100, assessment.exercisedLevel))
      const currentProficiency = skill.proficiency

      // 慢速 EMA：只在表现高于当前水平时才成长，每次最多增长差距的 10%
      const rawGrowth = Math.max(0, exercisedLevel - currentProficiency) * 0.1
      const delta = Math.round(rawGrowth * 10) / 10  // 保留1位小数
      const newProficiency = Math.min(100, Math.round((currentProficiency + delta) * 10) / 10)

      if (delta > 0) {
        await this.store.updateSkill(skill.id, { proficiency: newProficiency })
        this.logger.log(
          `[Reflection] skill "${skill.name}" ${currentProficiency} → ${newProficiency} (+${delta})`,
        )
      }

      deltas.push({
        skillId:        skill.id,
        skillName:      skill.name,
        oldProficiency: currentProficiency,
        newProficiency,
        delta,
        reason:         assessment.reason,
      })
    }

    return deltas
  }

  // ── 将 insights 写入情节记忆 ──────────────────────────────────────────────

  private async storeInsightsAsMemory(
    personId: string,
    reflectionId: string,
    insights: string[],
    chatId: string | undefined,
    cognition: DbCognition,
  ): Promise<void> {
    try {
      const available = await this.store.isVectorAvailable()
      if (!available) return

      if (!this.embedding.isConfigured(cognition)) return

      // 将所有 insights 合并为一段，作为记忆的文本
      const memoryText = insights.join('\n')
      const vector = await this.embedding.embed(memoryText, cognition)

      await this.store.createEpisodicMemory({
        personId,
        sourceType: 'reflection',
        sourceId:   reflectionId,
        chatId:     chatId ?? null,
        summary:    memoryText,
        embedding:  vector,
        importance: 0.7,  // 反思产生的记忆比原始会话摘要更重要
      })

      this.logger.debug(`[Reflection] insights stored as episodic memory for person=${personId}`)
    } catch (err: any) {
      this.logger.warn(`[Reflection] storeInsightsAsMemory failed: ${err?.message}`)
    }
  }

  // ── 工具 ────────────────────────────────────────────────────────────────────

  private parseJson<T>(raw: string, fallback: T): T {
    try { return JSON.parse(raw) } catch { return fallback }
  }
}
