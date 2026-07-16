/**
 * ExecutorService — 单次 Todo 执行引擎（worker-engine 独立版）
 *
 * 职责：
 *   1. 为指定 Person + Todo 构建执行上下文
 *   2. 驱动 LLM 思考（任务执行模式）
 *   3. 解析 <execution> block，派发动作处理
 *   4. 管理多步执行循环（最多 MAX_STEPS 步）
 *   5. 执行完成后通知委派方，恢复 Person 状态
 *
 * 解耦说明：
 *   - 不依赖 person-service 的 ChatService，通信操作直接通过 IStore 实现
 *   - canCommunicate 逻辑内联（仅需 IStore.findPerson + findPersonCompanies）
 *   - 发送消息直接调用 IStore.createChatMessage（intent=RESULT_REPORT 不触发自动回复）
 *   - ask_colleague 写入 CHAT 意图消息后挂起，IdleLoop 检测到回复后恢复
 *
 * 执行身份严格绑定：所有操作通过 personId 限定，
 * 不会读取或操作其他 Person 的数据。
 */

import { Inject, Injectable, Logger } from '@nestjs/common'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { IStore } from '../storage/store.interface'
import { ExecutionCognitionService, TaskExecutionContext, WorkspaceContext } from '../cognition/execution-cognition.service'
import { ToolService } from '../tool/tool.service'
import { PersonStateService } from '../person-state/person-state.service'
import { SkillRegistryService, SkillManifest } from '../skill/skill-registry.service'
import { JobProfileService } from '../job-profile/job-profile.service'
import { WorkspacePushHandler } from '@claw/tools-runtime'
import { WorkspacePrHandler } from '../tool/handlers/workspace-pr.handler'
import type { DbPersonWithRelations, DbTodo } from '../storage/types'

// 多步执行上限. 5 步对带工具调用的任务(read → list → ask → write → pr)严重不够,
// 提到 15 让正常代码任务能跑完; 超过仍会 defer 并把"重复无进展"检测前置拦截死循环.
const MAX_STEPS = 15
// 当 executionHistory 累计 ≥ 这个数, 把更早的步骤压成一段摘要再交给 LLM, 防止 token 爆.
const HISTORY_COMPRESS_AFTER = 8
const HISTORY_KEEP_RECENT = 4
const execAsync = promisify(exec)
/** 单次 Todo 执行的整体超时。需≥ LLM 默认超时（10 min），以避免 LLM 还在等待时就被中断。 */
const EXECUTION_TIMEOUT_MS = 15 * 60 * 1000  // 15 minutes

/** ask_colleague 真正暂停时的返回标志 */
const ASK_SUSPENDED = '__ASK_SUSPENDED__'

export interface WorkerAction {
  action: 'complete' | 'send_message' | 'ask_colleague' | 'use_tool' | 'create_subtodo' | 'delegate' | 'block' | 'defer' | 'load_skill' | 'submit_review' | 'cancel_delegate' | 'setup_project'
  // complete
  result?: string
  // send_message / ask_colleague
  targetPersonName?: string
  content?: string
  // use_tool
  toolId?: string
  input?: Record<string, unknown>
  // create_subtodo / delegate
  title?: string
  description?: string
  priority?: number
  // delegate (M1)
  /** 派给某同事(按姓名);ExecutorService 会按公司成员匹配并验证可通信 */
  assignToPersonName?: string
  // block (M1) — 任务因缺人/缺工具/缺信息无法继续
  /** 阻塞原因 */
  blockedReason?: 'NEED_PERSON' | 'NEED_TOOL' | 'NEED_SKILL' | 'NEED_INFO' | 'OTHER'
  /** 阻塞详情(自由文本说明为什么) */
  blockedDetail?: string
  // defer
  reason?: string
  // load_skill (M2.5)
  /** Skill id from prompt's Skill Index */
  skillId?: string
  // submit_review (M3.1) — only valid when current todo.sourceType === 'PR_REVIEW'
  /** approved 通过 | changes_requested 需要修改 | rejected 拒绝 */
  decision?: 'approved' | 'changes_requested' | 'rejected'
  /** 评审意见正文 (必填,即使 approved 也写一行总结) */
  reviewComment?: string
  // cancel_delegate (M1 推迟项)
  /** 要取消的子任务 id (必须是当前 person 之前 delegate 出去的) */
  cancelTodoId?: string
  // setup_project — 立项闭环: 创建/绑定 项目 + 需求 + 主代码仓, 并回填当前任务与来源会话
  /** 项目名 (已存在则复用, 不存在且有 canCreateProject 权限则创建) */
  projectName?: string
  /** 需求标题 (一句话) */
  requirementTitle?: string
  /** 需求详细描述 (markdown) */
  requirementDescription?: string
}

