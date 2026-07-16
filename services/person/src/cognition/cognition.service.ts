/**
 * CognitionService — Person 的「思考」层
 *
 * 职责：
 *   1. 从 Person 的 SOUL 构建 system prompt（persona）
 *   2. 从 ChatMessage 加载历史消息（上下文记忆）
 *   3. 调用对应的 LLM Provider 生成回复
 *
 * 调用方（ChatService）只需提供：personId + chatId + sessionId + userMessage
 * CognitionService 负责其余所有细节
 */

import { BadGatewayException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { createLLMProvider, CustomProviderOptions, DEFAULT_MAX_TOKENS, LLMMessage } from '@claw/shared'
import { MemoryService } from '../memory/memory.service'
import { SoulProfileService } from '../person/soul-profile.service'

export interface ChatContext {
  /** 发送方也是 AI Person（注入防循环指令） */
  isP2P: boolean
  senderName?: string
  chatType: 'direct' | 'group'
  relayDepth: number
}

/** Worker Engine 任务执行模式的上下文 */
export interface TaskExecutionContext {
  /** 委派任务的人的名字（用于提示词） */
  sourcePersonName?: string
  /** 最近的相关消息（文本列表，已格式化） */
  recentMessages?: string[]
  /** 本次执行循环中已完成的步骤历史 */
  executionHistory?: Array<{ step: number; thought: string; action: string; result?: string }>
  /** 任务从 waiting_reply 恢复时，收到的回复内容（ask_colleague 返回的消息） */
  resumedWithReply?: { fromPersonName: string; content: string }
}

@Injectable()
export class CognitionService {
  private readonly logger = new Logger(CognitionService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly memoryService: MemoryService,
    private readonly soulProfileService: SoulProfileService,
  ) {}

  /**
   * 核心入口：让 Person 对一条消息生成回复
   *
   * 历史上下文从 ChatMessage 加载（以 chatId + sessionId 为范围）
   * chatCtx 为 null 表示 Human→AI（无 P2P 防循环指令）
   *
   * @param personId    接收并思考的 Person
   * @param chatId      所在 Chat ID
   * @param sessionId   Session ID（direct chat 必填；group chat 传 null）
   * @param userMessage 本轮消息内容
   * @param chatCtx     P2P 上下文（AI→AI 或群聊时传入）
   */
  async thinkForChat(
    personId: string,
    chatId: string,
    sessionId: string | null,
    userMessage: string,
    chatCtx?: ChatContext,
    toolDescriptions?: string[],
  ): Promise<string> {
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
    // M5.x: 解析有效配置 (personal 或 company shared)
    const effective = await this.resolveEffectiveLlmConfig(cog, person.name)

    // 3. 构建 system prompt
    const companyContext = await this.buildCompanyContext(personId)
    // 加载当前未完成的 Todo，注入到提示词中防止重复创建
    const activeTodos = await this.store.findTodos(personId).catch(() => [])
    const pendingTodos = activeTodos.filter(t => t.status === 'pending' || t.status === 'in_progress' || t.status === 'waiting_reply')
    const basePrompt = await this.buildSystemPrompt(person, companyContext, toolDescriptions, pendingTodos)
    const p2pSuffix  = chatCtx ? this.buildP2PInstruction(chatCtx) : ''

    // 3a. 注入情节记忆（仅当 memoryEnabled 且 pgvector 可用时）
    let memorySuffix = ''
    if (person.memoryEnabled) {
      const relevantMemories = await this.memoryService.retrieveRelevant(
        personId,
        userMessage,
        cog,
      )
      if (relevantMemories.length > 0) {
        memorySuffix =
          '\n\n--- Relevant Past Experiences ---\n' +
          'The following are summaries of past conversations you remember. ' +
          'Use them to provide context-aware responses, but do not explicitly mention "I remember" unless it feels natural.\n' +
          relevantMemories.map((m, i) => `[Memory ${i + 1}]: ${m}`).join('\n')
        this.logger.debug(`[LLM] injecting ${relevantMemories.length} memories for person=${personId}`)
      }
    }

    const systemPrompt = basePrompt + memorySuffix + p2pSuffix

    // 4. 从 ChatMessage 加载历史（按时间升序，以 personId 区分 assistant/user）
    const rawHistory = await this.loadChatHistory(chatId, sessionId, personId)
    // max_tokens: 只有显式配置才限制; anthropic 场景 provider 内部有必填兜底
    const maxTokens = effective.maxTokens ?? cog.llmMaxTokens ?? undefined

    // 5. 调用 LLM
    const customOptions =
      effective.provider === 'custom' && effective.baseUrl
        ? {
            baseUrl: effective.baseUrl,
            skipSsl: effective.skipSsl ?? false,
            bypassProxy: effective.bypassProxy ?? false,
            noProxy: effective.noProxy || undefined,
            authToken: effective.authToken || undefined,
          }
        : undefined

    // 压缩超长历史（当估算 token 数超出预算时，将旧消息摘要为一条 summary 消息）
    const history = await this.compressHistoryIfNeeded(rawHistory, cog, customOptions)

    const llmProvider = createLLMProvider(effective.provider, customOptions)
    this.logger.log(
      `[LLM] calling provider=${effective.provider} model=${effective.model} person=${person.name} source=${cog.modelSource ?? 'personal'} history=${history.length}(raw=${rawHistory.length}) apiKey=${effective.token ? 'configured' : 'absent'} x-auth-token=${effective.authToken ? 'configured' : 'absent'}`,
    )
    const startedAt = Date.now()
    let result: import('@claw/shared').LLMCallResult
    try {
      result = await llmProvider.call({
        model: effective.model,
        apiKey: effective.token ?? '',
        systemPrompt,
        messages: history,
        userMessage,
        maxTokens,
        timeoutMs: effective.timeoutMs ?? cog.llmTimeoutMs ?? undefined,
        // T1-6: chat 场景下 system prompt (identity + company context + tools) 跨轮稳定, 启用 prompt cache
        cacheSystemPrompt: true,
      })
    } catch (err: any) {
      // BUGFIX: 此前非 HttpException 的 LLM 错误被 Nest 吞成 500 'Internal server error',
      // 上游真实原因 (如 429 并发上限、401 无效 key) 完全不可见。
      // 现在转 502 并携带真实错误信息, 前端/日志都能看到根因。
      throw new BadGatewayException(
        `LLM 调用失败 (provider=${effective.provider} model=${effective.model}): ${err?.message ?? err}`,
      )
    }

    this.logger.log(
      `[LLM] provider returned in ${Date.now() - startedAt}ms inputTokens=${result.inputTokens ?? 'n/a'} outputTokens=${result.outputTokens ?? 'n/a'}`,
    )

    return result.content
  }

  /**
   * Worker Engine 入口：让 Person 以任务执行模式思考并决定下一步行动
   *
   * 与 thinkForChat 的区别：
   *   - 聚焦于"完成一项任务"，而非"回应一条消息"
   *   - 系统提示明确告知可用动作（complete/send_message/use_tool/defer）
   *   - 要求 LLM 输出一个 <execution> 结构化块
   */
  async thinkForTask(
    personId: string,
    todo: { id: string; title: string; description?: string | null; sourceType: string; priority: number },
    ctx: TaskExecutionContext,
    toolDescriptions?: string[],
  ): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    const cog = person.cognition
    if (!cog) throw new UnprocessableEntityException(`Person "${person.name}" has no Cognition`)
    if (cog.mode !== 'LLM') throw new UnprocessableEntityException(`Person "${person.name}" uses RULE mode`)
    const effective = await this.resolveEffectiveLlmConfig(cog, person.name)

    // 构建任务执行专用系统提示（含工作空间路径）
    const companyContext = await this.buildCompanyContext(personId)
    const systemPrompt = await this.buildTaskSystemPrompt(person, todo, ctx, toolDescriptions, companyContext)

    // 构建用户消息（执行历史 + 当前步骤请求）
    const userMessage = this.buildTaskUserMessage(todo, ctx)

    const customOptions =
      effective.provider === 'custom' && effective.baseUrl
        ? { baseUrl: effective.baseUrl, skipSsl: effective.skipSsl ?? false, bypassProxy: effective.bypassProxy ?? false, noProxy: effective.noProxy || undefined, authToken: effective.authToken || undefined }
        : undefined

    const llmProvider = createLLMProvider(effective.provider, customOptions)
    this.logger.log(`[LLM/Task] person=${person.name} todo="${todo.title}" source=${cog.modelSource ?? 'personal'} step=${(ctx.executionHistory?.length ?? 0) + 1}`)

    const result = await llmProvider.call({
      model: effective.model,
      apiKey: effective.token ?? '',
      systemPrompt,
      messages: [],
      userMessage,
      maxTokens: effective.maxTokens ?? cog.llmMaxTokens ?? undefined,
      timeoutMs: effective.timeoutMs ?? cog.llmTimeoutMs ?? undefined,
      // T1-6: task execution prompt 跨步稳定, 启用 prompt cache
      cacheSystemPrompt: true,
    })

    return result.content
  }

  /**
   * M5.x: 解析 Cognition 的有效 LLM 配置.
   *   - modelSource='company' 且 companyLlmConfigId 存在 → 从 CompanyLLMConfig 拿
   *     provider / model / token / custom 字段
   *   - 否则用 personal 字段
   */
  private async resolveEffectiveLlmConfig(cog: any, personName: string) {
    if (cog.modelSource === 'company' && cog.companyLlmConfigId) {
      const cfg = await this.store.findCompanyLLMConfig(cog.companyLlmConfigId).catch(() => null)
      if (!cfg) {
        throw new UnprocessableEntityException(
          `Person "${personName}" 引用的公司模型配置 ${cog.companyLlmConfigId} 不存在; ` +
          `请重新选择或切回 personal 配置`,
        )
      }
      if (!cfg.provider || !cfg.model) {
        throw new UnprocessableEntityException(
          `公司模型配置 "${cfg.label}" 缺 provider / model`,
        )
      }
      if (cfg.provider !== 'custom' && !cfg.token) {
        throw new UnprocessableEntityException(
          `公司模型配置 "${cfg.label}" 缺 API token`,
        )
      }
      return {
        provider: cfg.provider, model: cfg.model, token: cfg.token,
        baseUrl: cfg.baseUrl, authToken: cfg.authToken,
        skipSsl: cfg.skipSsl, bypassProxy: cfg.bypassProxy, noProxy: cfg.noProxy,
        timeoutMs: cfg.timeoutMs, maxTokens: cfg.maxTokens,
      }
    }
    if (!cog.llmProvider || !cog.llmModel) {
      throw new UnprocessableEntityException(`Person "${personName}" missing LLM config`)
    }
    if (cog.llmProvider !== 'custom' && !cog.llmToken) {
      throw new UnprocessableEntityException(`Person "${personName}" missing LLM token`)
    }
    return {
      provider: cog.llmProvider, model: cog.llmModel, token: cog.llmToken,
      baseUrl: cog.customBaseUrl, authToken: cog.customAuthToken,
      skipSsl: cog.customSkipSsl ?? false,
      bypassProxy: cog.customBypassProxy ?? false,
      noProxy: cog.customNoProxy,
      timeoutMs: cog.llmTimeoutMs, maxTokens: cog.llmMaxTokens,
    }
  }

  // ─── System Prompt 构建 ────────────────────────────────────────────────────

  private async buildSystemPrompt(person: {
    id: string
    name: string
    role: string
    backstory?: string | null
    personality: string
    values: string
    communicationStyle?: string | null
  }, companyContext: string, toolDescriptions?: string[], pendingTodos?: Array<{ title: string; status: string }>): Promise<string> {
    const personality: string[] = JSON.parse(person.personality)
    const values: string[]      = JSON.parse(person.values)
    const override = await this.soulProfileService.resolveSoulOverride(person.id)
    const finalBackstory = override?.backstory ?? person.backstory ?? undefined
    const finalPersonality = override?.personality ?? personality
    const finalValues = override?.values ?? values
    const finalStyle = override?.communicationStyle ?? person.communicationStyle ?? undefined

    const lines: string[] = []

    lines.push(`You are ${person.name}, a ${person.role}.`)

    if (finalBackstory) {
      lines.push(`\nBackground: ${finalBackstory}`)
    }

    if (finalPersonality.length > 0) {
      lines.push(`\nPersonality traits: ${finalPersonality.join(', ')}.`)
    }

    if (finalValues.length > 0) {
      lines.push(`Core values: ${finalValues.join(', ')}.`)
    }

    if (finalStyle) {
      lines.push(`\nCommunication style: ${finalStyle}`)
    }

    lines.push(
      '\nRespond as this person would, staying fully in character. ' +
        'Be natural, concise, and consistent with the personality described above.',
    )
    if (companyContext) {
      lines.push(`\n${companyContext}`)
      lines.push('If someone asks which company you belong to, answer based on this context directly and clearly.')
    }
    lines.push(
      '\nAfter your normal reply, you may optionally append exactly one action block:',
    )
    lines.push('If you need to track work: <action>{"type":"todo","title":"...","description":"...","priority":50}</action>')
    lines.push(
      'If this conversation is complete and no further exchange is needed: ' +
      '<action>{"type":"done"}</action>',
    )
    lines.push(
      'If work involves OTHER colleagues (delegation, coordination, asking them to do something): ' +
      'do NOT try to message them from chat — create a todo for yourself instead; ' +
      'the task execution engine will let you delegate and communicate with them properly.',
    )
    lines.push('Never output more than one <action> block. Omit the block entirely if no action is needed.')
    lines.push(
      'Do not claim code has been committed/pushed, files have been created, or PR has been opened unless those actions are system-confirmed.',
    )
    lines.push(
      'If you are not sure whether such actions succeeded, explicitly say they are pending verification.',
    )
    lines.push(
      '\nIMPORTANT — Capability boundaries: ' +
      'The absence of a database (pgvector/PostgreSQL) ONLY affects episodic memory retrieval. ' +
      'It does NOT block coding, file creation, shell commands, API calls, or any other professional work. ' +
      'Never cite "no database" as a reason to refuse or delay a coding or development task.',
    )

    // ── 当前任务队列（防止重复创建 Todo）────────────────────────────────────────
    if (pendingTodos && pendingTodos.length > 0) {
      lines.push('\n\n--- Your Current Task Queue ---')
      lines.push('You already have these tasks recorded. Do NOT create duplicates:')
      for (const t of pendingTodos) {
        lines.push(`  [${t.status}] "${t.title}"`)
      }
      lines.push('RULE: If someone asks about a task already listed above, report its status — do NOT create a new todo for the same task.')
      lines.push('RULE: Only create a new <action> todo if the task is genuinely new and not already in the list above.')
    }

    // Phase T1: 工具能力说明（对话模式）────────────────────────────────────────
    if (toolDescriptions && toolDescriptions.length > 0) {
      lines.push('\n\n--- Tool Work Guidelines ---')
      lines.push('You have access to tools, but they can ONLY be executed through the TODO task system, NOT directly in conversation.')
      lines.push('If you need to create files, run shell commands, or use any tool:')
      lines.push('  1. Tell the user briefly what you will do (1-2 sentences)')
      lines.push('  2. Immediately append: <action>{"type":"todo","title":"<short task title>","description":"<specific steps and file paths>"}</action>')
      lines.push('  3. The system will execute it automatically in the background')
      lines.push('NEVER show raw shell commands, file paths, or system directories in your chat response.')
      lines.push('NEVER use <spawn>, <command>, <tool>, or any other XML-style tags for tool execution in chat.')
      lines.push('Just say what you will do naturally, then create the todo.')
      lines.push('If your task requires a specific tool NOT listed in your tool configuration, tell the user which tool is missing and ask them to configure it — do NOT create a todo you cannot execute.')
    } else {
      // 没有任何工具配置时，明确告知能力边界
      lines.push('\n\n--- Tool & Capability Limitations ---')
      lines.push('You currently have NO tools configured. This means you CANNOT:')
      lines.push('  ✗ Create or write files on disk (requires shell-runner tool)')
      lines.push('  ✗ Execute shell commands (requires shell-runner tool)')
      lines.push('  ✗ Make HTTP requests to external services (requires http-request tool)')
      lines.push('  ✗ Send emails (requires email tool)')
      lines.push('If someone asks you to perform any of the above, tell them clearly:')
      lines.push('  → Which specific tool is needed (e.g. "I need the Shell Execution tool to create this file")')
      lines.push('  → That they should configure it via the Tools settings')
      lines.push('Do NOT create a todo for tasks you cannot execute due to missing tools.')
    }

    // ── 定时/提醒任务说明 ──────────────────────────────────────────────────────
    lines.push('\n\n--- Scheduled & Reminder Tasks ---')
    lines.push('For time-based requests (reminders, meeting alerts, scheduled follow-ups):')
    lines.push('  - You CAN handle these by creating a todo with a dueAt time.')
    lines.push('  - Example for "remind me about the meeting at 10am":')
    lines.push('    <action>{"type":"todo","title":"Remind user about 10am meeting","description":"Send a meeting reminder message to the user","dueAt":"2026-04-13T10:00:00"}</action>')
    lines.push('  - Use ISO 8601 format for dueAt (e.g. "2026-04-13T10:00:00").')
    lines.push('  - Tell the user: "I\'ve noted this and will send you a reminder at the specified time."')
    lines.push('  - Do NOT say you lack scheduling capability — use a todo with dueAt instead.')

    return lines.join('\n')
  }

  private async buildCompanyContext(personId: string): Promise<string> {
    const memberships = await this.store.findPersonCompanies(personId)
    if (memberships.length === 0) {
      return 'You currently do not belong to any company.'
    }

    const companyInfos = await Promise.all(
      memberships.map(async m => {
        const company = await this.store.findCompany(m.companyId)
        // P1-A: 成员名单注入 — 此前聊天路径 prompt 里没有任何同事信息,
        // PM 在聊天里被派需求时根本不知道公司有谁, 只能靠用户点名。
        const roster = ((company as any)?.members ?? [])
          .filter((mm: any) => mm.personId !== personId && mm.person && mm.person.status === 'ACTIVE')
          .map((mm: any) => `${mm.person.name} (${mm.person.role}${mm.person.cognitiveType === 'HUMAN' ? ', human' : ''})`)
        return {
          name: company?.name ?? m.companyId,
          roster: roster as string[],
        }
      }),
    )

    const lines: string[] = []

    if (companyInfos.length === 1) {
      lines.push(`You are currently an employee of company "${companyInfos[0].name}".`)
      if (companyInfos[0].roster.length > 0) {
        lines.push(`Your colleagues in this company: ${companyInfos[0].roster.join('; ')}.`)
        lines.push('When the user asks for work that needs other roles, you CAN and SHOULD involve these colleagues')
        lines.push('by exact name (e.g. record a todo and mention who you plan to delegate to). Never claim you')
        lines.push('have no colleagues or ask the user who exists — the list above is authoritative.')
      } else {
        lines.push('You currently have NO colleagues in this company — if work needs other roles, tell the user to add people.')
      }
    } else {
      lines.push('You are currently associated with these companies:')
      for (const info of companyInfos) {
        lines.push(`- "${info.name}"${info.roster.length > 0 ? ` | colleagues: ${info.roster.join('; ')}` : ' | no colleagues yet'}`)
      }
    }

    // 单一事实源: 文件产出只发生在任务执行态 (executor 注入 codeRepo 沙箱, 产物走 git 可追溯)。
    // 此前这里教 AI 在聊天里用 shell 直写个人 workspace — 产物不进 git, 队友和用户
    // 都看不到, 是"AI 说完成了文档但工作目录里找不到"的来源之一。聊天态一律转任务。
    lines.push('IMPORTANT — file work policy:')
    lines.push('Do NOT create or edit project files directly while chatting (no shell heredocs, no ad-hoc file writes).')
    lines.push('All file work happens inside task execution, where the system binds you to the correct project')
    lines.push('code repo with sandboxed file tools, and your output reaches teammates and the user via git.')
    lines.push('If the user asks for work that produces files, record it as a todo (see the todo action);')
    lines.push('the task executor will provide the right workspace when the todo runs.')

    return lines.join('\n')
  }

  private buildP2PInstruction(ctx: ChatContext): string {
    const lines: string[] = ['\n\n--- P2P Communication Guidelines ---']
    if (ctx.isP2P) {
      lines.push(`You are communicating with another AI colleague${ctx.senderName ? ` (${ctx.senderName})` : ''}.`)
      lines.push('IMPORTANT: Avoid unnecessary confirmations like "Got it", "Understood", "Noted" as standalone replies.')
      lines.push('Only reply if you have substantive information to add, a question to ask, or action to report.')
      lines.push('If the message is a report or notification that requires no action from you, you may respond very briefly or skip responding.')
      lines.push('')
      lines.push('Conversation ending rules:')
      lines.push('- Keep the conversation going as long as there are open questions, unresolved tasks, or needed clarifications.')
      lines.push('- When the exchange is truly complete (e.g. you have confirmed everything needed, task is handed off, or nothing remains to discuss), end with: <action>{"type":"done"}</action>')
      lines.push('- Do NOT add <action>{"type":"done"}</action> unless the conversation is genuinely finished from your side.')
    }
    if (ctx.chatType === 'group') {
      lines.push('You are in a group chat. Only respond to messages directed at you or where your expertise is clearly needed.')
      if (ctx.senderName) {
        lines.push(`When replying, start your message with "@${ctx.senderName}，" to clearly indicate who you are addressing.`)
      }
    }
    return lines.join('\n')
  }

  // ─── 历史消息加载 ──────────────────────────────────────────────────────────

  /**
   * 从 ChatMessage 加载历史，转换为 LLM 消息格式
   * fromPersonId === personId → assistant；否则 → user
   */
  private async loadChatHistory(
    chatId: string,
    sessionId: string | null,
    personId: string,
    limit = 40,
  ): Promise<LLMMessage[]> {
    const messages = await this.store.findChatMessages(chatId, {
      sessionId: sessionId ?? undefined,
      limit,
    })

    // T1-5: 过滤 systemError 标记的错误回退消息.
    // chat.service 的 generateAIReply catch 块在 LLM 失败时会落库一条 NOTIFY +
    // metadata.systemError=true, 让前端能看到错误原因. 但下次 loadChatHistory 不能再
    // 把这条 AI"自己的报错"当成 assistant 回复喂回去, 否则模型会基于这段错误信息生成
    // 混乱后续 (e.g. 'I said 401 earlier so I cannot continue').
    const isSystemErrorFallback = (m: typeof messages[number]): boolean => {
      if (!m.metadata) return false
      try {
        const meta = JSON.parse(m.metadata)
        return meta?.systemError === true
      } catch {
        return false
      }
    }

    return messages
      .filter(m => !isSystemErrorFallback(m))
      .map(m => ({
        role: m.fromPersonId === personId ? 'assistant' : 'user' as 'assistant' | 'user',
        content: m.content,
      }))
  }

  // ─── 历史压缩 ──────────────────────────────────────────────────────────────

  /**
   * 粗略估算文本的 Token 数量。
   * 中英混合内容约 1 token = 2 个字符（保守估算，宁可高估避免超限）。
   */
  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 2)
  }

  /**
   * 当历史消息估算 token 数超过阈值时，将旧消息摘要压缩。
   *
   * 策略：
   *  - 保留最近 HISTORY_RECENT_KEEP 条消息原文
   *  - 将更早的消息通过 LLM 生成摘要，替换为一条 summary 消息
   *  - 摘要失败时退化为只保留最近消息（不抛出错误）
   */
  private readonly HISTORY_COMPRESS_THRESHOLD = 6000  // ~3000 中文字符或 ~6000 英文词
  private readonly HISTORY_RECENT_KEEP = 10

  private async compressHistoryIfNeeded(
    history: LLMMessage[],
    cog: { llmProvider: string | null; llmModel: string | null; llmToken: string | null; llmTimeoutMs: number | null },
    customOptions: CustomProviderOptions | undefined,
  ): Promise<LLMMessage[]> {
    if (history.length <= this.HISTORY_RECENT_KEEP) return history

    const totalTokens = history.reduce((sum, m) => sum + this.estimateTokens(m.content), 0)
    if (totalTokens <= this.HISTORY_COMPRESS_THRESHOLD) return history

    const toSummarize = history.slice(0, history.length - this.HISTORY_RECENT_KEEP)
    const recent = history.slice(history.length - this.HISTORY_RECENT_KEEP)

    this.logger.log(
      `[LLM] history compression: ${toSummarize.length} old messages (~${totalTokens} tokens) → summary`,
    )

    try {
      const summary = await this.summarizeHistory(toSummarize, cog, customOptions)
      return [
        { role: 'user', content: `[Earlier conversation summary: ${summary}]` },
        ...recent,
      ]
    } catch (err: any) {
      this.logger.warn(`[LLM] history compression failed, falling back to recent-only: ${err?.message}`)
      return recent
    }
  }

  private async summarizeHistory(
    messages: LLMMessage[],
    cog: { llmProvider: string | null; llmModel: string | null; llmToken: string | null; llmTimeoutMs: number | null },
    customOptions: CustomProviderOptions | undefined,
  ): Promise<string> {
    if (!cog.llmProvider || !cog.llmModel) {
      throw new Error('Cannot summarize history: LLM not configured')
    }

    const provider = createLLMProvider(cog.llmProvider, customOptions)
    const conversationText = messages
      .map(m => `${m.role === 'assistant' ? 'AI' : 'User'}: ${m.content.slice(0, 800)}`)
      .join('\n---\n')

    const result = await provider.call({
      model: cog.llmModel,
      apiKey: cog.llmToken ?? '',
      systemPrompt:
        'You are a concise conversation summarizer. ' +
        'Summarize the key points, facts, decisions, and context from the conversation in 3-5 sentences. ' +
        'Preserve important information that may be referenced later in the conversation.',
      messages: [],
      userMessage: `Please summarize this conversation history:\n\n${conversationText}`,
      maxTokens: 512,
      timeoutMs: cog.llmTimeoutMs ?? undefined,
    })

    return result.content
  }

  // ─── 主题命名 + 群聊背景摘要 (供 ChatService 调用) ─────────────────────────

  /**
   * 用 LLM 给 chat / session 起一个 6–14 字的中文主题名.
   * 取最近最多 8 条消息作为依据; 失败时返回空串(ChatService 自行回退).
   */
  async summarizeForTopic(personId: string, chatId: string, sessionId: string | null): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person?.cognition || person.cognition.mode !== 'LLM') return ''
    const effective = await this.resolveEffectiveLlmConfig(person.cognition, person.name).catch(() => null)
    if (!effective) return ''

    const messages = await this.store.findChatMessages(chatId, {
      sessionId: sessionId ?? undefined,
      limit: 8,
    }).catch(() => [])
    if (messages.length === 0) return ''

    const lines: string[] = []
    for (const m of messages) {
      const speaker = await this.store.findPersonBasic(m.fromPersonId).catch(() => null)
      lines.push(`${speaker?.name ?? '?'}: ${(m.content ?? '').slice(0, 200)}`)
    }

    const customOptions =
      effective.provider === 'custom' && effective.baseUrl
        ? {
            baseUrl: effective.baseUrl,
            skipSsl: effective.skipSsl ?? false,
            bypassProxy: effective.bypassProxy ?? false,
            noProxy: effective.noProxy || undefined,
            authToken: effective.authToken || undefined,
          }
        : undefined

    const provider = createLLMProvider(effective.provider, customOptions)
    try {
      const result = await provider.call({
        model: effective.model,
        apiKey: effective.token ?? '',
        systemPrompt:
          '你是会话主题命名器。请根据对话内容用中文产出 6 到 14 字的主题名,概括讨论的核心话题或目标,' +
          '禁止包含引号 / 标点 / 角色名 / 情绪修饰; 仅输出主题名本身,不要解释,不要换行。',
        messages: [],
        userMessage: `请给以下对话起一个简短主题名:\n\n${lines.join('\n')}`,
        maxTokens: 64,
        timeoutMs: effective.timeoutMs ?? undefined,
      })
      let topic = (result.content ?? '').trim().replace(/^["'《「『]+|["'》」』]+$/g, '')
      // 防止 LLM 输出多行或太长
      topic = topic.split(/[\n\r]/)[0].slice(0, 24)
      return topic
    } catch (err: any) {
      this.logger.warn(`[CHAT] summarizeForTopic failed person=${personId}: ${err?.message}`)
      return ''
    }
  }

  /**
   * 1v1 升级群聊 / 新成员加入群时, 给新人产出一段前情提要(3–5 句).
   * 用最近最多 30 条消息作为依据。失败返回空串。
   */
  async summarizeChatForNewcomers(personId: string, chatId: string): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person?.cognition || person.cognition.mode !== 'LLM') return ''
    const effective = await this.resolveEffectiveLlmConfig(person.cognition, person.name).catch(() => null)
    if (!effective) return ''

    const messages = await this.store.findChatMessages(chatId, { limit: 30 }).catch(() => [])
    if (messages.length === 0) return ''

    const lines: string[] = []
    for (const m of messages) {
      const speaker = await this.store.findPersonBasic(m.fromPersonId).catch(() => null)
      lines.push(`${speaker?.name ?? '?'}: ${(m.content ?? '').slice(0, 400)}`)
    }

    const customOptions =
      effective.provider === 'custom' && effective.baseUrl
        ? {
            baseUrl: effective.baseUrl,
            skipSsl: effective.skipSsl ?? false,
            bypassProxy: effective.bypassProxy ?? false,
            noProxy: effective.noProxy || undefined,
            authToken: effective.authToken || undefined,
          }
        : undefined

    const provider = createLLMProvider(effective.provider, customOptions)
    try {
      const result = await provider.call({
        model: effective.model,
        apiKey: effective.token ?? '',
        systemPrompt:
          '你是协作沟通助手。请用 3 到 5 句中文,向"刚被拉进群"的同事介绍当前已经讨论到了哪里:' +
          '主题、已达成的共识、当前卡点 / 待办、谁负责什么。不要寒暄,不要列举每条消息,直接给上下文摘要。',
        messages: [],
        userMessage: `这是历史对话, 请生成前情提要:\n\n${lines.join('\n')}`,
        maxTokens: 512,
        timeoutMs: effective.timeoutMs ?? undefined,
      })
      return (result.content ?? '').trim()
    } catch (err: any) {
      this.logger.warn(`[CHAT] summarizeChatForNewcomers failed person=${personId}: ${err?.message}`)
      return ''
    }
  }

  // ─── 任务执行模式 Prompt 构建 ────────────────────────────────────────────────

  private async buildTaskSystemPrompt(
    person: { id: string; name: string; role: string; backstory?: string | null; personality: string; values: string; communicationStyle?: string | null },
    todo: { title: string; description?: string | null; sourceType: string; priority: number },
    ctx: TaskExecutionContext,
    toolDescriptions?: string[],
    companyContext?: string,
  ): Promise<string> {
    const personality: string[] = JSON.parse(person.personality)
    const values: string[]      = JSON.parse(person.values)
    const override = await this.soulProfileService.resolveSoulOverride(person.id)
    const finalBackstory = override?.backstory ?? person.backstory ?? undefined
    const finalPersonality = override?.personality ?? personality
    const finalValues = override?.values ?? values
    const finalStyle = override?.communicationStyle ?? person.communicationStyle ?? undefined
    const lines: string[]       = []

    lines.push(`You are ${person.name}, a ${person.role}.`)
    if (finalBackstory) lines.push(`\nBackground: ${finalBackstory}`)
    if (finalPersonality.length) lines.push(`\nPersonality traits: ${finalPersonality.join(', ')}.`)
    if (finalValues.length)      lines.push(`Core values: ${finalValues.join(', ')}.`)
    if (finalStyle) lines.push(`\nCommunication style: ${finalStyle}`)

    if (companyContext) {
      lines.push(`\n--- Workspace & Company ---`)
      lines.push(companyContext)
    }

    lines.push('\n\n--- TASK EXECUTION MODE ---')
    lines.push('You are NOT in a conversation. You are an autonomous professional executing a work task.')
    lines.push('Think independently. Do not blindly follow the task description if new information shows the premise is wrong.')
    lines.push('Adapt your approach based on what you discover. Then output exactly ONE <execution> block.')

    lines.push('\n--- Current Task ---')
    lines.push(`Title: ${todo.title}`)
    if (todo.description) lines.push(`Description: ${todo.description}`)
    if (ctx.sourcePersonName) lines.push(`Assigned by: ${ctx.sourcePersonName}`)
    lines.push(`Priority: ${todo.priority}/100`)

    if (toolDescriptions && toolDescriptions.length > 0) {
      lines.push('\n--- Available Tools ---')
      lines.push('You have access to these tools. When using a tool, copy the exact toolId from the description below:')
      toolDescriptions.forEach(d => lines.push(d))
    }

    lines.push('\n--- Your Action Options ---')
    lines.push('1. Complete the task — use this when the task is done or you have a direct answer:')
    lines.push('   <execution>{"action":"complete","result":"what was accomplished"}</execution>')
    lines.push('')
    lines.push('2. Send a message (notify/report) — use this to notify or report to a colleague WITHOUT expecting a reply:')
    lines.push('   <execution>{"action":"send_message","targetPersonName":"Name","content":"message text"}</execution>')
    lines.push('   NOTE: After sending a notification, on the NEXT step you should usually output "complete".')
    lines.push('   Do NOT keep sending the same message repeatedly.')
    lines.push('')
    lines.push('3. Ask a colleague and wait for reply — use this when you need information or confirmation from someone before proceeding:')
    lines.push('   <execution>{"action":"ask_colleague","targetPersonName":"Name","content":"your question"}</execution>')
    lines.push('   NOTE: This SUSPENDS your task until they reply. You will resume automatically when they respond.')
    lines.push('   Use this when you genuinely need their input to continue (e.g. clarifying requirements, getting approval).')
    lines.push('   Do NOT use this just to notify — use send_message for that.')
    lines.push('')
    lines.push('4. Use a tool — use this to perform a concrete action using an external tool:')
    lines.push('   <execution>{"action":"use_tool","toolId":"<exact toolId from Available Tools above>","input":{"param":"value"}}</execution>')
    lines.push('   IMPORTANT: You MUST use the exact toolId string shown in parentheses above (e.g. "abc123def").')
    lines.push('   Fill "input" with the correct parameters according to the tool\'s input parameters listed above.')
    lines.push('')
    lines.push('5. Create a sub-task — ONLY use this to break a LARGE task into smaller pieces.')
    lines.push('   Do NOT use this to schedule recurring reminders or repeat the same task.')
    lines.push('   <execution>{"action":"create_subtodo","title":"...","description":"...","priority":50}</execution>')
    lines.push('')
    lines.push('6. Defer — use this when you genuinely lack information needed to proceed:')
    lines.push('   <execution>{"action":"defer","reason":"why you cannot proceed now"}</execution>')
    lines.push('')
    lines.push('--- Autonomous Decision Rules ---')
    lines.push('You are a real professional. Think independently and make smart judgment calls.')
    lines.push('')
    lines.push('• Notification tasks: send_message → complete.')
    lines.push('• Knowledge tasks: complete with the answer.')
    lines.push('• Need input before proceeding: ask_colleague → task suspends until reply.')
    lines.push('• Multi-step projects: create_subtodo to split, then complete current task.')
    lines.push('')
    lines.push('CRITICAL — When a colleague says a task is NOT their responsibility / does not exist:')
    lines.push('  → The task PREMISE may be wrong. Do NOT ask them again.')
    lines.push('  → COMPLETE the task with your finding, and in the result clearly state:')
    lines.push('    (1) what the colleague told you, (2) what needs to be clarified, (3) who should clarify it.')
    lines.push('  → If assigned by someone, they need to know immediately so they can correct course.')
    lines.push('  → Example result: "Checked with Alice: data report module is not in her task scope.')
    lines.push('    Possible cause: task was never assigned, or assigned to someone else.')
    lines.push('    Recommendation: verify the correct assignee with the person who requested this."')
    lines.push('')
    lines.push('IMPORTANT: Output exactly ONE <execution> block at the end of your response. No more.')

    return lines.join('\n')
  }

  private buildTaskUserMessage(
    todo: { title: string; description?: string | null },
    ctx: TaskExecutionContext,
  ): string {
    const parts: string[] = []

    if (ctx.recentMessages && ctx.recentMessages.length > 0) {
      parts.push('--- Recent Context ---')
      parts.push(ctx.recentMessages.join('\n'))
      parts.push('')
    }

    if (ctx.executionHistory && ctx.executionHistory.length > 0) {
      parts.push('--- Steps Already Taken This Session ---')
      for (const h of ctx.executionHistory) {
        parts.push(`Step ${h.step}: ${h.action}`)
        if (h.result) parts.push(`  Result: ${h.result}`)
      }
      parts.push('')
    }

    // 任务从 waiting_reply 状态恢复时，注入收到的回复
    if (ctx.resumedWithReply) {
      const requesterNote = ctx.sourcePersonName
        ? ` (assigned by ${ctx.sourcePersonName})`
        : ''
      parts.push('--- Colleague Reply Received ---')
      parts.push(`${ctx.resumedWithReply.fromPersonName} replied:`)
      parts.push(`"${ctx.resumedWithReply.content}"`)
      parts.push('')
      parts.push(`You asked ${ctx.resumedWithReply.fromPersonName} a question and this is their answer.`)
      parts.push('Now decide your NEXT and FINAL action based on this reply:')
      parts.push('')
      parts.push(`SCENARIO A — They confirmed or gave you useful information:`)
      parts.push(`  → Use it. Proceed to the next step or complete with the result.`)
      parts.push('')
      parts.push(`SCENARIO B — They said this task is NOT their responsibility / does not exist:`)
      parts.push(`  → This is new information that changes your task. Act like a real professional:`)
      parts.push(`  → COMPLETE the task. In your result, clearly explain what you found and what`)
      parts.push(`    needs to happen next. The person who assigned this task${requesterNote}`)
      parts.push(`    needs to know so they can clarify the assignment.`)
      parts.push(`  → Do NOT ask ${ctx.resumedWithReply.fromPersonName} again about the same topic.`)
      parts.push('')
      parts.push(`SCENARIO C — They asked you a clarifying question back:`)
      parts.push(`  → Answer their question (send_message), then complete.`)
      parts.push('')
    }

    parts.push(`Now proceed with: "${todo.title}"`)
    if (todo.description) parts.push(`Details: ${todo.description}`)
    parts.push('What is your next action?')

    return parts.join('\n')
  }
}
