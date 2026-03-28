import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'

/**
 * Worker 执行引擎根模块
 *
 * Phase E1 将在此注册：
 *   - ChatExecutionModule（处理 1对1 对话任务）
 *   - AiProviderModule（AI 模型调用封装）
 *
 * Phase E4 将注册：
 *   - IdleLoopModule（空闲循环，触发主动行为）
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