@Injectable()
export class ExecutorService {
  private readonly logger = new Logger(ExecutorService.name)
  // 系统级 git 同步/交付动作直接用无状态 handler, 绕过 jobProfile 工具限制
  // (那套限制约束的是 LLM 自主选工具, 不是 executor 自身的簿记动作)
  private readonly gitPushHandler = new WorkspacePushHandler()
  private readonly gitPrHandler = new WorkspacePrHandler()

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognition: ExecutionCognitionService,
    private readonly toolService: ToolService,
    private readonly personState: PersonStateService,
    private readonly skillRegistry: SkillRegistryService,
    private readonly jobProfile: JobProfileService,
  ) {}

  /**
   * 执行一个 Todo，严格在 person 身份范围内运行。
   * 调用方应已将 person.activityStatus 设为 'busy'。
   */
  async execute(person: DbPersonWithRelations, todo: DbTodo): Promise<void> {
    this.logger.log(`[Executor] START person=${person.name} todo="${todo.title}" id=${todo.id}`)

    const executionHistory: TaskExecutionContext['executionHistory'] = []
    let completed = false

    // T1-3: 解析 JobProfile, 用于过滤 actionWhitelist / forbiddenTools / 注入 promptGuidance
    const jobProfile = this.jobProfile.resolveByRole(person.role)
    this.logger.log(`[Executor] person=${person.name} role="${person.role}" → jobProfile=${jobProfile.id} (${jobProfile.displayName})`)

    // ── 加载工具描述（基于 person.id 的授权工具 + JobProfile.forbiddenTools 过滤）
    const allToolDescriptions = await this.toolService
      .getToolDescriptionsForPerson(person.id)
      .catch(() => [] as string[])
    // 工具面收缩: 交付 PR 由根任务完成时系统自动创建 (autoDeliverRootTodo),
    // workspace-pr 不再展示给 LLM (handler 保留供系统内部调用), 减少提示词噪音与误用。
    const HIDDEN_FROM_LLM = new Set(['workspace-pr'])
    // 形如 "Read File [file-read]: ..." 中间用 "[handler]" 标记 handler id, 按 forbiddenTools 滤掉
    const toolDescriptions = allToolDescriptions.filter(desc => {
      const m = desc.match(/\[([^\]]+)\]:/)
      const handler = m?.[1]
      if (!handler) return true
      if (HIDDEN_FROM_LLM.has(handler)) return false
      return !jobProfile.forbiddenTools.includes(handler)
    })

    // ── 加载源消息上下文
    const recentMessages = await this.loadRecentMessages(person.id, todo)

    // ── 加载委派者姓名
    const sourcePersonName = todo.sourcePersonId
      ? (await this.store.findPersonBasic(todo.sourcePersonId))?.name
      : undefined

    // ── 若 todo 从 waiting_reply 恢复，找出触发恢复的那条新回复
    const resumedWithReply = await this.loadResumedReply(person.id, todo)

    // ── 加载 workspace 上下文（给编码任务提供 workspace 路径、API 端点等）
    // M5.3 Phase 4: 优先 codeRepoId → requirementId → projectId 解析
    // setup_project 动作立项后会重载 (let 而非 const)
    let workspace = await this.loadWorkspaceContext(person, todo)

    // 任务有代码仓 / 项目绑定时,执行前自动 clone 副本 (幂等).
    // 失败 → defer 当前 todo, 通知委派方
    if (workspace?.codeRepoId || workspace?.projectId) {
      const cloneOk = await this.ensureProjectClone(workspace, person, todo)
      if (!cloneOk) return
    }

    // M1: 加载同公司可委派同事清单(用于 delegate / block 决策)
    const colleagues = await this.loadColleagues(person, workspace?.companyId)

    // M2.5: Skill 索引（按公司可见性过滤）+ 本次执行已加载的 SKILL.md 内容（load_skill 后累积）
    const skillIndex = this.buildSkillIndex(workspace?.companyId)
    const loadedSkills: Array<{ id: string; name: string; content: string }> = []

    // M3.1: PR Review 上下文（仅 sourceType=PR_REVIEW 的 todo 注入）
    const prReview = await this.loadPrReviewContext(todo, workspace)

    // BUG-FIX (multi-agent v0.x): PM/manager 类角色恢复执行 (waiting_for_subtasks → pending)
    // 时 LLM 常常忘了自己已经派过任务又重新 delegate. 显式把"已派出的子任务清单 + 状态"
    // 注入 prompt, 配合 loadRecentMessages 双保险.
    const delegationHistory = await this.loadDelegationHistory(todo)

    // ── 超时保障
    // 中断恢复: 超时不再直接 defer 死任务, 而是带退避重新排队 (requeueOrDefer),
    // 连续多次失败才真正 defer + 通知。aborted 标志让主循环在 LLM 迟到返回后立即退出。
    let aborted = false
    const timeoutHandle = setTimeout(async () => {
      if (!completed) {
        aborted = true
        this.logger.warn(`[Executor] TIMEOUT person=${person.name} todo="${todo.title}" → requeue`)
        await this.requeueOrDefer(person, todo, `Execution timed out after ${EXECUTION_TIMEOUT_MS / 60000} min (LLM call may have hung)`).catch(() => {})
        await this.personState.markIdle(person.id)
      }
    }, EXECUTION_TIMEOUT_MS)

    let historySummary: string | undefined
    let retryMarkerCleared = false
    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        // 超时定时器已把任务重新排队 → 本次执行立即退出, 不再写任何状态
        if (aborted) {
          completed = true
          return
        }
        // 提前拦截"重复无进展": 最近 3 步是相同 action+result 时, 直接 defer, 不浪费一次 LLM 调用.
        const earlyStop = this.shouldEarlyStopOnLoop(executionHistory!)
        if (earlyStop) {
          this.logger.warn(`[Executor] EARLY-STOP loop detected todo="${todo.title}" step=${step}`)
          await this.finishTodo(todo.id, 'deferred')
          await this.notifyDeferred(
            person,
            todo,
            `Stopped early at step ${step}: same action+result repeated. ${earlyStop} ` +
            `Please reassign with a clearer deliverable or unblock the missing dependency.`,
          ).catch(() => {})
          completed = true
          return
        }

        // executionHistory 太长时, 把前面的折成一段 summary 喂给 LLM, 仅保留最近 N 步原文.
        const { trimmed, summary } = await this.maybeCompressHistory(
          person.id, todo, executionHistory!, historySummary,
        )
        historySummary = summary

        // 仅第一步注入 resumedWithReply（后续步骤不重复注入，避免干扰）
        const ctx: TaskExecutionContext = {
          sourcePersonName,
          recentMessages,
          executionHistory: trimmed,
          historySummary,
          resumedWithReply: step === 1 ? resumedWithReply : undefined,
          workspace,
          colleagues,  // M1: prompt 用
          skillIndex,  // M2.5
          loadedSkills,  // M2.5
          prReview,    // M3.1
          jobProfile,  // T1-3: 让 cognition 按 profile 渲染 action/工具/guidance
          delegationHistory,  // BUG-FIX: 防 PM 重复 delegate, 把已派出的子任务清单+状态显式列出
        }

        // ── LLM 思考
        let rawResponse: string
        try {
          rawResponse = await this.cognition.thinkForTask(person.id, todo, ctx, toolDescriptions)
        } catch (err: any) {
          // 中断恢复: LLM 调用失败 (限流/网络/服务过载) 是最常见的"任务无故消失"根因。
          // 不再直接 deferred 打死, 而是带退避自动重试; 连续失败超限才 defer + 通知。
          this.logger.warn(`[Executor] LLM error person=${person.name} step=${step}: ${err?.message} → requeue`)
          if (!aborted) {
            await this.requeueOrDefer(person, todo, `LLM call failed: ${err?.message ?? err}`).catch(() => {})
          }
          completed = true
          return
        }

        // 超时定时器已在等待期间把任务重排队 → 丢弃这次迟到的响应, 避免双重执行
        // (任务已回 pending, 可能正被 IdleLoop 重新派发)
        if (aborted) {
          completed = true
          return
        }

        // LLM 成功响应 → 清掉上次系统重试标记 (重试计数只统计"连续"失败)
        if (!retryMarkerCleared) {
          retryMarkerCleared = true
          if (todo.blockedReason === 'SYSTEM_RETRY') {
            await this.store.updateTodo(todo.id, { blockedReason: null, blockedDetail: null }).catch(() => {})
            ;(todo as any).blockedReason = null
            ;(todo as any).blockedDetail = null
          }
        }

        // ── 解析 execution block
        const action = this.parseExecution(rawResponse)
        if (!action) {
          this.logger.warn(`[Executor] No execution block in step ${step}, treating as complete`)
          // Extract readable text only — never forward raw LLM output (may contain JSON, tool calls, etc.)
          const cleanText = this.extractReadableText(rawResponse)
          await this.handleComplete(person, todo, cleanText || 'Task completed.')
          completed = true
          return
        }

        this.logger.log(`[Executor] step=${step} action=${action.action} person=${person.name}`)

        // T1-3: 按 JobProfile.actionWhitelist 拦截非法 action.
        // 不在白名单时, 不抛错而是返回结构化提示, 让 LLM 下一步走合法路径 (delegate/ask).
        if (!jobProfile.actionWhitelist.includes(action.action as any)) {
          const allowed = jobProfile.actionWhitelist.join(', ')
          const stepResult = `ACTION_FORBIDDEN: As a ${jobProfile.displayName}, you cannot use "${action.action}". ` +
            `Allowed actions for your role: ${allowed}. ` +
            `If implementation is needed, use delegate to a specialist colleague.`
          this.logger.warn(`[Executor] step=${step} action=${action.action} BLOCKED by jobProfile=${jobProfile.id} person=${person.name}`)
          executionHistory!.push({ step, thought: rawResponse.split('<execution>')[0].trim().slice(0, 300), action: action.action, result: stepResult })
          // 不终止, 让 LLM 下一步基于这个反馈调整
          continue
        }

        // ── 派发动作（M0.2: 把 workspace 传下去,file-write 工具需要它做沙箱）
        // M2.5: 把 loadedSkills 也传下去,load_skill 动作会向数组追加内容
        const stepResult = await this.dispatch(person, todo, action, step, workspace, loadedSkills)
        executionHistory!.push({ step, thought: rawResponse.split('<execution>')[0].trim().slice(0, 300), action: action.action, result: stepResult })

        // setup_project 成功立项后, 当前任务已被回填 projectId/requirementId/codeRepoId:
        // 重载 workspace 上下文并确保代码仓副本就绪, 让同一次执行的后续步骤立即可用文件工具。
        if (action.action === 'setup_project') {
          const freshTodo = await this.store.findTodoById(todo.id).catch(() => null)
          const nextWorkspace = await this.loadWorkspaceContext(person, freshTodo ?? todo)
          if (nextWorkspace) {
            workspace = nextWorkspace
            if (workspace.codeRepoId) {
              const cloneOk = await this.ensureProjectClone(workspace, person, todo)
              if (!cloneOk) {
                completed = true
                return
              }
            }
          }
        }

        // 终止动作：退出循环
        // M1: delegate 和 block 也是终止动作
        //   delegate → 父 todo 状态改为 waiting_for_subtasks,等子任务回来才被 IdleLoop 重新拾取
        //   block    → 父 todo 状态改为 blocked,等阻塞解除才能继续
        if (['complete', 'defer', 'create_subtodo', 'delegate', 'block', 'submit_review'].includes(action.action)) {
          completed = true
          return
        }
        // ask_colleague：仅当真正暂起（返回 ASK_SUSPENDED）时才终止；被阻断则继续下一步
        if (action.action === 'ask_colleague' && stepResult === ASK_SUSPENDED) {
          completed = true
          return
        }

        // BUG-FIX (死锁修复 — 第二腿): PM 类父任务被子任务"询问"唤醒答完后, 应当回到等子任务状态.
        // 这里检测: send_message 后, 若当前 todo 有未完成子任务 (waitingForTodoIds 非空且至少
        // 一个子任务非 terminal), 自动把状态设回 waiting_for_subtasks 并终止循环.
        // 这样 PM 不会用一次唤醒就把主任务 complete 掉, 也不用学会一个新 action.
        if (action.action === 'send_message') {
          try {
            const fresh = await this.store.findTodoById(todo.id).catch(() => null)
            const waitingIds = fresh ? this.parseWaitingIds(fresh.waitingForTodoIds) : []
            if (fresh && waitingIds.length > 0) {
              // 检查至少有一个子任务还活跃
              let hasActive = false
              const terminal = new Set(['done', 'cancelled', 'deferred', 'rejected'])
              for (const cid of waitingIds) {
                const c = await this.store.findTodoById(cid).catch(() => null)
                if (c && !terminal.has(c.status)) { hasActive = true; break }
              }
              if (hasActive) {
                await this.store.updateTodo(todo.id, { status: 'waiting_for_subtasks' })
                this.logger.log(
                  `[Executor] parent ${todo.id} send_message done → restored to waiting_for_subtasks (still ${waitingIds.length} subtask(s) running)`,
                )
                completed = true
                return
              }
            }
          } catch (err: any) {
            this.logger.warn(`[Executor] parent-restore check failed: ${err?.message}`)
          }
        }

        // send_message / use_tool / ask_colleague(blocked) / load_skill：继续下一步
      }

      // 超出步数 → defer
      this.logger.warn(`[Executor] MAX_STEPS reached for todo="${todo.title}"`)
      await this.finishTodo(todo.id, 'deferred')
      await this.notifyDeferred(
        person,
        todo,
        'Execution reached MAX_STEPS without task completion. Repeated actions made no progress (for example repeated read/list calls). ' +
        'Please confirm expected deliverable (e.g. write files / create PR) and retry.',
      ).catch(() => {})
      completed = true

    } finally {
      clearTimeout(timeoutHandle)
      if (!completed && !aborted) {
        // 执行体内部异常导致的非正常退出: 与 LLM 失败同策略, 带退避重试而非直接 defer
        await this.requeueOrDefer(person, todo, 'Execution loop exited unexpectedly (internal error)').catch(() => {})
      }
      await this.personState.markIdle(person.id).catch(() => {})
      this.logger.log(`[Executor] DONE person=${person.name} todo="${todo.title}"`)
      // 立即检查并派发下一个待处理 todo，不等待 30s idle-loop 轮询
      await this.tryDispatchNext(person).catch(() => {})
    }
  }

  /**
   * 重复无进展检测: 最近 3 步是相同 (action, result) → 视为死循环, 返回提示文本; 否则 null。
   * 仅在历史 ≥ 3 步时生效, 避免错杀正常多步调用。
   */
  private shouldEarlyStopOnLoop(
    history: Array<{ step: number; action: string; result?: string }>,
  ): string | null {
    if (history.length < 3) return null
    const recent = history.slice(-3)
    const allSame =
      recent.every(h => h.action === recent[0].action) &&
      recent.every(h => (h.result ?? '') === (recent[0].result ?? ''))
    if (!allSame) return null
    const sample = (recent[0].result ?? '').slice(0, 120)
    return `Loop signature: action="${recent[0].action}", result="${sample}".`
  }

  /**
   * executionHistory 超阈值时, 把前面的步骤压成一段 summary 字符串, 仅保留最近 N 步原文.
   * 返回的 trimmed 数组只含最近 N 步, summary 累积式增长 (后续仍可再次压缩).
   *
   * 失败时退化: 直接砍掉最早的, 不调 LLM, 不影响主流程。
   */
  private async maybeCompressHistory(
    personId: string,
    todo: { title: string },
    history: Array<{ step: number; thought: string; action: string; result?: string }>,
    prevSummary: string | undefined,
  ): Promise<{ trimmed: typeof history; summary: string | undefined }> {
    if (history.length < HISTORY_COMPRESS_AFTER) {
      return { trimmed: history, summary: prevSummary }
    }
    const toCompress = history.slice(0, history.length - HISTORY_KEEP_RECENT)
    const recent = history.slice(history.length - HISTORY_KEEP_RECENT)
    if (toCompress.length === 0) return { trimmed: history, summary: prevSummary }

    try {
      const summary = await this.cognition.summarizeTaskHistory(
        personId, todo.title, toCompress, prevSummary,
      )
      // 注意: 这里没有真正修改原 history(避免破坏外层 push), 只返回供本次 LLM 调用使用的 trimmed 视图
      return { trimmed: recent, summary: summary || prevSummary }
    } catch (err: any) {
      this.logger.warn(`[Executor] history compression failed: ${err?.message}; falling back to truncation`)
      return { trimmed: recent, summary: prevSummary }
    }
  }

  // ── Action Handlers ──────────────────────────────────────────────────────

  private async dispatch(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
    step: number,
    workspace?: WorkspaceContext,
    loadedSkills?: Array<{ id: string; name: string; content: string }>,
  ): Promise<string | undefined> {
    switch (action.action) {
      case 'complete':
        await this.handleComplete(person, todo, action.result ?? '(no result provided)', workspace)
        return action.result

      case 'send_message':
        return this.handleSendMessage(person, todo, action)

      case 'ask_colleague':
        return this.handleAskColleague(person, todo, action)

      case 'use_tool':
        return this.handleUseTool(person, todo, action, workspace)

      case 'create_subtodo':
        await this.handleCreateSubtodo(person, todo, action)
        return `Created subtodo: ${action.title}`

      case 'delegate':
        return this.handleDelegate(person, todo, action)

      case 'block':
        return this.handleBlock(person, todo, action)

      case 'defer':
        await this.finishTodo(todo.id, 'deferred')
        await this.notifyDeferred(person, todo, action.reason ?? 'No reason provided')
        // M4.1: defer 后委派方对受派人 trustScore -3 (任务派出去对方放弃了)
        await this.bumpRelationship(todo, person.id, -3, 'defer')
        this.logger.log(`[Executor] deferred person=${person.name} reason="${action.reason}"`)
        return action.reason

      case 'load_skill':
        return this.handleLoadSkill(person, action, workspace?.companyId, loadedSkills ?? [])

      case 'submit_review':
        return this.handleSubmitReview(person, todo, action, workspace?.companyId, workspace?.companyServiceUrl)

      case 'cancel_delegate':
        return this.handleCancelDelegate(person, todo, action)

      case 'setup_project':
        return this.handleSetupProject(person, todo, action, workspace)

      default:
        return undefined
    }
  }

  // ── 中断恢复 (系统性失败的自动重试) ──────────────────────────────────────────

  /** 系统性中断最多自动重试次数, 超过才真正 defer */
  private static readonly MAX_SYSTEM_RETRIES = 3

  /**
   * 系统性中断 (LLM 调用失败 / 执行超时 / 进程崩溃恢复) 的统一恢复策略。
   *
   * 此前这些路径一律把任务打成 deferred —— 而 deferred 没有任何自动恢复机制,
   * 一次网络抖动/限流就让整条委派链死掉 ("任务被中断后无法再唤起"的根因)。
   *
   * 现在: 带退避重新排队 (pending + dueAt 延后 attempts*2min), 连续失败
   * MAX_SYSTEM_RETRIES 次才 defer + 通知委派方。重试计数存在
   * blockedReason='SYSTEM_RETRY' + blockedDetail JSON 里 (无需 schema 变更);
   * 任意一次 LLM 成功响应即清零 (只统计连续失败)。
   */
  async requeueOrDefer(person: DbPersonWithRelations, todo: DbTodo, reason: string): Promise<void> {
    let attempts = 0
    try {
      const fresh = await this.store.findTodoById(todo.id).catch(() => null)
      const src = fresh ?? todo
      if (src.blockedReason === 'SYSTEM_RETRY' && src.blockedDetail) {
        attempts = Number(JSON.parse(src.blockedDetail)?.attempts) || 0
      }
    } catch { /* 解析失败按第一次算 */ }

    if (attempts >= ExecutorService.MAX_SYSTEM_RETRIES) {
      this.logger.warn(`[Executor] requeue exhausted (${attempts} attempts) todo="${todo.title}" → deferred`)
      await this.finishTodo(todo.id, 'deferred')
      await this.notifyDeferred(
        person, todo,
        `系统自动重试 ${attempts} 次后仍失败: ${reason}。请检查模型配置/网络后在任务详情中点"重新排入队列"重试。`,
      ).catch(() => {})
      return
    }

    const next = attempts + 1
    const delayMs = next * 2 * 60_000  // 2min / 4min / 6min 退避
    await this.store.updateTodo(todo.id, {
      status: 'pending',
      startedAt: null,
      blockedReason: 'SYSTEM_RETRY',
      blockedDetail: JSON.stringify({
        attempts: next,
        lastError: String(reason).slice(0, 300),
        nextAttemptAt: new Date(Date.now() + delayMs).toISOString(),
      }),
      dueAt: new Date(Date.now() + delayMs),
    })
    this.logger.log(`[Executor] requeued todo="${todo.title}" attempt=${next}/${ExecutorService.MAX_SYSTEM_RETRIES} retryIn=${delayMs / 60000}min reason="${String(reason).slice(0, 120)}"`)
  }

  /**
   * setup_project — 立项闭环 (需求 → 项目 → 代码仓 → 任务 一体串联)。
   *
   * 此前的断层: 用户在聊天里给 PM 提需求 → PM 直接拆解委派, 但 Requirement 没建、
   * Project 没建、任务没绑仓 → 实施者 file-write 全部被拒, 整条链路卡死。
   * AI 唯一的立项途径是 M5.2 的 http-request 模板, 且创建后不回填当前任务, 等于没用。
   *
   * 现在一个动作原子完成:
   *   1. 按名字找项目 (不区分大小写), 没有则经 company-service 创建
   *      (自动配套 kind='project' 主仓 + archive 仓; AI 创建受 canCreateProject 权限约束)
   *   2. 解析项目主代码仓 (role='main' 优先, 其次 kind='project')
   *   3. 创建 Requirement (绑项目 + 主仓, assignee = 当前 person)
   *   4. 回填当前 todo 的 projectId / requirementId / codeRepoId (含内存对象,
   *      使后续 delegate / create_subtodo 的子任务自动继承绑定)
   *   5. 回填来源会话: group chat 补 projectId; direct chat 补 session.projectId
   *      (此后同一会话里派生的新任务自动继承项目)
   *
   * 调用方 (execute 主循环) 在本动作后重载 workspace + ensure clone,
   * 同一次执行的后续步骤即可使用文件工具。
   */
  private async handleSetupProject(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
    workspace?: WorkspaceContext,
  ): Promise<string> {
    const projectName = (action.projectName ?? '').trim()
    const requirementTitle = (action.requirementTitle ?? action.title ?? '').trim()
    if (!projectName) return 'setup_project skipped: missing projectName'
    if (!requirementTitle) return 'setup_project skipped: missing requirementTitle'

    // 已完整绑定则跳过 (防重复立项)
    if (todo.projectId && (todo as any).requirementId && (todo as any).codeRepoId) {
      return `setup_project skipped: this task is already bound (projectId=${todo.projectId}). Proceed with the actual work — delegate or use tools now.`
    }

    // 0. 公司定位: workspace 上下文优先, 否则第一家公司
    let companyId = workspace?.companyId
    if (!companyId) {
      const memberships = await this.store.findPersonCompanies(person.id).catch(() => [])
      companyId = memberships[0]?.companyId
    }
    if (!companyId) {
      return 'setup_project failed: you are not a member of any company; a project must belong to a company.'
    }
    const base = (workspace?.companyServiceUrl ?? process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083').replace(/\/+$/, '')

    try {
      // 1. 找同名项目, 没有则创建
      let project: { id: string; name: string } | null = null
      const listRes = await fetch(`${base}/companies/${companyId}/projects`)
      if (listRes.ok) {
        const projects = await listRes.json() as Array<{ id: string; name: string; status?: string }>
        const norm = projectName.toLowerCase()
        const actives = (projects ?? []).filter(p => p.status !== 'archived')
        project = actives.find(p => String(p.name).toLowerCase() === norm)
          ?? actives.find(p => String(p.name).toLowerCase().includes(norm) || norm.includes(String(p.name).toLowerCase()))
          ?? null
      }

      let createdNewProject = false
      if (!project) {
        const createRes = await fetch(`${base}/companies/${companyId}/projects`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: projectName,
            description: action.requirementDescription?.slice(0, 500) ?? requirementTitle,
            createdByPersonId: person.id,
          }),
        })
        if (!createRes.ok) {
          const txt = await createRes.text().catch(() => '')
          if (createRes.status === 409 && txt.includes('not authorized')) {
            return `setup_project failed: 你没有创建新项目的权限 (canCreateProject=false)。可选下一步: ` +
              `(a) 若公司已有相关项目, 用它的准确名字重试 setup_project; ` +
              `(b) ask_colleague 请 CEO/管理员开通权限或代为创建项目; ` +
              `(c) block reason=NEED_INFO 说明"需要先创建项目 ${projectName}"。`
          }
          return `setup_project failed: create project API ${createRes.status}: ${txt.slice(0, 200)}`
        }
        project = await createRes.json() as { id: string; name: string }
        createdNewProject = true
      }

      // 2. 解析项目主代码仓 (role='main' 优先, 其次 kind='project')
      let mainRepo: { id: string; name: string } | null = null
      const reposRes = await fetch(`${base}/companies/${companyId}/projects/${project.id}/repos`)
      if (reposRes.ok) {
        const links = await reposRes.json() as Array<{ codeRepoId: string; role: string; repo?: { id: string; name: string; kind: string } }>
        const pick = (links ?? []).find(l => l.role === 'main' && l.repo)
          ?? (links ?? []).find(l => l.repo?.kind === 'project')
        if (pick?.repo) mainRepo = { id: pick.repo.id, name: pick.repo.name }
      }

      // 3. 创建 Requirement (幂等靠上面的"已绑定跳过"; 同项目同名需求这里不强查重,
      //    需求列表 UI 可见, PM 有 delegationHistory 防重复拆解)
      let requirementId: string | null = null
      const reqRes = await fetch(`${base}/companies/${companyId}/requirements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: requirementTitle,
          description: action.requirementDescription,
          projectId: project.id,
          ...(mainRepo ? { codeRepoId: mainRepo.id } : {}),
          assigneePersonId: person.id,
          status: 'developing',
          createdByPersonId: person.id,
        }),
      })
      if (reqRes.ok) {
        const req = await reqRes.json() as { id: string }
        requirementId = req.id
      } else {
        const txt = await reqRes.text().catch(() => '')
        this.logger.warn(`[Executor] setup_project: requirement create failed ${reqRes.status}: ${txt.slice(0, 200)}`)
      }

      // 4. 回填当前 todo (DB + 内存对象, 后续 delegate/create_subtodo 继承)
      await this.store.updateTodo(todo.id, {
        projectId: project.id,
        ...(requirementId ? { requirementId } : {}),
        ...(mainRepo ? { codeRepoId: mainRepo.id } : {}),
      })
      ;(todo as any).projectId = project.id
      if (requirementId) (todo as any).requirementId = requirementId
      if (mainRepo) (todo as any).codeRepoId = mainRepo.id

      // 5. 回填来源会话, 让同一会话后续派生的任务自动继承项目
      if (todo.chatId) {
        try {
          const chat = await this.store.findChat(todo.chatId)
          if (chat) {
            if (chat.type === 'group' && !(chat as any).projectId) {
              await this.store.updateChat(chat.id, { projectId: project.id })
            } else if (chat.type === 'direct' && todo.sessionId) {
              await this.store.updateChatSession(todo.sessionId, { projectId: project.id })
            }
          }
        } catch (err: any) {
          this.logger.warn(`[Executor] setup_project: chat backfill failed: ${err?.message}`)
        }
      }

      await this.writeBehaviorLog(person.id, 'project_setup', `executor:${person.id}`,
        `project=${project.name}${createdNewProject ? '(new)' : '(existing)'} requirement=${requirementId ?? '-'} repo=${mainRepo?.name ?? '-'}`).catch(() => {})

      this.logger.log(`[Executor] setup_project OK person=${person.name} project=${project.id}${createdNewProject ? ' (created)' : ''} requirement=${requirementId} repo=${mainRepo?.id ?? '-'}`)

      const parts = [
        `setup_project OK.`,
        `Project: "${project.name}" (${createdNewProject ? 'newly created, main code repo auto-initialized' : 'existing project reused'}).`,
        requirementId ? `Requirement registered: "${requirementTitle}".` : `WARNING: requirement record could not be created (see logs) — project/repo binding still succeeded.`,
        mainRepo ? `Code repo bound: "${mainRepo.name}". Your workspace will be ready next step — file tools are now enabled for this task.` : `WARNING: no main code repo found for this project; file tools remain unavailable.`,
        `This task and its source chat are now bound; sub-tasks you delegate will inherit the binding automatically.`,
        `Next: proceed with the actual work (delegate to specialists, or use tools).`,
      ]
      return parts.join(' ')
    } catch (err: any) {
      this.logger.warn(`[Executor] setup_project exception: ${err?.message}`)
      return `setup_project failed: ${err?.message ?? err}. You may retry once; if it keeps failing, block with reason=NEED_INFO.`
    }
  }

  /**
   * M2.5 load_skill: 把 AI 选中的 SKILL.md 内容追加到 loadedSkills 数组，
   *   下一步 LLM 调用时会注入 system prompt 末尾。同时写 BehaviorLog（便于看板观察）。
   *
   * 防重复：同一 skill 已加载就不再追加（避免 token 浪费）。
   * 安全上限：单次执行最多加载 3 个 skill。
   */
  private async handleLoadSkill(
    person: DbPersonWithRelations,
    action: WorkerAction,
    companyId: string | undefined,
    loadedSkills: Array<{ id: string; name: string; content: string }>,
  ): Promise<string> {
    const skillId = (action.skillId ?? '').trim()
    if (!skillId) return 'load_skill skipped: missing skillId'
    if (loadedSkills.some(s => s.id === skillId)) return `Skill ${skillId} already loaded.`
    if (loadedSkills.length >= 3) return 'load_skill skipped: already loaded 3 skills (max).'

    const result = this.skillRegistry.load(skillId, companyId)
    if (!result) return `Skill "${skillId}" not found.`

    loadedSkills.push({ id: result.manifest.id, name: result.manifest.name, content: result.content })
    this.logger.log(`[Executor] load_skill person=${person.name} skill=${result.manifest.id}`)
    await this.writeBehaviorLog(person.id, 'skill_loaded', `executor:${person.id}`, result.manifest.id).catch(() => {})
    return `Loaded skill "${result.manifest.name}" (${result.manifest.id}). Its full content is now in your system prompt for the next step.`
  }

  /**
   * M3.1 submit_review (AI Reviewer)
   *
   * 仅在当前 todo.sourceType === 'PR_REVIEW' 时合法。
   * 流程:
   *   1. 校验 todo 与 action 字段
   *   2. POST {companyServiceUrl}/companies/:companyId/workspace/push-requests/:prId/reviews
   *      payload: { reviewerPersonId: person.id, decision, comment }
   *   3. 成功 → 完成 todo (done) + 写 BehaviorLog 'review_submitted'
   *      失败 → 任务保留为 deferred,通知作者
   *   4. 通过 notifyCompletion 在原 PR 作者上下文里发一条结果消息
   */
  private async handleSubmitReview(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
    companyId: string | undefined,
    companyServiceUrl: string | undefined,
  ): Promise<string> {
    if (todo.sourceType !== 'PR_REVIEW') {
      return 'submit_review rejected: current todo is not a PR review task. Use other actions instead.'
    }
    if (!todo.sourceId) {
      await this.finishTodo(todo.id, 'deferred')
      return 'submit_review rejected: todo has no sourceId (push request id). Marking deferred.'
    }
    const decision = action.decision
    if (!decision || !['approved', 'changes_requested', 'rejected'].includes(decision)) {
      return `submit_review rejected: decision must be 'approved' | 'changes_requested' | 'rejected'.`
    }
    const comment = (action.reviewComment ?? '').trim()
    if (!comment) {
      return 'submit_review rejected: reviewComment is required (write a one-line summary at minimum).'
    }
    if (!companyId || !companyServiceUrl) {
      await this.finishTodo(todo.id, 'deferred')
      return 'submit_review rejected: workspace context missing companyId / companyServiceUrl. Marking deferred.'
    }

    const url = `${companyServiceUrl.replace(/\/+$/, '')}/companies/${companyId}/workspace/push-requests/${todo.sourceId}/reviews`
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewerPersonId: person.id, decision, comment }),
      })
      if (!res.ok) {
        const txt = await res.text().catch(() => '')
        const reason = `review API ${res.status}: ${txt.slice(0, 300)}`
        this.logger.warn(`[Executor] submit_review FAILED pr=${todo.sourceId}: ${reason}`)
        await this.writeBehaviorLog(person.id, 'review_failed', `executor:${person.id}`, `pr=${todo.sourceId} ${decision}`).catch(() => {})
        await this.finishTodo(todo.id, 'deferred')
        await this.notifyDeferred(person, todo, `Submit review failed: ${reason}`)
        return `submit_review API failed: ${reason}`
      }
      this.logger.log(`[Executor] submit_review OK person=${person.name} pr=${todo.sourceId} decision=${decision}`)
      await this.writeBehaviorLog(person.id, 'review_submitted', `executor:${person.id}`, `pr=${todo.sourceId} ${decision}`).catch(() => {})
      await this.finishTodo(todo.id, 'done')

      // M4.1: 评审结论 → PR 作者 (todo.sourcePersonId) 对 reviewer (person) 的信任分
      //   approved → +1 (建设性通过)
      //   changes_requested → 0 (中性,产出建设性反馈)
      //   rejected → -2 (强烈否定,争议事件)
      const reviewDelta = decision === 'approved' ? +1 : decision === 'rejected' ? -2 : 0
      if (reviewDelta !== 0) {
        await this.bumpRelationship(todo, person.id, reviewDelta, `review:${decision}`)
      }

      // 通知作者 (复用现成 notifyCompletion 路径)
      const noticeBody = `已评审 PR(${todo.sourceId})。结论: ${decision}。\n意见: ${comment}`
      await this.notifyCompletion(person, todo, noticeBody)
      return `Submitted review: ${decision}`
    } catch (err: any) {
      const reason = err?.message ?? String(err)
      this.logger.warn(`[Executor] submit_review exception pr=${todo.sourceId}: ${reason}`)
      await this.writeBehaviorLog(person.id, 'review_failed', `executor:${person.id}`, `pr=${todo.sourceId} ${decision}`).catch(() => {})
      await this.finishTodo(todo.id, 'deferred')
      await this.notifyDeferred(person, todo, `Submit review crashed: ${reason}`)
      return `submit_review exception: ${reason}`
    }
  }

  /**
   * M1 推迟项 cancel_delegate: 取消之前 delegate 给同事的某个子任务。
   *
   * 校验:
   *   1. action.cancelTodoId 必须是当前 person 委派的 (delegatedByPersonId === person.id)
   *   2. 子 todo 必须 parentTodoId === 当前 todo.id
   *   3. 子 todo 仍未 done/cancelled (终态不可取消)
   * 副作用:
   *   - 子 todo status='cancelled', blockedDetail 写原因
   *   - 父 todo 的 waitingForTodoIds 中移除该子 id;若清空且父在 waiting_for_subtasks → 父 → pending
   *   - 通知子 todo 的 person (RESULT_REPORT,不触发 AI 回复)
   * 不是终止动作: 取消后父 todo 仍可继续后续步骤(下一轮 LLM 决定)。
   */
  private async handleCancelDelegate(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
  ): Promise<string> {
    const childId = (action.cancelTodoId ?? '').trim()
    if (!childId) return 'cancel_delegate skipped: missing cancelTodoId'
    const child = await this.store.findTodoById(childId).catch(() => null)
    if (!child) return `cancel_delegate failed: child todo ${childId} not found`
    if (child.parentTodoId !== todo.id) {
      return `cancel_delegate refused: child todo ${childId} is not a subtask of current todo ${todo.id}`
    }
    if (child.delegatedByPersonId !== person.id) {
      return `cancel_delegate refused: only the original delegator can cancel; this todo was delegated by ${child.delegatedByPersonId ?? '?'}`
    }
    const terminal = new Set(['done', 'cancelled', 'deferred', 'rejected'])
    if (terminal.has(child.status)) {
      return `cancel_delegate skipped: child todo ${childId} is already ${child.status}`
    }

    await this.store.updateTodo(childId, {
      status: 'cancelled',
      blockedReason: 'OTHER',
      blockedDetail: `Cancelled by delegator ${person.name}`,
    })

    // 父 todo 释放等待
    const remaining = this.parseWaitingIds(todo.waitingForTodoIds).filter(id => id !== childId)
    const parentPatch: any = { waitingForTodoIds: JSON.stringify(remaining) }
    if (remaining.length === 0 && todo.status === 'waiting_for_subtasks') {
      parentPatch.status = 'pending'
    }
    await this.store.updateTodo(todo.id, parentPatch)

    // 通知子 todo 的负责人
    if (todo.chatId) {
      try {
        const target = await this.store.findPersonBasic(child.personId).catch(() => null)
        await this.store.createChatMessage({
          chatId: todo.chatId,
          sessionId: todo.sessionId ?? null,
          fromPersonId: person.id,
          toPersonId: child.personId,
          content: target
            ? `@${target.name}，我取消了之前派给你的子任务「${child.title}」(id=${childId})。原因：调整方向 / 不再需要。`
            : `已取消子任务「${child.title}」。`,
          intent: 'RESULT_REPORT',
          mentionedIds: [child.personId],
          relayDepth: 0,
        })
        await this.store.touchChat(todo.chatId)
      } catch (err: any) {
        this.logger.warn(`[Executor] cancel_delegate notify failed: ${err?.message}`)
      }
    }

    this.logger.log(`[Executor] cancel_delegate person=${person.name} child=${childId} parent=${todo.id}`)
    return `Cancelled child todo ${childId} (${child.title}). Remaining subtasks: ${remaining.length}.`
  }

  /**
   * M2.5: 构建当前执行可见的 Skill Index（manifest 摘要数组）。
   *   合并 builtin + 公司专属，按 id 去重（company 同名覆盖 builtin）。
   *   失败时静默返回空（不影响主任务流程）。
   */
  private buildSkillIndex(
    companyId?: string,
  ): Array<{ id: string; name: string; description: string; trigger?: string; tags?: string[] }> {
    try {
      const skills: SkillManifest[] = this.skillRegistry.listForPerson(companyId)
      return skills.map(s => ({
        id: s.id,
        name: s.name,
        description: s.description,
        trigger: s.trigger,
        tags: s.tags,
      }))
    } catch (err: any) {
      this.logger.warn(`[Executor] buildSkillIndex failed: ${err?.message}`)
      return []
    }
  }

  /**
   * M4.1: 给当前 todo 的"委派方→受派人"关系打分 (trustScore +/-)。
   *
   * 来源 person 选择优先级:
   *   1. delegatedByPersonId (M1 委派树明确字段)
   *   2. sourcePersonId      (M0 通用 source)
   *
   * 自己 → 自己跳过 (SELF / SCHEDULE 类 todo);找不到来源也跳过。
   * 任何错误静默,不影响主流程。
   */
  private async bumpRelationship(
    todo: DbTodo,
    toPersonId: string,
    trustDelta: number,
    reason: string,
  ): Promise<void> {
    try {
      const fromPersonId = todo.delegatedByPersonId ?? todo.sourcePersonId
      if (!fromPersonId || fromPersonId === toPersonId) return
      const fn = (this.store as any).bumpRelationship
      if (typeof fn !== 'function') return
      await fn.call(this.store, fromPersonId, toPersonId, trustDelta)
      this.logger.log(`[Executor] relationship bump from=${fromPersonId.slice(0,6)} to=${toPersonId.slice(0,6)} delta=${trustDelta} reason=${reason}`)
    } catch (err: any) {
      this.logger.debug(`[Executor] bumpRelationship ignored: ${err?.message}`)
    }
  }

  /**
   * M2.5: 写一条 BehaviorLog（按需注入观察点）。IStore.createBehaviorLog 是 M2.5 新增接口；
   *   未实现时静默忽略（保持 worker-engine 主流程稳定）。
   */
  private async writeBehaviorLog(personId: string, behaviorType: string, triggeredBy: string, result?: string): Promise<void> {
    const fn = (this.store as any).createBehaviorLog
    if (typeof fn !== 'function') return
    try {
      await fn.call(this.store, { personId, behaviorType, triggeredBy, result })
    } catch (err: any) {
      this.logger.debug(`[Executor] writeBehaviorLog ignored: ${err?.message}`)
    }
  }

  /** complete: Todo → done，通知委派者 */
  private async handleComplete(
    person: DbPersonWithRelations,
    todo: DbTodo,
    result: string,
    workspace?: WorkspaceContext,
  ): Promise<void> {
    // 交付语义 (单一事实源修复):
    //   - 子任务 (有 parentTodoId): 完成时把残留改动 push 到任务分支即可。
    //     交付到 main 的 PR 由根任务统一发起, 避免同一分支上 N 个子任务各开一个 PR。
    //   - 根任务 (无 parentTodoId): 汇总任务分支上团队的全部提交, 自动创建交付 PR
    //     (task branch → main), 进入审核流; PR 指针附进完成通知让用户可审计。
    let deliveryNote: string | null = null
    const autoCommitPath = workspace?.codeRepoWorkspacePath
    if (autoCommitPath && workspace && workspace.codeRepoId) {
      try {
        if (todo.parentTodoId) {
          const { stdout } = await execAsync(`git -C "${autoCommitPath}" status --porcelain`)
          if (stdout.trim()) {
            await this.autoPushWorkspace(workspace, `Auto submit: ${todo.title}`.slice(0, 180))
          }
        } else {
          deliveryNote = await this.autoDeliverRootTodo(person, todo, workspace, result)
        }
      } catch (err: any) {
        this.logger.warn(`[Executor] auto delivery skipped/failed todo=${todo.id}: ${err?.message}`)
      }
    }

    await this.finishTodo(todo.id, 'done')
    const report = deliveryNote
      ? `${this.sanitizeResult(result)}\n\n${deliveryNote}`
      : this.sanitizeResult(result)
    await this.notifyCompletion(person, todo, report)

    // M4.1: 任务完成 → 委派方对受派人 trustScore +2 (委派 + 普通 sourceType 都算)
    //   PR_REVIEW 类 todo 不在这里加分,review 在 handleSubmitReview 里单独处理
    if (todo.sourceType !== 'PR_REVIEW') {
      await this.bumpRelationship(todo, person.id, +2, 'complete')
    }

    // M1: 若是委派子任务,完成后从父 todo.waitingForTodoIds 中移除自己;
    // 若清空且父仍处于 waiting_for_subtasks,则把父 todo 改回 pending,
    // IdleLoop 在下一轮会拾起并继续主任务的下一步。
    if (todo.parentTodoId) {
      await this.unblockParentIfReady(todo.parentTodoId, todo.id).catch((err) => {
        this.logger.warn(`[Executor] unblockParent failed for parent=${todo.parentTodoId}: ${err?.message}`)
      })
    }
  }

  /**
   * 系统级自动推送: 把 worker clone 里的改动 commit + push 到任务分支。
   *
   * 复用 WorkspacePushHandler (protected 分支拒绝 / rebase-before-push 防并发),
   * 但直接调用而不走 toolService — 这是 executor 的簿记动作, 不受 jobProfile
   * 工具白名单限制 (那套限制约束的是 LLM 的自主行为)。
   *
   * @returns 给 LLM 看的一行结果说明 (成功或失败原因); 无 branch 时 null
   */
  private async autoPushWorkspace(workspace: WorkspaceContext, commitMessage: string): Promise<string | null> {
    if (!workspace.codeRepoWorkspacePath || !workspace.branch) return null
    try {
      const res = await this.gitPushHandler.execute({
        commitMessage,
        _workspaceRoot: workspace.codeRepoWorkspacePath,
        _branch: workspace.branch,
        _protectedBranches: ['main', 'master', 'prod', 'production', 'pre', 'staging', 'release'],
      })
      const out = (res as any)?.data ?? {}
      if (out.success) {
        this.logger.log(`[Executor] auto-push OK branch=${out.branch} sha=${String(out.commitSha ?? '').slice(0, 8)}`)
        return `[auto-push] Your changes were committed & pushed to branch "${out.branch}". Teammates can workspace-pull them; the user can inspect the repo.`
      }
      this.logger.warn(`[Executor] auto-push failed: ${out.error ?? 'unknown'}`)
      return `[auto-push] WARNING: could not push to branch "${workspace.branch}" (${out.code ?? ''} ${out.error ?? 'unknown error'}). ` +
        `Your changes are only in your private clone until pushed — resolve the issue (e.g. workspace-pull first) and call workspace-push.`
    } catch (err: any) {
      this.logger.warn(`[Executor] auto-push exception: ${err?.message}`)
      return null
    }
  }

  /**
   * 根任务 (无 parentTodoId) 完成时的自动交付:
   *   1. fetch + checkout 任务分支, rebase 取齐团队在分支上的全部提交
   *   2. 经 WorkspacePrHandler 创建交付 PR (task branch → main), 进入审核流
   *      (handler 已支持"工作树干净但分支领先 main"的场景)
   *
   * @returns 附进完成通知的交付说明 (含 PR id), 无可交付时 null
   */
  private async autoDeliverRootTodo(
    person: DbPersonWithRelations,
    todo: DbTodo,
    workspace: WorkspaceContext,
    result: string,
  ): Promise<string | null> {
    const path = workspace.codeRepoWorkspacePath
    const branch = workspace.branch
    if (!path || !branch) return null
    if (!workspace.projectId) {
      // standalone (无项目) 任务与既有设计一致: 跳过 PR, 只把残留改动推上分支
      const { stdout } = await execAsync(`git -C "${path}" status --porcelain`).catch(() => ({ stdout: '', stderr: '' }))
      if (stdout.trim()) await this.autoPushWorkspace(workspace, `Auto submit: ${todo.title}`.slice(0, 180))
      return null
    }

    const git = (cmd: string) => execAsync(`git -C "${path}" ${cmd}`)
    // 取齐团队提交: 根任务 owner (通常 PM) 自己可能没动过代码, 本地分支落后甚至不存在
    await git(`fetch origin "${branch}"`).catch(() => {})
    try {
      await git(`checkout "${branch}"`)
    } catch {
      try { await git(`checkout -b "${branch}" "origin/${branch}"`) }
      catch { await git(`checkout -b "${branch}"`).catch(() => {}) }
    }
    await git(`pull --rebase origin "${branch}"`).catch(() => {})

    const prOutput = await this.gitPrHandler.execute({
      workspacePath: path,
      branch,
      commitMessage: `Deliver: ${todo.title}`.slice(0, 180),
      summary: this.sanitizeResult(result),
      companyId: workspace.companyId,
      projectId: workspace.projectId,
      codeRepoId: workspace.codeRepoId,
      personId: person.id,
      taskId: todo.id,
      targetBranch: 'main',
    })
    const out = (prOutput as any)?.data ?? {}
    if (out.success) {
      this.logger.log(`[Executor] auto-deliver PR created todo=${todo.id} pr=${out.prId}`)

      // F1 需求状态流转: 交付 PR 已创建 → 需求进入 reviewing (合并后 company-service 置 done)
      if (workspace.requirementId) {
        try {
          const res = await fetch(
            `${workspace.companyServiceUrl}/companies/${workspace.companyId}/requirements/${workspace.requirementId}`,
            { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'reviewing' }) },
          )
          if (res.ok) this.logger.log(`[Executor] requirement ${workspace.requirementId} → reviewing (delivery PR opened)`)
        } catch (err: any) {
          this.logger.warn(`[Executor] requirement reviewing-flip failed: ${err?.message}`)
        }
      }

      return `📦 交付 PR 已创建 (id=${out.prId}, 分支 ${branch} → main)${out.idempotentHit ? ' [已存在,复用]' : ''}。请在"推送请求"页审核; 通过后代码合入公司主库。`
    }
    this.logger.log(`[Executor] auto-deliver skipped todo=${todo.id}: ${out.error ?? 'unknown'}`)
    return null
  }

  /**
   * M1: 子 todo 完成时从父 todo.waitingForTodoIds 移除自己;
   *      若清空,父 todo 状态从 waiting_for_subtasks 回到 pending,
   *      并 mark 委派者 idle (若委派者尚未在执行其他东西,IdleLoop 会拾起父 todo)。
   */
  private async unblockParentIfReady(parentTodoId: string, doneSubId: string): Promise<void> {
    const parent = await this.store.findTodoById(parentTodoId)
    if (!parent) return  // 父任务已被删除/取消,无需处理
    const remaining = this.parseWaitingIds(parent.waitingForTodoIds).filter(id => id !== doneSubId)
    if (remaining.length > 0) {
      // 还有其他子任务在跑,只更新列表
      await this.store.updateTodo(parent.id, { waitingForTodoIds: JSON.stringify(remaining) })
      this.logger.log(`[Executor] subtask ${doneSubId} done; parent ${parent.id} still waiting on ${remaining.length} subtask(s)`)
      return
    }
    // 全部子任务已完成 → 父 todo 解除等待
    if (parent.status === 'waiting_for_subtasks') {
      await this.store.updateTodo(parent.id, {
        status: 'pending',
        waitingForTodoIds: '[]',
      })
      this.logger.log(`[Executor] subtask ${doneSubId} done; parent ${parent.id} all subtasks complete → pending`)
      // 主动 try-dispatch 父 person,不等下一轮 IdleLoop tick
      try {
        const parentPerson = await this.store.findPerson(parent.personId)
        if (parentPerson) await this.tryDispatchNext(parentPerson as DbPersonWithRelations)
      } catch { /* 静默 */ }
    } else {
      // 父任务可能已 done/cancelled;只清空列表
      await this.store.updateTodo(parent.id, { waitingForTodoIds: '[]' })
    }
  }

  /**
   * send_message: 向目标 Person 发送消息（RESULT_REPORT intent，不触发自动回复）
   *
   * 直接通过 IStore 操作，无需依赖 ChatService。
   */
  private async handleSendMessage(person: DbPersonWithRelations, todo: DbTodo, action: WorkerAction): Promise<string | undefined> {
    if (!action.targetPersonName || !action.content) {
      this.logger.warn(`[Executor] send_message missing targetPersonName or content`)
      return undefined
    }

    // 查找目标 Person
    const target = await this.findPersonByName(action.targetPersonName)
    if (!target) {
      this.logger.warn(`[Executor] send_message: target "${action.targetPersonName}" not found`)
      return await this.personNotFoundHint(person, action.targetPersonName)
    }

    // 检查通信权限（公司边界）
    const allowed = await this.canCommunicate(person.id, target.id)
    if (!allowed) {
      this.logger.warn(`[Executor] send_message blocked: ${person.name} and ${target.name} not in same company`)
      return `Cannot communicate with "${target.name}": not in the same company`
    }

    // 路由到任务协作通道 (协作群/任务 chat 优先, 兜底 direct chat)
    const route = await this.resolveTaskChat(person, todo, target)

    await this.store.createChatMessage({
      chatId: route.chatId,
      sessionId: route.sessionId,
      fromPersonId: person.id,       // 严格绑定当前执行 Person
      toPersonId: target.id,
      content: route.isGroup ? `@${target.name} ${action.content}` : action.content,
      intent: 'RESULT_REPORT',       // 不触发对方 ChatService 自动回复
      mentionedIds: [target.id],
      relayDepth: 0,
    })
    await this.store.touchChat(route.chatId)

    this.logger.log(`[Executor] send_message from=${person.name} to=${target.name} via=${route.isGroup ? 'group' : 'direct'} chat=${route.chatId}`)
    return `Message sent to ${target.name} in ${route.isGroup ? 'the collaboration group chat' : 'your direct chat'}`
  }

  /**
   * 按名字找 Person: 先精确、再不区分大小写精确、最后子串。
   * (delegate / ask_colleague / send_message 共用)
   */
  private async findPersonByName(name: string) {
    const persons = await this.store.findPersons()
    const trimmed = name.trim()
    return persons.find(p => p.name === trimmed)
      ?? persons.find(p => p.name.toLowerCase() === trimmed.toLowerCase())
      ?? persons.find(p => p.name.includes(trimmed) || trimmed.includes(p.name))
  }

  /**
   * 找不到目标人时, 把该 Person 所在公司的真实成员名单附在错误里, 让 LLM 下一步自纠,
   * 而不是反复猜名字。
   */
  private async personNotFoundHint(person: DbPersonWithRelations, missName: string): Promise<string> {
    try {
      const colleagues = await this.loadColleagues(person)
      if (colleagues.length > 0) {
        const roster = colleagues.map(c => `${c.name} (${c.role})`).join(', ')
        return `Person "${missName}" not found. Your actual colleagues are: ${roster}. Use one of these exact names.`
      }
    } catch { /* fallthrough */ }
    return `Person "${missName}" not found`
  }

  /**
   * ask_colleague: 向同事发送 CHAT 消息并挂起 Todo，等待对方回复。
   *
   * 与 send_message 的区别：
   *   - 发送 intent=CHAT 消息（可触发 person-service 的 AI 自动回复）
   *   - Todo 状态改为 waiting_reply + 记录 waitingChatId
   *   - IdleLoop 定期检测该 chat 是否有新回复，有则将 todo 恢复为 pending
   *
   * 注意：worker-engine 直接写入 DB，不经过 person-service 的 ChatService。
   * 对于 AI 接收方，若 person-service 在线则会自动处理聊天回复。
   *
   * 返回值：
   *   - ASK_SUSPENDED（常量）：真正挂起，调用方应终止执行循环
   *   - 其他字符串：被阻断（重复询问限制），调用方应继续执行下一步
   */
  private async handleAskColleague(person: DbPersonWithRelations, todo: DbTodo, action: WorkerAction): Promise<string> {
    if (!action.targetPersonName || !action.content) {
      this.logger.warn(`[Executor] ask_colleague missing targetPersonName or content`)
      return 'ask_colleague skipped: missing target or content'
    }

    const target = await this.findPersonByName(action.targetPersonName)
    if (!target) {
      this.logger.warn(`[Executor] ask_colleague: target "${action.targetPersonName}" not found`)
      return await this.personNotFoundHint(person, action.targetPersonName)
    }

    // 检查通信权限（公司边界）
    const allowed = await this.canCommunicate(person.id, target.id)
    if (!allowed) {
      this.logger.warn(`[Executor] ask_colleague blocked: ${person.name} and ${target.name} not in same company`)
      return `Cannot communicate with "${target.name}": not in the same company`
    }

    // 路由到任务协作通道 (协作群优先, 让提问对全员可见), 不再硬编码 direct chat
    const route = await this.resolveTaskChat(person, todo, target)

    // 记录挂起时间点（用于之后检测「此时间点之后」是否有新回复）
    const suspendedAt = new Date()

    await this.store.createChatMessage({
      chatId: route.chatId,
      sessionId: route.sessionId,
      fromPersonId: person.id,
      toPersonId: target.id,
      content: route.isGroup ? `@${target.name} ${action.content}` : action.content,
      intent: 'CHAT',
      mentionedIds: [target.id],
      relayDepth: 0,
    })
    await this.store.touchChat(route.chatId)

    // 核心修复: 给目标 AI 创建一个"回答问题"todo, 走 IdleLoop 正常调度。
    // 此前问题直接写 DB 的消息不会触发 person-service 的自动回复 (那条链路只在
    // HTTP sendMessage 时存在), 也不给对方建 todo — 被问的人根本不知道有人在等,
    // 提问方 waiting_reply 挂满 24h 被超时 defer。这是"任务永久挂起"的根因。
    // HUMAN 不建 todo (人通过 UI 未读消息看到并回复)。
    if (target.cognitiveType !== 'HUMAN') {
      await this.ensureReplyTodo(person, todo, target, route, action.content)
    }

    // 挂起 todo：记录等待的 chat + 具体等谁 (群聊中防止无关消息误唤醒)
    await this.store.updateTodo(todo.id, {
      status: 'waiting_reply',
      waitingChatId: route.chatId,
      waitingForPersonId: target.id,
      startedAt: suspendedAt,
    })

    this.logger.log(`[Executor] ask_colleague from=${person.name} to=${target.name} via=${route.isGroup ? 'group' : 'direct'} chat=${route.chatId} todo=${todo.id} → waiting_reply`)
    return ASK_SUSPENDED
  }

  /**
   * 为被提问的 AI 创建"回答问题"todo (幂等: 同 chat 同提问人已有未完结的问答 todo 则跳过)。
   *
   * 该 todo 继承提问方任务的 repo / 需求 / 分支上下文, 让回答者能查阅代码后作答。
   * 回答者完成路径: 在 chat 里 send_message 回答 → complete。send_message 或
   * notifyCompletion 落到同一个 chat 后, 提问方的 waiting_reply 即被 IdleLoop 唤醒。
   *
   * 这一机制同时天然消解了旧 BUG-4 死锁 (子任务问 delegator, delegator 在
   * waiting_for_subtasks 静默): delegator 会收到一个独立的高优回答 todo 被正常调度,
   * 无需再把父任务硬拉回 pending。
   */
  private async ensureReplyTodo(
    asker: DbPersonWithRelations,
    askerTodo: DbTodo,
    target: { id: string; name: string },
    route: { chatId: string; sessionId: string | null; isGroup: boolean },
    question: string,
  ): Promise<void> {
    try {
      const [pending, inProgress] = await Promise.all([
        this.store.findTodos(target.id, 'pending').catch(() => [] as DbTodo[]),
        this.store.findTodos(target.id, 'in_progress').catch(() => [] as DbTodo[]),
      ])
      const dup = [...pending, ...inProgress].find(
        t => t.sourceType === 'QUESTION' && t.sourcePersonId === asker.id && t.chatId === route.chatId,
      )
      if (dup) {
        this.logger.log(`[Executor] reply-todo dedup: open QUESTION todo ${dup.id} already exists for ${target.name}`)
        return
      }

      const snippet = question.replace(/\s+/g, ' ').slice(0, 60)
      await this.store.createTodo({
        personId: target.id,
        title: `回复 ${asker.name} 的提问: ${snippet}`,
        description: [
          `${asker.name} 在等你的回复才能继续手头任务「${askerTodo.title}」。`,
          ``,
          `问题内容:`,
          question,
          ``,
          `请阅读所在会话的上下文 (必要时用 file-read / workspace-pull 查看项目),`,
          `然后用 send_message 回复 ${asker.name}, 回答完毕后 complete 本任务。`,
          `不要 delegate 本任务; 如果确实答不了, 用 send_message 如实告知对方并 complete。`,
        ].join('\n'),
        // 高于提问方任务的优先级: 有人被挂起等着, 插队处理
        priority: (askerTodo.priority ?? 50) + 10,
        status: 'pending',
        sourceType: 'QUESTION',
        sourceId: route.chatId,
        sourcePersonId: asker.id,
        chatId: route.chatId,
        sessionId: route.sessionId,
        projectId: askerTodo.projectId,
        requirementId: (askerTodo as any).requirementId ?? null,
        codeRepoId: (askerTodo as any).codeRepoId ?? null,
        branch: (askerTodo as any).branch ?? null,
        interruptable: true,
        dueAt: null,
      })

      // 目标空闲则立即派发, 不等 30s tick
      await this.tryDispatchNext(target as DbPersonWithRelations).catch(() => {})
      this.logger.log(`[Executor] reply-todo created for ${target.name} (asker=${asker.name} chat=${route.chatId})`)
    } catch (err: any) {
      this.logger.warn(`[Executor] ensureReplyTodo failed: ${err?.message}`)
    }
  }

  /** use_tool: 调用已授权工具
   *
   * M0.2 / M5.3 Phase 6: 对 file-write 工具自动注入 _workspaceRoot 沙箱根.
   *   - 任务有 codeRepo → _workspaceRoot = workspace.codeRepoWorkspacePath
   *   - 任务无 codeRepo (standalone) → _workspaceRoot = workersBasePath/_local/<slug>
   *   - 都没有 → 拒绝 (handler 也会再校验一次, 双重保险)
   *   - LLM 即使在 input 里塞 _workspaceRoot 也会被这里覆盖
   */
  private async handleUseTool(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
    workspace?: WorkspaceContext,
  ): Promise<string | undefined> {
    if (!action.toolId) {
      this.logger.warn(`[Executor] use_tool missing toolId`)
      return 'TOOL_FAILED: No toolId provided'
    }

    // 工具面收缩: 交付 PR 全自动 (file-write 自动推分支, 根任务完成自动开 PR)。
    // LLM 主动调 workspace-pr 一律拦下并解释, 防止重复 PR / 提前交付。
    if (action.toolId === 'workspace-pr') {
      return 'TOOL_UNAVAILABLE: workspace-pr is system-managed now. ' +
        'Your file-write calls auto-commit & push to the task branch, and the delivery PR to main is created ' +
        'automatically when the ROOT task completes. Just finish your work and use complete — no manual PR needed.'
    }

    // M0.2 / M5.3 Phase 6: 沙箱注入 (file-write / file-read / file-list / file-search 共用).
    // 单一事实源修复: 任务解析不到 codeRepo 时不再静默退到 workersBasePath/_local/<slug>
    // 私有沙箱 — 那里的产出不进 git, 队友和用户永远看不到 ("说完成了文档却找不到"的根因之一)。
    // 改为明确报错, 引导 AI 问清楚归属或 block NEED_INFO。
    let input: Record<string, unknown> = { ...(action.input ?? {}) }
    const FILE_TOOLS_WITH_SANDBOX = new Set(['file-write', 'file-read', 'file-list', 'file-search'])
    if (FILE_TOOLS_WITH_SANDBOX.has(action.toolId)) {
      delete (input as any)._workspaceRoot
      const writeRoot = workspace?.codeRepoWorkspacePath
      if (!writeRoot) {
        this.logger.warn(`[Executor] use_tool BLOCKED ${action.toolId} without code repo person=${person.name} todo=${todo.id}`)
        return `TOOL_FAILED: ${action.toolId} requires this task to be bound to a code repo, but none is. ` +
          `File output MUST live in a project code repo so teammates and the user can see it. ` +
          `Fix: ask_colleague your delegator which project/repo this work belongs to, ` +
          `or block with reason=NEED_INFO explaining the missing repo binding. Do NOT write files elsewhere.`
      }
      input._workspaceRoot = writeRoot
    }

    // M0.7 / M5.3 Phase 6: workspace-pr 关键参数由执行器注入 (须有 codeRepo)
    if (action.toolId === 'workspace-pr' && workspace) {
      input.workspacePath = workspace.codeRepoWorkspacePath ?? input.workspacePath
      input.companyId = workspace.companyId
      if (workspace.codeRepoId) input.codeRepoId = workspace.codeRepoId
      if (workspace.projectId) input.projectId = workspace.projectId
      input.personId = person.id
      if (!input.targetBranch) input.targetBranch = workspace.codeRepoBareRepoPath ? 'main' : 'main'
      if (!input.branch && workspace.branch) input.branch = workspace.branch
      if (!input.taskId && todo.id) input.taskId = todo.id
    }

    // T1-8: workspace-push / workspace-pull 共享一组 executor 注入字段
    //   _workspaceRoot: AI 当前 worker workspace (含 .git)
    //   _branch: 当前任务级开发分支 (handleDelegate 写入 todo.branch)
    //   _protectedBranches: 不允许 push 的分支 list, 命中要走 workspace-pr
    if (action.toolId === 'workspace-push' || action.toolId === 'workspace-pull') {
      const root = workspace?.codeRepoWorkspacePath
      if (!root) {
        return `TOOL_FAILED: ${action.toolId} requires a project-bound task (no codeRepoWorkspacePath). The current task is not bound to a code repo, so there is nothing to push/pull.`
      }
      ;(input as any)._workspaceRoot = root
      ;(input as any)._branch = workspace.branch
      ;(input as any)._protectedBranches = ['main', 'master', 'prod', 'production', 'pre', 'staging', 'release']
    }

    // M2.5: 写 BehaviorLog（调用前）— 让看板能看到 AI 正在调用哪个工具
    await this.writeBehaviorLog(person.id, 'tool_invoking', `executor:${person.id}`, action.toolId).catch(() => {})

    try {
      const result = await this.toolService.executeTool(action.toolId, {
        personId: person.id,
        input,
      })

      // Check for tool-level failure (success=false or error field present)
      const output = result.output as Record<string, unknown> | null
      const failed = output && (output['success'] === false || !!output['error'])
      const summary = JSON.stringify(output ?? result).slice(0, 600)

      if (failed) {
        // M2.5+: shell-runner 危险命令拦截 → 单独标记为 dangerous_blocked
        const code = output?.['code']
        const isDanger = code === 'DANGEROUS_COMMAND' || output?.['needsApproval'] === true
        const behaviorType = isDanger ? 'dangerous_blocked' : 'tool_failed'
        this.logger.warn(`[Executor] use_tool ${isDanger ? 'BLOCKED(danger)' : 'FAILED'} toolId=${action.toolId} person=${person.name}: ${summary}`)
        await this.writeBehaviorLog(person.id, behaviorType, `executor:${person.id}`, action.toolId).catch(() => {})
        return `TOOL_FAILED: ${summary}`
      }

      // Check HTTP-level failure (http-request returns non-2xx status)
      const httpStatus = output?.['status'] as number | undefined
      if (httpStatus && httpStatus >= 400) {
        this.logger.warn(`[Executor] use_tool HTTP ${httpStatus} toolId=${action.toolId} person=${person.name}`)
        await this.writeBehaviorLog(person.id, 'tool_failed', `executor:${person.id}`, `${action.toolId} (HTTP ${httpStatus})`).catch(() => {})
        return `TOOL_FAILED (HTTP ${httpStatus}): ${summary}`
      }

      this.logger.log(`[Executor] use_tool OK toolId=${action.toolId} person=${person.name}`)
      await this.writeBehaviorLog(person.id, 'tool_succeeded', `executor:${person.id}`, action.toolId).catch(() => {})

      // 单一事实源: file-write 成功后立即自动 commit+push 到任务分支。
      // 不依赖 LLM 记得调 workspace-push — 忘推是"队友/用户找不到产出"的主要原因。
      if (action.toolId === 'file-write' && workspace?.codeRepoWorkspacePath && workspace.branch) {
        const pushNote = await this.autoPushWorkspace(workspace, `auto-sync: ${todo.title}`.slice(0, 120))
        if (pushNote) return `${summary}\n${pushNote}`
      }
      return summary
    } catch (err: any) {
      this.logger.warn(`[Executor] use_tool exception toolId=${action.toolId}: ${err?.message}`)
      await this.writeBehaviorLog(person.id, 'tool_failed', `executor:${person.id}`, `${action.toolId} (${err?.message})`).catch(() => {})
      return `TOOL_FAILED: ${err?.message}`
    }
  }

  /**
   * create_subtodo: 给自己拆一个子任务。
   *
   * R2 修复: 此前的语义是"创建新任务 + 把原任务直接标 done" —— 任务树在这里断裂:
   * 委派方收到的是虚假的完成信号, 根任务这样"拆分"还会跳过自动交付 PR 环节。
   * 现在与 delegate 统一为真正的父子结构: 父任务进 waiting_for_subtasks 等待,
   * 子任务完成后经 unblockParentIfReady 唤醒父任务继续 (含最终 complete + 交付)。
   */
  private async handleCreateSubtodo(person: DbPersonWithRelations, todo: DbTodo, action: WorkerAction): Promise<void> {
    if (!action.title) return

    const sub = await this.store.createTodo({
      personId: person.id,
      title: action.title,
      description: action.description,
      priority: action.priority ?? todo.priority,
      status: 'pending',
      sourceType: 'SELF',
      sourceId: todo.id,
      sourcePersonId: todo.sourcePersonId,
      // 协作上下文继承: 子任务完成回报仍回到父任务的会话
      chatId: todo.chatId,
      sessionId: todo.sessionId,
      // M5.3: 自分裂的子任务继承父任务的项目/需求/代码仓
      projectId: todo.projectId,
      requirementId: (todo as any).requirementId ?? null,
      codeRepoId: (todo as any).codeRepoId ?? null,
      // R2: 真正的父子结构 (与 delegate 一致, 只是受派人是自己)
      parentTodoId: todo.id,
      delegatedByPersonId: person.id,
      interruptable: true,
      dueAt: null,
      branch: (todo as any).branch ?? null,
    })

    const currentWaiting = this.parseWaitingIds(todo.waitingForTodoIds)
    const nextWaiting = currentWaiting.includes(sub.id) ? currentWaiting : [...currentWaiting, sub.id]
    await this.store.updateTodo(todo.id, {
      status: 'waiting_for_subtasks',
      waitingForTodoIds: JSON.stringify(nextWaiting),
    })

    this.logger.log(`[Executor] create_subtodo "${action.title}" for person=${person.name} (parent=${todo.id} → waiting_for_subtasks)`)
  }

  /**
   * M1 delegate: 把当前 todo 的一部分派给同事 AI。
   *
   * 效果:
   *   1. 验证目标 person 同公司可通信
   *   2. 创建子 todo (parentTodoId = 当前 todo, delegatedByPersonId = 当前 person.id,
   *      继承 chatId/sessionId/projectId,sourceType=DELEGATION)
   *   3. 父 todo 状态改为 waiting_for_subtasks,把子 todo.id 加入 waitingForTodoIds
   *   4. 在原 chat 内发 RESULT_REPORT 通知"我把 X 派给了 Y"(让委派树可观察)
   *   5. 子 todo done 时,IdleLoop / Executor 会从父 todo.waitingForTodoIds 中移除该 id;
   *      若清空则父 todo 重新 pending,IdleLoop 在下一轮拾起继续主任务
   */
  private async handleDelegate(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
  ): Promise<string> {
    if (!action.title || !action.assignToPersonName) {
      this.logger.warn(`[Executor] delegate missing title or assignToPersonName`)
      return 'delegate skipped: missing title or assignToPersonName'
    }

    // 1. 找目标 person
    const target = await this.findPersonByName(action.assignToPersonName)
    if (!target) {
      this.logger.warn(`[Executor] delegate: target "${action.assignToPersonName}" not found`)
      const hint = await this.personNotFoundHint(person, action.assignToPersonName)
      return `${hint} If no listed colleague fits this work, use block with reason=NEED_PERSON instead.`
    }
    if (target.id === person.id) {
      return `Cannot delegate to yourself; consider create_subtodo instead.`
    }

    // 2. 检查同公司可通信 (跨公司禁止)
    const allowed = await this.canCommunicate(person.id, target.id)
    if (!allowed) {
      this.logger.warn(`[Executor] delegate blocked: ${person.name} → ${target.name} not in same company`)
      return `Cannot delegate to "${target.name}": not in the same company.`
    }

    // 3. 选协作通道:
    //    - 父任务首次委派 (此前没有 active 子任务) → 用 PM↔受派人 直聊
    //    - 父任务第二次及以后委派 → 升级到协作群聊 (PM + 所有受派人).
    //      群聊以 chat.name='_coord:<parentTodoId>' 标识, 可被反查复用.
    //      已存在的第一个子任务的 chatId 也会迁到群里, 后续过程消息走群.
    //      1v1 私聊仍保留, 可作为侧聊 (人可见, 由架构师 ask_colleague 触发).
    const collab = await this.acquireDelegationChat(todo, person, target)
    const collabChat = collab.chat
    const collabSessionId = collab.sessionId

    // T1-8: 任务级开发分支 (mid-task collaboration). 父 todo 已有 branch 时继承;
    // 没有就在父任务上生成一个 task/<slug>-<shortId>, 然后回填到父 todo, 子 todo 也用同名.
    // 这样同一父任务下所有兄弟受派人推同名分支, 跨 codeRepo 也是一致的, 队友能互相 pull.
    let taskBranch = (todo as any).branch as string | null | undefined
    if (!taskBranch) {
      taskBranch = this.generateTaskBranchName(todo)
      await this.store.updateTodo(todo.id, { branch: taskBranch }).catch(err => {
        this.logger.warn(`[Executor] failed to write branch on parent todo ${todo.id}: ${err?.message}`)
      })
    }

    // 4. 创建子 todo,绑定到 PM↔assignee 直聊上下文
    const sub = await this.store.createTodo({
      personId: target.id,
      title: action.title,
      description: action.description,
      priority: action.priority ?? todo.priority,
      status: 'pending',
      sourceType: 'DELEGATION',
      sourceId: collabChat.id,
      sourcePersonId: person.id,
      // 子 todo 完成 / 暂缓时回到这个直聊 (PM 看得到), 而不是污染父 chat
      chatId: collabChat.id,
      sessionId: collabSessionId,
      projectId: todo.projectId,
      // M5.3: 继承需求 + 代码仓上下文 (子任务在同一个仓里干活)
      requirementId: (todo as any).requirementId ?? null,
      codeRepoId: (todo as any).codeRepoId ?? null,
      // M1 委派树
      parentTodoId: todo.id,
      delegatedByPersonId: person.id,
      interruptable: true,
      dueAt: null,
      // T1-8: 子任务继承父任务的开发分支
      branch: taskBranch,
    })

    // 5. 把子 todo.id 加入父 todo 的 waitingForTodoIds, 父 → waiting_for_subtasks
    const currentWaiting = this.parseWaitingIds(todo.waitingForTodoIds)
    const nextWaiting = currentWaiting.includes(sub.id) ? currentWaiting : [...currentWaiting, sub.id]
    await this.store.updateTodo(todo.id, {
      status: 'waiting_for_subtasks',
      waitingForTodoIds: JSON.stringify(nextWaiting),
    })

    // 6. 在协作通道里发派单消息 — intent=CHAT 触发对方 ChatService 思考/接单.
    //    (RESULT_REPORT 是结果通报, 不会触发对方 AI 回复, 不能用于派单)
    const briefingHead = collab.isGroup
      ? `@${target.name} 加入本协作群一起干这个事. 这条派单专门派给你:`
      : `@${target.name} 我把这个任务派给你处理:`
    const briefingTail = collab.isGroup
      ? `(派单来自我的任务「${todo.title}」. 完成或卡住请在本群通知, 私下 1v1 直聊仍可用作侧聊.)`
      : `(派单来自我的任务「${todo.title}」, 完成后请在本对话里告诉我.)`
    // T1-8 / BUG-FIX: 系统级提醒受派人按"私有 worker + 分支协作"流程干活,
    // 不被 description 里可能出现的绝对路径误导.
    const collabReminderLines = [
      ``,
      `--- 协作守则 (system) ---`,
      `• 你有自己私有的 worker workspace, executor 已自动注入沙箱根. 不要用消息里出现的`,
      `  其他人的 worker/<id>/ 绝对路径; 把它当 REPO-RELATIVE 路径用 (例如 docs/PRD.md).`,
      `• 任务级开发分支: ${(todo as any).branch ?? '<由 executor 注入>'}  (所有同任务子任务都用这个 branch)`,
      `• 推荐流程: workspace-pull (拉最新) → file-list/file-read (了解项目) → file-write (写).`,
      `  file-write 会自动 commit+push 到任务分支 (结果里有 [auto-push] 标记), 队友立刻能 pull 到;`,
      `  自动 push 失败时才需要手动 workspace-pull + workspace-push. 最终交付 main 的 PR 由`,
      `  根任务完成时系统自动创建, 不要自己 workspace-pr.`,
    ]
    const taskBriefing = [
      briefingHead,
      ``,
      `**任务**: ${action.title}`,
      ...(action.description ? [``, action.description] : []),
      ...collabReminderLines,
      ``,
      briefingTail,
    ].join('\n')

    try {
      await this.store.createChatMessage({
        chatId: collabChat.id,
        sessionId: collabSessionId,
        fromPersonId: person.id,
        toPersonId: target.id,
        content: taskBriefing,
        intent: 'CHAT',
        mentionedIds: [target.id],
        relayDepth: 0,
      })
      await this.store.touchChat(collabChat.id)
    } catch (err: any) {
      this.logger.warn(`[Executor] delegate briefing in collab chat failed: ${err?.message}`)
    }

    // 7. 在原父 chat 里贴一条"已派给 X"通知, 让父 chat 的观察者(用户/CEO)知道
    //    任务的去向, 但不要污染过程细节.
    if (todo.chatId && todo.chatId !== collabChat.id) {
      try {
        const whereNote = collab.isGroup
          ? `过程在协作群里 (chat=${collabChat.id})`
          : `过程在我和他的私聊里`
        await this.store.createChatMessage({
          chatId: todo.chatId,
          sessionId: todo.sessionId ?? null,
          fromPersonId: person.id,
          toPersonId: null,
          content: `已把子任务「${action.title}」派给 @${target.name} 处理(${whereNote}). 完成后我再回这里汇总.`,
          intent: 'RESULT_REPORT',  // 不触发对方 AI 自动回复
          mentionedIds: [target.id],
          relayDepth: 0,
        })
        await this.store.touchChat(todo.chatId)
      } catch (err: any) {
        this.logger.warn(`[Executor] delegate notify parent chat failed: ${err?.message}`)
      }
    }

    this.logger.log(`[Executor] delegate from=${person.name} to=${target.name} subTodo=${sub.id} parent=${todo.id} collab=${collab.isGroup ? 'group' : 'direct'} chat=${collabChat.id}`)
    return `Delegated "${action.title}" to ${target.name} via ${collab.isGroup ? 'coordination group' : 'direct chat'} (subtodo=${sub.id}, chat=${collabChat.id})`
  }

  /**
   * M1 block: 任务因缺人/缺工具/缺信息无法继续 → 状态改为 blocked,沿委派树通知上游。
   *
   * 阻塞会沿 delegatedByPersonId 链路向上"冒泡":委派方看到子任务 blocked,
   * 自己评估能否补缺;若也补不了就同样调用 block,继续向上,最终到 CEO。
   *
   * 这里只负责"标记+通知一层";向上冒泡由委派方 AI 在下一轮思考时自主决定。
   */
  private async handleBlock(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
  ): Promise<string> {
    const reason = action.blockedReason ?? 'OTHER'
    const detail = action.blockedDetail ?? action.reason ?? '(no detail)'

    await this.store.updateTodo(todo.id, {
      status: 'blocked',
      blockedReason: reason,
      blockedDetail: detail,
    })
    await this.personState.markIdle(person.id).catch(() => {})

    // 通知委派方: 优先用 delegatedByPersonId,回退到 sourcePersonId
    const upstream = todo.delegatedByPersonId ?? todo.sourcePersonId
    if (upstream && todo.chatId) {
      try {
        const upstreamPerson = await this.store.findPersonBasic(upstream)
        const reasonLabel: Record<string, string> = {
          NEED_PERSON: '需要新增同事',
          NEED_TOOL:   '需要新增工具',
          NEED_SKILL:  '需要新增 Skill 包',
          NEED_INFO:   '缺少必要信息',
          OTHER:       '其他阻塞',
        }
        const content = upstreamPerson
          ? `@${upstreamPerson.name}，任务「${todo.title}」当前阻塞了。\n原因(${reasonLabel[reason] ?? reason}): ${detail}\n请决定:补充资源/同事后让我重试,或将此情况进一步上报。`
          : `任务「${todo.title}」当前阻塞了。原因(${reasonLabel[reason] ?? reason}): ${detail}`
        await this.store.createChatMessage({
          chatId: todo.chatId,
          sessionId: todo.sessionId ?? null,
          fromPersonId: person.id,
          toPersonId: upstream,
          content,
          intent: 'RESULT_REPORT',
          mentionedIds: upstream ? [upstream] : [],
          relayDepth: 0,
        })
        await this.store.touchChat(todo.chatId)
      } catch (err: any) {
        this.logger.warn(`[Executor] block notify failed: ${err?.message}`)
      }
    }

    // M4.1: 阻塞 → 委派方对受派人 trustScore -1 (轻惩罚,可能不全是对方的错)
    await this.bumpRelationship(todo, person.id, -1, `block:${reason}`)

    this.logger.log(`[Executor] block person=${person.name} todo="${todo.title}" reason=${reason} detail="${detail}"`)
    return `Blocked: ${reason} - ${detail}`
  }

  /**
   * M1: 加载同公司同事清单(用于 delegate / block 决策)。
   *
   * 实现细节:
   *   - 优先用 workspace.companyId(任务有项目时一定一致)
   *   - 没有 workspace 时回退到 person 的第一家公司
   *   - 排除自己
   *   - 排除自己未授权通信的(canCommunicate 已经按公司边界过滤)
   *   - 仅 ACTIVE 的 person 列出
   */
  /**
   * M3.1: 给 PR_REVIEW 类型的 todo 加载 PR 上下文 + review policy。
   *
   * 失败 (PR 不存在 / 政策接口报错 / 缺 companyServiceUrl) 返回 undefined,
   * Executor 会按普通 todo 继续走,AI prompt 不会出现 PR REVIEW MODE 段,
   * 避免误指引。
   */
  private async loadPrReviewContext(
    todo: DbTodo,
    workspace?: WorkspaceContext,
  ): Promise<TaskExecutionContext['prReview']> {
    if (todo.sourceType !== 'PR_REVIEW' || !todo.sourceId) return undefined
    if (!workspace?.companyServiceUrl || !workspace.companyId) {
      this.logger.warn(`[Executor] PR_REVIEW todo=${todo.id} has no workspace; skip prReview context`)
      return undefined
    }
    const baseUrl = workspace.companyServiceUrl.replace(/\/+$/, '')
    const prUrl = `${baseUrl}/companies/${workspace.companyId}/workspace/push-requests`
    const policyUrl = `${baseUrl}/companies/${workspace.companyId}/workspace/review-policy`

    try {
      // 用 list 接口比 single get 通用一点 (M0.4 没暴露 GET single PR);
      // 实际 list 不大,影响可忽略
      const [prList, policyRaw] = await Promise.all([
        fetch(prUrl).then(r => r.ok ? r.json() as Promise<any[]> : []).catch(() => [] as any[]),
        fetch(policyUrl).then(r => r.ok ? r.json() as Promise<any> : null).catch(() => null),
      ])
      const policy: any = policyRaw
      const pr = (prList ?? []).find((p: any) => p.id === todo.sourceId)
      if (!pr) {
        this.logger.warn(`[Executor] PR_REVIEW todo=${todo.id} pr=${todo.sourceId} not found, skipping prReview`)
        return undefined
      }

      // 工具三分类改造: diff 由 executor 预取注入 prompt。
      // 此前让 AI 用 http-request 调平台 API 拉 diff — connector 工具现在禁止访问
      // 平台内部服务, 且注入省一次工具往返。超长 diff 截断防 token 爆。
      const DIFF_MAX_CHARS = 24_000
      let diffText: string | undefined
      let commitLog: string | undefined
      let diffError: string | undefined
      try {
        const diffUrl = `${baseUrl}/companies/${workspace.companyId}/workspace/push-requests/${todo.sourceId}/diff`
        const diffRes = await fetch(diffUrl)
        if (diffRes.ok) {
          const d = await diffRes.json() as { gitDiff?: string; commitLog?: string; error?: string }
          if (d.error) {
            diffError = d.error
          } else {
            const raw = d.gitDiff ?? ''
            diffText = raw.length > DIFF_MAX_CHARS
              ? raw.slice(0, DIFF_MAX_CHARS) + `\n... [diff truncated at ${DIFF_MAX_CHARS} chars — inspect remaining files via file-read]`
              : raw
            commitLog = (d.commitLog ?? '').slice(0, 2_000) || undefined
          }
        } else {
          diffError = `diff API ${diffRes.status}`
        }
      } catch (err: any) {
        diffError = err?.message ?? String(err)
      }

      // 解析 reviewer 名字 (尽量友好,失败用 id)
      let requiredReviewerNames: string[] | undefined
      const ids: string[] = Array.isArray(policy?.reviewerPersonIds) ? policy.reviewerPersonIds : []
      if (ids.length) {
        requiredReviewerNames = []
        for (const id of ids) {
          const p = await this.store.findPersonBasic(id).catch(() => null)
          requiredReviewerNames.push(p?.name ?? id.slice(0, 6))
        }
      }

      return {
        pushRequestId: pr.id,
        summary: pr.summary ?? '(no summary)',
        sourceBranch: pr.sourceBranch ?? '',
        targetRef: pr.targetRef ?? 'main',
        authorPersonName: pr.personName ?? undefined,
        diffText,
        commitLog,
        diffError,
        reviewPolicy: policy ? {
          minReviewers: Math.max(1, Number(policy.minReviewers ?? 1)),
          requiredReviewerNames,
        } : undefined,
      }
    } catch (err: any) {
      this.logger.warn(`[Executor] loadPrReviewContext failed for todo=${todo.id}: ${err?.message ?? err}`)
      return undefined
    }
  }

  private async loadColleagues(
    person: DbPersonWithRelations,
    explicitCompanyId?: string,
  ): Promise<Array<{ name: string; role: string; cognitiveType: string; trustScore?: number; collaborationCount?: number }>> {
    try {
      let companyId = explicitCompanyId
      if (!companyId) {
        const memberships = await this.store.findPersonCompanies(person.id)
        if (memberships.length === 0) return []
        companyId = memberships[0].companyId
      }
      const company = await this.store.findCompany(companyId)
      if (!company) return []

      // M4.1: 一次性拉取该 person 的全部 relationship,组成 map 供下面挑
      let relMap = new Map<string, { trustScore: number; collaborationCount: number }>()
      try {
        const fn = (this.store as any).findRelationshipsForPerson
        if (typeof fn === 'function') {
          const rels = await fn.call(this.store, person.id) as Array<{ toPersonId: string; trustScore: number; collaborationCount: number }>
          relMap = new Map(rels.map(r => [r.toPersonId, { trustScore: r.trustScore, collaborationCount: r.collaborationCount }]))
        }
      } catch { /* swallow */ }

      const list: Array<{ name: string; role: string; cognitiveType: string; trustScore?: number; collaborationCount?: number }> = []
      for (const m of (company.members ?? []) as Array<{ personId: string; person?: { name: string; role: string; cognitiveType: string; status: string } }>) {
        if (m.personId === person.id) continue
        const p = m.person
        if (!p || p.status !== 'ACTIVE') continue
        const rel = relMap.get(m.personId)
        list.push({
          name: p.name,
          role: p.role,
          cognitiveType: p.cognitiveType,
          trustScore: rel?.trustScore,
          collaborationCount: rel?.collaborationCount,
        })
      }
      return list
    } catch (err: any) {
      this.logger.warn(`[Executor] loadColleagues failed: ${err?.message}`)
      return []
    }
  }

  /** 解析 waitingForTodoIds (JSON array string) → string[] */
  private parseWaitingIds(raw: string | null | undefined): string[] {
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : []
    } catch {
      return []
    }
  }

  /**
   * T1-8: 生成任务级开发分支名 (mid-task collaboration).
   * 格式: task/<slug-of-title>-<shortId> — 既可读又唯一.
   *   - slug: 取 title 前 40 字符, 转 ascii / 替换非字母数字为 -
   *   - shortId: parent todo.id 末尾 6 位
   * 例: 'TodoList 后端实现' (id=...abc123) → task/todolist-houduanshixian-abc123
   */
  private generateTaskBranchName(todo: { id: string; title: string }): string {
    const shortId = todo.id.slice(-6)
    // 简化 slug: 中文字符直接保留 (git 支持 utf-8 分支名), 但替换空格/标点/反斜杠等
    const slug = (todo.title || 'task')
      .trim()
      .replace(/[\s/\\.,;:'"`(){}\[\]<>!?@#$%^&*+=|]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)
      || 'task'
    return `task/${slug}-${shortId}`
  }

  // ── 完成通知 ─────────────────────────────────────────────────────────────────

  /**
   * Todo 完成后发送结果通知。
   *
   * 通知优先路由策略：
   *   1. 若 todo.sourceId 是一个有效的 Chat ID，且 Person 是其参与者
   *      → 在原始 Chat（任务发起处）回复，保持上下文连贯
   *   2. 否则回退到与 sourcePersonId 的 Direct Chat
   */
  private async notifyCompletion(person: DbPersonWithRelations, todo: DbTodo, result: string): Promise<void> {
    if (!todo.sourcePersonId) return  // 无委派者，无需通知

    try {
      const sourcePerson = await this.store.findPersonBasic(todo.sourcePersonId)
      const notifyContent = sourcePerson
        ? `@${sourcePerson.name}，任务「${todo.title}」已完成。\n${result}`
        : `任务「${todo.title}」已完成。\n${result}`

      // ── 尝试定位原始 Chat（任务由哪个 Chat 触发的）
      // 修复: session 隔离 — 必须用 todo.sessionId 而不是 ensureSession 取的"任意 active session"
      let targetChatId: string | null = null
      let sessionId: string | null = null

      if (todo.sourceId) {
        const sourceChat = await this.store.findChat(todo.sourceId).catch(() => null)
        if (sourceChat) {
          // 只在 Person 本身是该 Chat 参与者时才向该 Chat 发消息
          const isParticipant = sourceChat.participants.some(p => p.personId === person.id)
          if (isParticipant) {
            targetChatId = sourceChat.id
            sessionId = await this.resolveTodoTargetSession(sourceChat.id, todo, person)
          }
        }
      }

      // ── 回退：在与委派者的 Direct Chat 中通知
      if (!targetChatId) {
        const chat = await this.findOrCreateDirectChat(person.id, todo.sourcePersonId)
        targetChatId = chat.id
        sessionId = await this.resolveTodoTargetSession(chat.id, todo, person)
      }

      // targetChatId 经过上面两条路径后必然为 string（逻辑保证），TS 需要显式守卫
      if (!targetChatId) return

      await this.store.createChatMessage({
        chatId: targetChatId,
        sessionId,
        fromPersonId: person.id,
        toPersonId: todo.sourcePersonId,
        content: notifyContent,
        intent: 'RESULT_REPORT',
        mentionedIds: [],
        relayDepth: 0,
      })
      await this.store.touchChat(targetChatId)

      this.logger.log(`[Executor] notified sourcePersonId=${todo.sourcePersonId} chat=${targetChatId} todo="${todo.title}"`)
    } catch (err: any) {
      this.logger.warn(`[Executor] notifyCompletion failed: ${err?.message}`)
    }
  }

  /**
   * Todo 被 defer 后通知委派者，说明任务未能完成及原因。
   * 路由策略：
   *   1) 优先在当前任务 chat(todo.chatId) 直接回帖，保证业务用户在会话里可见
   *   2) 若无 task chat，再尝试 sourceId 对应的原始 chat
   *   3) 仍无法路由且存在 sourcePersonId 时，回退到 direct chat
   */
  private async notifyDeferred(person: DbPersonWithRelations, todo: DbTodo, reason: string): Promise<void> {
    try {
      const sourcePerson = todo.sourcePersonId
        ? await this.store.findPersonBasic(todo.sourcePersonId).catch(() => null)
        : null
      const notifyContent = sourcePerson
        ? `@${sourcePerson.name}，任务「${todo.title}」未能完成，已暂缓处理。\n原因：${reason}`
        : `任务「${todo.title}」未能完成，已暂缓处理。\n原因：${reason}`

      let targetChatId: string | null = null
      let sessionId: string | null = null

      // 1) 优先发到当前任务 chat，确保用户可见（尤其 sourcePersonId 为空的用户直派任务）
      if (todo.chatId) {
        const taskChat = await this.store.findChat(todo.chatId).catch(() => null)
        if (taskChat) {
          targetChatId = taskChat.id
          sessionId = await this.resolveTodoTargetSession(taskChat.id, todo, person)
        }
      }

      // 2) 回退：sourceId 对应的原始 chat
      if (!targetChatId && todo.sourceId) {
        const sourceChat = await this.store.findChat(todo.sourceId).catch(() => null)
        if (sourceChat) {
          const isParticipant = sourceChat.participants.some(p => p.personId === person.id)
          if (isParticipant) {
            targetChatId = sourceChat.id
            sessionId = await this.resolveTodoTargetSession(sourceChat.id, todo, person)
          }
        }
      }

      // 3) 最终回退：通知 sourcePerson 的 direct chat
      if (!targetChatId && todo.sourcePersonId) {
        const chat = await this.findOrCreateDirectChat(person.id, todo.sourcePersonId)
        targetChatId = chat.id
        sessionId = await this.resolveTodoTargetSession(chat.id, todo, person)
      }

      if (!targetChatId) return

      await this.store.createChatMessage({
        chatId: targetChatId,
        sessionId,
        fromPersonId: person.id,
        toPersonId: todo.sourcePersonId ?? null,
        content: notifyContent,
        intent: 'RESULT_REPORT',
        mentionedIds: sourcePerson ? [sourcePerson.id] : [],
        relayDepth: 0,
      })
      await this.store.touchChat(targetChatId)

      this.logger.log(`[Executor] notifyDeferred sourcePersonId=${todo.sourcePersonId} chat=${targetChatId} todo="${todo.title}"`)
    } catch (err: any) {
      this.logger.warn(`[Executor] notifyDeferred failed: ${err?.message}`)
    }
  }

  /**
   * 任务完成后立即尝试派发下一个待处理 Todo，避免等待 idle-loop 的 30s 轮询间隔。
   *
   * 安全保障：
   *   - 重新从 DB 加载 Person 以获取最新 activityStatus，确保不会双重派发
   *   - 使用 setImmediate 防止调用栈溢出（让当前 finally 先完全退出）
   *   - 任何异常静默忽略，不影响已完成任务的状态
   */
  private async tryDispatchNext(person: DbPersonWithRelations): Promise<void> {
    try {
      const pending = await this.store.findTodos(person.id, 'pending')
      if (pending.length === 0) return

      const now = new Date()
      const ready = pending.filter(t => !t.dueAt || new Date(t.dueAt) <= now)
      if (ready.length === 0) return

      // 重新加载 Person，确认 activityStatus 为 idle（避免与 idle-loop 竞争）
      const fresh = await this.store.findPerson(person.id)
      if (!fresh || fresh.activityStatus !== 'idle' || !fresh.cognition) return

      const next = ready.reduce((best, t) => t.priority > best.priority ? t : best, ready[0])

      this.logger.log(`[Executor] auto-dispatch next todo="${next.title}" person=${fresh.name}`)
      await this.personState.markBusy(fresh.id, next.title)
      await this.store.updateTodo(next.id, { status: 'in_progress', startedAt: new Date() })

      // setImmediate：在当前 finally 块退出后再启动，防止调用栈深度堆积
      setImmediate(() => {
        this.execute(fresh as DbPersonWithRelations, next).catch(err => {
          this.logger.warn(`[Executor] auto-dispatch execute failed: ${err?.message}`)
        })
      })
    } catch (err: any) {
      this.logger.warn(`[Executor] tryDispatchNext error: ${err?.message}`)
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  private async finishTodo(todoId: string, status: 'done' | 'deferred'): Promise<void> {
    await this.store.updateTodo(todoId, {
      status,
      completedAt: status === 'done' ? new Date() : null,
      // 完成时清掉系统重试标记, 避免残留在已完成任务上误导看板
      ...(status === 'done' ? { blockedReason: null, blockedDetail: null } : {}),
    })

    // 子任务非正常结束时也要释放父任务, 否则 PM 的 task 会永远卡在
    // waiting_for_subtasks. 父被 unblock 后回到 pending, 由 IdleLoop 拾起,
    // PM 再决定换人 / 自己干 / cancel.
    if (status === 'deferred') {
      const todo = await this.store.findTodoById(todoId).catch(() => null)
      if (todo?.parentTodoId) {
        await this.unblockParentIfReady(todo.parentTodoId, todoId).catch(err => {
          this.logger.warn(`[Executor] unblockParent on deferred failed: ${err?.message}`)
        })
      }
    }
  }

  /**
   * 加载任务相关的最近聊天消息作为上下文.
   *
   * T1-4 修复 (前情): 之前只读 PM <-> 受派人的 direct chat. 当 delegate 触发后 todo.chatId
   * 已经指向协作群, 兄弟受派人的进展全在群里 — 但只读 direct chat 看不到, 导致每个 AI
   * 各干各的, 多 Agent 协作变成"并行单 Agent".
   *
   * 现在的优先级:
   *   1. todo.chatId (delegate 产生的协作群 / 由 requirement 派生的 chat) — 协作信息源
   *   2. fallback: 找 personA <-> sourcePerson 的 direct chat (沿用旧路径, 例如人工指派场景)
   *
   * 受派人现在能在 prompt 里看到:
   *   - PM 的派单原文
   *   - 兄弟受派人发到群里的进展 / 提问 / 完成通报
   *   - 系统升级通知 (group promote, etc.)
   *
   * 取数上限 15 条, 用 fromPerson 真实名字标记发言人 (You / <name>) 而不是泛 Other.
   */
  /**
   * BUG-FIX (multi-agent): 给 PM/manager 类角色加载"已派出的子任务清单 + 状态"
   * 让 LLM 恢复执行时清楚知道自己之前 delegate 过什么 + 结果, 避免重复派单.
   *
   * 返回结构化条目, 由 cognition 渲染到 prompt:
   *   - title: 子任务标题
   *   - assigneeName: 受派人姓名
   *   - status: pending / in_progress / waiting_reply / waiting_for_subtasks / done / deferred / cancelled
   *   - completedAt: ISO 字符串 (done 时)
   *   - resultSnippet: 完成结果摘要 (前 200 字)
   *
   * 仅对有 findChildTodos 实现的 store 生效 (PR #94 加的方法).
   */
  private async loadDelegationHistory(todo: DbTodo): Promise<Array<{
    title: string; assigneeName: string; status: string; completedAt?: string; resultSnippet?: string
  }>> {
    try {
      const children = await this.store.findChildTodos(todo.id).catch(() => [] as DbTodo[])
      if (children.length === 0) return []
      const out: Array<{ title: string; assigneeName: string; status: string; completedAt?: string; resultSnippet?: string }> = []
      for (const c of children) {
        const assignee = await this.store.findPersonBasic(c.personId).catch(() => null)
        out.push({
          title: c.title,
          assigneeName: assignee?.name ?? c.personId.slice(0, 6),
          status: c.status,
          completedAt: c.completedAt ? new Date(c.completedAt).toISOString() : undefined,
          // 完成结果摘要: 由 notifyCompletion 写到协作群的 RESULT_REPORT 消息, 这里不再单独存; 后续可补
        })
      }
      return out
    } catch {
      return []
    }
  }

  private async loadRecentMessages(personId: string, todo: DbTodo): Promise<string[]> {
    // BUG-FIX (multi-agent): PM 类型角色 delegate 后, 父 todo.chatId 仍指向原 chat
    // (用户跟 PM 的直聊), 不指向协作群; 因此 PM 恢复执行 (waiting_for_subtasks → pending)
    // 时只读得到原 chat 的消息, 看不见自己已经派过任务 + 受派人的完成报告 → 反复重派.
    //
    // 修复: 同时拉两个来源:
    //   1. 原 todo.chatId (用户向 PM 派单的来源, 仍是主要上下文)
    //   2. 通过 findCoordinationGroupChat(todo.id) 反查协作群 (PM 在群里发的派单/Amy 的报告全在这里)
    // 然后按时间 merge 排序去重, 取最近 N 条.

    const chatIds = new Set<string>()
    if (todo.chatId) chatIds.add(todo.chatId)
    // 协作群: 父 todo.id 是 parentTodoId 的来源
    try {
      const coord = await this.store.findCoordinationGroupChat(todo.id).catch(() => null)
      if (coord) chatIds.add(coord.id)
    } catch { /* 无协作群是常态 */ }
    // 没有 todo.chatId 时, 退到 PM<->自己直聊
    if (chatIds.size === 0 && todo.sourcePersonId) {
      const direct = await this.store.findDirectChat(personId, todo.sourcePersonId).catch(() => null)
      if (direct) chatIds.add(direct.id)
    }
    if (chatIds.size === 0) return []

    try {
      // 拉所有 chat 的最近 20 条, merge 后取最近 20
      const allMsgs: Array<{ chatId: string; m: any }> = []
      for (const cid of chatIds) {
        const msgs = await this.store.findChatMessages(cid, {
          sessionId: cid === todo.chatId ? (todo.sessionId ?? undefined) : undefined,
          limit: 20,
        })
        for (const m of msgs) allMsgs.push({ chatId: cid, m })
      }
      allMsgs.sort((a, b) => new Date(a.m.createdAt).getTime() - new Date(b.m.createdAt).getTime())
      const top = allMsgs.slice(-20)  // 最近 20 条

      // 预取人名映射 (避免 N+1)
      const involvedIds = Array.from(new Set(top.map(x => x.m.fromPersonId).filter(id => id !== personId)))
      const nameMap = new Map<string, string>()
      for (const id of involvedIds) {
        const p = await this.store.findPersonBasic(id).catch(() => null)
        nameMap.set(id, p?.name ?? id.slice(0, 6))
      }
      // chat 标签: 若来源含协作群, 给消息打 [group] / [direct] 前缀让 LLM 区分
      const sourceLabel: Record<string, string> = {}
      if (chatIds.size > 1) {
        for (const cid of chatIds) {
          try {
            const c = await this.store.findChat(cid).catch(() => null)
            sourceLabel[cid] = c?.type === 'group' ? '[group]' : '[direct]'
          } catch { sourceLabel[cid] = '' }
        }
      }
      return top.map(({ chatId, m }) => {
        const tag = m.fromPersonId === personId ? 'You' : (nameMap.get(m.fromPersonId) ?? '?')
        const intentTag = m.intent && m.intent !== 'CHAT' ? `[${m.intent}] ` : ''
        const srcTag = sourceLabel[chatId] ? `${sourceLabel[chatId]} ` : ''
        return `${srcTag}[${tag}]: ${intentTag}${m.content}`
      })
    } catch {
      return []
    }
  }

  /**
   * 若 todo 是从 waiting_reply 状态恢复的，找出触发恢复的回复消息。
   * 找到后立即清除 waitingChatId（防止同一条回复被反复注入到后续执行中）。
   */
  private async loadResumedReply(
    personId: string,
    todo: DbTodo,
  ): Promise<TaskExecutionContext['resumedWithReply']> {
    if (!todo.waitingChatId || !todo.startedAt) return undefined

    try {
      const suspendedAt = new Date(todo.startedAt)
      const waitingFor = (todo as any).waitingForPersonId as string | null | undefined
      const msgs = await this.store.findChatMessages(todo.waitingChatId, { limit: 20 })
      // waitingForPersonId 有值时只认被问人的消息 (群聊中其它成员的消息不是"回复")
      let reply = msgs.find(
        m => (waitingFor ? m.fromPersonId === waitingFor : m.fromPersonId !== personId)
          && new Date(m.createdAt) > suspendedAt,
      )
      // 兜底: 被问人在别的会话 (如与提问人的直聊) 回复也算 — 群里问、私聊答不再丢
      if (!reply && waitingFor) {
        const direct = await this.store.findDirectChat(personId, waitingFor).catch(() => null)
        if (direct && direct.id !== todo.waitingChatId) {
          const directMsgs = await this.store.findChatMessages(direct.id, { limit: 20 }).catch(() => [])
          reply = directMsgs.find(m => m.fromPersonId === waitingFor && new Date(m.createdAt) > suspendedAt)
        }
      }
      if (!reply) return undefined

      // 清除等待标记，防止同一条回复在下次执行时被重复注入
      await this.store.updateTodo(todo.id, { waitingChatId: null, waitingForPersonId: null }).catch(() => {})

      const sender = await this.store.findPersonBasic(reply.fromPersonId)
      return {
        fromPersonName: sender?.name ?? reply.fromPersonId,
        content: reply.content,
      }
    } catch {
      return undefined
    }
  }

  /**
   * 检查两人是否可以相互通信（内联实现，无需依赖 ChatService）。
   *
   * 规则：
   *  - 其中一方是 HUMAN → 始终可以
   *  - 任意一方没有公司归属 → 可以（自由职业者不受限）
   *  - 双方均有公司归属，且共享至少一个公司 → 可以
   *  - 双方有公司但没有交集 → 不可以
   */
  private async canCommunicate(personAId: string, personBId: string): Promise<boolean> {
    const [personA, personB] = await Promise.all([
      this.store.findPerson(personAId),
      this.store.findPerson(personBId),
    ])
    if (!personA || !personB) return false
    if (personA.cognitiveType === 'HUMAN' || personB.cognitiveType === 'HUMAN') return true

    const [companiesA, companiesB] = await Promise.all([
      this.store.findPersonCompanies(personAId),
      this.store.findPersonCompanies(personBId),
    ])
    if (companiesA.length === 0 || companiesB.length === 0) return true

    const setA = new Set(companiesA.map(m => m.companyId))
    return companiesB.some(m => setA.has(m.companyId))
  }

  /**
   * 找到或创建两人之间的 Direct Chat（内联实现，无需依赖 ChatService）。
   */
  /**
   * 决定本次委派的协作通道 — R3 简化: 委派一律进协作群。
   *
   * 此前"首次委派走 1v1 直聊、第二次委派升级建群 + 子任务迁移"的逻辑复杂且
   * 让协作过程对用户不可见 (钻进私聊)。现在统一为:
   *   1. 任务源头本来就是群聊 (用户建的需求群) → 直接用它, 受派人不在群则拉入
   *   2. 已有本任务的 `_coord:` 协作群 → 用它, 拉入新受派人 + 未入群的人类主管
   *   3. 都没有 → 首次委派即创建协作群 (委派方 + 受派人 + 源会话里的人类主管)
   *
   * 返回的 isGroup 恒为 true (保留字段以兼容调用方措辞逻辑)。
   */
  private async acquireDelegationChat(
    parentTodo: DbTodo,
    delegator: DbPersonWithRelations,
    newAssignee: { id: string; name: string },
  ): Promise<{ chat: any; sessionId: string | null; isGroup: boolean }> {
    // 1. 任务源头就是群聊 → 直接用 (委派/过程/汇报全部发生在用户眼前的群里)
    if (parentTodo.chatId) {
      const originChat = await this.store.findChat(parentTodo.chatId).catch(() => null)
      if (originChat && originChat.type === 'group'
          && originChat.participants.some((p: any) => p.personId === delegator.id)) {
        if (!originChat.participants.some((p: any) => p.personId === newAssignee.id)) {
          await this.store.addChatParticipant(originChat.id, newAssignee.id, 'member').catch((err: any) => {
            this.logger.warn(`[Executor] add assignee to origin group failed chat=${originChat.id}: ${err?.message}`)
          })
        }
        const sessionId = await this.ensureSession(originChat.id, delegator.id)
        this.logger.log(`[Executor] delegation uses origin group chat=${originChat.id} (task-born-in-group)`)
        return { chat: originChat, sessionId, isGroup: true }
      }
    }

    const humanStakeholders = await this.collectOriginHumanStakeholders(parentTodo, delegator.id, newAssignee.id)

    // 2. 已有协作群 → 拉入新受派人 + 人类主管
    let group = await this.store.findCoordinationGroupChat(parentTodo.id)
    if (group) {
      for (const pid of [newAssignee.id, ...humanStakeholders]) {
        if (group.participants.some(p => p.personId === pid)) continue
        await this.store.addChatParticipant(group.id, pid, 'member').catch(err => {
          this.logger.warn(`[Executor] addChatParticipant failed group=${group!.id} person=${pid}: ${err?.message}`)
        })
      }
    } else {
      // 3. 首次委派即建群: 委派方 + 受派人 + 人类主管
      // name 编码: '_coord:<parentTodoId>|<父任务标题截断>'.
      // findCoordinationGroupChat 走前缀匹配; 前端展示时拆出 title 显示 "协作: <title>".
      const safeTitle = (parentTodo.title ?? '协作任务').replace(/[\r\n|]/g, ' ').slice(0, 60)
      group = await this.store.createChat({
        type: 'group',
        name: `_coord:${parentTodo.id}|${safeTitle}`,
        participantIds: Array.from(new Set([delegator.id, newAssignee.id, ...humanStakeholders])),
        createdByPersonId: delegator.id,
        ...(parentTodo.projectId ? { projectId: parentTodo.projectId } : {}),
      })
      await this.store.touchChat(group.id)
      this.logger.log(`[Executor] coordinationGroup created parent=${parentTodo.id} chat=${group.id}`)
    }

    const sessionId = await this.ensureSession(group.id, delegator.id)
    return { chat: group, sessionId, isGroup: true }
  }

  /**
   * 收集父任务源会话里、除委派方与新受派人以外的人类主管 personId。
   *
   * 用于判定"是否有人类在旁观本任务": 若用户在一个 (通常是 1v1) 会话里给 PM 下了需求,
   * PM 委派时应把用户一起拉进协作群, 让整个协作对用户可见, 而不是私下 PM↔dev 私聊。
   */
  private async collectOriginHumanStakeholders(
    parentTodo: DbTodo,
    delegatorId: string,
    assigneeId: string,
  ): Promise<string[]> {
    if (!parentTodo.chatId) return []
    try {
      const chat = await this.store.findChat(parentTodo.chatId)
      if (!chat) return []
      const ids: string[] = []
      for (const p of chat.participants) {
        if (p.personId === delegatorId || p.personId === assigneeId) continue
        if (p.person?.cognitiveType === 'HUMAN') ids.push(p.personId)
      }
      return ids
    } catch (err: any) {
      this.logger.warn(`[Executor] collectOriginHumanStakeholders failed parent=${parentTodo.id}: ${err?.message}`)
      return []
    }
  }

  /**
   * 为任务期沟通 (send_message / ask_colleague) 选择正确的会话通道。
   *
   * 修复"群聊退化成两两私聊"：此前两个 action 无条件走 direct chat，任务一开始
   * 执行，所有沟通就离开群聊。现在优先级：
   *   1. 本任务(或父任务)的协作群 `_coord:<todoId>` — 目标不在群则拉入
   *   2. todo.chatId 本身 (双方都是参与者时；群聊缺目标则拉入)
   *   3. 兜底：两人 Direct Chat (无任务群上下文的场景，如 standalone 任务)
   *
   * 调用方须先通过 canCommunicate 校验(同公司)，这里不重复校验。
   */
  private async resolveTaskChat(
    person: DbPersonWithRelations,
    todo: DbTodo,
    target: { id: string; name: string },
  ): Promise<{ chatId: string; sessionId: string | null; isGroup: boolean }> {
    // 1. 协作群: 本 todo 自己开的群 (我是委派方) 或父 todo 的群 (我是受派人)
    for (const key of [todo.id, todo.parentTodoId]) {
      if (!key) continue
      const group = await this.store.findCoordinationGroupChat(key).catch(() => null)
      if (!group) continue
      const hasTarget = group.participants.some((p: any) => p.personId === target.id)
      if (!hasTarget) {
        await this.store.addChatParticipant(group.id, target.id, 'member').catch((err: any) => {
          this.logger.warn(`[Executor] resolveTaskChat addParticipant failed group=${group.id}: ${err?.message}`)
        })
      }
      const sessionId = await this.ensureSession(group.id, person.id)
      return { chatId: group.id, sessionId, isGroup: true }
    }

    // 2. todo.chatId (受派人任务的 chatId 就是协作群/委派直聊; 顶层任务是用户派单的 chat)
    if (todo.chatId) {
      const chat = await this.store.findChat(todo.chatId).catch(() => null)
      if (chat) {
        const hasPerson = chat.participants.some((p: any) => p.personId === person.id)
        const hasTarget = chat.participants.some((p: any) => p.personId === target.id)
        if (hasPerson && hasTarget) {
          const sessionId = await this.resolveTodoTargetSession(chat.id, todo, person)
          return { chatId: chat.id, sessionId, isGroup: chat.type === 'group' }
        }
        // 群聊且目标是可通信同事但还不在群 → 拉进来 (让协作对旁观者可见)
        if (hasPerson && chat.type === 'group') {
          await this.store.addChatParticipant(chat.id, target.id, 'member').catch((err: any) => {
            this.logger.warn(`[Executor] resolveTaskChat addParticipant failed chat=${chat.id}: ${err?.message}`)
          })
          const sessionId = await this.resolveTodoTargetSession(chat.id, todo, person)
          return { chatId: chat.id, sessionId, isGroup: true }
        }
      }
    }

    // 3. 兜底: Direct Chat
    const direct = await this.findOrCreateDirectChat(person.id, target.id)
    const sessionId = await this.ensureSession(direct.id, person.id)
    return { chatId: direct.id, sessionId, isGroup: false }
  }

  private async findOrCreateDirectChat(personAId: string, personBId: string) {
    let chat = await this.store.findDirectChat(personAId, personBId)
    if (!chat) {
      const created = await this.store.createChat({
        type: 'direct',
        participantIds: [personAId, personBId],
        initialSessionTopic: 'default',
        createdByPersonId: personAId,
      })
      return created
    }
    // findDirectChat 返回 DbChat（不含 participants），用 findChat 获取完整对象
    const full = await this.store.findChat(chat.id)
    return full ?? chat as any
  }

  /**
   * 确保 Chat 内存在一个 active session，返回 sessionId。
   */
  private async ensureSession(chatId: string, createdByPersonId: string): Promise<string | null> {
    const sessions = await this.store.findChatSessions(chatId)
    if (sessions.length > 0) {
      const active = sessions.find(s => s.status === 'active') ?? sessions[sessions.length - 1]
      return active.id
    }
    const s = await this.store.createChatSession({ chatId, topic: 'default', createdByPersonId })
    return s.id
  }

  /**
   * 为 todo 完成 / 暂缓回报选定正确的 session.
   *
   * Session 是话题边界. 用户在 Session A 闲聊, 在 Session B 派任务,
   * 任务完成时必须回到 Session B 通知, 不能跑去 A. 修复要点:
   *   1. 若 todo.sessionId 有值且该 session 仍属于 targetChatId → 直接用 todo.sessionId
   *      (不管该 session 是 active 还是已 closed; closed 也能写记录, 业务上视为
   *      "这条任务回报属于那条已结束的话题")
   *   2. 否则回退到 ensureSession (取最近 active, 或新建一个)
   *
   * 之前 bug: 完成回报直接调 ensureSession, 它只挑 active session, 与 todo
   * 是哪个 session 派的无关 → 跨 session 串话.
   */
  private async resolveTodoTargetSession(
    targetChatId: string,
    todo: DbTodo,
    person: DbPersonWithRelations,
  ): Promise<string | null> {
    if (todo.sessionId) {
      // todo.chatId 与 targetChatId 一致时, sessionId 必属于该 chat
      if (todo.chatId === targetChatId) return todo.sessionId
      // 否则保险起见再核对 sessionId 是否归属 targetChatId
      const sessions = await this.store.findChatSessions(targetChatId).catch(() => [])
      if (sessions.some(s => s.id === todo.sessionId)) return todo.sessionId
    }
    return this.ensureSession(targetChatId, person.id)
  }

  /**
   * 加载 Person 的 workspace 上下文。
   *
   * 由 todo 上的 codeRepoId / requirementId / projectId 解析当前任务工作目录。
   *
   * M5.3 Phase 4: 主键已切到 codeRepoId, 解析优先级:
   *   1. todo.codeRepoId 直接给出 → 用该仓
   *   2. todo.requirementId → 反查 Requirement → 用其 codeRepoId (或其 project 的主仓)
   *   3. todo.projectId (老路径) → 项目的 ProjectRepo 里挑第一个 kind='project' 仓
   *   4. 都没有 → 取 Person 第一家公司, 试着按任务文本匹配项目 (M0.6)
   *
   * 一旦定位到 codeRepo, 工作目录走 share/repos/{repoName}/ + worker/{personId}/{repoName}/.
   * 兼容老路径: codeRepo 解析不到时仍走旧的 share/{projectName}/.
   */
  private async loadWorkspaceContext(person: DbPersonWithRelations, todo: DbTodo): Promise<WorkspaceContext | undefined> {
    try {
      let companyId: string | null = null
      let project: { id: string; name: string; description?: string | null; companyId?: string } | null = null
      let codeRepo: import('../storage/types').DbCodeRepo | null = null
      let requirement: import('../storage/types').DbRequirement | null = null

      // 1. 优先 todo.codeRepoId
      if ((todo as any).codeRepoId) {
        codeRepo = await this.store.findCodeRepo((todo as any).codeRepoId).catch(() => null)
        if (codeRepo) companyId = codeRepo.companyId
      }

      // 2. todo.requirementId
      if ((todo as any).requirementId) {
        requirement = await this.store.findRequirement((todo as any).requirementId).catch(() => null)
        if (requirement) {
          companyId ??= requirement.companyId
          // 需求自带 codeRepoId 优先于 project's main repo
          if (!codeRepo && requirement.codeRepoId) {
            codeRepo = await this.store.findCodeRepo(requirement.codeRepoId).catch(() => null)
          }
          if (!project && requirement.projectId) {
            project = await this.store.findProject(requirement.projectId).catch(() => null)
          }
        }
      }

      // 3. todo.projectId (老路径, 也用来给 codeRepo 兜底)
      if (todo.projectId && !project) {
        project = await this.store.findProject(todo.projectId).catch(() => null)
        if (project?.companyId) companyId ??= project.companyId
      }

      // 4. 还没 codeRepo 但有 project → 找项目的 main repo
      if (!codeRepo && project) {
        const links = await this.store.findProjectRepos(project.id).catch(() => [])
        for (const l of links) {
          const r = await this.store.findCodeRepo(l.codeRepoId).catch(() => null)
          if (r && r.kind === 'project') { codeRepo = r; break }
        }
      }

      // 5. 校验 person 是该公司成员
      if (companyId) {
        const membership = await this.store.findPersonCompanies(person.id).catch(() => [])
        const isMember = membership.some(m => m.companyId === companyId)
        if (!isMember) {
          this.logger.warn(`[Executor] person ${person.id} is not a member of company ${companyId}`)
          return undefined
        }
      }

      // 6. 仍无 companyId → 取 Person 第一家公司 (闲聊 / 提醒任务)
      if (!companyId) {
        const memberships = await this.store.findPersonCompanies(person.id)
        if (memberships.length === 0) return undefined
        companyId = memberships[0].companyId

        // M0.6: 按任务文本匹配项目
        if (!project) {
          project = await this.tryAutoBindProjectByTaskText(companyId, todo.title, todo.description ?? null)
          if (project) {
            this.logger.log(`[Executor] auto-bound project by task text: ${project.name} (${project.id})`)
            // 自动匹配到项目后再补 codeRepo
            const links = await this.store.findProjectRepos(project.id).catch(() => [])
            for (const l of links) {
              const r = await this.store.findCodeRepo(l.codeRepoId).catch(() => null)
              if (r && r.kind === 'project') { codeRepo = r; break }
            }
          }
        }
      }

      const company = await this.store.findCompany(companyId)
      if (!company) return undefined

      const workspaceRoot = company.sharedWorkspacePath ?? `/workspace/companies/${company.id}`
      // T1-8: 任务级开发分支优先于 person 默认分支
      //   - todo.branch 是 PM/delegate 链上由 handleDelegate 写入的 task/<slug>-<id>
      //   - 没 todo.branch 则退到老的 person 个人分支 feature/<name> (适合 standalone 任务)
      const branch = (todo as any).branch ?? `feature/${this.toSlug(person.name)}`
      const companyServiceUrl = (process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083').replace(/\/+$/, '')
      const workersBasePath = `${workspaceRoot.replace(/\/$/, '')}/worker/${person.id}`

      const ctx: WorkspaceContext = {
        companyId: company.id,
        companyName: company.name,
        workersBasePath,
        sharedWorkspacePath: workspaceRoot,
        branch,
        companyServiceUrl,
      }

      // M5.3 Phase 6: 项目上下文只供 prompt 描述 (业务归属), 不再决定文件路径.
      // 文件路径全部由 codeRepoWorkspacePath / codeRepoBareRepoPath 提供.
      if (project) {
        ctx.projectId = project.id
        ctx.projectName = project.name
        ctx.projectDescription = project.description ?? undefined
      }

      // M5.3 Phase 4: 代码仓上下文 (主键, 写文件 / PR 都走这里)
      if (codeRepo) {
        ctx.codeRepoId = codeRepo.id
        ctx.codeRepoName = codeRepo.name
        ctx.codeRepoDescription = codeRepo.description ?? undefined
        ctx.codeRepoKind = codeRepo.kind
        ctx.codeRepoWorkspacePath = `${workersBasePath}/${codeRepo.name}`
        ctx.codeRepoBareRepoPath = codeRepo.bareRepoPath
      }

      // 需求上下文 (业务说明, 不影响路径)
      if (requirement) {
        ctx.requirementId = requirement.id
        ctx.requirementTitle = requirement.title
        ctx.requirementDescription = requirement.description ?? undefined
        ctx.requirementStatus = requirement.status
      }

      return ctx
    } catch (err: any) {
      this.logger.warn(`[Executor] loadWorkspaceContext failed: ${err?.message}`)
      return undefined
    }
  }

  /**
   * M0.1: 与 company.service.ts 中 sanitizeName 保持一致的项目名规范化。
   * 这样 worker-engine 派生的工作目录路径与 company-service 创建的目录路径一致。
   */
  private sanitizeProjectName(name: string): string {
    return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, '_').replace(/\.+$/, '') || 'unnamed'
  }

  /** M0.6: 从任务标题/描述中自动匹配项目名（优先最长名称，避免“计算器”/“高级计算器”歧义）。 */
  private async tryAutoBindProjectByTaskText(
    companyId: string,
    title: string,
    description: string | null,
  ): Promise<{ id: string; name: string; description?: string | null } | null> {
    try {
      const base = (process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083').replace(/\/+$/, '')
      const resp = await fetch(`${base}/companies/${companyId}/projects`)
      if (!resp.ok) return null
      const projects = await resp.json() as Array<{ id: string; name: string; description?: string | null }>
      if (!Array.isArray(projects) || projects.length === 0) return null

      const haystack = `${title}\n${description ?? ''}`.toLowerCase()
      const matched = projects
        .filter(p => !!p?.name && haystack.includes(String(p.name).toLowerCase()))
        .sort((a, b) => (b.name?.length ?? 0) - (a.name?.length ?? 0))
      return matched[0] ?? null
    } catch {
      return null
    }
  }

  /**
   * M0.3: 调用 company-service 的 POST /companies/:id/workspace/clone 确保 Person 副本就绪。
   *
   * - 接口幂等:已 clone 直接返回路径
   * - 失败 → defer 当前 todo,通知委派方,返回 false 让调用者直接 return
   * - 成功 → 返回 true,继续主执行循环
   *
   * 走 HTTP 而非直接读 store,是为了让 git 操作集中在 company-service 进程,
   * 避免 worker-engine 进程也需要 git 二进制 + 文件系统写权限。
   */
  private async ensureProjectClone(
    workspace: WorkspaceContext,
    person: DbPersonWithRelations,
    todo: DbTodo,
  ): Promise<boolean> {
    // M5.3 Phase 6: 只克隆 codeRepo. 任务无 codeRepo 不需要 clone (闲聊 / standalone).
    if (!workspace.codeRepoId) return true
    const url = `${workspace.companyServiceUrl}/companies/${workspace.companyId}/workspace/clone`
    const body = { codeRepoId: workspace.codeRepoId, personId: person.id }
    const label = `codeRepo=${workspace.codeRepoName}`
    const targetPath = workspace.codeRepoWorkspacePath
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        const reason = `clone API returned ${res.status}: ${errText.slice(0, 300)}`
        this.logger.warn(`[Executor] ensureProjectClone FAILED person=${person.name} ${label}: ${reason}`)
        await this.deferTodoWithReason(person, todo, `Failed to prepare workspace: ${reason}`)
        return false
      }
      this.logger.log(`[Executor] ensureProjectClone OK person=${person.name} ${label} → ${targetPath}`)
      return true
    } catch (err: any) {
      const reason = `clone API unreachable: ${err?.message ?? err}`
      this.logger.warn(`[Executor] ensureProjectClone FAILED person=${person.name} ${label}: ${reason}`)
      await this.deferTodoWithReason(person, todo, `Failed to prepare workspace: ${reason}`)
      return false
    }
  }

  /**
   * M0.3 → 中断恢复: 前置准备失败 (如 clone API 不可达, 常为 company-service
   * 短暂不可用) 属于系统性中断, 走 requeueOrDefer 带退避自动重试;
   * 连续失败超限时 requeueOrDefer 内部会 defer + 通知委派方,
   * 任务不会静默地从队列里消失。
   */
  private async deferTodoWithReason(
    person: DbPersonWithRelations,
    todo: DbTodo,
    reason: string,
  ): Promise<void> {
    await this.requeueOrDefer(person, todo, reason).catch(() => {})
    await this.personState.markIdle(person.id).catch(() => {})
  }

  /**
   * 清理 LLM result 字符串，确保只有可读文本进入聊天通知。
   * 去除：<execution> 块、JSON 对象/数组、多余空行。
   */
  private sanitizeResult(result: string): string {
    let s = result
    // Remove <execution> blocks
    s = s.replace(/<execution>[\s\S]*?<\/execution>/gi, '')
    // Remove bare JSON objects that look like action objects
    s = s.replace(/\{[\s\S]{0,2000}\}/g, m => {
      try { const o = JSON.parse(m); if (o && typeof o.action === 'string') return '' } catch { /* not JSON */ }
      return m
    })
    // Remove lines that start with { or [ (likely JSON fragments)
    s = s.split('\n').filter(l => !l.trimStart().startsWith('{') && !l.trimStart().startsWith('[')).join('\n')
    // Collapse excessive whitespace
    s = s.replace(/\n{3,}/g, '\n\n').trim()
    return s.slice(0, 600) || 'Task completed.'
  }

  /**
   * LLM 没有输出 execution block 时，从 rawResponse 中提取可读的文字部分。
   * 丢弃所有 JSON、代码块、execution 标记。
   */
  private extractReadableText(raw: string): string {
    let s = raw
    s = s.replace(/<execution>[\s\S]*?<\/execution>/gi, '')
    s = s.replace(/```[\s\S]*?```/g, '')
    s = s.split('\n').filter(l => {
      const t = l.trimStart()
      return !t.startsWith('{') && !t.startsWith('[') && !t.startsWith('<execution')
    }).join('\n')
    s = s.replace(/\n{3,}/g, '\n\n').trim()
    return s.slice(0, 400)
  }

  /** 将人名转为 URL/分支友好的 slug（支持中英文） */
  private toSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[\u4e00-\u9fa5]+/g, s => {
        // 中文字符用 pinyin 首字母近似处理（简单截取）
        // 实际项目可引入 pinyin 库；此处直接用 hex 编码前缀代替
        return `cjk-${s.codePointAt(0)?.toString(16) ?? 'x'}`
      })
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/--+/g, '-')
      .replace(/^-+|-+$/g, '')
      || 'dev'
  }

  /** 从 LLM 输出中解析 <execution>...</execution> block */
  parseExecution(raw: string): WorkerAction | null {
    const match = raw.match(/<execution>([\s\S]*?)<\/execution>/i)
    if (!match) return null

    try {
      const parsed = JSON.parse(match[1].trim()) as WorkerAction
      if (!parsed.action) return null
      return parsed
    } catch {
      return null
    }
  }
}
