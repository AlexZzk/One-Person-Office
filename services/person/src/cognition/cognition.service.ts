/**
 * CognitionService — Person 的「思考」层
 *
 * 职责：
 *   1. 从 Person 的 SOUL 构建 system prompt（persona）
 *   2. 从 Conversation 加载历史消息（上下文记忆）
 *   3. 调用对应的 LLM Provider 生成回复
 *   4. 把回复写入 Conversation（assistant 角色消息）
 *
 * 调用方（MessageService）只需提供：personId + conversationId + userMessage
 * CognitionService 负责其余所有细节
 */

import { Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { createLLMProvider, LLMMessage } from './llm.provider'

@Injectable()
export class CognitionService {
  private readonly logger = new Logger(CognitionService.name)

  constructor(@Inject(IStore) private readonly store: IStore) {}
  /**
   * P2P / 群聊场景下的 think 方法
   *
   * 在标准 think 基础上，注入额外的 P2P 上下文指令（防止无限循环）
   */
  async thinkInChat(
    personId: string,
    conversationId: string,
    userMessage: string,
    chatCtx: {
      isP2P: boolean       // 发送方也是 AI Person
      senderName?: string
      chatType: 'direct' | 'group'
      relayDepth: number
    },
  ): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    const cog = person.cognition
    if (!cog) throw new UnprocessableEntityException(`Person "${person.name}" has no Cognition configured.`)
    if (cog.mode !== 'LLM') throw new UnprocessableEntityException(`Person "${person.name}" uses RULE cognition mode`)
    if (!cog.llmProvider || !cog.llmModel) throw new UnprocessableEntityException(`Person "${person.name}" Cognition missing provider/model`)
    if (cog.llmProvider !== 'custom' && !cog.llmToken) throw new UnprocessableEntityException(`Person "${person.name}" has no LLM token configured.`)

    const basePrompt = this.buildSystemPrompt(person)
    const p2pSuffix = this.buildP2PInstruction(chatCtx)
    const systemPrompt = basePrompt + p2pSuffix

    const history = await this.loadHistory(conversationId)

    const customOptions =
      cog.llmProvider === 'custom' && cog.customBaseUrl
        ? { baseUrl: cog.customBaseUrl, skipSsl: cog.customSkipSsl ?? false, bypassProxy: cog.customBypassProxy ?? false, noProxy: cog.customNoProxy || undefined }
        : undefined

    const llmProvider = createLLMProvider(cog.llmProvider, customOptions)
    const result = await llmProvider.call({ model: cog.llmModel, apiKey: cog.llmToken ?? '', systemPrompt, messages: history, userMessage })
    return result.content
  }

  private buildP2PInstruction(ctx: { isP2P: boolean; senderName?: string; chatType: 'direct' | 'group'; relayDepth: number }): string {
    const lines: string[] = ['\n\n--- P2P Communication Guidelines ---']
    if (ctx.isP2P) {
      lines.push(`You are communicating with another AI colleague${ctx.senderName ? ` (${ctx.senderName})` : ''}.`)
      lines.push('IMPORTANT: Avoid unnecessary confirmations like "Got it", "Understood", "Noted" as standalone replies.')
      lines.push('Only reply if you have substantive information to add, a question to ask, or action to report.')
      lines.push('If the message is a report or notification that requires no action from you, you may respond very briefly or skip responding.')
    }
    if (ctx.relayDepth >= 2) {
      lines.push('WARNING: This conversation has multiple auto-replies already. Be concise and avoid triggering further back-and-forth.')
    }
    if (ctx.chatType === 'group') {
      lines.push('You are in a group chat. Only respond to messages directed at you or where your expertise is clearly needed.')
    }
    return lines.join('\n')
  }

  /**
   * 主入口：让 Person 对一条用户消息生成回复
   *
   * @param personId       - 接收并思考的 Person
   * @param conversationId - 所在会话（历史上下文来源）
   * @param userMessage    - 本轮用户消息内容
   * @returns              - LLM 生成的回复文本
   */
  async think(personId: string, conversationId: string, userMessage: string): Promise<string> {
    // 1. 加载 Person（SOUL + Cognition）
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    // 2. 校验 Cognition 配置
    const cog = person.cognition
    if (!cog) {
      throw new UnprocessableEntityException(
        `Person "${person.name}" has no Cognition configured. ` +
          `Set it via PATCH /persons/${personId}/cognition`,
      )
    }
    if (cog.mode !== 'LLM') {
      throw new UnprocessableEntityException(
        `Person "${person.name}" uses RULE cognition mode and cannot process CHAT messages`,
      )
    }
    if (!cog.llmProvider || !cog.llmModel) {
      throw new UnprocessableEntityException(
        `Person "${person.name}" Cognition is missing provider or model`,
      )
    }
    if (cog.llmProvider !== 'custom' && !cog.llmToken) {
      throw new UnprocessableEntityException(
        `Person "${person.name}" has no LLM token configured. ` +
          `Provide a token via PATCH /persons/${personId}/cognition`,
      )
    }

    // 3. 构建 system prompt（从 SOUL 提取 persona）
    const systemPrompt = this.buildSystemPrompt(person)

    // 4. 加载历史消息（按时间升序，作为上下文）
    const history = await this.loadHistory(conversationId)

    // 5. 调用 LLM（custom provider 需传入 baseUrl / SSL 配置）
    const customOptions =
      cog.llmProvider === 'custom' && cog.customBaseUrl
        ? {
            baseUrl: cog.customBaseUrl,
            skipSsl: cog.customSkipSsl ?? false,
            bypassProxy: cog.customBypassProxy ?? false,
            noProxy: cog.customNoProxy || undefined,
          }
        : undefined

    const llmProvider = createLLMProvider(cog.llmProvider, customOptions)
    this.logger.log(
      `[LLM] calling provider=${cog.llmProvider} model=${cog.llmModel} person=${person.name} history=${history.length}`,
    )
    const startedAt = Date.now()
    const result = await llmProvider.call({
      model: cog.llmModel,
      apiKey: cog.llmToken ?? '',
      systemPrompt,
      messages: history,
      userMessage,
    })

    this.logger.log(
      `[LLM] provider returned in ${Date.now() - startedAt}ms inputTokens=${result.inputTokens ?? 'n/a'} outputTokens=${result.outputTokens ?? 'n/a'}`,
    )

    return result.content
  }

  // ─── System Prompt 构建 ────────────────────────────────────────────────────

  private buildSystemPrompt(person: {
    name: string
    role: string
    backstory?: string | null
    personality: string
    values: string
    communicationStyle?: string | null
  }): string {
    const personality: string[] = JSON.parse(person.personality)
    const values: string[] = JSON.parse(person.values)

    const lines: string[] = []

    lines.push(`You are ${person.name}, a ${person.role}.`)

    if (person.backstory) {
      lines.push(`\nBackground: ${person.backstory}`)
    }

    if (personality.length > 0) {
      lines.push(`\nPersonality traits: ${personality.join(', ')}.`)
    }

    if (values.length > 0) {
      lines.push(`Core values: ${values.join(', ')}.`)
    }

    if (person.communicationStyle) {
      lines.push(`\nCommunication style: ${person.communicationStyle}`)
    }

    lines.push(
      '\nRespond as this person would, staying fully in character. ' +
        'Be natural, concise, and consistent with the personality described above.',
    )
    lines.push(
      '\nAfter your normal reply, append exactly one action block in this format:',
    )
    lines.push('<action>{"type":"reply"}</action>')
    lines.push(
      'If the user asks you to take/track work, use: ' +
      '<action>{"type":"todo","title":"...","description":"...","priority":50}</action>',
    )
    lines.push(
      'If the user asks you to relay a message to another person, use: ' +
      '<action>{"type":"relay","targetPersonName":"...","message":"..."}</action>',
    )
    lines.push('Never output more than one <action> block.')

    return lines.join('\n')
  }

  // ─── 历史消息加载 ──────────────────────────────────────────────────────────

  private async loadHistory(conversationId: string): Promise<LLMMessage[]> {
    const messages = await this.store.findMessages(conversationId, {
      roles: ['user', 'assistant'], // 排除 system 消息
      limit: 40, // 近期 40 条，避免超出 context window
    })

    return messages.map((m: { role: string; content: string }) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }))
  }
}
