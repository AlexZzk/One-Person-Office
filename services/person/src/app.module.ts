import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'

/**
 * 人员服务根模块（person-service）
 *
 * Phase E1 将在此注册：
 *   - PersonModule（Person CRUD，含 Cognition 管理）
 *   - ChatModule（1对1对话）
 *
 * Phase E2 将注册：
 *   - MemoryModule（记忆系统）
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
