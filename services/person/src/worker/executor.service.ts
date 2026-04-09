/**
 * ExecutorService — 单次 Todo 执行引擎
 *
 * 职责：
 *   1. 为指定 Person + Todo 构建执行上下文
 *   2. 驱动 LLM 思考（任务执行模式）
 *   3. 解析 <execution> block，派发动作处理
 *   4. 管理多步执行循环（最多 MAX_STEPS 步）
 *   5. 执行完成后通知委派方，恢复 Person 状态
 *
 * 执行身份严格绑定：所有操作通过 personId 限定，
 * 不会读取或操作其他 Person 的数据。
 */

import { Inject, Injectable, Logger } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { CognitionService, TaskExecutionContext } from '../cognition/cognition.service'
import { ToolService } from '../tool/tool.service'
import { ChatService } from '../chat/chat.service'
import { PersonStateService } from './person-state.service'
import type { DbPersonWithRelations, DbTodo } from '../storage/types'

const MAX_STEPS = 5
const EXECUTION_TIMEOUT_MS = 5 * 60 * 1000  // 5 minutes

/** ask_colleague 真正暂停时的返回标志 */
const ASK_SUSPENDED = '__ASK_SUSPENDED__'

/** ask_colleague 单个 todo 最多向同一对象问询的次数（超出则强制放弃） */
const MAX_ASK_SAME_PERSON = 2

export interface WorkerAction {
  action: 'complete' | 'send_message' | 'ask_colleague' | 'use_tool' | 'create_subtodo' | 'defer'
  // complete
  result?: string
  // send_message / ask_colleague
  targetPersonName?: string
  content?: string
  // use_tool
  toolId?: string
  input?: Record<string, unknown>
  // create_subtodo
  title?: string
  description?: string
  priority?: number
  // defer
  reason?: string
}

@Injectable()
export class ExecutorService {
  private readonly logger = new Logger(ExecutorService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly cognition: CognitionService,
    private readonly toolService: ToolService,
    private readonly chatService: ChatService,
    private readonly personState: PersonStateService,
  ) {}

  /**
   * 执行一个 Todo，严格在 person 身份范围内运行。
   * 调用方应已将 person.activityStatus 设为 'busy'。
   */
  async execute(person: DbPersonWithRelations, todo: DbTodo): Promise<void> {
    this.logger.log(`[Executor] START person=${person.name} todo="${todo.title}" id=${todo.id}`)

    const executionHistory: TaskExecutionContext['executionHistory'] = []
    let completed = false

    // ── 加载工具描述（基于 person.id 的授权工具）
    const toolDescriptions = await this.toolService
      .getToolDescriptionsForPerson(person.id)
      .catch(() => [] as string[])

    // ── 加载源消息上下文
    const recentMessages = await this.loadRecentMessages(person.id, todo)

    // ── 加载委派者姓名
    const sourcePersonName = todo.sourcePersonId
      ? (await this.store.findPersonBasic(todo.sourcePersonId))?.name
      : undefined

    // ── 若 todo 从 waiting_reply 恢复，找出触发恢复的那条新回复
    const resumedWithReply = await this.loadResumedReply(person.id, todo)

    // ── 超时保障
    const timeoutHandle = setTimeout(async () => {
      if (!completed) {
        this.logger.warn(`[Executor] TIMEOUT person=${person.name} todo="${todo.title}"`)
        await this.finishTodo(todo.id, 'deferred')
        await this.personState.markIdle(person.id)
      }
    }, EXECUTION_TIMEOUT_MS)

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        // 仅第一步注入 resumedWithReply（后续步骤不重复注入，避免干扰）
        const ctx: TaskExecutionContext = {
          sourcePersonName,
          recentMessages,
          executionHistory,
          resumedWithReply: step === 1 ? resumedWithReply : undefined,
        }

        // ── LLM 思考
        let rawResponse: string
        try {
          rawResponse = await this.cognition.thinkForTask(person.id, todo, ctx, toolDescriptions)
        } catch (err: any) {
          this.logger.warn(`[Executor] LLM error person=${person.name} step=${step}: ${err?.message}`)
          await this.finishTodo(todo.id, 'deferred')
          return
        }

        // ── 解析 execution block
        const action = this.parseExecution(rawResponse)
        if (!action) {
          this.logger.warn(`[Executor] No execution block in step ${step}, treating as complete`)
          await this.handleComplete(person, todo, rawResponse.slice(0, 500))
          completed = true
          return
        }

        this.logger.log(`[Executor] step=${step} action=${action.action} person=${person.name}`)

        // ── 派发动作
        const stepResult = await this.dispatch(person, todo, action, step)
        executionHistory!.push({ step, thought: rawResponse.split('<execution>')[0].trim().slice(0, 300), action: action.action, result: stepResult })

        // 终止动作：退出循环
        if (['complete', 'defer', 'create_subtodo'].includes(action.action)) {
          completed = true
          return
        }
        // ask_colleague：仅当真正暂起（返回 ASK_SUSPENDED）时才终止；被阻断则继续下一步
        if (action.action === 'ask_colleague' && stepResult === ASK_SUSPENDED) {
          completed = true
          return
        }

        // send_message / use_tool / ask_colleague(blocked)：继续下一步
      }

