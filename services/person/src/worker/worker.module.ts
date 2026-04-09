/**
 * WorkerModule — Worker Engine 模块
 *
 * 包含：
 *   PersonStateService  — 管理 AI Person 的 activityStatus 状态机
 *   ExecutorService     — 单次 Todo 执行引擎（严格 Person 身份绑定）
 *   IdleLoopService     — 定时调度器（每 30s 扫描 idle Person → 派发 Todo）
 *
 * 依赖：
 *   StorageModule  — IStore（数据持久化）
 *   ChatModule     — ChatService（历史消息 / 发送消息）
 *   ToolModule     — ToolService（工具授权 + 执行）
 *   CognitionService 在此模块内直接提供（与 ChatModule 共享逻辑）
 */

import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ToolModule } from '../tool/tool.module'
import { MemoryModule } from '../memory/memory.module'
import { ChatModule } from '../chat/chat.module'
import { CognitionService } from '../cognition/cognition.service'
import { SoulProfileService } from '../person/soul-profile.service'
import { PersonStateService } from './person-state.service'
import { ExecutorService } from './executor.service'
import { IdleLoopService } from './idle-loop.service'

@Module({
  imports: [
    StorageModule,
    ToolModule,
    MemoryModule,
    ChatModule,  // 提供 ChatService（供 ExecutorService.ask_colleague 使用）
  ],
  providers: [
    CognitionService,
    SoulProfileService,
    PersonStateService,
    ExecutorService,
    IdleLoopService,
  ],
  exports: [PersonStateService, ExecutorService],
})
export class WorkerModule {}
