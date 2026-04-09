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
import { ExecutorService } from './executor.service'
import { PersonStateService } from './person-state.service'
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
      // ── Step 1: 检查 waiting_reply Todo，有新回复则恢复
      await this.resumeWaitingTodos()

      const persons = await this.store.findPersons({ status: 'ACTIVE' })
      const idleAI = persons.filter(
        p => p.cognitiveType !== 'HUMAN' && p.cognition && p.activityStatus === 'idle',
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
   * 检查所有处于 waiting_reply 状态的 Todo：
   *   - 若 waitingChatId 的 chat 中存在 startedAt 之后由其他人发送的新消息
   *   - 则将 todo 恢复为 pending（下次 tick 时 idle Person 可以继续执行）
   */
  private async resumeWaitingTodos(): Promise<void> {
    try {
      // 获取所有 ACTIVE AI Person
      const persons = await this.store.findPersons({ status: 'ACTIVE' })
      const aiPersons = persons.filter(p => p.cognitiveType !== 'HUMAN' && p.cognition)

      for (const person of aiPersons) {
        const waitingTodos = await this.store.findTodos(person.id, 'waiting_reply')
        for (const todo of waitingTodos) {
          if (!todo.waitingChatId || !todo.startedAt) continue

          try {
            // 查找 chat 中 startedAt 之后的消息（取最近 20 条，在内存中过滤）
            const recentMsgs = await this.store.findChatMessages(todo.waitingChatId, { limit: 20 })
            const suspendedAt = new Date(todo.startedAt)

            // 找到由其他人（非 todo.personId 本人）发送的、时间在挂起之后的新消息
            const newReply = recentMsgs.find(
              m => m.fromPersonId !== todo.personId && new Date(m.createdAt) > suspendedAt,
            )

            if (newReply) {
              // 有新回复 → 恢复 todo 为 pending，保留 waitingChatId 供执行器读取上下文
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
      // 查找该 Person 的所有 pending Todo
      const todos = await this.store.findTodos(person.id, 'pending')
      if (todos.length === 0) return

      // 选最高优先级（priority 数值越大越高）
      const todo = todos.reduce((best, t) => t.priority > best.priority ? t : best, todos[0])

      this.logger.log(`[IdleLoop] dispatching person=${person.name} todo="${todo.title}" (priority=${todo.priority})`)

      // 原子锁定：先标记 busy，再标记 todo in_progress
      await this.personState.markBusy(person.id, todo.title)
      await this.store.updateTodo(todo.id, { status: 'in_progress', startedAt: new Date() })

      // 异步派发（不 await，不阻塞其他 Person 的调度）
      this.executor.execute(person, todo).catch((err: any) => {
        this.logger.warn(`[IdleLoop] executor error person=${person.name}: ${err?.message}`)
        // ExecutorService 内部的 finally 块会恢复 idle，此处仅记录
      })

    } catch (err: any) {
      this.logger.warn(`[IdleLoop] dispatchForPerson failed person=${person?.name}: ${err?.message}`)
      // 恢复 idle（防止 Person 永久卡在 busy）
      if (person?.id) {
        await this.personState.markIdle(person.id).catch(() => {})
      }
    }
  }
}
