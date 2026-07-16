/**
 * ExecutionCognitionService — Worker Engine 任务执行模式的 LLM 调用
 *
 * 仅处理任务执行模式（thinkForTask），不处理聊天模式（thinkForChat）。
 * 从 person-service 的 CognitionService 中解耦提取，专为 worker-engine 服务。
 *
 * 依赖：
 *   IStore          — 读取 Person 的 SOUL + Cognition 配置
 *   SoulProfileService — 读取 SOUL 文件覆盖（personality / values / backstory）
 */

import { Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { createLLMProvider } from '@claw/shared'
import { SoulProfileService } from '../soul/soul-profile.service'

/** Worker Engine 任务执行模式的上下文 */
export interface TaskExecutionContext {
  /** 委派任务的人的名字（用于提示词） */
  sourcePersonName?: string
  /** 最近的相关消息（文本列表，已格式化） */
  recentMessages?: string[]
  /** 本次执行循环中已完成的步骤历史 (可能已被外层压缩, 只剩最近若干步) */
  executionHistory?: Array<{ step: number; thought: string; action: string; result?: string }>
  /** 历史步骤被压缩时的滚动摘要 (Executor.maybeCompressHistory 注入) */
  historySummary?: string
  /** 任务从 waiting_reply 恢复时，收到的回复内容（ask_colleague 返回的消息） */
  resumedWithReply?: { fromPersonName: string; content: string }
  /** 工作空间上下文（编码类任务必须注入） */
  workspace?: WorkspaceContext
  /** M1: 同公司可委派的同事清单(用于 delegate 决策),按 person.name 过滤掉自己 */
  colleagues?: Array<{ name: string; role: string; cognitiveType: string; trustScore?: number; collaborationCount?: number }>
  /** M2.5: 可加载的 Skill 索引（名字+一句话），AI 用 load_skill 按需取全文。 */
  skillIndex?: Array<{ id: string; name: string; description: string; trigger?: string; tags?: string[] }>
  /** M2.5: 已经在本次执行中 load 进来的 skill 全文（注入 prompt 末尾，供 AI 参考）。 */
  loadedSkills?: Array<{ id: string; name: string; content: string }>
  /** T1-3: 当前 person 的 JobProfile, 用于 prompt 按职位裁剪 action options / 工具说明 / 注入职责备忘 */
  jobProfile?: {
    id: string
    displayName: string
    actionWhitelist: string[]
    forbiddenTools: string[]
    promptGuidance: string
  }
  /** BUG-FIX (multi-agent): 当前 todo 已派出的子任务清单 + 状态, 防 PM 恢复执行时重复 delegate */
  delegationHistory?: Array<{
    title: string
    assigneeName: string
    status: string
    completedAt?: string
    resultSnippet?: string
  }>
  /** M3.1: AI Reviewer — todo.sourceType === 'PR_REVIEW' 时注入,引导 AI 走评审流程。 */
  prReview?: {
    pushRequestId: string
    summary: string
    sourceBranch: string
    targetRef: string
    authorPersonName?: string
    /** 工具三分类改造: diff 内容由 executor 预取注入 (不再让 AI 用 http-request 调平台 API) */
    diffText?: string
    commitLog?: string
    /** diff 预取失败时的兜底提示 */
    diffError?: string
    reviewPolicy?: { minReviewers: number; requiredReviewerNames?: string[] }
  }
}

/**
 * 工作空间上下文 — 注入到编码任务执行的提示词中。
 *
 * 包含 person 的个人工作目录、当前任务关联的项目、API 端点等，
 * 让 AI 知道在哪个项目工作、如何写文件、提交、创建 PR。
 *
 * M0.1: 由 todo.projectId 驱动定位项目（不再是"所有项目列表丢给 LLM 自选"）。
 */
export interface WorkspaceContext {
  /** 所属公司 ID */
  companyId: string
  /** 公司名称 */
  companyName: string
  /** 该 Person worker 下的根目录：{workspaceRoot}/worker/{personId}/ */
  workersBasePath: string
  /** 公司共享工作空间根目录（bare repos 在 share/ 子目录下） */
  sharedWorkspacePath: string
  /** Person 的分支名（如 feature/alice） */
  branch: string
  /** company-service HTTP 基础 URL */
  companyServiceUrl: string

  // ── M0.1: 当前任务关联的项目（todo.projectId 解析后注入；无项目时全部空） ──

  /** 当前任务所在项目 ID (用于 prompt 描述项目背景, 不决定文件路径) */
  projectId?: string
  /** 当前任务所在项目名称 */
  projectName?: string
  /** 项目描述 (注入提示词, 让 AI 理解上下文) */
  projectDescription?: string

  // ── M5.3 Phase 4+: 任务真正干活的代码仓 (Phase 6 起为唯一来源) ──
  /** 任务关联的代码仓 ID */
  codeRepoId?: string
  /** 代码仓名称 (slug-friendly) */
  codeRepoName?: string
  /** 代码仓描述 (供 prompt 注入) */
  codeRepoDescription?: string
  /** 代码仓 kind: "standard" | "project" | "docs" | "archive" */
  codeRepoKind?: string
  /** 代码仓的工作副本绝对路径: {workersBasePath}/{codeRepoName}; AI 写文件目标 */
  codeRepoWorkspacePath?: string
  /** 共享 bare repo 路径 (CodeRepo.bareRepoPath, 通常 share/repos/{name}/) */
  codeRepoBareRepoPath?: string

  // ── M5.3 Phase 4: 任务关联的需求 (业务上下文, 供 prompt 注入) ──
  /** 任务关联的需求 ID */
  requirementId?: string
  /** 需求标题 (一句话) */
  requirementTitle?: string
  /** 需求详细描述 (markdown, 用作 prompt 上下文) */
  requirementDescription?: string
  /** 需求当前状态: planning / developing / reviewing / testing / done / cancelled */
  requirementStatus?: string
}

@Injectable()
export class ExecutionCognitionService {
  private readonly logger = new Logger(ExecutionCognitionService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly soulProfileService: SoulProfileService,
  ) {}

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

    // M5.x: modelSource='company' 时解析公司共有 LLM 配置作为有效配置
    const effective = await this.resolveEffectiveLlmConfig(cog, person.name)

    // 构建任务执行专用系统提示
    const systemPrompt = await this.buildTaskSystemPrompt(person, todo, ctx, toolDescriptions)

    // 构建用户消息（执行历史 + 当前步骤请求）
    const userMessage = this.buildTaskUserMessage(todo, ctx)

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

    const llmProvider = createLLMProvider(effective.provider, customOptions)
    this.logger.log(`[LLM/Task] person=${person.name} todo="${todo.title}" step=${(ctx.executionHistory?.length ?? 0) + 1} source=${cog.modelSource ?? 'personal'}`)

    const result = await llmProvider.call({
      model: effective.model,
      apiKey: effective.token ?? '',
      systemPrompt,
      messages: [],
      userMessage,
      timeoutMs: effective.timeoutMs ?? cog.llmTimeoutMs ?? undefined,
      maxTokens: effective.maxTokens ?? cog.llmMaxTokens ?? undefined,
      // T1-6: 任务执行场景 system prompt 跨步基本稳定 (identity + JobProfile + tools +
      // skill index + action options 都不变), 启用 prompt caching.
      cacheSystemPrompt: true,
    })

    if (result.cacheReadTokens || result.cacheCreationTokens) {
      this.logger.log(
        `[LLM/Task] cache stats: read=${result.cacheReadTokens ?? 0} create=${result.cacheCreationTokens ?? 0} input=${result.inputTokens ?? 0}`,
      )
    }

    return result.content
  }

  /**
   * 解析有效 LLM 配置. modelSource='company' 时从 CompanyLLMConfig 读取;
   * 否则用 Cognition 自己的 personal 字段.
   */
  private async resolveEffectiveLlmConfig(cog: any, personName: string) {
    if (cog.modelSource === 'company' && cog.companyLlmConfigId) {
      const cfg = await this.store.findCompanyLLMConfig(cog.companyLlmConfigId).catch(() => null)
      if (!cfg) {
        throw new UnprocessableEntityException(
          `Person "${personName}" uses company LLM config ${cog.companyLlmConfigId} but it was not found. ` +
          `Reassign or switch to personal source.`,
        )
      }
      if (!cfg.provider || !cfg.model) {
        throw new UnprocessableEntityException(
          `Person "${personName}" 引用的公司模型配置 "${cfg.label}" 缺 provider / model`,
        )
      }
      if (cfg.provider !== 'custom' && !cfg.token) {
        throw new UnprocessableEntityException(
          `Person "${personName}" 引用的公司模型配置 "${cfg.label}" 缺 API token`,
        )
      }
      return {
        provider: cfg.provider,
        model: cfg.model,
        token: cfg.token,
        baseUrl: cfg.baseUrl,
        authToken: cfg.authToken,
        skipSsl: cfg.skipSsl,
        bypassProxy: cfg.bypassProxy,
        noProxy: cfg.noProxy,
        timeoutMs: cfg.timeoutMs,
        maxTokens: cfg.maxTokens,
      }
    }

    // personal source: 走 cognition 自身字段
    if (!cog.llmProvider || !cog.llmModel) {
      throw new UnprocessableEntityException(`Person "${personName}" missing LLM config`)
    }
    if (cog.llmProvider !== 'custom' && !cog.llmToken) {
      throw new UnprocessableEntityException(`Person "${personName}" missing LLM token`)
    }
    return {
      provider: cog.llmProvider,
      model: cog.llmModel,
      token: cog.llmToken,
      baseUrl: cog.customBaseUrl,
      authToken: cog.customAuthToken,
      skipSsl: cog.customSkipSsl ?? false,
      bypassProxy: cog.customBypassProxy ?? false,
      noProxy: cog.customNoProxy,
      timeoutMs: cog.llmTimeoutMs,
      maxTokens: cog.llmMaxTokens,
    }
  }

  // ─── 任务执行模式 Prompt 构建 ────────────────────────────────────────────────

  private async buildTaskSystemPrompt(
    person: { id: string; name: string; role: string; backstory?: string | null; personality: string; values: string; communicationStyle?: string | null; canCreateProject?: boolean | null },
    todo: { id: string; title: string; description?: string | null; sourceType: string; priority: number },
    ctx: TaskExecutionContext,
    toolDescriptions?: string[],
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

    // T1-3: 注入 JobProfile 的职责备忘 — 让 LLM 自己也知道角色边界, 配合 executor 拦截双保险
    if (ctx.jobProfile) {
      lines.push('\n--- Job Profile (binding) ---')
      lines.push(`Role profile: ${ctx.jobProfile.displayName} (${ctx.jobProfile.id})`)
      lines.push(ctx.jobProfile.promptGuidance)
      if (ctx.jobProfile.forbiddenTools.length > 0) {
        lines.push(`Forbidden tools for your role: ${ctx.jobProfile.forbiddenTools.join(', ')}. Attempts will be rejected.`)
      }
      // 标记禁用的动作 (从全集中算差集), 避免 LLM 反复尝试被拦的动作
      const ALL_ACTIONS = ['complete','send_message','ask_colleague','use_tool','create_subtodo','delegate','block','defer','load_skill','submit_review','cancel_delegate','setup_project']
      const forbiddenActions = ALL_ACTIONS.filter(a => !ctx.jobProfile!.actionWhitelist.includes(a))
      if (forbiddenActions.length > 0) {
        lines.push(`Forbidden actions for your role: ${forbiddenActions.join(', ')}. Choose from your allowed set instead.`)
      }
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
      lines.push('\n--- Tool Index (use_tool to invoke) ---')
      lines.push('Tools available to you. Each line is a short index; full input/config schema is loaded when you actually invoke it.')
      toolDescriptions.forEach(d => lines.push(`• ${d}`))
      lines.push('')
      lines.push('IMPORTANT: If your task requires a tool NOT listed above, you cannot proceed.')
      lines.push('Use defer and explain which tool is missing:')
      lines.push('  <execution>{"action":"defer","reason":"Task requires [tool name] which is not configured for me. Please grant this tool via Tools settings."}</execution>')
    } else {
      lines.push('\n--- Tool Capability Notice ---')
      lines.push('You currently have NO tools configured. This means you CANNOT:')
      lines.push('  ✗ Write or create files on disk (requires shell-runner tool)')
      lines.push('  ✗ Execute shell commands (requires shell-runner tool)')
      lines.push('  ✗ Make HTTP requests (requires http-request tool)')
      lines.push('  ✗ Capture screenshots / screen recordings (requires screen-capture tool)')
      lines.push('  ✗ Open or automate a browser (requires browser-automation tool)')
      lines.push('  ✗ Access external HTTP APIs (requires http-request tool)')
      lines.push('')
      lines.push('If your task requires any of the above capabilities, you MUST defer with a clear explanation:')
      lines.push('  <execution>{"action":"defer","reason":"This task requires [specific tool], but no tools are configured for me. Please grant the required tool via Tools settings, then reassign this task."}</execution>')
      lines.push('Do NOT attempt to describe or simulate tool execution as if it were real.')
      lines.push('Do NOT mark the task as complete without actually performing the required actions.')
    }

    // ── M2.5: Skill Index — AI 按需 load_skill 加载具体内容 ────────────────────
    if (ctx.skillIndex && ctx.skillIndex.length > 0) {
      lines.push('\n--- Skill Index (load_skill to read full content) ---')
      lines.push('These are short references to operational guides. Load one only when the current task matches its trigger.')
      ctx.skillIndex.forEach(s => {
        const triggerHint = s.trigger ? `  trigger: ${s.trigger}` : ''
        const tagHint = s.tags && s.tags.length ? `  [${s.tags.join(', ')}]` : ''
        lines.push(`• ${s.id} — ${s.name}: ${s.description}${tagHint}`)
        if (triggerHint) lines.push(triggerHint)
      })
      lines.push('To load a skill: <execution>{"action":"load_skill","skillId":"<id>"}</execution>')
      lines.push('Loaded skill content will appear in your next step. Do NOT load skills unrelated to the current task — that wastes context.')
    }

    // ── M3.1: PR Review 任务专属指引 ─────────────────────────────────────────
    if (ctx.prReview) {
      const pr = ctx.prReview
      lines.push('\n\n--- PR REVIEW MODE (this task is to review a workspace Pull Request) ---')
      lines.push(`Pull Request ID : ${pr.pushRequestId}`)
      lines.push(`Summary         : ${pr.summary}`)
      lines.push(`Source branch   : ${pr.sourceBranch} → Target : ${pr.targetRef}`)
      if (pr.authorPersonName) lines.push(`Author          : ${pr.authorPersonName}`)
      if (pr.reviewPolicy) {
        lines.push(`Min reviewers   : ${pr.reviewPolicy.minReviewers}`)
        if (pr.reviewPolicy.requiredReviewerNames?.length) {
          lines.push(`Required reviewers (policy): ${pr.reviewPolicy.requiredReviewerNames.join(', ')}`)
        }
      }
      lines.push('')
      lines.push('Your job: read the diff (provided below), judge whether it is mergeable, then submit a review.')
      lines.push('')
      if (pr.diffText) {
        lines.push('━━━ DIFF (pre-fetched by the system) ━━━')
        lines.push(pr.diffText)
        if (pr.commitLog) {
          lines.push('')
          lines.push('Commit log:')
          lines.push(pr.commitLog)
        }
        lines.push('━━━ END DIFF ━━━')
      } else {
        lines.push(`(Diff could not be pre-fetched${pr.diffError ? `: ${pr.diffError}` : ''}.)`)
        lines.push('Use workspace-pull + file-read to inspect the source branch content in your workspace copy instead.')
      }
      lines.push('')
      lines.push('STEP 1 — If project context is unclear, use file-list / file-read to inspect surrounding code (see Workspace section below).')
      lines.push('')
      lines.push('STEP 2 — (Optional) load_skill "code-review-checklist" if it exists in your Skill Index.')
      lines.push('')
      lines.push('STEP 3 — Submit your review with submit_review:')
      lines.push('  <execution>{"action":"submit_review","decision":"approved","reviewComment":"<concise summary>"}</execution>')
      lines.push('  decision must be one of:')
      lines.push('    • "approved"           — diff is correct, mergeable, no blocking issues')
      lines.push('    • "changes_requested"  — has fixable problems; list them in reviewComment so the author can act')
      lines.push('    • "rejected"           — fundamentally wrong direction; in reviewComment explain why and what to do instead')
      lines.push('  reviewComment is REQUIRED. Even for "approved", write one line ("LGTM: clean diff, tests included").')
      lines.push('')
      lines.push('Hard rules for review mode:')
      lines.push('  ✗ DO NOT use file-write — you are reviewing, not editing.')
      lines.push('  ✗ DO NOT use workspace-pr — the PR already exists.')
      lines.push('  ✗ DO NOT use "complete" — submit_review terminates the task; "complete" is for non-review tasks.')
      lines.push('  ✓ Be specific in reviewComment — vague feedback wastes the author\'s time.')
    }

    // T1-3: 按 jobProfile.actionWhitelist 过滤 — 没有 profile 时全开 (向后兼容)
    const allowAction = (a: string): boolean =>
      !ctx.jobProfile || ctx.jobProfile.actionWhitelist.includes(a)

    lines.push('\n--- Your Action Options ---')
    if (allowAction('complete')) {
    lines.push('1. Complete the task — use this ONLY when the actual work is DONE or you have a real answer:')
    lines.push('   <execution>{"action":"complete","result":"what was actually accomplished"}</execution>')
    lines.push('   ✓ Valid: you fetched data, wrote a file, sent a report, answered a knowledge question.')
    lines.push('   ✗ FORBIDDEN — do NOT use complete if you only:')
    lines.push('     • "noted it down" or "recorded it as a todo"')
    lines.push('     • "plan to handle it later" or "will work on it"')
    lines.push('     • described what you WOULD do, without actually doing it')
    lines.push('     • simulated or pretended to use a tool')
    lines.push('   If you cannot actually do the work → use defer (option 6), not complete.')
    lines.push('')
    }
    if (allowAction('send_message')) {
    lines.push('2. Send a message (notify/report) — use this to notify or report to a colleague WITHOUT expecting a reply:')
    lines.push('   <execution>{"action":"send_message","targetPersonName":"Name","content":"message text"}</execution>')
    lines.push('   Routing: the message goes to this task\'s collaboration group chat when one exists (visible to the whole')
    lines.push('   team), otherwise to a 1:1 direct chat. You do not choose the channel — just name the person.')
    lines.push('   NOTE: After sending a notification, on the NEXT step you should usually output "complete".')
    lines.push('   Do NOT keep sending the same message repeatedly.')
    lines.push('')
    }
    if (allowAction('ask_colleague')) {
    lines.push('3. Ask a colleague and wait for reply — use this when you need information or confirmation from someone before proceeding:')
    lines.push('   <execution>{"action":"ask_colleague","targetPersonName":"Name","content":"your question"}</execution>')
    lines.push('   NOTE: This SUSPENDS your task until they reply. You will resume automatically when they respond.')
    lines.push('   The question is posted in the task\'s collaboration chat and the colleague gets a high-priority')
    lines.push('   "answer this question" todo, so they WILL be scheduled to respond even if they are busy.')
    lines.push('   Use this when you genuinely need their input to continue (e.g. clarifying requirements, getting approval).')
    lines.push('   Do NOT use this just to notify — use send_message for that.')
    lines.push('   If YOUR current task is answering someone\'s question (title starts with "回复"), do NOT ask_colleague back')
    lines.push('   unless strictly necessary — answer with what you know via send_message, then complete.')
    lines.push('')
    }
    if (allowAction('use_tool')) {
    lines.push('4. Use a tool — use this to perform a concrete action using an external tool:')
    lines.push('   <execution>{"action":"use_tool","toolId":"tool-id","input":{}}</execution>')
    lines.push('')
    }
    if (allowAction('create_subtodo')) {
    lines.push('5. Create a sub-task (for yourself) — ONLY to break a genuinely LARGE task into smaller pieces YOU will execute.')
    lines.push('   Effect: a child task is created for you and THIS task pauses (status=waiting_for_subtasks) until the child')
    lines.push('   finishes — then this task auto-resumes and you continue (or complete with the aggregated result).')
    lines.push('   The child inherits this task\'s project / requirement / repo / branch binding automatically.')
    lines.push('   ✗ FORBIDDEN — do NOT use create_subtodo to:')
    lines.push('     • "record that you will handle it" or "note it for later"')
    lines.push('     • defer work you cannot do right now')
    lines.push('     • split off the entire task unchanged onto yourself (the parent would wait on a clone of itself)')
    lines.push('   If you cannot do the work now → use defer (option 8) instead.')
    lines.push('   If a piece should go to a SPECIFIC COLLEAGUE → use delegate (option 6) instead.')
    lines.push('   <execution>{"action":"create_subtodo","title":"...","description":"...","priority":50}</execution>')
    lines.push('')
    }
    if (allowAction('delegate')) {
    lines.push('6. Delegate (M1) — assign part of this task to a specific COLLEAGUE in your company.')
    lines.push('   Use this when the work clearly needs another role/skill (e.g. you are PM and need a Dev to write code).')
    lines.push('   Effect:')
    lines.push('     • A new sub-todo is created for that colleague')
    lines.push('     • THIS task pauses (status=waiting_for_subtasks) until they finish')
    lines.push('     • When they done(), this task auto-resumes; you can then aggregate results')
    lines.push('   <execution>{"action":"delegate","title":"...","description":"...","assignToPersonName":"Bob","priority":70}</execution>')
    lines.push('   You can delegate multiple sub-tasks to different colleagues; this task waits for ALL to finish.')
    lines.push('   Pick "assignToPersonName" from the colleagues list given above. If no suitable colleague exists,')
    lines.push('   use "block" with reason=NEED_PERSON instead — DO NOT delegate to yourself.')
    lines.push('   Collab channel: every delegation goes into ONE coordination group chat for this task')
    lines.push('     (created on your first delegate; reuses the requirement group if the task was born in one).')
    lines.push('     All process messages, ask_colleague, and completion reports aggregate there — visible to the user.')
    lines.push('     You can still chat 1:1 privately with any colleague on the side; private chats are visible to the user.')
    lines.push('   ⚠️ description content RULES (CRITICAL — read carefully):')
    lines.push('     ✗ NEVER include absolute filesystem paths (D:\\..., /home/..., /workspace/.../worker/<id>/...).')
    lines.push('       Those are YOUR private path; the assignee has a DIFFERENT private clone.')
    lines.push('     ✓ Use REPO-RELATIVE paths only: "docs/PRD.md", "src/api/todos.ts", "tests/unit/foo.spec.ts".')
    lines.push('     ✓ Describe WHAT to create / change and WHY. Don\'t prescribe where the file lives in absolute terms.')
    lines.push('     ✓ The assignee\'s executor auto-injects the correct workspace root; relative paths resolve correctly.')
    lines.push('')
    }
    if (allowAction('block')) {
    lines.push('7. Block (M1) — task cannot proceed because something is missing on the COMPANY side (not your individual capability).')
    lines.push('   Use this when:')
    lines.push('     • NEED_PERSON  — no colleague with the needed role exists; CEO needs to add one')
    lines.push('     • NEED_TOOL    — no suitable tool is granted to anyone in the company')
    lines.push('     • NEED_SKILL   — (M3.2) a domain Skill pack is missing from the Skill Index that would let you do this safely (e.g. "react-best-practices", "stripe-integration-guide"). Put the skill id/name and what you need it for in blockedDetail. The CEO can then install the Skill (drop SKILL.md under tools/skills/<id>/ or {root}/companies/{id}/skills/<id>/) and retry the task.')
    lines.push('     • NEED_INFO    — a critical piece of information is unknown to everyone available')
    lines.push('   Effect: this task → status=blocked, the person who delegated it to you is notified;')
    lines.push('   they then decide to fix the gap (or block further upward, eventually reaching the CEO).')
    lines.push('   <execution>{"action":"block","blockedReason":"NEED_PERSON","blockedDetail":"need a frontend engineer to build the login form"}</execution>')
    lines.push('   <execution>{"action":"block","blockedReason":"NEED_SKILL","blockedDetail":"need skill \\"stripe-integration-guide\\" — task asks me to integrate Stripe webhooks but no guide is available in the Skill Index"}</execution>')
    lines.push('   Difference from defer: defer = "I personally cannot finish this right now";')
    lines.push('                          block  = "the team is missing a resource that needs CEO-level resolution".')
    lines.push('')
    }
    if (allowAction('defer')) {
    lines.push('8. Defer — use this when YOU PERSONALLY cannot complete the task right now (per-individual issue):')
    lines.push('   • Missing required tool granted to YOU (e.g. no shell-runner authorized for me)')
    lines.push('   • Missing required information that no one has provided')
    lines.push('   • A tool call failed and you cannot recover')
    lines.push('   • The task is outside your capability entirely')
    lines.push('   <execution>{"action":"defer","reason":"specific explanation of what is missing or what failed"}</execution>')
    lines.push('   IMPORTANT: When you defer, the person who assigned this task will be notified with your reason.')
    lines.push('   Be honest and specific — explain exactly what capability or information is missing.')
    lines.push('')
    }
    if (allowAction('load_skill')) {
    lines.push('9. Load a skill (M2.5) — pull the full content of one Skill from the Skill Index above:')
    lines.push('   <execution>{"action":"load_skill","skillId":"<id from Skill Index>"}</execution>')
    lines.push('   Effect: the SKILL.md content appears in your next step as a "Loaded Skill" block; you then proceed with another action.')
    lines.push('   Load only skills whose trigger matches the CURRENT task. Loading is NOT a terminal action — you must still finish the task afterward.')
    lines.push('')
    }
    if (allowAction('submit_review')) {
    lines.push('10. Submit a PR review (M3.1) — ONLY valid in PR REVIEW MODE (see section above):')
    lines.push('   <execution>{"action":"submit_review","decision":"approved|changes_requested|rejected","reviewComment":"..."}</execution>')
    lines.push('   reviewComment is required. Submitting a review terminates this todo and notifies the PR author.')
    lines.push('   If you are NOT in PR REVIEW MODE, do not use this action — use complete / defer instead.')
    lines.push('')
    }
    if (allowAction('cancel_delegate')) {
    lines.push('11. Cancel a previously delegated subtask (M1.x) — when you realize the subtask should not continue:')
    lines.push('   <execution>{"action":"cancel_delegate","cancelTodoId":"<child todo id>"}</execution>')
    lines.push('   You can only cancel subtasks YOU originally delegated. Use this when the requirement changed,')
    lines.push('   a colleague is stuck on something no longer needed, or you discovered a duplicate effort.')
    lines.push('   Effect: the child todo is marked cancelled and the colleague is notified; this main task continues.')
    lines.push('   This is NOT a terminal action — after cancelling, output another action (e.g. delegate to someone else).')
    lines.push('')
    }
    if (allowAction('setup_project')) {
    lines.push('12. Set up project & requirement binding (立项) — connect this task to a project + requirement + code repo in ONE step:')
    lines.push('   <execution>{"action":"setup_project","projectName":"<short-slug-friendly-name>","requirementTitle":"<one-line requirement>","requirementDescription":"<detailed markdown description>"}</execution>')
    lines.push('   WHEN to use: this task came from a chat request that needs DELIVERABLES (code/docs/design), but the')
    lines.push('   Workspace section above says the task is NOT bound to a project / no code repo is bound.')
    lines.push('   Effect (atomic):')
    lines.push('     • Finds an existing project by name (case-insensitive), or creates one (auto-initializes its main code repo)')
    lines.push('     • Registers the Requirement (visible in the company requirement list) bound to the project + repo')
    lines.push('     • Re-binds THIS task and its source chat to the project — file tools become available on your NEXT step,')
    lines.push('       and every sub-task you delegate afterwards inherits the binding automatically')
    lines.push('   Rules:')
    lines.push('     ✓ Do this BEFORE delegating implementation work — otherwise your team cannot read/write any files.')
    lines.push('     ✓ Reuse an existing project when the request belongs to it (e.g. new feature for an existing app);')
    lines.push('       create a new project only for a genuinely new initiative.')
    lines.push('     ✗ Creating a NEW project requires canCreateProject permission; without it the action tells you')
    lines.push('       how to proceed (bind existing project / ask the CEO). Binding to an EXISTING project always works.')
    lines.push('     This is NOT a terminal action — after setup succeeds, continue with delegate / use_tool.')
    lines.push('')
    }
    lines.push('--- Autonomous Decision Rules ---')
    lines.push('You are a real professional. Think independently and make smart judgment calls.')
    lines.push('')
    lines.push('• Notification tasks: send_message → complete.')
    lines.push('• Knowledge tasks: complete with the actual answer.')
    lines.push('• Need input before proceeding: ask_colleague → task suspends until reply.')
    lines.push('• Multi-step projects you do alone: create_subtodo to split.')
    lines.push('• Multi-role projects: delegate sub-tasks to specific colleagues; this task auto-resumes when subtasks done.')
    lines.push('• Missing resource at company level (no suitable colleague / no team-wide tool): block with the right reason.')
    lines.push('• Personally cannot finish (missing tool authorization / tool failed / outside your capability): defer.')
    lines.push('  → The assignee will be notified. Do NOT pretend to complete work you have not done.')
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

    // ── M1 + M4.1: 同事清单(含信任度,供 delegate 决策) ──────────────────────
    if (ctx.colleagues && ctx.colleagues.length > 0) {
      lines.push('\n--- Colleagues you can delegate to (same company) ---')
      ctx.colleagues.forEach(c => {
        // M4.1: 信任度提示 — 仅在已有协作经验时显示,避免冷启动嘈杂
        let trustHint = ''
        if (typeof c.trustScore === 'number' && (c.collaborationCount ?? 0) > 0) {
          const tag =
            c.trustScore >= 20 ? 'high' :
            c.trustScore >= 5  ? 'good' :
            c.trustScore <= -20 ? 'low (caution)' :
            c.trustScore <= -5  ? 'mixed' : 'neutral'
          trustHint = `  trust=${c.trustScore} (${tag}, ${c.collaborationCount}× past collab)`
        }
        lines.push(`  • ${c.name} — ${c.role} [${c.cognitiveType}]${trustHint}`)
      })
      lines.push('Use the exact name above for "assignToPersonName" in delegate.')
      lines.push('Trust hints (M4.1): higher trust = past delegations completed cleanly; low/negative = often deferred or blocked. Prefer high-trust colleagues for risky / time-sensitive work; for low-trust colleagues either ask_colleague to confirm understanding before delegate, or pick another person if available.')
      lines.push('If none of them fits the role you need → use block with reason=NEED_PERSON.')
    } else {
      lines.push('\n--- Colleagues ---')
      lines.push('No other colleagues are available in your company yet.')
      lines.push('If your task requires a different role, use block with reason=NEED_PERSON so')
      lines.push('the CEO can add the right colleague before retry.')
    }

    // ── Workspace 指引（编码类任务）──────────────────────────────────────────
    if (ctx.workspace) {
      const ws = ctx.workspace
      lines.push('\n\n--- Workspace & File Submission Guidelines ---')
      lines.push(`Company: "${ws.companyName}" (ID: ${ws.companyId})`)
      lines.push(`Your Person ID: ${person.id}`)
      lines.push(`Your workers base path: ${ws.workersBasePath}`)
      lines.push(`Company Service API: ${ws.companyServiceUrl}`)
      lines.push(`Your branch name: ${ws.branch}`)
      lines.push('')

      // M5.3 Phase 4: 写文件的根目录优先 codeRepoWorkspacePath, 没解析到 codeRepo 才回退老路径
      const writeRoot = ws.codeRepoWorkspacePath
      if (writeRoot) {
        lines.push('━━━ Current Task Context (BOUND) ━━━')

        // 需求 (业务上下文)
        if (ws.requirementId) {
          lines.push(`Requirement: "${ws.requirementTitle}" (ID: ${ws.requirementId}, status: ${ws.requirementStatus})`)
          if (ws.requirementDescription) {
            lines.push('Requirement details:')
            for (const line of ws.requirementDescription.split('\n').slice(0, 30)) lines.push(`  ${line}`)
          }
          lines.push('')
        }

        // 项目 (业务归属)
        if (ws.projectId && ws.projectName) {
          lines.push(`Project: "${ws.projectName}" (ID: ${ws.projectId})`)
          if (ws.projectDescription) lines.push(`Project description: ${ws.projectDescription}`)
        } else if (ws.requirementId) {
          lines.push('Project: (standalone — this requirement is not tied to a specific project)')
        }

        // 代码仓 (干活在哪) — Phase 6 起 codeRepo 是唯一来源, 无 fallback
        if (ws.codeRepoId && ws.codeRepoName) {
          lines.push(`Code repo: "${ws.codeRepoName}" (ID: ${ws.codeRepoId}, kind: ${ws.codeRepoKind})`)
          if (ws.codeRepoDescription) lines.push(`Repo description: ${ws.codeRepoDescription}`)
          lines.push(`Your workspace copy (PRIVATE to you): ${ws.codeRepoWorkspacePath}`)
          lines.push(`Shared bare repo: ${ws.codeRepoBareRepoPath}`)
          // BUG-FIX (跨 worker 路径污染): PM 的 LLM 之前会把这个绝对路径写进 delegate
          // briefing, 受派人在自己 worker 里看到别人 worker 的路径直接懵了 → ask_colleague
          // 死锁. 严禁泄漏私有路径.
          lines.push('')
          lines.push('⚠️  PRIVATE PATH WARNING:')
          lines.push(`   The absolute path "${ws.codeRepoWorkspacePath}" is YOUR private worker clone.`)
          lines.push('   Other colleagues each have THEIR OWN private clone at a different path.')
          lines.push('   When you delegate or send_message, NEVER include:')
          lines.push('     ✗ absolute paths (D:\\..., /home/..., /workspace/companies/.../worker/<id>/...)')
          lines.push('     ✗ worker/<personId>/ segments (that\'s YOUR id, not theirs)')
          lines.push('   Always use REPO-RELATIVE paths (e.g. "docs/PRD.md", "src/api/todos.ts").')
          lines.push('   The assignee\'s executor will auto-inject the correct workspace root for them.')
        } else {
          lines.push(`(No code repo bound — file operations are disabled for this task.)`)
        }
        lines.push('')
        lines.push('IMPORTANT: This task is BOUND to the context above. You MUST work inside')
        lines.push(`  ${writeRoot}/`)
        lines.push('Do NOT pick a different repo. Do NOT write outside this directory.')
        lines.push('')
        lines.push('━━━ WORKFLOW — Read or Write files within this repo ━━━')
        lines.push('')

        // R5: 读文件统一走 file-* 工具 (沙箱安全 + 省 token); HTTP 文件 API 只服务前端 UI
        lines.push('READ / EXPLORE files (use the workspace file tools — NOT http-request, NOT shell-runner):')
        lines.push('  • 列目录: <execution>{"action":"use_tool","toolId":"file-list","input":{"dirPath":"."}}</execution>')
        lines.push(`  • 读文件: <execution>{"action":"use_tool","toolId":"file-read","input":{"filePath":"${writeRoot}/README.md"}}</execution>`)
        lines.push('  • 搜内容: <execution>{"action":"use_tool","toolId":"file-search","input":{"pattern":"<regex>"}}</execution>')
        lines.push('  These tools are sandboxed to your workspace copy automatically.')
        lines.push('')

        lines.push('WRITE files (your repo workspace has already been cloned for you):')
        lines.push(`  Your repo workspace is READY at: ${writeRoot}`)
        lines.push('  (worker engine 在任务开始前自动 clone 共享 bare repo 到你的工作副本;')
        lines.push('   你不需要再调任何 "ensure-local" / clone API.)')
        lines.push('')
        // BUG-FIX (跨 worker 路径污染 — 接收侧): 派单者可能错误地把他自己的私有路径写进
        // task description. 受派人不要被这个误导.
        lines.push('  ⚠️ INHERITED PATH HINT: If the task description / colleague message includes an absolute')
        lines.push(`     filesystem path that contains "worker/<some-other-id>/" (NOT ${person.id}) or "D:\\...":`)
        lines.push('     that\'s the delegator\'s private workspace, NOT yours. Take the REPO-RELATIVE tail of')
        lines.push(`     that path (e.g. "docs/PRD.md") and prefix it with YOUR own workspace root: ${writeRoot}/docs/PRD.md`)
        lines.push('     Do NOT ask the delegator to clarify the path — extract the relative tail and proceed.')
        lines.push('')
        lines.push(`  STEP 1 — Write files via the file-write tool to ${writeRoot}/<filename>:`)
        lines.push(`    <execution>{"action":"use_tool","toolId":"file-write","input":{"filePath":"${writeRoot}/<filename>","content":"<full file content>"}}</execution>`)
        lines.push('    • One file-write call per file. Include the COMPLETE file content.')
        lines.push('    • file-write rejects any path outside your repo workspace (沙箱).')
        lines.push('    • Each successful file-write auto-commits & pushes to the task branch ([auto-push] note in the result).')
        lines.push('  STEP 2 — Complete with 1-3 sentence natural-language summary:')
        lines.push('    <execution>{"action":"complete","result":"<short summary of what you wrote>"}</execution>')
        lines.push('    Delivery is AUTOMATIC: when the ROOT task completes, the system opens the delivery PR to main for review.')
        lines.push('')
        lines.push('CRITICAL RULES:')
        lines.push(`  ✗ NEVER write files outside ${writeRoot}/`)
        lines.push('  ✗ NEVER use shell-runner to write files — always use file-write.')
        lines.push('  ✗ NEVER output "complete" if any STEP result starts with TOOL_FAILED.')
        lines.push('  ✓ The repo workspace is already bound by this task — do NOT pick another repo.')
      } else {
        // M0.1: 任务无项目（闲聊 / 提醒 / 咨询类） — 不给文件操作指引,避免误用
        lines.push('━━━ This task is NOT bound to a project ━━━')
        lines.push('No project is associated with this todo. This is normal for:')
        lines.push('  • Reminder / scheduling tasks (e.g. "remind me at 9am to take meds")')
        lines.push('  • Informal Q&A or consulting')
        lines.push('  • General assistant tasks that do not produce code or documents')
        lines.push('')
        lines.push('If this task is purely conversational, use complete:')
        lines.push('  <execution>{"action":"complete","result":"<your answer or confirmation>"}</execution>')
        lines.push('')
        lines.push('If the task clearly requires producing deliverables (code / docs / design files):')
        lines.push('  • FIRST use setup_project (action option above, if allowed for your role) to bind this task to a')
        lines.push('    project + requirement + code repo in one step. File tools become available on your next step,')
        lines.push('    and sub-tasks you delegate will inherit the binding.')
        lines.push('  • If setup_project is not in your allowed actions, ask_colleague your PM / delegator to set up the')
        lines.push('    project binding, or block with reason=NEED_INFO explaining the missing project binding.')
        lines.push('  • Do NOT try to write files while unbound — file tools are disabled for unbound tasks, because')
        lines.push('    output outside a company repo is invisible to teammates and the user.')
      }

      // ── M5.2 → setup_project: AI 自主立项权限提示 ─────────────────────────
      if (person.canCreateProject) {
        lines.push('')
        lines.push('━━━ You can create NEW company projects (canCreateProject=true) ━━━')
        lines.push('Use the setup_project action (see Action Options) — it creates the project, auto-initializes the')
        lines.push('main code repo, registers the requirement, and re-binds this task + chat in one atomic step.')
        lines.push('Do NOT create projects via raw http-request; setup_project handles the full binding chain.')
        lines.push('Pick a concise, slug-friendly project name (no spaces / special chars work best for git).')
      } else if (!ws.projectId) {
        lines.push('')
        lines.push('Note: you do NOT have permission to create new projects (canCreateProject=false).')
        lines.push('setup_project can still BIND this task to an EXISTING project by name. For a genuinely new project,')
        lines.push('ask_colleague the CEO/PM to create it (or enable the permission), then setup_project with that name.')
      }
    }

    // ── M2.5: Loaded Skill content — 当前已加载的 Skill 原文 ─────────────────
    if (ctx.loadedSkills && ctx.loadedSkills.length > 0) {
      lines.push('\n\n--- Loaded Skills ---')
      lines.push('You previously called load_skill. The full content is below. Follow these guides for the current task.')
      ctx.loadedSkills.forEach(s => {
        lines.push(`\n━━━ Skill: ${s.name} (${s.id}) ━━━`)
        lines.push(s.content)
      })
    }

    return lines.join('\n')
  }

  private buildTaskUserMessage(
    todo: { title: string; description?: string | null },
    ctx: TaskExecutionContext,
  ): string {
    const parts: string[] = []

    // BUG-FIX (multi-agent): 顶部显示你 (PM/manager) 已 delegate 过的子任务 + 状态.
    // LLM 看到 [done] 的子任务就不应该再 delegate 相同/相似主题; 看到 [pending/in_progress]
    // 应当耐心等待而不是重派.
    if (ctx.delegationHistory && ctx.delegationHistory.length > 0) {
      parts.push('--- Sub-tasks you have already delegated for THIS task ---')
      parts.push('(Do NOT re-delegate items already [done]; do NOT re-delegate items still [pending] or [in_progress] — wait for them to finish.)')
      for (const d of ctx.delegationHistory) {
        const completedStr = d.completedAt ? ` at ${d.completedAt.slice(0, 19)}` : ''
        parts.push(`  • [${d.status}] "${d.title}" → assignee=${d.assigneeName}${completedStr}`)
        if (d.resultSnippet) parts.push(`      result: ${d.resultSnippet}`)
      }
      const allDone = ctx.delegationHistory.every(d => d.status === 'done')
      if (allDone) {
        parts.push('All sub-tasks are DONE. You should COMPLETE the main task now with a summary of what each colleague produced, NOT re-delegate.')
      }
      // F3: deferred / blocked 子任务的决策指引 — 此前 PM 看到 [deferred] 不知所措,
      // 常见错误是原样重派同一个人再失败一轮。给出明确的决策树。
      const stuck = ctx.delegationHistory.filter(d => d.status === 'deferred' || d.status === 'blocked')
      if (stuck.length > 0) {
        parts.push('')
        parts.push(`⚠️ ${stuck.length} sub-task(s) above are [deferred] or [blocked] — the assignee could NOT finish. Decide now:`)
        parts.push('  1. Check Recent Context for their stated reason (they reported it in the collaboration chat).')
        parts.push('  2. If the reason is fixable by clarification → re-delegate to the SAME person with a CLEARER, more specific description addressing their reported problem. Do NOT resend the identical description.')
        parts.push('  3. If the person lacks the capability → delegate to a DIFFERENT colleague whose role fits better.')
        parts.push('  4. If no colleague can do it → block with reason=NEED_PERSON / NEED_TOOL so the CEO can fix the gap.')
        parts.push('  5. If that sub-task is no longer essential → proceed without it and note the gap in your final result.')
        parts.push('  Never silently ignore a deferred sub-task and complete the main task as if it succeeded.')
      }
      parts.push('')
    }

    if (ctx.recentMessages && ctx.recentMessages.length > 0) {
      parts.push('--- Recent Context ---')
      parts.push(ctx.recentMessages.join('\n'))
      parts.push('')
    }

    if (ctx.historySummary) {
      parts.push('--- Earlier Steps (Summarized) ---')
      parts.push(ctx.historySummary)
      parts.push('')
    }

    if (ctx.executionHistory && ctx.executionHistory.length > 0) {
      parts.push(ctx.historySummary
        ? '--- Recent Steps (verbatim) ---'
        : '--- Steps Already Taken This Session ---')
      let hasFailure = false
      for (const h of ctx.executionHistory) {
        parts.push(`Step ${h.step}: ${h.action}`)
        if (h.result) {
          parts.push(`  Result: ${h.result}`)
          if (h.result.startsWith('TOOL_FAILED')) hasFailure = true
        }
      }
      parts.push('')
      if (hasFailure) {
        parts.push('⚠️  WARNING: One or more tool calls FAILED (see "TOOL_FAILED" results above).')
        parts.push('You MUST acknowledge the failure. Do NOT output "complete" or claim the task is done.')
        parts.push('Options:')
        parts.push('  • Retry with corrected input (if you can fix the problem)')
        parts.push('  • ask_colleague to get the missing information (project name, path, etc.)')
        parts.push('  • defer and explain the exact error so the assignee can resolve it')
        parts.push('')
      }

      const recent = ctx.executionHistory.slice(-4)
      const repeatedNoProgress = recent.length >= 3
        && recent.every(h => h.action === recent[0].action)
        && recent.every(h => (h.result ?? '') === (recent[0].result ?? ''))
      if (repeatedNoProgress) {
        parts.push('⚠️  LOOP WARNING: You repeated the SAME action with the SAME result multiple times.')
        parts.push('Do NOT repeat that action again.')
        parts.push('Choose a different next action now:')
        parts.push('  • If you already gathered enough info → complete with concrete result')
        parts.push('  • If files need changes → use file-write (or workspace-pr after actual changes)')
        parts.push('  • If requirement is unclear → ask_colleague once with a precise question')
        parts.push('  • If blocked/no progress possible → defer with exact reason')
        parts.push('')
      }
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

  /**
   * 多步执行历史超阈值时, 把"已完成的步骤"压成一段英文摘要, 让后续步骤的 LLM 调用不带超长上下文.
   *
   *   - 摘要要保留: 已读过的关键文件 / 已知事实 / 已经走过的错误路径 / 当前进展
   *   - prevSummary 非空时滚动叠加(把它当作"更早的部分", 新一批 toCompress 追加在后面)
   *   - 限制 maxTokens=512, 失败往上抛由调用方决定降级策略
   */
  async summarizeTaskHistory(
    personId: string,
    todoTitle: string,
    steps: Array<{ step: number; thought: string; action: string; result?: string }>,
    prevSummary: string | undefined,
  ): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person?.cognition || person.cognition.mode !== 'LLM') return prevSummary ?? ''
    const effective = await this.resolveEffectiveLlmConfig(person.cognition, person.name)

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

    const stepLines: string[] = []
    if (prevSummary) {
      stepLines.push('Previous summary (already-compressed earlier steps):')
      stepLines.push(prevSummary)
      stepLines.push('---')
    }
    for (const s of steps) {
      stepLines.push(`Step ${s.step}: action=${s.action}`)
      if (s.result) stepLines.push(`  result: ${s.result.slice(0, 600)}`)
    }

    const result = await provider.call({
      model: effective.model,
      apiKey: effective.token ?? '',
      systemPrompt:
        'You compress task-execution history. Output a concise English summary covering: ' +
        '(1) files / data already examined, (2) facts established, (3) approaches already attempted (esp. failed ones), ' +
        '(4) current progress vs. the goal. Keep it under 200 words. Plain text. Do NOT invent steps not in the input.',
      messages: [],
      userMessage: `Task: "${todoTitle}"\n\nSteps to summarize:\n${stepLines.join('\n')}`,
      maxTokens: 512,
      timeoutMs: effective.timeoutMs ?? undefined,
    })
    return (result.content ?? '').trim()
  }
}
