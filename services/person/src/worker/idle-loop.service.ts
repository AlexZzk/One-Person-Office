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
   *   1. 加载所有 ACTIVE AI/ROBOT Person（有 Cognition）
   *   2. 筛选 activityStatus='idle' 的 Person
   *   3. 对每个 idle Person，查找最高优先级 pending Todo
   *   4. 原子锁定（markBusy + updateTodo startedAt）
   *   5. 异步派发 ExecutorService.execute()（不 await，不阻塞循环）
   */
  private async tick(): Promise<void> {
    if (this.running) {
      this.logger.debug('[IdleLoop] previous tick still running, skipping')
      return
    }
    this.running = true

    try {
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
