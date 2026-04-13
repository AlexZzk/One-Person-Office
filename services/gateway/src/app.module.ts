import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'

/**
 * API Gateway 根模块
 *
 * 代理路由在 main.ts 中通过 Express 中间件实现（http-proxy-middleware）：
 *   /persons  /chats  /tools  → person-service
 *   /companies               → company-service
 *   /workers                 → worker-engine
 *
 * 后续可在此注册 AuthModule（JWT 鉴权）等全局模块。
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
