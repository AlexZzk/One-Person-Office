import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { IStore } from '../storage/store.interface'

/**
 * PersonStateService — Worker Engine 状态机
 *
 * 管理 AI/ROBOT 类型 Person 的 activityStatus 转换：
 *   offline → idle    （Worker 启动时初始化）
 *   idle    → busy    （拾起一个 Todo 开始执行）
 *   busy    → idle    （Todo 执行完成或 defer）
 *   any     → offline （Worker 关闭时）
 */
@Injectable()
export class PersonStateService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PersonStateService.name)

  constructor(@Inject(IStore) private readonly store: IStore) {}

  /** Worker 启动：将所有 ACTIVE AI/ROBOT Person 设为 idle + online */
  async onModuleInit() {
    try {
      await this.initializeAll()
    } catch (err: any) {
      this.logger.warn(`[PersonState] initializeAll failed: ${err?.message}`)
    }
  }

  /** Worker 关闭：所有 Person 标记为 offline */
  async onModuleDestroy() {
    try {
      await this.shutdownAll()
    } catch (err: any) {
      this.logger.warn(`[PersonState] shutdownAll failed: ${err?.message}`)
    }
  }

  async initializeAll(): Promise<void> {
    const persons = await this.store.findPersons({ status: 'ACTIVE' })
    const aiPersons = persons.filter(p => p.cognitiveType !== 'HUMAN' && p.cognition)

    // 将所有 AI Person 重置为 idle（服务重启时清除 busy 状态）
    await Promise.all(
      aiPersons.map(p =>
        this.store.updatePersonActivity(p.id, {
          activityStatus: 'idle',
          currentActivity: null,
          isOnline: true,
          lastSeenAt: new Date(),
        }).catch(err => this.logger.warn(`[PersonState] init failed for ${p.id}: ${err?.message}`)),
      ),
    )

    // 将所有孤立的 in_progress Todo 重置为 pending（服务崩溃后恢复）
    let resetCount = 0
    for (const person of aiPersons) {
      try {
        const orphaned = await this.store.findTodos(person.id, 'in_progress')
        for (const todo of orphaned) {
          await this.store.updateTodo(todo.id, { status: 'pending', startedAt: null })
          resetCount++
          this.logger.warn(`[PersonState] reset orphaned todo "${todo.title}" (${todo.id}) → pending`)
        }
      } catch (err: any) {
        this.logger.warn(`[PersonState] reset orphaned todos failed for ${person.id}: ${err?.message}`)
      }
    }

    this.logger.log(
      `[PersonState] initialized ${aiPersons.length} AI persons → idle` +
      (resetCount > 0 ? `, reset ${resetCount} orphaned in_progress todo(s)` : ''),
    )
  }

  async shutdownAll(): Promise<void> {
    const persons = await this.store.findPersons({ status: 'ACTIVE' })
    const aiPersons = persons.filter(p => p.cognitiveType !== 'HUMAN')

    await Promise.all(
      aiPersons.map(p =>
        this.store.updatePersonActivity(p.id, {
          activityStatus: 'offline',
          currentActivity: null,
          isOnline: false,
        }).catch(() => {}),
      ),
    )

    this.logger.log(`[PersonState] ${aiPersons.length} AI persons → offline`)
  }

  /** idle → busy，绑定当前任务描述 */
  async markBusy(personId: string, currentActivity: string): Promise<void> {
    await this.store.updatePersonActivity(personId, {
      activityStatus: 'busy',
      currentActivity,
      lastSeenAt: new Date(),
    })
  }

  /** busy → idle */
  async markIdle(personId: string): Promise<void> {
    await this.store.updatePersonActivity(personId, {
      activityStatus: 'idle',
      currentActivity: null,
      lastSeenAt: new Date(),
    })
  }
}
