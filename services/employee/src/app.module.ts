import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'

/**
 * 员工服务根模块
 *
 * Phase E1 将在此注册：
 *   - EmployeeModule（员工 CRUD）
 *   - ChatModule（1对1对话）
 *
 * Phase E2 将注册：
 *   - MemoryModule（记忆系统）
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
