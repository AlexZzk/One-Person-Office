import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'
import { IdleLoopModule } from './idle-loop/idle-loop.module'

/**
 * Worker Engine 根模块
 *
 * 独立服务，运行在 :8082，不依赖 person-service 的任何内部模块。
 * 通过共享数据库（IStore）与 person-service 协作：
 *   - person-service 负责 HTTP 入口、即时聊天 AI 回复
 *   - worker-engine 负责 AI Person 的异步任务自主执行
 *
 * 模块结构：
 *   StorageModule          — 数据持久化（共享 DB，直接通过 IStore 访问）
 *   PersonStateModule      — AI Person 在线/离线/忙碌状态机
 *   ExecutionCognitionModule — 任务执行模式的 LLM 调用
 *   SoulModule             — SOUL 文件覆盖（personality/values/backstory）
 *   ToolModule             — 工具授权查询 + 执行
 *   ExecutorModule         — 单次 Todo 执行引擎
 *   IdleLoopModule         — 定时调度器（每 30s 扫描 idle Person → 派发 Todo）
 */
@Module({
  imports: [
    HealthModule,
    IdleLoopModule,   // 包含 ExecutorModule → PersonStateModule/CognitionModule/ToolModule
  ],
})
export class AppModule {}
