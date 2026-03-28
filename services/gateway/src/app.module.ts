import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'

/**
 * API Gateway 根模块
 *
 * Phase E1 将在此注册：
 *   - AuthModule（JWT 鉴权）
 *   - ProxyModule（请求路由转发）
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