      // 超出步数 → defer
      this.logger.warn(`[Executor] MAX_STEPS reached for todo="${todo.title}"`)
      await this.finishTodo(todo.id, 'deferred')
      completed = true

    } finally {
      clearTimeout(timeoutHandle)
      if (!completed) {
        await this.finishTodo(todo.id, 'deferred').catch(() => {})
      }
      await this.personState.markIdle(person.id).catch(() => {})
      this.logger.log(`[Executor] DONE person=${person.name} todo="${todo.title}"`)
    }
  }

  // ── Action Handlers ──────────────────────────────────────────────────────

  private async dispatch(
    person: DbPersonWithRelations,
    todo: DbTodo,
    action: WorkerAction,
    step: number,
  ): Promise<string | undefined> {
    switch (action.action) {
      case 'complete':
        await this.handleComplete(person, todo, action.result ?? '(no result provided)')
        return action.result

      case 'send_message':
        return this.handleSendMessage(person, todo, action)

      case 'ask_colleague':
        return this.handleAskColleague(person, todo, action)

      case 'use_tool':
        return this.handleUseTool(person, todo, action)

      case 'create_subtodo':
        await this.handleCreateSubtodo(person, todo, action)
        return `Created subtodo: ${action.title}`

      case 'defer':
        await this.finishTodo(todo.id, 'deferred')
        this.logger.log(`[Executor] deferred person=${person.name} reason="${action.reason}"`)
        return action.reason

      default:
        return undefined
    }
  }

  /** complete: Todo → done，通知委派者 */
  private async handleComplete(person: DbPersonWithRelations, todo: DbTodo, result: string): Promise<void> {
    await this.finishTodo(todo.id, 'done')
    await this.notifyCompletion(person, todo, result)
  }

  /** send_message: 向目标 Person 发送消息（RESULT_REPORT intent，不触发自动回复） */
  private async handleSendMessage(person: DbPersonWithRelations, todo: DbTodo, action: WorkerAction): Promise<string | undefined> {
    if (!action.targetPersonName || !action.content) {
      this.logger.warn(`[Executor] send_message missing targetPersonName or content`)
      return undefined
    }

    // 查找目标 Person
    const persons = await this.store.findPersons()
    const target = persons.find(p => p.name === action.targetPersonName)
      ?? persons.find(p => p.name.includes(action.targetPersonName!) || action.targetPersonName!.includes(p.name))

    if (!target) {
      this.logger.warn(`[Executor] send_message: target "${action.targetPersonName}" not found`)
      return `Person "${action.targetPersonName}" not found`
    }

    // 找到或创建两人的 Direct Chat（严格绑定：from=person.id）
    let chat = await this.store.findDirectChat(person.id, target.id)
    if (!chat) {
      const created = await this.store.createChat({
        type: 'direct',
        participantIds: [person.id, target.id],
        initialSessionTopic: 'default',
        createdByPersonId: person.id,
      })
      chat = created
    }

    // 确保有 active session
    const sessions = await this.store.findChatSessions(chat.id)
    let sessionId: string | null = null
    if (sessions.length > 0) {
      const active = sessions.find(s => s.status === 'active') ?? sessions[sessions.length - 1]
      sessionId = active.id
    } else {
      const s = await this.store.createChatSession({ chatId: chat.id, topic: 'default', createdByPersonId: person.id })
      sessionId = s.id
    }

    await this.store.createChatMessage({
      chatId: chat.id,
      sessionId,
      fromPersonId: person.id,       // 严格绑定当前执行 Person
      toPersonId: target.id,
      content: action.content,
      intent: 'RESULT_REPORT',       // 不触发对方 ChatService 自动回复
      mentionedIds: [],
      relayDepth: 0,
    })
    await this.store.touchChat(chat.id)

    this.logger.log(`[Executor] send_message from=${person.name} to=${target.name}`)
    return `Message sent to ${target.name}`
  }

  /**
   * ask_colleague: 向同事发送 CHAT 消息并挂起 Todo，等待对方回复。
   *
   * 与 send_message 的区别：
   *   - 通过 ChatService.sendMessage 发送（intent=CHAT，relayDepth=0）
   *   - 对方 AI 会正常触发自动回复
   *   - Todo 状态改为 waiting_reply + 记录 waitingChatId
   *   - IdleLoop 定期检测该 chat 是否有新回复，有则将 todo 恢复为 pending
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

    const persons = await this.store.findPersons()
    const target = persons.find(p => p.name === action.targetPersonName)
      ?? persons.find(p => p.name.includes(action.targetPersonName!) || action.targetPersonName!.includes(p.name))

    if (!target) {
      this.logger.warn(`[Executor] ask_colleague: target "${action.targetPersonName}" not found`)
      return `Person "${action.targetPersonName}" not found — cannot ask`
    }

    // ── 重复询问防护：若本 todo 生命周期内已向同一对象发送过 MAX_ASK_SAME_PERSON 条消息，则阻断
    const existingChat = await this.store.findDirectChat(person.id, target.id)
    if (existingChat) {
      const allMsgs = await this.store.findChatMessages(existingChat.id, { limit: 50 })
      const todoCreatedAt = new Date(todo.createdAt)
      const priorAsks = allMsgs.filter(
        m => m.fromPersonId === person.id && new Date(m.createdAt) >= todoCreatedAt,
      )
      if (priorAsks.length >= MAX_ASK_SAME_PERSON) {
        this.logger.warn(
          `[Executor] ask_colleague BLOCKED: ${person.name} already asked ${target.name} ` +
          `${priorAsks.length} times in this todo context`,
        )
        // 不再发送，让执行循环继续，LLM 下一步应 complete 或 defer
        return (
          `Blocked: already asked ${target.name} ${priorAsks.length} time(s) without resolution. ` +
          `Report the finding to requester and complete the task.`
        )
      }
    }

    // ── 找到或创建 Direct Chat（保证 session 存在）
    const chatResult = await this.chatService.findOrCreateDirectChat(
      person.id,
      target.id,
      'default',
      person.id,
    )

    // 记录挂起时间点（用于之后检测「此时间点之后」是否有新回复）
    const suspendedAt = new Date()

    // 通过 ChatService.sendMessage 发送，CHAT intent + relayDepth=0，触发对方 AI 自动回复
    await this.chatService.sendMessage(chatResult.id, {
      fromPersonId: person.id,
      toPersonId: target.id,
      content: action.content,
      intent: 'CHAT',
      _relayDepth: 0,
    })

    // 挂起 todo：记录等待的 chatId，IdleLoop 检测到新消息后恢复
    await this.store.updateTodo(todo.id, {
      status: 'waiting_reply',
      waitingChatId: chatResult.id,
      startedAt: suspendedAt,
    })

    this.logger.log(`[Executor] ask_colleague from=${person.name} to=${target.name} chat=${chatResult.id} todo=${todo.id} → waiting_reply`)
    return ASK_SUSPENDED
  }

  /** use_tool: 调用已授权工具（Step 6） */
  private async handleUseTool(person: DbPersonWithRelations, _todo: DbTodo, action: WorkerAction): Promise<string | undefined> {
    if (!action.toolId) {
      this.logger.warn(`[Executor] use_tool missing toolId`)
      return 'No toolId provided'
    }

    try {
      const result = await this.toolService.executeTool(action.toolId, {
        personId: person.id,
        input: action.input ?? {},
      })
      const output = JSON.stringify(result.output ?? result).slice(0, 500)
      this.logger.log(`[Executor] use_tool toolId=${action.toolId} person=${person.name} output=${output}`)
      return output
    } catch (err: any) {
      this.logger.warn(`[Executor] use_tool failed: ${err?.message}`)
      return `Tool error: ${err?.message}`
    }
  }

  /** create_subtodo: 拆分子任务，原 Todo 标记为 done */
  private async handleCreateSubtodo(person: DbPersonWithRelations, todo: DbTodo, action: WorkerAction): Promise<void> {
    if (!action.title) return

    await this.store.createTodo({
      personId: person.id,
      title: action.title,
      description: action.description,
      priority: action.priority ?? todo.priority,
      status: 'pending',
      sourceType: 'SELF',
      sourceId: todo.id,
      sourcePersonId: todo.sourcePersonId,
      interruptable: true,
      dueAt: null,
    })

    await this.finishTodo(todo.id, 'done')
    this.logger.log(`[Executor] create_subtodo "${action.title}" for person=${person.name}`)
  }

  // ── Step 7: 完成通知 ───────────────────────────────────────────────────────

  /** Todo 完成后，在与委派者的 Chat 中发送结果通知 */
  private async notifyCompletion(person: DbPersonWithRelations, todo: DbTodo, result: string): Promise<void> {
    if (!todo.sourcePersonId) return  // 无委派者，无需通知

    try {
      let chat = await this.store.findDirectChat(person.id, todo.sourcePersonId)
      if (!chat) {
        const created = await this.store.createChat({
          type: 'direct',
          participantIds: [person.id, todo.sourcePersonId],
          initialSessionTopic: 'default',
          createdByPersonId: person.id,
        })
        chat = created
      }

      const sessions = await this.store.findChatSessions(chat.id)
      let sessionId: string | null = null
      if (sessions.length > 0) {
        const active = sessions.find(s => s.status === 'active') ?? sessions[sessions.length - 1]
        sessionId = active.id
      } else {
        const s = await this.store.createChatSession({ chatId: chat.id, topic: 'default', createdByPersonId: person.id })
        sessionId = s.id
      }

      const sourcePerson = await this.store.findPersonBasic(todo.sourcePersonId)
      const notifyContent = sourcePerson
        ? `@${sourcePerson.name}，任务「${todo.title}」已完成。\n${result}`
        : `任务「${todo.title}」已完成。\n${result}`

      await this.store.createChatMessage({
        chatId: chat.id,
        sessionId,
        fromPersonId: person.id,
        toPersonId: todo.sourcePersonId,
        content: notifyContent,
        intent: 'RESULT_REPORT',
        mentionedIds: [],
        relayDepth: 0,
      })
      await this.store.touchChat(chat.id)

      this.logger.log(`[Executor] notified sourcePersonId=${todo.sourcePersonId} about todo="${todo.title}"`)
    } catch (err: any) {
      this.logger.warn(`[Executor] notifyCompletion failed: ${err?.message}`)
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private async finishTodo(todoId: string, status: 'done' | 'deferred'): Promise<void> {
    await this.store.updateTodo(todoId, {
      status,
      completedAt: status === 'done' ? new Date() : null,
    })
  }

  /** 加载与委派者最近 10 条消息作为上下文（严格限定在 person 的 Chat 范围内） */
  private async loadRecentMessages(personId: string, todo: DbTodo): Promise<string[]> {
    if (!todo.sourcePersonId) return []

    try {
      const chat = await this.store.findDirectChat(personId, todo.sourcePersonId)
      if (!chat) return []

      const msgs = await this.store.findChatMessages(chat.id, { limit: 10 })
      return msgs.map(m => {
        const role = m.fromPersonId === personId ? 'You' : 'Other'
        return `[${role}]: ${m.content}`
      })
    } catch {
      return []
    }
  }

  /**
   * 若 todo 是从 waiting_reply 状态恢复的，找出触发恢复的回复消息。
   * 返回 { fromPersonName, content } 供 LLM 上下文注入；否则返回 undefined。
   */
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
      const msgs = await this.store.findChatMessages(todo.waitingChatId, { limit: 20 })
      const suspendedAt = new Date(todo.startedAt)
      const reply = msgs.find(
        m => m.fromPersonId !== personId && new Date(m.createdAt) > suspendedAt,
      )
      if (!reply) return undefined

      // 清除 waitingChatId，防止同一条回复在下次执行时被重复注入
      await this.store.updateTodo(todo.id, { waitingChatId: null }).catch(() => {})

      const sender = await this.store.findPersonBasic(reply.fromPersonId)
      return {
        fromPersonName: sender?.name ?? reply.fromPersonId,
        content: reply.content,
      }
    } catch {
      return undefined
    }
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
