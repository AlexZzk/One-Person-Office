/**
 * IdleLoopService — Worker Engine 调度器
 *
 * 职责：
 *   1. 每隔 POLL_INTERVAL_MS（30秒）扫描一次所有 ACTIVE AI Person
 *   2. 对每个 activityStatus='idle' 的 Person，查找最高优先级的 pending Todo
 *   3. 原子性地将 Person → busy、Todo → in_progress，再异步派发给 ExecutorService
 *   4. 每个 Person 单独并发执行，Person 间互不阻塞
 *
 * 严格身份隔离：
 *   - 每次 dispatch 只处理对应 Person 自己的 Todo
 *   - ExecutorService.execute() 内部所有操作均以 person.id 绑定
 */

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { Inject } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { ExecutorService } from '../executor/executor.service'
import { PersonStateService } from '../person-state/person-state.service'
import type { DbPersonWithRelations } from '../storage/types'

const POLL_INTERVAL_MS = 30_000  // 30 seconds

@Injectable()
export class IdleLoopService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IdleLoopService.name)
  private intervalHandle: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly executor: ExecutorService,
    private readonly personState: PersonStateService,
  ) {}

  onModuleInit() {
    this.intervalHandle = setInterval(() => this.tick(), POLL_INTERVAL_MS)
    this.logger.log(`[IdleLoop] started (interval=${POLL_INTERVAL_MS}ms)`)
    // 启动后立即执行一次（给系统 2s 初始化时间）
    setTimeout(() => this.tick(), 2_000)
  }

  onModuleDestroy() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle)
      this.intervalHandle = null
    }
    this.logger.log('[IdleLoop] stopped')
  }

  /**
   * 一次调度循环：
   *   1. 检查所有 waiting_reply Todo，若对应 chat 已有新回复则恢复为 pending
   *   2. 加载所有 ACTIVE AI/ROBOT Person（有 Cognition）
   *   3. 筛选 activityStatus='idle' 的 Person
   *   4. 对每个 idle Person，查找最高优先级 pending Todo
   *   5. 原子锁定（markBusy + updateTodo startedAt）
   *   6. 异步派发 ExecutorService.execute()（不 await，不阻塞循环）
   */
  private async tick(): Promise<void> {
    if (this.running) {
      this.logger.debug('[IdleLoop] previous tick still running, skipping')
      return
    }
    this.running = true

    try {
      // ── Step 0 (M1 推迟项): 扫描超时 Todo (in_progress / waiting_reply 卡死)
      await this.scanTimeouts()

      // ── Step 1: 检查 waiting_reply Todo，有新回复则恢复
      await this.resumeWaitingTodos()

      const persons = await this.store.findPersons({ status: 'ACTIVE' })
      const idleAI = persons.filter(
        p => p.cognitiveType !== 'HUMAN' && p.cognition
          && (p.activityStatus === 'idle' || p.activityStatus === 'offline' || !p.activityStatus),
      )

      if (idleAI.length === 0) return

      this.logger.debug(`[IdleLoop] found ${idleAI.length} idle AI persons`)

      // 并发处理每个 idle Person（Person 间相互独立）
      await Promise.allSettled(
        idleAI.map(person => this.dispatchForPerson(person)),
      )
    } catch (err: any) {
      this.logger.warn(`[IdleLoop] tick error: ${err?.message}`)
    } finally {
      this.running = false
    }
  }

  /**
   * M1 推迟项: 超时扫描
   *
   * 三类超时, 不同处理:
   *   1. in_progress 超过 IN_PROGRESS_TIMEOUT_MS → defer (worker 可能崩了 / LLM 永远 hang)
   *      ExecutorService 自身有 EXECUTION_TIMEOUT_MS=15min 兜底; 这里设 30min 双保险,
   *      只在 ExecutorService 没回收时才命中。
   *   2. waiting_reply 超过 WAITING_REPLY_TIMEOUT_MS (24h) → defer + notify
   *      对方一天没回, 不能让任务永远挂起。
   *   3. waiting_for_subtasks 超过 WAITING_SUBTASK_TIMEOUT_MS (48h) → 只 log 警告,
   *      不自动 defer 父 todo (子 todo 还可能在跑)。CEO 可以自己介入。
   *
   * 失败容忍: 任何一条扫描出错只 log,不影响主 tick。
   */
  private async scanTimeouts(): Promise<void> {
    const IN_PROGRESS_TIMEOUT_MS  = 30 * 60 * 1000      // 30 minutes
    const WAITING_REPLY_TIMEOUT_MS = 24 * 60 * 60 * 1000 // 24 hours
    const WAITING_SUBTASK_TIMEOUT_MS = 48 * 60 * 60 * 1000 // 48 hours
    const now = Date.now()
    try {
      const persons = await this.store.findPersons({ status: 'ACTIVE' })
      for (const person of persons) {
        if (person.cognitiveType === 'HUMAN') continue
        for (const status of ['in_progress', 'waiting_reply', 'waiting_for_subtasks']) {
          const todos = await this.store.findTodos(person.id, status).catch(() => [])
          for (const t of todos) {
            const start = t.startedAt ? new Date(t.startedAt).getTime() : new Date(t.createdAt).getTime()
            const elapsed = now - start

            if (status === 'in_progress' && elapsed > IN_PROGRESS_TIMEOUT_MS) {
              this.logger.warn(`[Timeout] in_progress > 30min, defer person=${person.name} todo="${t.title}" id=${t.id}`)
              await this.store.updateTodo(t.id, {
                status: 'deferred',
                blockedReason: 'OTHER',
                blockedDetail: `Auto-deferred: in_progress for ${Math.floor(elapsed / 60000)} min (worker may have crashed)`,
              }).catch(() => {})
              await this.personState.markIdle(person.id).catch(() => {})
            } else if (status === 'waiting_reply' && elapsed > WAITING_REPLY_TIMEOUT_MS) {
              this.logger.warn(`[Timeout] waiting_reply > 24h, defer person=${person.name} todo="${t.title}" id=${t.id}`)
              await this.store.updateTodo(t.id, {
                status: 'deferred',
                blockedReason: 'NEED_INFO',
                blockedDetail: `Auto-deferred: waited 24h with no reply on chat=${t.waitingChatId ?? '?'}`,
                waitingChatId: null,
                waitingForPersonId: null,
              }).catch(() => {})
            } else if (status === 'waiting_for_subtasks' && elapsed > WAITING_SUBTASK_TIMEOUT_MS) {
              // 不自动 defer,只 log;子 todo 可能还在跑/blocked,需要 CEO 介入
              this.logger.warn(`[Timeout] waiting_for_subtasks > 48h person=${person.name} todo="${t.title}" id=${t.id} (no auto-defer; CEO should investigate)`)
            }
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`[IdleLoop] scanTimeouts error: ${err?.message}`)
    }
  }

  /**
   * 检查所有处于 waiting_reply 状态的 Todo：
   *   - 若 waitingChatId 的 chat 中存在 startedAt 之后由其他人发送的新消息
   *   - 则将 todo 恢复为 pending（下次 tick 时 idle Person 可以继续执行）
   */
  private async resumeWaitingTodos(): Promise<void> {
    try {
      const persons = await this.store.findPersons({ status: 'ACTIVE' })
      const aiPersons = persons.filter(p => p.cognitiveType !== 'HUMAN' && p.cognition)

      for (const person of aiPersons) {
        const waitingTodos = await this.store.findTodos(person.id, 'waiting_reply')
        for (const todo of waitingTodos) {
          if (!todo.waitingChatId || !todo.startedAt) continue

          try {
            const recentMsgs = await this.store.findChatMessages(todo.waitingChatId, { limit: 20 })
            const suspendedAt = new Date(todo.startedAt)

            // waitingForPersonId 有值时只认被问人的消息, 防止群聊中无关消息误唤醒
            const waitingFor = (todo as any).waitingForPersonId as string | null | undefined
            let newReply = recentMsgs.find(
              m => (waitingFor ? m.fromPersonId === waitingFor : m.fromPersonId !== todo.personId)
                && new Date(m.createdAt) > suspendedAt,
            )
            // 兜底: 被问人在与提问人的直聊里回复也算 (群里问、私聊答)
            if (!newReply && waitingFor) {
              const direct = await this.store.findDirectChat(todo.personId, waitingFor).catch(() => null)
              if (direct && direct.id !== todo.waitingChatId) {
                const dm = await this.store.findChatMessages(direct.id, { limit: 20 }).catch(() => [])
                newReply = dm.find(m => m.fromPersonId === waitingFor && new Date(m.createdAt) > suspendedAt)
              }
            }

            if (newReply) {
              await this.store.updateTodo(todo.id, { status: 'pending' })
              this.logger.log(
                `[IdleLoop] resumed waiting_reply todo="${todo.title}" person=${person.name} ` +
                `(reply from=${newReply.fromPersonId} at=${newReply.createdAt})`,
              )
            }
          } catch (err: any) {
            this.logger.warn(`[IdleLoop] resumeWaiting failed todo=${todo.id}: ${err?.message}`)
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`[IdleLoop] resumeWaitingTodos error: ${err?.message}`)
    }
  }

  /**
   * 为单个 Person 查找并派发一个 Todo。
   * 若无 pending Todo，静默跳过。
   */
  private async dispatchForPerson(person: DbPersonWithRelations): Promise<void> {
    try {
      const todos = await this.store.findTodos(person.id, 'pending')
      if (todos.length === 0) return

      // 过滤掉 dueAt 在未来的 Todo（定时任务尚未到执行时间）
      const now = new Date()
      const readyTodos = todos.filter(t => !t.dueAt || new Date(t.dueAt) <= now)
      if (readyTodos.length === 0) {
        this.logger.debug(`[IdleLoop] person=${person.name} has ${todos.length} pending todo(s) but none are due yet`)
        return
      }

      // 选最高优先级（priority 数值越大越高）
      const todo = readyTodos.reduce((best, t) => t.priority > best.priority ? t : best, readyTodos[0])

      this.logger.log(`[IdleLoop] dispatching person=${person.name} todo="${todo.title}" (priority=${todo.priority})`)

      // 原子锁定：先标记 busy，再标记 todo in_progress
      await this.personState.markBusy(person.id, todo.title)
      await this.store.updateTodo(todo.id, { status: 'in_progress', startedAt: new Date() })

      // 异步派发（不 await，不阻塞其他 Person 的调度）
      this.executor.execute(person, todo).catch((err: any) => {
        this.logger.warn(`[IdleLoop] executor error person=${person.name}: ${err?.message}`)
      })

    } catch (err: any) {
      this.logger.warn(`[IdleLoop] dispatchForPerson failed person=${person?.name}: ${err?.message}`)
      if (person?.id) {
        await this.personState.markIdle(person.id).catch(() => {})
      }
    }
  }
}
