import { Logger, Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'
import { PersonModule } from './person/person.module'
import { CompanyModule } from './company/company.module'
import { ChatModule } from './chat/chat.module'
import { ToolModule } from './tool/tool.module'
import { WorkerModule } from './worker/worker.module'

const logger = new Logger('AppModule')

/**
 * 人员服务根模块（person-service）
 *
 * 低耦合原则：每个模块独立注册，单个模块失败不阻断整体启动。
 */
@Module({
  imports: [
    HealthModule,
    PersonModule,
    CompanyModule,
    ChatModule,
    ToolModule,     // Phase T1 — 工具模块（DB 不可用时降级为空列表，不影响其他功能）
    WorkerModule,   // Worker Engine — AI Person 自主任务执行
  ],
})
export class AppModule {}
